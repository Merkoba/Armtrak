const MIN_VEL = 0.01
const HITBOX_NUM = 4
const LASER_CHARGE_THR = 50
const LASER_STEP = 1
const LASER_LOCK_CHARGE = 600
const LASER_BOMB_ATTACK = 100
const LASER_BOMB_DISTANCE = 56
const LASER_MIN_DISTANCE = 10

module.exports = (io, App) => {
  class Laser {
    static id = 1

    static types = {
      single: {lock: 300},
      double: {lock: 300},
      triple: {lock: 400},
      quad: {lock: 400},
      big: {lock: 400},
      ripple: {lock: 500},
      bomb: {lock: 600},
      mirror: {lock: 400},
    }

    static num_types = Object.keys(Laser.types).length

    constructor(type, source, ship, speed, max_distance, rotation, x, y, w, h) {
      this.id = Laser.id
      this.type = type
      this.source = source
      this.ship = ship
      this.username = ship.username
      this.speed = speed
      this.boost = 0
      this.max_distance = max_distance
      this.rotation = rotation
      this.x = x
      this.y = y
      this.distance = 0
      this.in_safe_zone = false
      this.vx = 0
      this.vy = 0
      this.width = w
      this.height = h
      this.changed = true
      this.ripple_counter = 0
      this.ripple_amplitude = 1.48
      this.ripple_cycle = 48
      this.hits = 0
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

    to_obj() {
      let exclude = [`ship`]
      let obj = {}

      for (let key in this) {
        if (Object.prototype.hasOwnProperty.call(this, key) && !exclude.includes(key)) {
          obj[key] = this[key]
        }
      }

      return obj
    }

    update_box() {
      let num = HITBOX_NUM
      let nw = this.width / num
      let nh = this.height / num

      this.box = {
        x1: this.x - nw,
        x2: this.x + nw,
        y1: this.y - nh,
        y2: this.y + nh,
      }
    }

    get_dmg() {
      if (this.type === `charge`) {
        return App.vars.laser_hit_charge
      }

      return App.vars.laser_hit
    }

    calc_velocities() {
      let velocities = App.get_vector_velocities(this)
      this.vx = velocities[0]
      this.vy = velocities[1]
    }

    moving() {
      return (Math.abs(this.vx) >= MIN_VEL) || (Math.abs(this.vy) >= MIN_VEL)
    }

    check_safe_zone() {
      let dx = this.x - App.safe_zone.centerX
      let dy = this.y - App.safe_zone.centerY
      this.in_safe_zone = ((dx * dx) + (dy * dy)) < App.safe_zone.radius_squared
    }

    move(vels) {
      if (vels) {
        this.x += vels[0]
        this.y += vels[1]
      }
      else {
        this.x += this.vx
        this.y += this.vy
      }
    }

    movetimes(num) {
      for (let n = 1; n <= num; n++) {
        this.move()
      }
    }

    full_speed() {
      if (!this.speed) {
        return 0
      }

      return this.speed + this.boost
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
          if ([`ripple`, `ripple_2`].includes(laser.type)) {
            let speed = Math.sqrt((vx * vx) + (vy * vy))
            let final_vx = vx
            let final_vy = vy

            if (speed > 0) {
              // This part is the same: find the perpendicular "push" vector
              let perp_vx = (-vy / speed) * laser.ripple_amplitude
              let perp_vy = (vx / speed) * laser.ripple_amplitude
              let half_cycle = laser.ripple_cycle / 2

              // --- This is the new logic ---
              if ([`ripple`].includes(laser.type)) {
                if (laser.ripple_counter < half_cycle) {
                  final_vx = vx + perp_vx // Starts by adding
                  final_vy = vy + perp_vy
                }
                else {
                  final_vx = vx - perp_vx // Then subtracts
                  final_vy = vy - perp_vy
                }
              }
              else if ([`ripple_2`].includes(laser.type)) {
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
            io.sockets.emit(`update`, {
              type: `explosion`,
              laser: laser.to_obj(),
            })

            let ships = App.get_nearby_ships(laser, LASER_BOMB_DISTANCE)

            for (let ship of ships) {
              ship.health -= LASER_BOMB_ATTACK

              if (ship.health <= 0) {
                App.destroyed(ship, laser.ship, `explosion`)
              }
            }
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
            App.on_laser_hit(laser, ship_hit);
            [i, ii] = App.remove_laser(i, ii)
          }

          continue
        }

        let warp = App.at_warp(laser)

        if (warp) {
          App.on_warp_hit(laser, warp);
          [i, ii] = App.remove_laser(i, ii)
          continue
        }
      }
    }
  }

  App.check_laser_charges = () => {
    for (let ship of App.ships) {
      if (ship.space_press) {
        if (ship.in_safe_zone || ship.boost) {
          continue
        }

        if (ship.laser_charge_blocked) {
          ship.laser_charge = 0
          continue
        }

        if (ship.laser_charge < LASER_CHARGE_THR) {
          ship.laser_charge += 1

          if (ship.laser_charge >= LASER_CHARGE_THR) {
            App.fire_laser_charge(ship)
          }
        }
      }
      else {
        ship.laser_charge = 0
      }
    }
  }

  App.send_lasers = (ship, lasers) => {
    let laser_objs = []
    let charged = false

    for (let laser of lasers) {
      if (laser.type === `charge`) {
        laser.max_distance *= 2
        charged = true
      }

      laser_objs.push(laser.to_obj())
      ship.lasers_fired += 1
      ship.lasers_fired_total += 1
    }

    ship.last_fired = Date.now()
    let laser_type = Laser.types[ship.laser_type]
    let lock

    if (charged) {
      lock = LASER_LOCK_CHARGE
    }
    else {
      lock = laser_type.lock
    }

    ship.laser_lock = ship.last_fired + lock
    App.lasers.push(lasers)
  }

  App.fire_laser = (ship) => {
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

    let w = App.vars.laser_width
    let h = App.vars.laser_height

    let ww = App.vars.big_laser_width
    let hh = App.vars.big_laser_height

    function triple(speed, max_distance, times, w, h) {
      let type = `triple`

      let laser = new App.Laser(
        type,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation,
        x_1,
        y_1,
        w,
        h,
      )

      laser.movetimes(times)
      lasers.push(laser)
    }

    function quad(speed, max_distance, w, h) {
      let type = `quad`

      lasers.push(new App.Laser(
        type,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation,
        x_2,
        y_2,
        w,
        h,
      ))

      lasers.push(new App.Laser(
        type,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation,
        x_3,
        y_3,
        w,
        h,
      ))

      lasers.push(new App.Laser(
        type,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation + 15,
        x_2,
        y_2,
        w,
        h,
      ))

      lasers.push(new App.Laser(
        type,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation - 15,
        x_3,
        y_3,
        w,
        h,
      ))
    }

    if (ship.laser_type === `single`) {
      let speed = 4
      let max_distance = 100

      lasers.push(new App.Laser(
        `single`,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation,
        x_1,
        y_1,
        w,
        h,
      ))
    }
    else if (ship.laser_type === `double`) {
      let speed = 4
      let max_distance = 100
      let type = `double`

      lasers.push(new App.Laser(
        type,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation,
        x_2,
        y_2,
        w,
        h,
      ))

      lasers.push(new App.Laser(
        type,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation,
        x_3,
        y_3,
        w,
        h,
      ))
    }
    else if (ship.laser_type === `triple`) {
      let speed = 4
      let max_distance = 100

      triple(speed, max_distance, 1, w, h)
      triple(speed, max_distance, 4, w, h)
      triple(speed, max_distance, 8, w, h)
    }
    else if (ship.laser_type === `quad`) {
      quad(4, 100, w, h)
    }
    else if (ship.laser_type === `big`) {
      let speed = 4
      let max_distance = 100

      lasers.push(new App.Laser(
        `big`,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation,
        x_1,
        y_1,
        ww,
        hh,
      ))
    }
    else if (ship.laser_type === `ripple`) {
      let speed = 4
      let max_distance = 100

      let laser = new App.Laser(
        `ripple`,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation,
        x_2,
        y_2,
        ww,
        hh,
      )

      lasers.push(laser)

      laser = new App.Laser(
        `ripple_2`,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation,
        x_3,
        y_3,
        ww,
        hh,
      )

      lasers.push(laser)
    }
    else if (ship.laser_type === `bomb`) {
      let speed = 3
      let max_distance = 100

      let laser = new App.Laser(
        `bomb`,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation,
        x_1,
        y_1,
        ww,
        hh,
      )

      lasers.push(laser)
    }
    else if (ship.laser_type === `mirror`) {
      let speed = 4
      let max_distance = 100
      let type = `mirror`

      let laser = new App.Laser(
        type,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation,
        x_1,
        y_1,
        ww,
        hh,
      )

      lasers.push(laser)

      laser = new App.Laser(
        type,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation + 180,
        x_1,
        y_1,
        ww,
        hh,
      )

      lasers.push(laser)
    }

    App.send_lasers(ship, lasers)
  }

  App.fire_laser_charge = (ship) => {
    ship.laser_charge = 0
    ship.laser_charge_blocked = true

    if (!ship.visible || ship.in_safe_zone || ship.boost) {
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
    let w = App.vars.charge_width
    let h = App.vars.charge_height
    let speed = 4
    let max_distance = 100

    lasers.push(new App.Laser(
      `charge`,
      source,
      ship,
      speed,
      max_distance,
      ship.rotation,
      ship.x,
      ship.y,
      w,
      h,
    ))

    App.send_lasers(ship, lasers)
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
      let exclude = []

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
    if ((laser.hits === 0) && [`bomb`].includes(laser.type)) {
      App.reflect_laser(ship, laser, 2)
    }
    else {
      let can_reflect = (ship.boost > 0) && (App.random_int(1, 2) === 2)

      if (can_reflect) {
        App.reflect_laser(ship, laser)
      }
      else {
        App.ship_hit(ship, laser)

        io.sockets.emit(`update`, {
          type: `laser_hit`,
          ship_hit: ship.to_obj(),
          laser: laser.to_obj(),
        })
      }
    }

    if (ship !== laser.ship) {
      laser.hits += 1
    }
  }
}