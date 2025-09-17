const LASER_CHARGE_THR = 50
const LASER_STEP = 1
const LASER_BOMB_ATTACK = 100
const LASER_MIN_DISTANCE = 8
const SMALL_LASER = 28
const MID_LASER = 32
const BIG_LASER = 72
const NORMAL_DISTANCE = 110
const MORE_DISTANCE = 120
const DURATION_1 = 2.4 * 1000
const TRIANGLE_SIDE_SCALE = 2.4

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
        lock: 400,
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
        damage: 0.2,
        width: MID_LASER,
        height: MID_LASER * 4,
        duration: DURATION_1,
      },
      mine: {
        damage: 12,
        width: MID_LASER,
        height: MID_LASER * 3,
        duration: DURATION_1,
      },
      triangle: {
        damage: 0.2,
        width: MID_LASER,
        height: MID_LASER * 3,
        duration: DURATION_1,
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

    static() {
      return [`flame`, `mine`, `triangle`].includes(this.type)
    }
  }

  App.Laser = Laser

  App.move_lasers = () => {
    let now = Date.now()

    for (let [i, laser_group] of App.lasers.entries()) {
      for (let [ii, laser] of laser_group.entries()) {
        if (laser.static()) {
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
          else if (laser.type === `triangle`) {
            if (laser.ship && laser.ship.visible) {
              let ship = laser.ship
              let d_rad = App.to_radians(ship.rotation)
              let f_x = Math.cos(d_rad)
              let f_y = Math.sin(d_rad)
              let s_x = -Math.sin(d_rad)
              let s_y = Math.cos(d_rad)

              let side = ship.width * TRIANGLE_SIDE_SCALE
              let height = side * Math.sqrt(3) / 2
              let top_dist = (2 / 3) * height
              let base_dist = (1 / 3) * height
              let half_base = side / 2

              let x_top = ship.x + f_x * top_dist
              let y_top = ship.y + f_y * top_dist
              let x_base = ship.x - f_x * base_dist
              let y_base = ship.y - f_y * base_dist
              let x_bl = x_base + s_x * half_base
              let y_bl = y_base + s_y * half_base
              let x_br = x_base - s_x * half_base
              let y_br = y_base - s_y * half_base

              let edge_rotation = (dx, dy) => {
                return (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360
              }

              if (!laser.triangle_index) {
                laser.triangle_index = 1
              }

              if (laser.triangle_index === 1) {
                laser.x = (x_top + x_bl) / 2
                laser.y = (y_top + y_bl) / 2
                laser.rotation = edge_rotation(x_bl - x_top, y_bl - y_top)
              }
              else if (laser.triangle_index === 2) {
                laser.x = (x_bl + x_br) / 2
                laser.y = (y_bl + y_br) / 2
                laser.rotation = edge_rotation(x_br - x_bl, y_br - y_bl)
              }
              else if (laser.triangle_index === 3) {
                laser.x = (x_br + x_top) / 2
                laser.y = (y_br + y_top) / 2
                laser.rotation = edge_rotation(x_top - x_br, y_top - y_br)
              }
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
        laser.update_box()
        laser.check_safe_zone()

        if (laser.in_safe_zone) {
          if (App.on_safe_zone_hit(laser)) {
            if (!laser.static()) {
              [i, ii] = App.remove_laser(i, ii)
            }
          }

          continue
        }

        let ship_hit = App.check_ship_collision(laser)

        if (ship_hit) {
          if ((laser.distance >= LASER_MIN_DISTANCE) || laser.static()) {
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
            App.on_warp_hit(laser, warp)

            if (!laser.static()) {
              [i, ii] = App.remove_laser(i, ii)
            }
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
    else if (laser_type === `triangle`) {
      // Build an equilateral triangle outline around the ship (static, follows ship each tick)
      let d_rad = App.to_radians(ship.rotation)
      let f_x = Math.cos(d_rad)
      let f_y = Math.sin(d_rad)
      let s_x = -Math.sin(d_rad)
      let s_y = Math.cos(d_rad)

      let side = ship.width * TRIANGLE_SIDE_SCALE
      let height = side * Math.sqrt(3) / 2
      let top_dist = (2 / 3) * height
      let base_dist = (1 / 3) * height
      let half_base = side / 2

      let x_top = ship.x + f_x * top_dist
      let y_top = ship.y + f_y * top_dist
      let x_base = ship.x - f_x * base_dist
      let y_base = ship.y - f_y * base_dist
      let x_bl = x_base + s_x * half_base
      let y_bl = y_base + s_y * half_base
      let x_br = x_base - s_x * half_base
      let y_br = y_base - s_y * half_base

      let edge_rotation = (dx, dy) => {
        return (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360
      }

      let e1_mx = (x_top + x_bl) / 2
      let e1_my = (y_top + y_bl) / 2
      let e1_rot = edge_rotation(x_bl - x_top, y_bl - y_top)

      let e2_mx = (x_bl + x_br) / 2
      let e2_my = (y_bl + y_br) / 2
      let e2_rot = edge_rotation(x_br - x_bl, y_br - y_bl)

      let e3_mx = (x_br + x_top) / 2
      let e3_my = (y_br + y_top) / 2
      let e3_rot = edge_rotation(x_top - x_br, y_top - y_br)

      let l1 = new App.Laser(
        laser_type,
        source,
        ship,
        e1_rot,
        e1_mx,
        e1_my,
      )
      l1.triangle_index = 1
      lasers.push(l1)

      let l2 = new App.Laser(
        laser_type,
        source,
        ship,
        e2_rot,
        e2_mx,
        e2_my,
      )
      l2.triangle_index = 2
      lasers.push(l2)

      let l3 = new App.Laser(
        laser_type,
        source,
        ship,
        e3_rot,
        e3_mx,
        e3_my,
      )
      l3.triangle_index = 3
      lasers.push(l3)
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

    let can_reflect = ship.boost && !laser.static() && App.chance(App.vars.reflection_chance)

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

      App.ship_hit(ship, laser)

      io.sockets.emit(`update`, {
        type: `laser_hit`,
        ship_hit: ship.to_obj(),
        laser: laser.to_obj(),
      })

      if (laser.static()) {
        return false
      }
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
}