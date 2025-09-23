const BASE_HEALTH = 100
const MIN_MAX_HEALTH = 100
const CRASH_DAMAGE = 20
const INVUL_TIME = 5 * 1000
const SLOWDOWN = 0.6
const SLOW_TIME = 5 * 1000
const CONFUSE_TIME = 5 * 1000
const BIG_TIME = 12 * 1000
const BOOST_DELAY = 1000 / 2
const BOOM_DELAY = 1000 / 2
const BOOST_INC = 0.7
const BOOSTER_DEC = 7
const BOOSTER_INC = 5
const BOOM_INC = 0.5
const BOOM_ATTACK = 200
const MAX_MAX_HEALTH = 200
const HEALTH_UPGRADE_STEP = 10
const MAX_MAX_SPEED = 1.8
const SPEED_UPGRADE_STEP = 0.1
const RESPAWN_TIME = 5 * 1000
const BOOST_LOCK_TIME = 5 * 1000
const BURNING_TIME = 1 * 1000
const BURN_LOCK = 200
const MINE_DELAY = 2 * 1000
const BURN_AVOID_CHANCE = 80
const SPEED_STEP = 0.05
const SPEED_STEP_REDUCE = 0.038
const DO_CORRECTIONS = true
const CORRECTION_LOCK = 500
const LERP_FACTOR = 0.2
const COORD_SYNC_THRESHOLD = 100
const ROTATION_SYNC_THRESHOLD = 45

if ((typeof module !== `undefined`) && module.exports) {
  module.exports = (io, App) => {
    ship_funcs(App, io)
  }
}
else {
  ship_funcs(App)
}

