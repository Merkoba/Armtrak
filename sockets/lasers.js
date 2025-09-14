const LASER_CHARGE_THR = 50
const LASER_STEP = 1
const LASER_BOMB_ATTACK = 100
const LASER_MIN_DISTANCE = 8

module.exports = (io, App) => {
  class Laser extends App.Thing {
    static id = 1

    static types = {
      charge: {
        lock: 600,
        damage: 100,
        speed: 4,
        max_distance: 120,
        width: 32,
        height: 32,
      },
      skull: {
        lock: 400,
        damage: 80,
        speed: 4,
        max_distance: 120,
        width: 32,
        height: 32,
      },
      single: {
        lock: 300,
        damage: 12,
        speed: 4,
        max_distance: 100,
        width: 24,
        height: 24,
      },
      double: {
        lock: 300,
        damage: 12,
        speed: 4,
        max_distance: 100,
        width: 24,
        height: 24,
      },
      triple: {
        lock: 400,
        damage: 12,
        speed: 4,
        max_distance: 100,
        width: 24,
        height: 24,
      },
      quad: {
        lock: 400,
        damage: 12,
        speed: 4,
        max_distance: 100,
        width: 24,
        height: 24,
      },
      big: {
        lock: 400,
        damage: 12,
        speed: 4,
        max_distance: 100,
        width: 72,
        height: 72,
      },
      ripple: {
        lock: 500,
        damage: 12,
        speed: 4,
        max_distance: 100,
        width: 72,
        height: 72,
      },
      bomb: {
        lock: 600,
        damage: 12,
        speed: 4,
        max_distance: 80,
        width: 72,
        height: 72,
      },
      mirror: {
        lock: 400,
        damage: 12,
        speed: 4,
        max_distance: 100,
        width: 72,
        height: 72,
      },
      freeze: {
        lock: 400,
        damage: 12,
        speed: 4,
        max_distance: 100,
        width: 72,
        height: 72,
      },
      confusion: {
        lock: 400,
        damage: 12,
        speed: 4,
        max_distance: 100,
        width: 72,
        height: 72,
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
      this.ripple_amplitude = 1.48
      this.ripple_cycle = 48
      this.hits = 0
      this.slowdown = 0
      this.mode = 1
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
      return obj.damage
    }
  }

  App.Laser = Laser

  App.move_lasers = () => {
    for (let [i, laser_group] of App.lasers.entries()) {
      for (let [ii, laser] of laser_group.entries()) {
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

              if (!laser.mode === 1) {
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
            App.reflect_warp_laser(warp, laser)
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

    let x = (ship.width / 2 * 0.6) * Math.cos(d)
    let y = (ship.width / 2 * 0.6) * Math.sin(d)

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

    App.send_lasers(ship, lasers)
  }

  App.reflect_warp_laser = (thing, laser, amount = 1) => {
    laser.hits += 1

    let laser_center_x = laser.x + (laser.width / 2)
    let laser_center_y = laser.y + (laser.height / 2)
    let thing_center_x = thing.x + (thing.width / 2)
    let thing_center_y = thing.y + (thing.height / 2)

    let dx = laser_center_x - thing_center_x
    let dy = laser_center_y - thing_center_y

    let combined_half_width = (laser.width / 2) + (thing.width / 2)
    let combined_half_height = (laser.height / 2) + (thing.height / 2)

    let overlap_x = combined_half_width - Math.abs(dx)
    let overlap_y = combined_half_height - Math.abs(dy)

    let normal_x = 0
    let normal_y = 0

    // Determine the surface normal vector based on the shallowest axis of collision

    if (overlap_x < overlap_y) {
      // Horizontal collision (left/right sides)
      normal_x = dx > 0 ? 1 : -1
    }

    else {
      // Vertical collision (top/bottom sides)
      normal_y = dy > 0 ? 1 : -1
    }

    // Use the vector reflection formula: v_reflected = v - 2 * dot(v, n) * n
    let dot_product = (laser.vx * normal_x) + (laser.vy * normal_y)
    laser.vx = laser.vx - (2 * dot_product * normal_x)
    laser.vy = laser.vy - (2 * dot_product * normal_y)

    // Update rotation to match the new velocity direction
    let new_rotation = (Math.atan2(laser.vy, laser.vx) * (180 / Math.PI)) + 90
    laser.rotation = (new_rotation + 360) % 360

    // Move the laser out of the object to prevent it from getting stuck
    laser.movetimes(amount, 2)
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
      let exclude = [0, 1]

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

    let can_reflect = ship.boost && (App.random_int(1, 2) === 2)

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
}