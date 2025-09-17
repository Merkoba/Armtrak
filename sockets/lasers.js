const LASER_CHARGE_THR = 50
const LASER_STEP = 1
const LASER_BOMB_ATTACK = 100
const LASER_MIN_DISTANCE = 8
const SMALL_LASER = 28
const MID_LASER = 32
const BIG_LASER = 72
const NORMAL_DISTANCE = 110
const MORE_DISTANCE = 120
const DURATION_1 = 1.2 * 1000

module.exports = (io, App) => {
  class Laser extends App.Thing {
    static id = 1

    static types = {
      charge: {
        lock: 600,
        damage: 100,
        speed: 4,
        max_distance: MORE_DISTANCE,
        width: MID_LASER,
        height: MID_LASER,
      },
      skull: {
        lock: 600,
        damage: 80,
        speed: 4,
        max_distance: MORE_DISTANCE,
        width: MID_LASER,
        height: MID_LASER,
      },
      single: {
        lock: 300,
        damage: 12,
        speed: 4,
        max_distance: NORMAL_DISTANCE,
        width: SMALL_LASER,
        height: SMALL_LASER,
      },
      double: {
        lock: 300,
        damage: 12,
        speed: 4,
        max_distance: NORMAL_DISTANCE,
        width: SMALL_LASER,
        height: SMALL_LASER,
      },
      triple: {
    damage: 18,
        damage: 12,
        speed: 4.2,
        max_distance: NORMAL_DISTANCE,
        width: MID_LASER,
        height: MID_LASER,
      },
      quad: {
        lock: 400,
        damage: 12,
        speed: 4,
        max_distance: NORMAL_DISTANCE,
        width: SMALL_LASER,
        height: SMALL_LASER,
      },
      big: {
        lock: 500,
        damage: 25,
        speed: 4,
        max_distance: NORMAL_DISTANCE,
        width: BIG_LASER,
        height: BIG_LASER,
      },
      ripple: {
        lock: 500,
        damage: 12,
        speed: 4,
        max_distance: NORMAL_DISTANCE,
        width: MID_LASER,
        height: MID_LASER,
      },
      bomb: {
        lock: 600,
        damage: 12,
        speed: 4,
        max_distance: 80,
        width: BIG_LASER,
        height: BIG_LASER,
      },
      mirror: {
        lock: 400,
        damage: 12,
        speed: 4,
        max_distance: NORMAL_DISTANCE,
        width: BIG_LASER,
        height: BIG_LASER,
      },
      freeze: {
        lock: 400,
        damage: 12,
        speed: 4,
        max_distance: NORMAL_DISTANCE,
        width: BIG_LASER,
        height: BIG_LASER,
      },
      confusion: {
        lock: 400,
        damage: 12,
        speed: 4,
        max_distance: NORMAL_DISTANCE,
        width: BIG_LASER,
        height: BIG_LASER,
      },
      flame: {
        damage: 0.12,
        width: MID_LASER,
        height: MID_LASER * 3,
        duration: DURATION_1,
      },
      mine: {
        damage: 12,
        width: MID_LASER,
        height: MID_LASER * 3,
        duration: DURATION_1 * 20,
      },
    }

    static num_types = Object.keys(Laser.types).length

    constructor(type, source, ship, rotation, x, y) {
      super()
      let obj = App.get_laser(type)
      this.id = Laser.id
      this.type = type
      this.speed = obj.speed
      this.max_distance = obj.max_distance
      this.width = obj.width
      this.height = obj.height
      this.duration = obj.duration
      this.source = source
      this.ship = ship
      this.username = ship.username
      this.boost = 0
      this.rotation = rotation
      this.x = x
      this.y = y
      this.distance = 0
      this.in_safe_zone = false
      this.vx = 0
      this.vy = 0
      this.changed = true
      this.ripple_counter = 0
      this.ripple_amplitude = 0.9
      this.ripple_cycle = 48
      this.hits = 0
      this.slowdown = 0
      this.mode = 1
      this.date = Date.now()
      this.calc_velocities()
      this.update_box()

      Laser.id += 1

      let handler = {
        set: (target, property, value) => {
          if (target[property] === value) {
            return true
          }

          target[property] = value

          if (property !== `changed`) {
            target.changed = true
          }

          return true
        },
      }

      return new Proxy(this, handler)
    }

    laser_obj() {
      return Laser.types[this.type]
    }

    get_dmg() {
      let obj = this.laser_obj()
      let dmg = obj.damage

      if (this.ship.big) {
        dmg *= 2
      }

      return dmg
    }
  }

  App.Laser = Laser

  App.move_lasers = () => {
    let now = Date.now()

    for (let [i, laser_group] of App.lasers.entries()) {
      for (let [ii, laser] of laser_group.entries()) {
        if ([`flame`, `mine`].includes(laser.type)) {
          if ((now - laser.date) >= laser.duration) {
            [i, ii] = App.remove_laser(i, ii)
          }

          if (laser.type === `flame`) {
            if (laser.ship && laser.ship.visible) {
              let rot = laser.ship.rotation
              let rad = App.to_radians(rot)
              let dx = Math.sin(rad)
              let dy = -Math.cos(rad)
              let offset = (laser.height || 0) / 2
              laser.rotation = rot
              laser.x = laser.ship.x + dx * offset
              laser.y = laser.ship.y + dy * offset
            }
          }

          continue
        }

        if (laser.distance < laser.max_distance) {
          let vx = laser.vx
          let vy = laser.vy

          // Check for either ripple type
          if ([`ripple`].includes(laser.type)) {
            let speed = Math.sqrt((vx * vx) + (vy * vy))
            let final_vx = vx
            let final_vy = vy

            if (speed > 0) {
              // This part is the same: find the perpendicular "push" vector
              let perp_vx = (-vy / speed) * laser.ripple_amplitude
              let perp_vy = (vx / speed) * laser.ripple_amplitude
              let half_cycle = laser.ripple_cycle / 2

              if (laser.mode === 1) {
                if (laser.ripple_counter < half_cycle) {
                  final_vx = vx + perp_vx // Starts by adding
                  final_vy = vy + perp_vy
                }
                else {
                  final_vx = vx - perp_vx // Then subtracts
                  final_vy = vy - perp_vy
                }
              }
              else if (laser.mode === 2) {
                if (laser.ripple_counter < half_cycle) {
                  final_vx = vx - perp_vx // MIRRORED: Starts by subtracting
                  final_vy = vy - perp_vy
                }
                else {
                  final_vx = vx + perp_vx // Then adds
                  final_vy = vy + perp_vy
                }
              }
            }

            // Counter update is the same for both
            laser.ripple_counter = (laser.ripple_counter + 1) % laser.ripple_cycle

            vx = final_vx
            vy = final_vy
          }

          laser.move([vx, vy])
          laser.distance += LASER_STEP

          if (laser.x <= 0) {
            laser.x = App.vars.bg_width
          }
          else if (laser.x >= App.vars.bg_width) {
            laser.x = 0
          }
          else if (laser.y <= 0) {
            laser.y = App.vars.bg_height
          }
          else if (laser.y >= App.vars.bg_height) {
            laser.y = 0
          }
        }
        else {
          if (laser.type === `bomb`) {
            App.explode_laser(laser)
          }

          [i, ii] = App.remove_laser(i, ii)
        }

      }
    }
  }

  App.check_lasers = () => {
    for (let [i, laser_group] of App.lasers.entries()) {
      for (let [ii, laser] of laser_group.entries()) {
        if (laser.type === `flame`) {
          let owner = laser.ship

          if (owner && owner.visible) {
            let rad = App.to_radians(owner.rotation)
            let dir_x = Math.sin(rad)
            let dir_y = -Math.cos(rad)
            let length = laser.height || 0
            let start_x = owner.x
            let start_y = owner.y

            for (let target of App.ships) {
              if (!target.visible || (target === owner)) {
                continue
              }

              let dx = target.x - start_x
              let dy = target.y - start_y
              let proj = (dx * dir_x) + (dy * dir_y)

              if (proj < 0 || proj > length) {
                continue
              }

              let closest_x = start_x + dir_x * proj
              let closest_y = start_y + dir_y * proj
              let ddx = target.x - closest_x
              let ddy = target.y - closest_y
              let dist_sq = (ddx * ddx) + (ddy * ddy)
              let radius = (target.width + (laser.width || 0)) / 4

              if (dist_sq <= (radius * radius)) {
                App.ship_hit(target, laser)
              }
            }
          }

          continue
        }

        laser.update_box()
        laser.check_safe_zone()

        if (laser.in_safe_zone) {
          if (App.on_safe_zone_hit(laser)) {
            [i, ii] = App.remove_laser(i, ii)
          }

          continue
        }

        let ship_hit = App.check_ship_collision(laser)

        if (ship_hit) {
          if (laser.distance >= LASER_MIN_DISTANCE) {
            if (App.on_laser_hit(laser, ship_hit)) {
              [i, ii] = App.remove_laser(i, ii)
            }
          }

          continue
        }

        let warp = App.at_warp(laser)

        if (warp) {
          if (warp.health === 0) {
            App.bounce_from_warp(warp, laser)
          }
          else {
            App.on_warp_hit(laser, warp);
            [i, ii] = App.remove_laser(i, ii)
          }

          continue
        }
      }
    }
  }

  App.check_laser_charges = () => {
    for (let ship of App.ships) {
      if (ship.charge_press) {
        if (ship.in_safe_zone || ship.boost) {
          continue
        }

        if (ship.charge_blocked || ship.charge_unloaded) {
          ship.laser_charge = 0
          continue
        }

        if (ship.laser_charge < LASER_CHARGE_THR) {
          ship.laser_charge += 1

          if (ship.laser_charge >= LASER_CHARGE_THR) {
            App.fire_laser(ship, `charge`)
            ship.charge_press = false
            ship.laser_charge = 0
            ship.charge_unloaded = true
          }
        }
      }
      else {
        ship.laser_charge = 0
      }
    }
  }

  App.send_lasers = (ship, lasers) => {
    if (!lasers.length) {
      return
    }

    let laser_objs = []

    for (let laser of lasers) {
      laser_objs.push(laser.to_obj())
      ship.lasers_fired += 1
      ship.lasers_fired_total += 1
    }

    ship.last_fired = Date.now()
    let lock = lasers[0].laser_obj().lock
    ship.laser_lock = ship.last_fired + lock
    App.lasers.push(lasers)
  }

  App.fire_laser = (ship, laser_type = ``) => {
    if (!laser_type) {
      laser_type = ship.laser_type
    }

    if (!ship.visible || ship.in_safe_zone) {
      return false
    }

    if (Date.now() < ship.laser_lock) {
      return false
    }

    let lasers = []
    ship.laser_charge = 0

    let source = `ship`
    let d = App.get_direction(ship)
    d = App.to_radians(d)

    let x = (ship.width / 2 * 0.77) * Math.cos(d)
    let y = (ship.width / 2 * 0.77) * Math.sin(d)

    let x_1 = ship.x
    let y_1 = ship.y
    let x_2 = ship.x + x
    let y_2 = ship.y + y
    let x_3 = ship.x - x
    let y_3 = ship.y - y

    function triple(times) {
      let laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      laser.movetimes(times)
      lasers.push(laser)
    }

    function quad() {
      lasers.push(new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_2,
        y_2,
      ))

      lasers.push(new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_3,
        y_3,
      ))

      lasers.push(new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation + 15,
        x_2,
        y_2,
      ))

      lasers.push(new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation - 15,
        x_3,
        y_3,
      ))
    }

    if (ship.skull && (laser_type !== `charge`)) {
      let laser = new App.Laser(
        `skull`,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      lasers.push(laser)

      laser = new App.Laser(
        `skull`,
        source,
        ship,
        ship.rotation + 15,
        x_1,
        y_1,
      )

      lasers.push(laser)

      laser = new App.Laser(
        `skull`,
        source,
        ship,
        ship.rotation - 15,
        x_1,
        y_1,
      )

      lasers.push(laser)
    }
    else if (laser_type === `charge`) {
      lasers.push(new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      ))
    }
    else if (laser_type === `single`) {
      lasers.push(new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      ))
    }
    else if (laser_type === `double`) {
      lasers.push(new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_2,
        y_2,
      ))

      lasers.push(new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_3,
        y_3,
      ))
    }
    else if (laser_type === `triple`) {
      triple(1)
      triple(4)
      triple(8)
    }
    else if (laser_type === `quad`) {
      quad(4, 100)
    }
    else if (laser_type === `big`) {
      lasers.push(new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      ))
    }
    else if (laser_type === `ripple`) {
      let laser = new App.Laser(
        `ripple`,
        source,
        ship,
        ship.rotation,
        x_2,
        y_2,
      )

      lasers.push(laser)

      laser = new App.Laser(
        `ripple`,
        source,
        ship,
        ship.rotation,
        x_3,
        y_3,
      )

      laser.mode = 2
      lasers.push(laser)

      laser = new App.Laser(
        `ripple`,
        source,
        ship,
        ship.rotation,
        x_2,
        y_2,
      )

      laser.movetimes(6)
      lasers.push(laser)

      laser = new App.Laser(
        `ripple`,
        source,
        ship,
        ship.rotation,
        x_3,
        y_3,
      )

      laser.mode = 2
      laser.movetimes(6)
      lasers.push(laser)
    }
    else if (laser_type === `bomb`) {
      let laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      lasers.push(laser)
    }
    else if (laser_type === `mirror`) {
      let laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      lasers.push(laser)

      laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation + 180,
        x_1,
        y_1,
      )

      lasers.push(laser)
    }
    else if (laser_type === `freeze`) {
      let laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      lasers.push(laser)
    }
    else if (laser_type === `confusion`) {
      let laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      lasers.push(laser)
    }
    else if (laser_type === `flame`) {
      let laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      lasers.push(laser)
    }
    else if (laser_type === `mine`) {
      let laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      lasers.push(laser)
    }

    App.send_lasers(ship, lasers)
  }

  App.bounce_from_warp = (warp, laser) => {
    laser.hits += 1

    // Axis-aligned bounce off a square warp (centered at warp.x/warp.y)
    // Reflect velocity against the nearest face and push the laser just
    // outside so it won't remain inside on the next tick.
    let half = warp.width / 2
    let xMin = warp.x - half
    let xMax = warp.x + half
    let yMin = warp.y - half
    let yMax = warp.y + half

    // Distances to each face from current laser position
    let dLeft = Math.abs(laser.x - xMin)
    let dRight = Math.abs(xMax - laser.x)
    let dTop = Math.abs(laser.y - yMin)
    let dBottom = Math.abs(yMax - laser.y)

    let minD = Math.min(dLeft, dRight, dTop, dBottom)
    let tol = 0.0001 // tiny tolerance for corner ties
    let push = 2 // how far to push outside the face

    let flipX = false
    let flipY = false

    // Determine which face we hit (nearest penetration). If it's a corner
    // tie within tolerance, flip both components.
    let near_vertical = (Math.abs(dLeft - minD) <= tol) || (Math.abs(dRight - minD) <= tol)
    let near_horizontal = (Math.abs(dTop - minD) <= tol) || (Math.abs(dBottom - minD) <= tol)

    if (near_vertical && near_horizontal) {
      // Corner bounce: flip both and snap outside diagonally
      flipX = true
      flipY = true
      laser.x = laser.x < warp.x ? xMin - push : xMax + push
      laser.y = laser.y < warp.y ? yMin - push : yMax + push
    }
    else if (near_vertical) {
      // Left or right face
      flipX = true
      if (Math.abs(dLeft - minD) <= tol) {
        laser.x = xMin - push
      }
      else {
        laser.x = xMax + push
      }
    }
    else {
      // Top or bottom face
      flipY = true
      if (Math.abs(dTop - minD) <= tol) {
        laser.y = yMin - push
      }
      else {
        laser.y = yMax + push
      }
    }

    // Reflect velocity components
    if (flipX) {
      laser.vx = -laser.vx
    }

    if (flipY) {
      laser.vy = -laser.vy
    }

    // Update rotation to match new velocity vector, with 0°=north, 90°=east
    // Map (vx, vy) to this compass-style angle (y+ is down):
    let angle_deg = (Math.atan2(laser.vx, -laser.vy) * 180 / Math.PI + 360) % 360
    laser.rotation = angle_deg

    // Optional tiny nudge along the new direction for visual separation
    // without relying only on the normal push.
    if (typeof laser.movetimes === `function`) {
      laser.movetimes(1)
    }
  }

  App.reflect_laser = (ship, laser, amount = 1) => {
    if (laser.y < ship.y) {
      if (laser.x < ship.x) {
        laser.rotation = App.random_int(180, 270)
      }
      else {
        laser.rotation = App.random_int(90, 180)
      }
    }
    else if (laser.x < ship.x) {
      laser.rotation = App.random_int(270, 360)
    }
    else {
      laser.rotation = App.random_int(0, 90)
    }

    let velocities = App.get_vector_velocities(laser)
    laser.vx = velocities[0]
    laser.vy = velocities[1]

    laser.movetimes(amount)
  }

  App.change_laser_type = (ship, announce = true, type = ``) => {
    if (!type) {
      let keys = Object.keys(App.Laser.types)
      let exclude = [0, 1, 2]

      if (ship.laser_type) {
        exclude.push(keys.indexOf(ship.laser_type))
      }

      let index = App.random_number({
        min: 0,
        max: App.Laser.num_types - 1,
        exclude,
      })

      type = keys[index]
    }

    let og_type = ship.laser_type
    ship.laser_type = type
    announce = announce && (type !== og_type)
    App.on_upgrade(ship, `laser`, announce)
  }

  App.on_laser_hit = (laser, ship) => {
    if (ship !== laser.ship) {
      laser.hits += 1
    }

    let can_reflect = ship.boost && App.chance(App.vars.reflection_chance)

    if (can_reflect) {
      App.reflect_laser(ship, laser)
      return false
    }

    if (laser.type === `bomb`) {
      App.explode_laser(laser)
    }
    else {
      if (laser.type === `freeze`) {
        ship.freeze()
      }
      else if (laser.type === `confusion`) {
        ship.confuse()
      }
      else if (laser.type === `big`) {
        ship.grow()
      }
      else if (laser.type === `flame`) {
        // Continuous damage handled elsewhere; don't remove flame
        App.ship_hit(ship, laser)
        return false
      }

      App.ship_hit(ship, laser)

      io.sockets.emit(`update`, {
        type: `laser_hit`,
        ship_hit: ship.to_obj(),
        laser: laser.to_obj(),
      })
    }

    return true
  }

  App.explode_laser = (laser) => {
    let ships = App.get_nearby_ships(laser, App.vars.boom_distance)

    for (let ship of ships) {
      ship.health -= LASER_BOMB_ATTACK

      if (ship.health <= 0) {
        App.destroyed(ship, laser.ship, `explosion`)
      }
    }

    if (!ships.length) {
      io.sockets.emit(`update`, {
        type: `explosion`,
        laser: laser.to_obj(),
      })
    }
  }

  App.get_laser = (type) => {
    return App.Laser.types[type]
  }

  // Server-side ship collision detection.
  // Returns the first ship hit (excluding laser owner) or false.
  App.check_ship_collision = (laser) => {
    // Skip owner
    let owner = laser.ship

    // Pre-calc forward geometry for flame lasers
    let is_flame = (laser.type === `flame`)
    let flame_start_x, flame_start_y, flame_dir_x, flame_dir_y, flame_len

    if (is_flame) {
      // Base at owner center
      flame_start_x = owner.x
      flame_start_y = owner.y
      let rad = App.to_radians(owner.rotation)
      flame_dir_x = Math.sin(rad)
      flame_dir_y = -Math.cos(rad)
      flame_len = laser.height || 0
    }

    for (let target of App.ships) {
      if (!target.visible) {
        continue
      }

      if (target === owner) {
        continue
      }

      // Simple AABB for non-flame lasers: treat laser as point
      if (!is_flame) {
        let half_w = target.width / 2
        let half_h = target.height / 2
        let min_x = target.x - half_w
        let max_x = target.x + half_w
        let min_y = target.y - half_h
        let max_y = target.y + half_h

        if ((laser.x >= min_x) && (laser.x <= max_x) && (laser.y >= min_y) && (laser.y <= max_y)) {
          return target
        }
      }
      else {
        // Flame: distance from ship center to segment along flame
        let dx = target.x - flame_start_x
        let dy = target.y - flame_start_y
        let proj = (dx * flame_dir_x) + (dy * flame_dir_y)

        if (proj < 0 || proj > flame_len) {
          continue // Outside segment extents
        }

        // Closest point on segment
        let closest_x = flame_start_x + flame_dir_x * proj
        let closest_y = flame_start_y + flame_dir_y * proj
        let dist_x = target.x - closest_x
        let dist_y = target.y - closest_y
        let dist_sq = (dist_x * dist_x) + (dist_y * dist_y)
        let radius = (target.width + (laser.width || 0)) / 4 // approximate

        if (dist_sq <= (radius * radius)) {
          return target
        }
      }
    }

    return false
  }
}