function ship_funcs (App, io) {
  App.ships = []

  App.Ship = class extends App.Thing {
    static id = 1

    constructor(username, model_mode, proxy = true) {
      super()
      let coords = App.get_random_coords()
      let now = Date.now()

      this.id = App.Ship.id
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
      this.laser_picker_date = 0
      this.burning = false
      this.burning_date = 0
      this.last_burn_date = 0
      this.about_to_explode = false
      this.last_crash = 0
      this.last_correction = 0

      this.coords(coords)
      this.calc_velocities()
      this.update_box()
      this.get_speed_level()
      this.set_model_mode(model_mode)
      this.update_model()

      App.Ship.id += 1

      if (proxy) {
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

      return this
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

    accel() {
      if (this.up_arrow) {
        if (this.blading()) {
          return true
        }

        this.increase_speed()
      }
      else {
        if (this.blading()) {
          return true
        }

        this.decrease_speed()
      }

      return false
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

      if (App.is_client) {
        App.on_bounce({
          ship: this.to_obj(),
        })
      }
    }

    update_size() {
      this.image.scaleX = this.width / this.image.getBounds().width
      this.image.scaleY = this.height / this.image.getBounds().height
      this.label.y = this.height / 2 + 5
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

    burn(laser) {
      if (laser.ship === this) {
        return
      }

      if (this.boost) {
        let n = App.random_int(1, 100)

        if (n <= BURN_AVOID_CHANCE) {
          return
        }
      }

      this.burning = true
      this.burner = laser
      this.burning_date = Date.now()

      if (App.is_client) {
        App.ship_burning({
          ship: this.to_obj(),
        })
      }
    }

    get_socket() {
      return App.get_socket_by_username(this.username)
    }

    check_burning() {
      if (this.burning) {
        if ((Date.now() - this.burning_date) >= BURNING_TIME) {
          this.burning = false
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

    shielded() {
      return (this.laser_type === `blade`) && this.has_lasers()
    }

    has_lasers() {
      return App.lasers.some(laser => laser.ship === this)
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
      this.shift_press = false
    }

    check_boost_lock() {
      if (this.boost_locked) {
        if ((Date.now() - this.boost_lock_date) >= BOOST_LOCK_TIME) {
          this.boost_locked = false
        }
      }
    }

    upgrade(include_laser = true) {
      if (this.invisible) {
        return
      }

      let nums = []

      if (include_laser && !this.skull) {
        nums.push(1)
      }

      if (this.max_health < MAX_MAX_HEALTH) {
        nums.push(2)
      }

      if (this.max_speed < MAX_MAX_SPEED) {
        nums.push(3)
      }

      if (nums.length === 0) {
        return false
      }

      let num = nums.sort(function(){return 0.5 - Math.random()})[0]

      if (num === 1) {
        this.change_laser_type()
      }
      else if (num === 2) {
        this.increase_max_health()
      }
      else if (num === 3) {
        this.increase_max_speed()
      }
      else {
        return false
      }

      return true
    }

    pick_laser() {
      this.laser_picker_date = Date.now()
      let socket = this.get_socket()

      if (socket) {
        App.emit(socket, `update`, {
          type: `pick_laser`,
        })
      }
    }

    change_laser_type(announce = true, type = ``) {
      if (!type) {
        let keys = Object.keys(App.Laser.types)
        let exclude = [0, 1, 2]

        if (this.laser_type) {
          exclude.push(keys.indexOf(this.laser_type))
        }

        let index = App.random_number({
          min: 0,
          max: App.Laser.num_types() - 1,
          exclude,
        })

        type = keys[index]
      }

      let og_type = this.laser_type
      this.laser_type = type
      announce = announce && (type !== og_type)
      this.on_upgrade(`laser`, announce)
    }

    on_upgrade(what, announce = true) {
      this.upgrades += 1
      let socket = this.get_socket()

      if (socket && announce) {
        App.emit(socket, `update`, {
          type: `upgrade`,
          ship: this.to_obj(),
          what,
        })
      }
    }

    increase_max_health() {
      if (this.max_health >= MAX_MAX_HEALTH) {
        return
      }

      this.max_health += HEALTH_UPGRADE_STEP
      this.on_upgrade(`health`)
    }

    increase_max_speed() {
      if (this.max_speed >= MAX_MAX_SPEED) {
        return
      }

      this.max_speed += SPEED_UPGRADE_STEP
      this.get_speed_level()
      this.on_upgrade(`speed`)
    }

    on_left_arrow() {
      if (this.blading()) {
        return
      }

      if (this.confused) {
        this.turn_right()
      }
      else {
        this.turn_left()
      }
    }

    on_right_arrow() {
      if (this.blading()) {
        return
      }

      if (this.confused) {
        this.turn_left()
      }
      else {
        this.turn_right()
      }
    }

    turn_left() {
      if (this.speed) {
        this.rotation -= App.vars.rotation_step_moving
      }
      else {
        this.rotation -= App.vars.rotation_step
      }

      this.calc_velocities()
    }

    turn_right() {
      if (this.speed) {
        this.rotation += App.vars.rotation_step_moving
      }
      else {
        this.rotation += App.vars.rotation_step
      }

      this.calc_velocities()
    }

    blading() {
      return this.blade_controls_locked
    }

    cancel_blade() {
      if (!this.blading()) {
        return
      }

      // Remove all blade lasers for this ship
      for (let laser of App.lasers) {
        if (laser.type === `blade`) {
          laser.remove()
        }
      }

      // Restore original rotation if it was set
      this.rotation = this.blade_origin_rot || this.rotation

      // Clear all blade state
      this.blade_until = 0
      this.blade_last = 0
      this.blade_rot_spin = 0
      this.blade_origin_x = 0
      this.blade_origin_y = 0
      this.blade_origin_rot = 0
      this.blade_end_x = 0
      this.blade_end_y = 0
      this.blade_leap = 0
      this.blade_ease_ms = 0

      // Unlock controls and restore speed
      if (this.blade_controls_locked) {
        this.blade_controls_locked = false

        if (typeof this.blade_prev_speed === `number`) {
          this.speed = this.blade_prev_speed
        }

        this.blade_prev_speed = null
        this.calc_velocities()
      }
    }

    update_image() {
      if (this.container) {
        let now = Date.now()
        let ox = this.container.x
        let oy = this.container.y

        if (DO_CORRECTIONS) {
          // --- Handle Position ---
          if (this.server_x !== undefined) {
            let diff_x = this.server_x - this.x
            let diff_y = this.server_y - this.y
            let correctable = ((now - this.last_correction) >= CORRECTION_LOCK) &&
            ((now - this.last_crash) >= CORRECTION_LOCK)

            // If the difference is huge (a warp/teleport), snap instantly.
            if (correctable && (Math.abs(diff_x) > COORD_SYNC_THRESHOLD) || (Math.abs(diff_y) > COORD_SYNC_THRESHOLD)) {
              this.x = this.server_x
              this.y = this.server_y
              this.last_correction = now
            }
            else {
              // Otherwise, smoothly interpolate for minor corrections.
              this.x += diff_x * LERP_FACTOR
              this.y += diff_y * LERP_FACTOR
            }
          }

          // --- Handle Rotation ---
          if (this.server_rotation !== undefined) {
            let diff = this.server_rotation - this.rotation

            // Calculate the shortest path
            if (diff > 180) {
              diff -= 360
            }
            else {
              if (diff < -180) {
                diff += 360
              }
            }

            // If the angular difference is huge, snap instantly.
            if (Math.abs(diff) > ROTATION_SYNC_THRESHOLD) {
              this.rotation = this.server_rotation
            }
            else {
              // Otherwise, smoothly interpolate.
              this.rotation += diff * LERP_FACTOR
            }
          }
        }

        this.container.x = this.x
        this.container.y = this.y
        this.image.rotation = this.rotation
        let movement = (this.container.x !== ox) || (this.container.y !== oy)

        if (movement && App.my_thing(this)) {
          App.update_camera()
        }
      }
    }

    do_move() {
      let now = Date.now()
      this.check_burning()

      if (this.burning) {
        if ((now - this.last_burn_date) >= BURN_LOCK) {
          this.last_burn_date = now
          this.health -= this.burner.damage

          if (this.health <= 0) {
            App.destroyed(this, this.burner.ship, `laser`)
            return true
          }
        }
      }

      let warp = App.at_warp(this)

      if (warp) {
        if (this.blading()) {
          this.cancel_blade()
        }

        if (App.warp(this, warp)) {
          return
        }

        if (warp.deadly) {
          App.destroyed(this, warp.destroyer, `warp`)
        }
        else {
          this.bounce(warp)
        }

        return
      }

      this.check_freeze()
      this.check_confuse()
      this.check_big()

      let outside = !this.in_safe_zone

      if (outside) {
        let crash = App.check_ship_collision(this)

        if (crash) {
          let n = App.random_int(1, 5)

          if (n === 1) {
            App.ship_crash(this, crash)
            this.bounce(crash)
            return
          }
          else if (n === 3) {
            this.bounce(crash)
            return
          }
        }
      }

      // Use the instance's current velocity directly
      this.move([this.vx, this.vy])
      this.update_image()

      let mh = App.vars.bg_height
      let mw = App.vars.bg_width

      if (this.x <= 0) {
        this.x = mw
      }
      else if (this.x >= mw) {
        this.x = 0
      }
      else if (this.y <= 0) {
        this.y = mh
      }
      else if (this.y >= mh) {
        this.y = 0
      }

      // The problematic lines have been removed
      this.update_box()
      this.check_safe_zone()

      if (this.in_safe_zone && outside) {
        if (App.safe_zone.locked || (this.kills >= App.vars.skull_kills)) {
          this.bounce(App.safe_zone)
        }
        else {
          this.change_laser_type(true, `single`)
        }
      }
    }

    on_hit(laser) {
      if (this.visible) {
        this.health -= laser.get_dmg()
        this.damage_date = Date.now()

        if (this.health < 0) {
          this.health = 0
        }

        if (this.health <= 0) {
          App.destroyed(this, laser.ship, `laser`)
        }

        laser.ship.lasers_hit += 1
        laser.ship.lasers_hit_total += 1
      }
    }

    reset() {
      this.lasers_fired = 0
      this.lasers_hit = 0
      this.crashes = 0
      this.upgrades = 0
      this.max_health = MIN_MAX_HEALTH
      this.max_speed = App.vars.min_max_speed
      this.speed = 0
      this.booster = App.vars.max_booster
      this.kills = 0
      this.killed_time = Date.now()
      this.boom_charging = false
      this.skull = false
      this.confused = false
      this.about_to_explode = false
      this.stop_freeze()
      this.stop_big()
      this.reset_arrows(true)
      this.get_speed_level()
      this.update_box()
      this.change_laser_type(false, `single`)
    }

    respawn() {
      setTimeout(() => {
        if (!App.ships.includes(this)) {
          return
        }

        this.reset_arrows(true)
        this.health = this.max_health

        for (let n = 1; n <= 1000; n++) {
          this.coords(App.get_random_coords())
          this.check_safe_zone()
          let warp = App.at_warp(this)

          if (!this.in_safe_zone && !warp) {
            break
          }
        }

        this.update_box()
        this.update_model()
        this.visible = true
        this.spawn_time = Date.now()
      }, RESPAWN_TIME)
    }

    start_self_destruct() {
      if (this.health <= App.vars.low_health) {
        this.about_to_explode = true
      }
    }

    self_destruct() {
      if (!this.visible || !this.about_to_explode) {
        return
      }

      this.health = 0
      this.visible = false
      this.deaths += 1
      this.self_destructs += 1
      this.boom_charge = 0

      if (App.is_client) {
        App.on_self_destroy({
          date: Date.now(),
          ship: this.to_obj(),
        })
      }

      let ships = this.get_nearby_ships(App.vars.boom_distance)

      for (let p of ships) {
        if (p.in_safe_zone) {
          continue
        }

        p.health -= BOOM_ATTACK

        if (p.health <= 0) {
          App.destroyed(p, this, `explosion`)
        }
      }

      let warps = App.get_nearby_warps(App.vars.boom_distance)

      for (let w of warps) {
        w.health -= BOOM_ATTACK

        if (w.health <= 0) {
          App.warp_destroyed(w, this)
        }
      }

      this.reset()
    }

    reflect_laser(laser, amount = 1) {
      if (laser.y < this.y) {
        if (laser.x < this.x) {
          laser.rotation = App.random_int(180, 270)
        }
        else {
          laser.rotation = App.random_int(90, 180)
        }
      }
      else if (laser.x < this.x) {
        laser.rotation = App.random_int(270, 360)
      }
      else {
        laser.rotation = App.random_int(0, 90)
      }

      let velocities = laser.get_vector_velocities()
      laser.vx = velocities[0]
      laser.vy = velocities[1]

      laser.movetimes(amount)
    }

    create_container() {
      this.container = new createjs.Container()

      this.image = new createjs.Sprite(App.ship_sheet)
      this.image.gotoAndStop(this.model - 1)
      this.container.addChild(this.image)

      this.label = App.create_label(this.username)
      this.container.addChild(this.label)

      this.width = App.vars.ship_width
      this.height = App.vars.ship_height

      this.label.x = 0
      this.label.y = this.height / 2 + 5

      this.container.x = this.x
      this.container.y = this.y

      this.update_size()
      App.add_to_stage(this.container, `ship`)
    }
  }

  App.move_ships = () => {
    for (let ship of App.ships) {
      if (!ship.visible) {
        continue
      }

      // 1. First, update velocity from acceleration and turning
      ship.accel()

      if (ship.left_arrow && ship.right_arrow) {
        // Rest
      }
      else if (ship.left_arrow) {
        ship.on_left_arrow()
      }
      else if (ship.right_arrow) {
        ship.on_right_arrow()
      }

      // 2. Then, run the movement and collision tick
      if (ship.do_move()) {
        continue
      }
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

      if (App.is_client) {
        App.on_crash({
          attacker: attacker.to_obj(),
          target: target.to_obj(),
        })
      }
    }
  }

  App.check_ship_collision = (thing) => {
    let now = Date.now()

    for (let ship of App.ships) {
      if (thing.ship && (thing.ship === ship)) {
        if (thing.source !== `zone`) {
          if ([`mines`].includes(thing.type)) {
            if ((now - thing.date) < MINE_DELAY) {
              continue
            }
          }
          else if ([`flame`, `blade`].includes(thing.type)) {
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

      if (thing.ship) {
      }

      let collision = (thing.box.x1 < ship.box.x2) &&
      (thing.box.x2 > ship.box.x1) &&
      (thing.box.y1 < ship.box.y2) &&
      (thing.box.y2 > ship.box.y1)

      if (collision) {
        return ship
      }
    }

    return null
  }

  App.create_ship = (socket, data) => {
    socket.ak_ship = new App.Ship(data.username, data.model)
    App.ships.push(socket.ak_ship)
  }

  App.remove_ship = (uname) => {
    App.ships = App.ships.filter(ship => ship.username !== uname)
  }

  App.destroyed = (destroyed_ship, destroyer, mode) => {
    if (!destroyed_ship.visible) {
      return
    }

    let sudoku = destroyer === destroyed_ship

    destroyed_ship.visible = false
    destroyed_ship.deaths += 1
    destroyed_ship.health = 0
    destroyer.kills += 1

    if (destroyer.kills >= App.vars.skull_kills) {
      destroyer.skull = true
    }

    if (App.is_client) {
      App.on_destroyed({
        date: Date.now(),
        destroyer_ship: destroyer.to_obj(),
        destroyed_ship: destroyed_ship.to_obj(),
        warp: {},
        mode,
      })
    }

    if (!sudoku) {
      let num

      if (destroyed_ship.skull) {
        num = 3
      }
      else {
        num = 1
      }

      for (let n = 1; n <= num; n++) {
        destroyer.upgrade(num === 1)
      }
    }

    destroyed_ship.reset()
    destroyed_ship.respawn()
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

            if (App.is_client) {
              App.toggle_blur(ship, true)
            }
          }

          ship.booster = booster
        }
        else {
          if (ship.boost) {
            ship.lock_boost()
          }

          ship.boost = 0

          if (App.is_client) {
            App.toggle_blur(ship, false)
          }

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

        if (ship.about_to_explode) {
          ship.boom_charge += BOOM_INC

          if (ship.boom_charge >= App.vars.boom_charge) {
            ship.self_destruct()
          }
          else if (ship.boom_charge >= App.vars.boom_charging) {
            ship.boom_charging = true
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

  App.ship_update = (socket, data) => {
    let ship = socket.ak_ship

    if (!ship) {
      return
    }

    ship.up_arrow = data.up_arrow
    ship.down_arrow = data.down_arrow
    ship.left_arrow = data.left_arrow
    ship.right_arrow = data.right_arrow
    ship.charge_press = data.charge_press
    ship.shift_press = data.shift_press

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

  App.get_ship_by_username = (uname) => {
    for (let ship of App.ships) {
      if (ship.username === uname) {
        return ship
      }
    }
  }

  App.get_ship_by_id = (id) => {
    for (let ship of App.ships) {
      if (ship.id === id) {
        return ship
      }
    }
  }
}