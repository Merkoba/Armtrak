const tps = (t) => 1000 / t
const SECOND = 1000
const BASE_HEALTH = 100
const MIN_MAX_HEALTH = 100
const CRASH_DAMAGE = 25
const INVUL_TIME = 5 * SECOND
const SPEED_STEP = 0.05
const SPEED_STEP_REDUCE = 0.038
const SLOWDOWN = 0.6
const SLOW_TIME = 5 * SECOND
const CONFUSE_TIME = 5 * SECOND
const BIG_TIME = 5 * SECOND
const BOOST_DELAY = tps(2)
const BOOM_DELAY = tps(2)
const BOOST_INC = 0.7
const BOOSTER_DEC = 7
const BOOSTER_INC = 5
const BOOM_INC = 0.5
const BOOM_ATTACK = 100
const ROTATION_STEP = 2.8
const ROTATION_STEP_MOVING = 3.3
const MAX_MAX_HEALTH = 200
const HEALTH_UPGRADE_STEP = 10
const MAX_MAX_SPEED = 1.8
const SPEED_UPGRADE_STEP = 0.1
const RESPAWN_TIME = 5 * SECOND
const BOOST_LOCK_TIME = 5 * SECOND

module.exports = (io, App) => {
  class Ship extends App.Thing {
    static id = 1

    constructor(username, model_mode) {
      super()
      let coords = App.get_random_coords()
      let now = Date.now()

      this.id = Ship.id
      this.username = username
      this.speed = 0
      this.boost = 0
      this.booster = App.vars.max_booster,
      this.rotation = 0
      this.model_mode = 1
      this.model = 1
      this.visible = true
      this.up_arrow = false
      this.down_arrow = false
      this.left_arrow = false
      this.right_arrow = false
      this.charge_press = false
      this.shift_press = false
      this.boost_locked = false
      this.boost_lock_date = 0
      this.boom_press = false
      this.health = BASE_HEALTH
      this.max_health = BASE_HEALTH
      this.max_speed = App.vars.min_max_speed
      this.in_safe_zone = false
      this.last_fired = now
      this.charge_blocked = false
      this.laser_charge = 0
      this.kills = 0
      this.deaths = 0
      this.vx = 0
      this.vy = 0
      this.width = App.vars.ship_width
      this.height = App.vars.ship_height
      this.upgrades = 0
      this.spawn_time = now
      this.laser_lock = 0
      this.lasers_fired = 0
      this.lasers_hit = 0
      this.lasers_fired_total = 0
      this.lasers_hit_total = 0
      this.damage_date = now
      this.self_destructs = 0
      this.crashes = 0
      this.crashes_total = 0
      this.boom_charge = 0
      this.speed_level = 0
      this.changed = true
      this.laser_type = `single`
      this.confusion_date = 0
      this.slowdown = 0
      this.slowdown_date = 0
      this.skull = false
      this.confused = false
      this.confused_date = 0
      this.charge_unloaded = true
      this.big_date = 0
      this.big = false
      this.afk = false

      this.coords(coords)
      this.calc_velocities()
      this.update_box()
      this.get_speed_level()
      this.set_model_mode(model_mode)
      this.update_model()

      Ship.id += 1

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

    update_model() {
      let mode = this.model_mode
      let model

      if (mode === `random`) {
        model = App.get_random_model(this.model)
      }
      else {
        model = mode
      }

      this.model = model
    }

    set_model_mode(model_mode) {
      if (!model_mode) {
        this.model_mode = `random`
      }
      else if (model_mode === `random`) {
        this.model_mode = model_mode
      }
      else {
        this.model_mode = model_mode

        if (isNaN(model_mode)) {
          this.model_mode = `random`
        }
      }
    }

    bounce(thing) {
      if (thing === App.safe_zone) {
        App.safe_zone_bounce(this)
        // It's good practice to ensure speed is positive after any bounce
        if (this.speed < 0) {
          this.speed = Math.abs(this.speed)
        }
      }
      else {
        // Determine the actual direction of movement, not just the orientation
        let direction_of_travel = this.rotation

        if (this.speed < 0) {
          direction_of_travel = (this.rotation + 180) % 360
        }

        let new_rotation

        let delta_x = this.x - thing.x
        let delta_y = this.y - thing.y

        let half_width = thing.width / 2
        let overlap_x = half_width - Math.abs(delta_x)
        let overlap_y = half_width - Math.abs(delta_y)

        let corner_threshold = 5

        // Use the actual direction_of_travel for all reflection calculations
        if (((overlap_x > 0) && (overlap_y > 0)) && ((overlap_x < corner_threshold) && (overlap_y < corner_threshold))) {
          // CORNER HIT: Reverse the actual direction of travel
          new_rotation = (direction_of_travel + 180) % 360
        }
        else if (overlap_x >= overlap_y) {
          // SIDE HIT (TOP/BOTTOM): Reflect based on travel direction
          new_rotation = App.reflect_angle_horizontal(direction_of_travel)
        }
        else {
          // SIDE HIT (LEFT/RIGHT): Reflect based on travel direction
          new_rotation = App.reflect_angle_vertical(direction_of_travel)
        }

        this.rotation = new_rotation

        // After any bounce, the object should move forward naturally
        // Math.abs() is cleaner for converting negative speed to positive
        this.speed = Math.abs(this.speed)

        // You can still ensure a minimum bounce speed
        this.speed = Math.max(this.speed, App.vars.min_max_speed / 2)

        this.calc_velocities()
        let vx = this.vx * App.vars.bounce_push
        let vy = this.vy * App.vars.bounce_push
        this.move([vx, vy])
        this.check_safe_zone()
      }
    }

    get_speed_level() {
      this.speed_level = this.max_speed / App.vars.min_max_speed
    }

    increase_speed() {
      if (this.speed < this.max_speed) {
        this.speed += this.max_speed * SPEED_STEP
        this.calc_velocities()
      }
    }

    decrease_speed() {
      let reverse = this.down_arrow
      let og_speed = this.speed
      let speed = og_speed

      if (reverse) {
        speed -= this.max_speed * SPEED_STEP_REDUCE

        if (speed < -this.max_speed) {
          speed = -this.max_speed
        }
      }
      else if (speed < 0) {
        speed += SPEED_STEP_REDUCE

        if (speed > 0) {
          speed = 0
        }
      }
      else {
        speed -= SPEED_STEP_REDUCE

        if (speed < 0) {
          speed = 0
        }
      }

      if (speed !== og_speed) {
        this.speed = speed
        this.calc_velocities()
      }
    }

    reset_arrows(full = false) {
      this.up_arrow = false
      this.down_arrow = false
      this.left_arrow = false
      this.right_arrow = false

      if (full) {
        this.charge_press = false
        this.shift_press = false
        this.boom_press = false
      }
    }

    freeze() {
      this.slowdown = SLOWDOWN
      this.slowdown_date = Date.now()
      this.calc_velocities()
    }

    check_freeze() {
      if (this.slowdown) {
        if ((Date.now() - this.slowdown_date) >= SLOW_TIME) {
          this.stop_freeze()
        }
      }
    }

    stop_freeze() {
      this.slowdown = 0
      this.calc_velocities()
    }

    confuse() {
      this.confused = true
      this.confuse_date = Date.now()
    }

    check_confuse() {
      if (this.confused) {
        if ((Date.now() - this.confuse_date) >= CONFUSE_TIME) {
          this.confused = false
        }
      }
    }

    grow() {
      this.big = true
      this.width = App.vars.ship_width * 2
      this.height = App.vars.ship_height * 2
      this.big_date = Date.now()
      this.update_box()
    }

    check_big() {
      if (this.big) {
        if ((Date.now() - this.big_date) >= BIG_TIME) {
          this.stop_big()
        }
      }
    }

    stop_big() {
      this.big = false
      this.width = App.vars.ship_width
      this.height = App.vars.ship_height
      this.update_box()
    }

    go_afk() {
      this.afk = true
      this.visible = false
    }

    come_back() {
      this.afk = false
      this.visible = true
    }

    lock_boost() {
      this.boost = 0
      this.boost_locked = true
      this.boost_lock_date = Date.now()
    }

    check_boost_lock() {
      if (this.boost_locked) {
        if ((Date.now() - this.boost_lock_date) >= BOOST_LOCK_TIME) {
          this.boost_locked = false
        }
      }
    }
  }

  App.Ship = Ship

  App.move_ships = () => {
    for (let ship of App.ships) {
      if (!ship.visible) {
        continue
      }

      App.move_ship(ship)

      if (ship.up_arrow) {
        ship.increase_speed()
      }
      else {
        ship.decrease_speed()
      }

      if (ship.left_arrow && ship.right_arrow) {
        // Rest in this line of code
      }
      else if (ship.left_arrow) {
        if (ship.confused) {
          App.turn_right(ship)
        }
        else {
          App.turn_left(ship)
        }
      }
      else if (ship.right_arrow) {
        if (ship.confused) {
          App.turn_left(ship)
        }
        else {
          App.turn_right(ship)
        }
      }
    }
  }

  App.move_ship = (ship) => {
    let warp = App.at_warp(ship)

    if (warp) {
      if (App.warp(ship, warp)) {
        return
      }

      App.bounce_ship(ship, warp)
      return
    }

    ship.check_freeze()
    ship.check_confuse()
    ship.check_big()

    if (!ship.moving()) {
      return
    }

    let vx = ship.vx
    let vy = ship.vy

    let outside = !ship.in_safe_zone

    if (outside) {
      let crash = App.check_ship_collision(ship)

      if (crash) {
        let n = App.random_int(1, 5)

        if (n === 1) {
          App.ship_crash(ship, crash)
          App.bounce_ship(ship, crash)
          return
        }
        else if (n === 3) {
          App.bounce_ship(ship, crash)
          return
        }
      }
    }

    ship.move([vx, vy])

    let mh = App.vars.bg_height
    let mw = App.vars.bg_width

    if (ship.x <= 0) {
      ship.x = mw
    }
    else if (ship.x >= mw) {
      ship.x = 0
    }
    else if (ship.y <= 0) {
      ship.y = mh
    }
    else if (ship.y >= mh) {
      ship.y = 0
    }

    ship.vx = vx
    ship.vy = vy
    ship.update_box()
    ship.check_safe_zone()

    if (ship.in_safe_zone && outside) {
      if (App.safe_zone.locked || (ship.kills >= App.vars.skull_kills)) {
        App.bounce_ship(ship, App.safe_zone)
      }
      else {
        App.change_laser_type(ship, true, `single`)
      }
    }
  }

  App.ship_hit = (ship, laser) => {
    if (ship.visible) {
      ship.health -= laser.get_dmg()
      ship.damage_date = Date.now()

      if (ship.health < 0) {
        ship.health = 0
      }

      if (ship.health <= 0) {
        App.destroyed(ship, laser.ship, `laser`)
      }

      laser.ship.lasers_hit += 1
      laser.ship.lasers_hit_total += 1
    }
  }

  App.ship_crash = (attacker, target) => {
    if (target.visible) {
      let dmg = CRASH_DAMAGE + attacker.full_speed()

      if (attacker.big) {
        dmg *= 2
      }

      target.health -= dmg
      target.damage_date = Date.now()

      if (target.health < 0) {
        target.health = 0
      }

      if (target.health <= 0) {
        App.destroyed(target, attacker, `crash`)
      }

      attacker.crashes += 1
      attacker.crashes_total += 1
      target.crashes += 1
      target.crashes_total += 1

      io.sockets.emit(`update`, {
        type: `crash`,
        attacker: attacker.to_obj(),
        target: target.to_obj(),
      })
    }
  }

  App.check_ship_collision = (thing) => {
    let now = Date.now()

    for (let ship of App.ships) {
      if (thing.ship && (thing.ship === ship)) {
        if (thing.source !== `zone`) {
          if ([`flame`, `triangle`].includes(thing.type)) {
            continue
          }
          else if (thing.hits <= 0) {
            continue
          }
        }
      }
      else if (thing === ship) {
        continue
      }

      if (!ship.box || !thing.box) {
        continue
      }

      if (!ship.visible) {
        continue
      }

      if ((now - ship.spawn_time) < INVUL_TIME) {
        continue
      }

      if (
        (thing.box.x1 < ship.box.x2) &&
        (thing.box.x2 > ship.box.x1) &&
        (thing.box.y1 < ship.box.y2) &&
        (thing.box.y2 > ship.box.y1)
      ) {
        return ship
      }
    }

    return null
  }

  App.create_ship = (socket, data) => {
    socket.ak_ship = new App.Ship(data.username, data.model)
    App.ships.push(socket.ak_ship)
  }

  App.bounce_ship = (ship, thing) => {
    ship.bounce(thing)
    let socket = App.get_socket_by_username(ship.username)

    if (socket) {
      io.sockets.emit(`update`, {
        type: `bounce`,
        ship: ship.to_obj(),
      })
    }
  }

  App.remove_ship = (uname) => {
    for (let [i, ship] of App.ships.entries()) {
      if (ship.username === uname) {
        App.ships.splice(i, 1)
        return
      }
    }
  }

  App.reset_ship = (ship) => {
    ship.lasers_fired = 0
    ship.lasers_hit = 0
    ship.crashes = 0
    ship.upgrades = 0
    ship.max_health = MIN_MAX_HEALTH
    ship.health = ship.max_health
    ship.max_speed = App.vars.min_max_speed
    ship.speed = 0
    ship.booster = App.vars.max_booster
    ship.kills = 0
    ship.killed_time = Date.now()
    ship.boom_charging = false
    ship.skull = false
    ship.confused = false
    ship.stop_freeze()
    ship.stop_big()
    ship.reset_arrows(true)
    ship.get_speed_level()
    App.change_laser_type(ship, false, `single`)
  }

  App.get_nearby_ships = (target_ship, threshold) => {
    let target = {
      x: target_ship.x,
      y: target_ship.y,
      size: target_ship.width,
    }

    return App.ships.filter(ship => {
      if (!ship.visible || (ship.id === target_ship.id)) {
        return false
      }

      let other = {
        x: ship.x,
        y: ship.y,
        size: ship.width,
      }

      let distance = App.calc_edge_distance(target, other)
      return distance <= threshold
    })
  }

  App.destroyed = (destroyed_ship, destroyer_ship, mode) => {
    if (!destroyed_ship.visible) {
      return
    }

    let sudoku = destroyer_ship === destroyed_ship

    destroyed_ship.visible = false
    destroyed_ship.deaths += 1
    destroyed_ship.health = 0
    destroyer_ship.kills += 1

    if (destroyer_ship.kills >= App.vars.skull_kills) {
      destroyer_ship.skull = true
    }

    io.sockets.emit(`update`, {
      type: `destroyed`,
      date: Date.now(),
      destroyer_ship: destroyer_ship.to_obj(),
      destroyed_ship: destroyed_ship.to_obj(),
      mode,
    })

    if (!sudoku) {
      let num

      if (destroyed_ship.skull) {
        num = 3
      }
      else {
        num = 1
      }

      for (let n = 1; n <= num; n++) {
        App.upgrade(destroyer_ship, num === 1)
      }
    }

    App.reset_ship(destroyed_ship)
    App.respawn(destroyed_ship)
  }

  App.start_boost_loop = () => {
    function boost() {
      for (let ship of App.ships) {
        if (!ship.visible) {
          continue
        }

        ship.check_boost_lock()

        let og_boost = ship.boost

        if (ship.shift_press) {
          if (ship.boost_locked) {
            continue
          }

          let booster = ship.booster - BOOSTER_DEC

          if (booster <= 0) {
            ship.lock_boost()
            booster = 0
          }
          else {
            ship.boost = BOOST_INC
          }

          ship.booster = booster
        }
        else {
          if (ship.boost) {
            ship.lock_boost()
          }

          ship.boost = 0

          if (ship.booster < App.vars.max_booster) {
            ship.booster += BOOSTER_INC

            if (ship.booster > App.vars.max_booster) {
              ship.booster = App.vars.max_booster
            }
          }
        }

        if (ship.boost !== og_boost) {
          ship.calc_velocities()
        }
      }

      setTimeout(() => {
        boost()
      }, BOOST_DELAY)
    }

    boost()
  }

  App.start_boom_loop = () => {
    function charge() {
      for (let ship of App.ships) {
        if (!ship.visible) {
          continue
        }

        if (ship.boom_press) {
          if (ship.health <= App.vars.low_health) {
            ship.boom_charge += BOOM_INC

            if (ship.boom_charge >= App.vars.boom_charge) {
              App.self_destruct(ship)
            }
            else if (ship.boom_charge >= App.vars.boom_charging) {
              ship.boom_charging = true
            }
          }
        }
        else if (ship.boom_charge > 0) {
          ship.boom_charge -= 1
        }
        else {
          ship.boom_charging = false
        }
      }

      setTimeout(() => {
        charge()
      }, BOOM_DELAY)
    }

    charge()
  }

  App.self_destruct = (ship) => {
    if (!ship.visible) {
      return
    }

    ship.health = 0
    ship.visible = false
    ship.deaths += 1
    ship.self_destructs += 1
    ship.boom_charge = 0

    io.sockets.emit(`update`, {
      type: `self_destroy`,
      date: Date.now(),
      ship: ship.to_obj(),
    })

    let ships = App.get_nearby_ships(ship, App.vars.boom_distance)

    for (let p of ships) {
      if (p.in_safe_zone) {
        continue
      }

      p.health -= BOOM_ATTACK

      if (p.health <= 0) {
        App.destroyed(p, ship, `explosion`)
      }
    }

    let warps = App.get_nearby_warps(ship, App.vars.boom_distance)

    for (let w of warps) {
      w.health -= BOOM_ATTACK

      if (w.health <= 0) {
        App.warp_destroyed(w, ship)
      }
    }

    App.reset_ship(ship)
  }

  App.turn_left = (ship) => {
    if (ship.speed) {
      ship.rotation -= ROTATION_STEP_MOVING
    }
    else {
      ship.rotation -= ROTATION_STEP
    }

    ship.calc_velocities()
  }

  App.turn_right = (ship) => {
    if (ship.speed) {
      ship.rotation += ROTATION_STEP_MOVING
    }
    else {
      ship.rotation += ROTATION_STEP
    }

    ship.calc_velocities()
  }

  App.respawn = (ship) => {
    setTimeout(function() {
      ship.reset_arrows(true)
      ship.coords(App.get_random_coords())
      ship.update_box()
      ship.update_model()
      ship.visible = true
      ship.spawn_time = Date.now()
    }, RESPAWN_TIME)
  }

  App.ship_update = (socket, data) => {
    let ship = socket.ak_ship

    ship.up_arrow = data.up_arrow
    ship.down_arrow = data.down_arrow
    ship.left_arrow = data.left_arrow
    ship.right_arrow = data.right_arrow
    ship.charge_press = data.charge_press
    ship.shift_press = data.shift_press
    ship.boom_press = data.boom_press

    if (ship.charge_blocked) {
      if (!ship.charge_press) {
        ship.charge_blocked = false
      }
    }

    if (ship.charge_unloaded) {
      if (!ship.charge_press) {
        ship.charge_unloaded = false
      }
    }
  }

  App.upgrade = (ship, include_laser = true) => {
    let nums = []

    if (include_laser && !ship.skull) {
      nums.push(1)
    }

    if (ship.max_health < MAX_MAX_HEALTH) {
      nums.push(2)
    }

    if (ship.max_speed < MAX_MAX_SPEED) {
      nums.push(3)
    }

    if (nums.length === 0) {
      return false
    }

    let num = nums.sort(function(){return 0.5 - Math.random()})[0]

    if (num === 1) {
      App.change_laser_type(ship)
    }
    else if (num === 2) {
      App.increase_max_health(ship)
    }
    else if (num === 3) {
      App.increase_max_speed(ship)
    }
    else {
      return false
    }

    return true
  }

  App.on_upgrade = (ship, what, announce = true) => {
    ship.upgrades += 1
    let socket = App.get_socket_by_username(ship.username)

    if (socket && announce) {
      socket.emit(`update`, {
        type: `upgrade`,
        ship: ship.to_obj(),
        what,
      })
    }
  }

  App.increase_max_health = (ship) => {
    if (ship.max_health >= MAX_MAX_HEALTH) {
      return
    }

    ship.max_health += HEALTH_UPGRADE_STEP
    App.on_upgrade(ship, `health`)
  }

  App.increase_max_speed = (ship) => {
    if (ship.max_speed >= MAX_MAX_SPEED) {
      return
    }

    ship.max_speed += SPEED_UPGRADE_STEP
    ship.get_speed_level()
    App.on_upgrade(ship, `speed`)
  }
}