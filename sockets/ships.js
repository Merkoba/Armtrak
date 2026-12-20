const BASE_HEALTH = 100
const MIN_MAX_HEALTH = 100
const CRASH_DAMAGE = 20
const INVUL_TIME = 3 * 1000
const PROTECT_TIME = 1.5 * 1000
const SLOWDOWN = 0.6
const SLOW_TIME = 5 * 1000
const CONFUSE_TIME = 5 * 1000
const BIG_TIME = 12 * 1000
const BOOST_DELAY = 1000 / 4
const BOOM_DELAY = 1000 / 2
const BOOST_INC = 0.7
const BOOSTER_DEC = 5
const BOOSTER_INC = 3
const BOOM_INC = 0.5
const BOOM_ATTACK = 200
const MAX_MAX_HEALTH = 200
const HEALTH_UPGRADE_STEP = 10
const MAX_MAX_SPEED = 2.2
const SPEED_UPGRADE_STEP = 0.14
const RESPAWN_TIME = 5 * 1000
const BOOST_LOCK_TIME = 250
const BURNING_TIME = 1 * 1000
const BURN_LOCK = 200
const MINE_DELAY = 2 * 1000
const BURN_AVOID_CHANCE = 80
const SPEED_STEP = 0.05
const SPEED_STEP_REDUCE = 0.038
const BOUNCE_LOCK = 200
const DEFAULT_LASER = `single`
const FIRST_UPGRADE_LASER = `double`
const EXCLUDED_UPGRADE_LASERS = [`charge`, `skull`, DEFAULT_LASER, FIRST_UPGRADE_LASER]
const UPGRADE_CYCLE = [`health`, `speed`, `laser`]

const SHIP_SYNC_FIELDS = new Set([
  `id`, `username`, `x`, `y`, `vx`, `vy`, `rotation`, `speed`, `speed_level`,
  `boost`, `booster`, `max_speed`, `health`, `max_health`, `width`, `height`,
  `model`, `visible`, `destroyed`, `in_safe_zone`, `laser_type`, `kills`,
  `deaths`, `upgrades`, `lasers_fired`, `lasers_hit`, `self_destructs`,
  `crashes`, `boom_charging`, `about_to_explode`, `slowdown`, `skull`,
  `confused`, `burning`, `afk`, `in_rift`, `laser_fuel`, `fuel_locked`, `laser_charging`,
])

// Laser fuel is synced in steps of this size, so a draining or refilling
// tank doesn't mark the ship as changed on every tick
const FUEL_STEP = 5

function round2(n) {
  return Math.round(n * 100) / 100
}

module.exports = (io, App) => {
  App.Ship = class extends App.Thing {
    static id = 1

    constructor(username, model_mode) {
      super()
      let coords = App.get_random_coords()
      let now = Date.now()
      this.id = App.Ship.id
      this.username = username
      this.speed = 0
      this.boost = 0
      this.booster = App.vars.max_booster
      this.rotation = 0
      this.model_mode = 1
      this.model = 1
      this.visible = true

      // Last bounce time per thing hit, so one ship's bounce never blocks another's
      this.bounce_dates = new WeakMap()

      this.up_arrow = false
      this.down_arrow = false
      this.left_arrow = false
      this.right_arrow = false
      this.charge_press = false
      this.shift_press = false
      this.fire_press = false
      this.boost_locked = false
      this.boost_lock_date = 0
      this.fuel_tank = App.vars.max_laser_fuel
      this.laser_fuel = App.vars.max_laser_fuel
      this.fuel_locked = false
      this.fuel_tick = 0
      this.blade_spin = 0
      this.blade_last = 0
      this.health = BASE_HEALTH
      this.max_health = BASE_HEALTH
      this.max_speed = App.vars.min_max_speed
      this.in_safe_zone = false
      this.last_fired = now
      this.laser_charge = 0
      this.laser_charging = false
      this.laser_burst = null
      this.kills = 0
      this.deaths = 0
      this.vx = 0
      this.vy = 0
      this.width = App.vars.ship_width
      this.height = App.vars.ship_height
      this.upgrades = 0
      this.upgrade_step = 0
      this.warps_broken = 0
      this.record_marks = {}
      this.spawn_time = now
      this.protected_until = 0
      this.melee_hit_group = 0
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
      this.laser_type = DEFAULT_LASER
      this.init_laser_order()
      this.confusion_date = 0
      this.slowdown = 0
      this.slowdown_date = 0
      this.skull = false
      this.confused = false
      this.confuse_date = 0
      this.charge_unloaded = true
      this.big_date = 0
      this.big = false
      this.afk = false
      this.in_rift = false
      this.rift = null
      this.last_rift_date = 0
      this.laser_picker_date = 0
      this.burning = false
      this.burning_date = 0
      this.last_burn_date = 0
      this.about_to_explode = false
      this.destroyed = false
      this.is_bot = false
      this.last_input_date = now
      this.last_attacker = null
      this.last_attacker_date = 0
      this.coords(coords)
      this.calc_velocities()
      this.get_speed_level()
      this.set_model_mode(model_mode)
      this.update_model()
      App.Ship.id += 1

      let handler = {
        set: (target, property, value) => {
          if (target[property] === value) {
            return true
          }

          target[property] = value

          if (SHIP_SYNC_FIELDS.has(property)) {
            target.changed = true
          }

          return true
        },
      }

      return new Proxy(this, handler)
    }

    to_obj() {
      return {
        id: this.id,
        username: this.username,
        x: round2(this.x),
        y: round2(this.y),
        vx: round2(this.vx),
        vy: round2(this.vy),
        rotation: round2(this.rotation),
        speed: round2(this.speed),
        speed_level: round2(this.speed_level),
        boost: round2(this.boost),
        booster: this.booster,
        max_speed: round2(this.max_speed),
        health: round2(this.health),
        max_health: this.max_health,
        width: this.width,
        height: this.height,
        model: this.model,
        visible: this.visible,
        destroyed: this.destroyed,
        in_safe_zone: this.in_safe_zone,
        laser_type: this.laser_type,
        kills: this.kills,
        deaths: this.deaths,
        upgrades: this.upgrades,
        lasers_fired: this.lasers_fired,
        lasers_hit: this.lasers_hit,
        self_destructs: this.self_destructs,
        crashes: this.crashes,
        boom_charging: this.boom_charging,
        about_to_explode: this.about_to_explode,
        slowdown: this.slowdown,
        skull: this.skull,
        confused: this.confused,
        burning: this.burning,
        afk: this.afk,
        in_rift: this.in_rift,
        laser_fuel: this.laser_fuel,
        fuel_locked: this.fuel_locked,
        laser_charging: this.laser_charging,
        is_bot: this.is_bot,
      }
    }

    // The precise tank level stays on the server, clients get it rounded to a step
    set_fuel_tank(value) {
      let max = App.vars.max_laser_fuel
      this.fuel_tank = Math.min(max, Math.max(0, value))
      this.laser_fuel = Math.round(this.fuel_tank / FUEL_STEP) * FUEL_STEP
    }

    // The flame or (first) blade this ship has going, if any
    get_fueled_laser() {
      return App.lasers.find(laser => !laser.removed && (laser.ship === this) && laser.fueled())
    }

    // One flame or blade set at a time, and none from an empty or locked tank
    can_ignite() {
      return !this.fuel_locked && (this.fuel_tank > 0) && !this.get_fueled_laser()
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

    on_destroyed() {
      this.remove_attached_lasers()
      this.destroyed = true
      this.visible = false
      this.in_rift = false
      this.rift = null
      this.laser_charge = 0
      this.laser_charging = false
      this.laser_burst = null
      this.deaths += 1
      this.health = 0
    }

    is_invulnerable() {
      let now = Date.now()
      return ((now - this.spawn_time) < INVUL_TIME) || (now < this.protected_until)
    }

    // A short shield for ships that just reappeared (back from a rift or from AFK), they
    // used to be hittable before their pilot could even see them. Firing drops it
    // (see App.send_lasers), so it can't be used to attack while untouchable
    protect() {
      this.protected_until = Date.now() + PROTECT_TIME
    }

    // A flame or blade set counts as one shot fired, so it scores one hit at most,
    // the first time it burns a ship or hurts a warp
    credit_melee_hit(laser) {
      if (this.melee_hit_group === laser.group) {
        return
      }

      this.melee_hit_group = laser.group
      this.register_hit()
    }

    set_model_mode(model_mode) {
      if (!model_mode || (model_mode === `random`)) {
        this.model_mode = `random`
        return
      }

      let parsed = Number(model_mode)

      if (Number.isInteger(parsed) && (parsed >= 1) && (parsed <= App.vars.num_models)) {
        this.model_mode = parsed
      }
      else {
        this.model_mode = `random`
      }
    }

    register_hit() {
      this.lasers_hit += 1
      this.lasers_hit_total += 1
    }

    bounce(thing) {
      let now = Date.now()
      let is_safe_zone = thing === App.safe_zone
      let is_warp = thing instanceof App.Warp
      let recent = (now - (this.bounce_dates.get(thing) || 0)) <= BOUNCE_LOCK

      // The cooldown stops ship-to-ship box collisions from bouncing back and forth.
      // Safe zones and destroyed warps skip it because they snap the ship outside:
      // skipping a bounce would leave a ship inside a locked zone or stuck inside a warp
      if (!is_safe_zone && !is_warp) {
        if (recent) {
          return
        }

        this.bounce_dates.set(thing, now)
      }

      if (is_safe_zone) {
        App.safe_zone_bounce(this)
      }
      else if (is_warp) {
        App.warp_bounce(this, thing)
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
        this.movetimes(App.vars.bounce_times)
        this.check_safe_zone()
      }

      if (this.speed < 0) {
        this.up_arrow = false
        this.down_arrow = false
      }

      let socket = this.get_socket()

      // Throttle bounce events on warps and safe zones so pressing against one doesn't spam sound effects
      if (socket && (!(is_warp || is_safe_zone) || !recent)) {
        if (is_warp || is_safe_zone) {
          this.bounce_dates.set(thing, now)
        }

        App.emit_all(`update`, {
          type: `bounce`,
          ship: this.to_obj(),
        })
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
        this.fire_press = false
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

    accel() {
      if (this.up_arrow) {
        this.increase_speed()
      }
      else {
        this.decrease_speed()
      }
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

    // Called every tick a flame or blade touches this ship. Contact keeps the burn
    // going, but the event (which plays the burning sound) is only sent when it starts.
    // Sending it every tick restarted the sound 60 times a second
    burn(laser) {
      if (laser.ship === this) {
        return
      }

      // The movement tick puts out burns inside the safe zone. Marking a ship there
      // only had it start burning again on every tick
      if (this.in_safe_zone) {
        return
      }

      if (this.boost) {
        let n = App.random_int(1, 100)

        if (n <= BURN_AVOID_CHANCE) {
          return
        }
      }

      let started = !this.burning
      this.burning = true
      this.burner = laser
      this.burning_date = Date.now()
      this.last_attacker = laser.ship
      this.last_attacker_date = this.burning_date
      laser.ship.credit_melee_hit(laser)
      let socket = this.get_socket()

      if (started && socket) {
        App.emit(socket, `update`, {
          type: `burning`,
          ship: this.to_obj(),
        })
      }
    }

    get_socket() {
      // Direct reference instead of scanning every socket by username
      if (this.socket && this.socket.connected) {
        return this.socket
      }

      return null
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

    // Only while the blades are spinning. Counting any laser this ship owned
    // let old mines on the map keep a blade-equipped ship reflecting lasers
    shielded() {
      return this.get_fueled_laser()?.type === `blade`
    }

    go_afk() {
      if (this.destroyed) {
        return
      }

      // A flame or blade left behind kept burning other ships while its owner was
      // hidden and untouchable, death and disconnects already clear them
      this.remove_attached_lasers()
      this.laser_charge = 0
      this.laser_charging = false
      this.laser_burst = null
      this.afk = true
      this.visible = false
    }

    come_back() {
      if (this.destroyed) {
        return
      }

      this.afk = false
      this.visible = true
      this.last_input_date = Date.now()
      this.protect()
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
      // A ship on single always gets double as its first upgrade, then follows the cycle
      if (include_laser && !this.skull && (this.laser_type === DEFAULT_LASER)) {
        this.change_laser_type()
        return true
      }

      // Follow health -> speed -> laser in order, skipping capped or disallowed steps
      for (let i = 0; i < UPGRADE_CYCLE.length; i++) {
        let index = (this.upgrade_step + i) % UPGRADE_CYCLE.length
        let kind = UPGRADE_CYCLE[index]

        if ((kind === `health`) && (this.max_health < MAX_MAX_HEALTH)) {
          this.upgrade_step = (index + 1) % UPGRADE_CYCLE.length
          this.increase_max_health()
          return true
        }

        if ((kind === `speed`) && (this.max_speed < MAX_MAX_SPEED)) {
          this.upgrade_step = (index + 1) % UPGRADE_CYCLE.length
          this.increase_max_speed()
          return true
        }

        if ((kind === `laser`) && include_laser && !this.skull) {
          this.upgrade_step = (index + 1) % UPGRADE_CYCLE.length
          this.change_laser_type()
          return true
        }
      }

      return false
    }

    pick_laser(from_rift = false) {
      let socket = this.get_socket()

      if (!socket) {
        // Bots (and disconnected ships) can't use the picker, give a random laser instead
        this.change_laser_type()
        return
      }

      this.laser_picker_date = Date.now()

      App.emit(socket, `update`, {
        type: `pick_laser`,
        from_rift: Boolean(from_rift),
        rift_id: from_rift && this.rift ? this.rift.id : 0,
      })
    }

    // Eligible lasers for random upgrades (excludes single, double, charge, skull)
    random_laser_types() {
      return Object.keys(App.Laser.types).filter(k => !EXCLUDED_UPGRADE_LASERS.includes(k))
    }

    // Builds a shuffled upgrade order for this ship's life so random upgrades loop evenly
    init_laser_order() {
      let order = this.random_laser_types()

      for (let i = order.length - 1; i > 0; i--) {
        let j = App.random_int(0, i)
        let tmp = order[i]
        order[i] = order[j]
        order[j] = tmp
      }

      this.laser_order = order
      this.laser_index = 0
    }

    // Moves an explicitly chosen laser to the just-used slot so it waits a full cycle to repeat
    mark_laser_used(type) {
      let pos = this.laser_order.indexOf(type)

      if (pos === -1) {
        return
      }

      this.laser_order.splice(pos, 1)

      if (pos < this.laser_index) {
        this.laser_index -= 1
      }

      this.laser_order.splice(this.laser_index, 0, type)
      this.laser_index = (this.laser_index + 1) % this.laser_order.length
    }

    // Returns the next laser in this ship's settled random order, looping once exhausted
    pick_random_laser() {
      if (this.laser_order.length === 0) {
        this.init_laser_order()
      }

      let type = this.laser_order[this.laser_index]
      this.laser_index = (this.laser_index + 1) % this.laser_order.length

      // Guard against manually assigned laser_type matching the next slot
      if ((type === this.laser_type) && (this.laser_order.length > 1)) {
        type = this.laser_order[this.laser_index]
        this.laser_index = (this.laser_index + 1) % this.laser_order.length
      }

      return type
    }

    change_laser_type(announce = true, type = ``) {
      if (!type) {
        if (this.laser_type === DEFAULT_LASER) {
          type = FIRST_UPGRADE_LASER
        }
        else {
          type = this.pick_random_laser()
        }
      }
      else if (type === DEFAULT_LASER) {
        this.init_laser_order()
      }
      else {
        this.mark_laser_used(type)
      }

      let og_type = this.laser_type
      this.laser_type = type
      announce = announce && (type !== og_type)
      this.on_upgrade(`laser`, announce)
    }

    on_upgrade(what, announce = true) {
      this.upgrades += 1
      App.check_record?.(this, `upgrades`, this.upgrades)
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

      // Preserve "full health" status across max health upgrades
      let was_full = this.health >= this.max_health

      this.max_health += HEALTH_UPGRADE_STEP

      if (was_full) {
        this.health = this.max_health
      }

      this.on_upgrade(`health`)
    }

    increase_max_speed() {
      if (this.max_speed >= MAX_MAX_SPEED) {
        return
      }

      // Round to avoid float drift (e.g. 2.1999) granting an extra step past the cap
      this.max_speed = Math.min(MAX_MAX_SPEED, round2(this.max_speed + SPEED_UPGRADE_STEP))

      this.get_speed_level()
      this.on_upgrade(`speed`)
    }

    on_left_arrow() {
      if (this.confused) {
        this.turn_right()
      }
      else {
        this.turn_left()
      }
    }

    on_right_arrow() {
      if (this.confused) {
        this.turn_left()
      }
      else {
        this.turn_right()
      }
    }

    turn_left() {
      if (this.speed) {
        this.rotation = App.normalize_angle(this.rotation - App.vars.rotation_step_moving)
      }
      else {
        this.rotation = App.normalize_angle(this.rotation - App.vars.rotation_step)
      }

      this.calc_velocities()
    }

    turn_right() {
      if (this.speed) {
        this.rotation = App.normalize_angle(this.rotation + App.vars.rotation_step_moving)
      }
      else {
        this.rotation = App.normalize_angle(this.rotation + App.vars.rotation_step)
      }

      this.calc_velocities()
    }

    // Remove everything this ship fired. Used when it leaves the game: its mines stayed
    // for up to a minute and kept scoring kills for someone who was no longer there
    remove_all_lasers() {
      for (let laser of App.lasers) {
        if (laser.ship === this) {
          laser.remove()
        }
      }
    }

    // Remove flames and blades, they are attached to the ship and
    // would otherwise linger (frozen in place) while fire is held
    remove_attached_lasers() {
      for (let laser of App.lasers) {
        if ((laser.ship === this) && App.melee_lasers.includes(laser.type)) {
          laser.remove()
        }
      }
    }

    movetick() {
      let now = Date.now()
      this.check_burning()

      if (this.burning) {
        if (this.in_safe_zone) {
          this.burning = false
          this.burner = null
        }
        else if ((now - this.last_burn_date) >= BURN_LOCK) {
          // Counts as damage like every other source, or health kept regenerating while burning
          this.last_burn_date = now
          this.damage_date = now
          this.health -= this.burner.damage

          if (this.health <= 0) {
            App.destroyed(this, this.burner.ship, `laser`)
            return true
          }
        }
      }

      if (this.check_warp()) {
        return !this.visible
      }

      this.check_freeze()
      this.check_confuse()
      this.check_big()

      if (!this.moving()) {
        return
      }

      let vx = this.vx
      let vy = this.vy
      let outside = !this.in_safe_zone

      // A ship that can't be hurt can't ram either. Fresh spawns used to deal
      // crash damage during their protection
      if (outside && !this.is_invulnerable()) {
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

      this.move([vx, vy])
      App.wrap_coords(this)
      this.vx = vx
      this.vy = vy
      this.update_safe_zone()

      if (this.check_warp()) {
        return !this.visible
      }
    }

    // Handle contact with any warp: teleport on active warps, kill on deadly warps,
    // or bounce cleanly off destroyed warps on the same tick contact happens
    check_warp() {
      let warp = App.at_warp(this)

      if (!warp) {
        return false
      }

      if (App.warp(this, warp)) {
        return true
      }

      if (warp.deadly) {
        App.destroyed(this, warp.destroyer, `warp`)
      }
      else {
        this.bounce(warp)
      }

      return true
    }

    // Refresh the safe zone flag and apply the entry rules when crossing into it:
    // a locked zone (or being a skull) bounces the ship off the outer rim
    update_safe_zone() {
      let outside = !this.in_safe_zone
      this.check_safe_zone()

      if (!outside) {
        return
      }

      if ((App.safe_zone.locked || this.skull) && this.hits_safe_zone_edge()) {
        this.bounce(App.safe_zone)

        // The bounce normally leaves the ship outside, but it bails early at the exact
        // center or when not heading inward, so read the real position again
        this.check_safe_zone()
      }
    }

    health_percentage() {
      return (this.health / this.max_health) * 100
    }

    on_hit(laser) {
      if (this.visible) {
        let now = Date.now()
        this.health -= laser.get_dmg()
        this.damage_date = now

        if (laser.ship && (laser.ship !== this)) {
          this.last_attacker = laser.ship
          this.last_attacker_date = now
        }

        if (this.health < 0) {
          this.health = 0
        }

        if (this.health <= 0) {
          App.destroyed(this, laser.ship, `laser`)
        }

        laser.ship.register_hit()
      }
    }

    reset() {
      this.lasers_fired = 0
      this.lasers_hit = 0
      this.crashes = 0
      this.upgrades = 0
      this.upgrade_step = 0
      this.warps_broken = 0
      this.record_marks = {}
      this.max_health = MIN_MAX_HEALTH
      this.max_speed = App.vars.min_max_speed
      this.speed = 0
      this.booster = App.vars.max_booster
      this.set_fuel_tank(App.vars.max_laser_fuel)
      this.fuel_locked = false
      this.kills = 0
      this.boom_charge = 0
      this.boom_charging = false
      this.laser_charge = 0
      this.laser_charging = false
      this.laser_burst = null
      this.about_to_explode = false
      this.skull = false
      this.confused = false
      this.in_rift = false
      this.rift = null
      this.burning = false
      this.burner = null
      this.last_attacker = null
      this.last_attacker_date = 0
      this.blade_spin = 0
      this.blade_last = 0
      this.stop_freeze()
      this.stop_big()
      this.reset_arrows(true)
      this.get_speed_level()
      this.init_laser_order()

      // Set directly, change_laser_type() would count it as an upgrade
      this.laser_type = DEFAULT_LASER
    }

    // Move to a random spot outside the safe zone and off every warp. Used on join too:
    // joins took any random spot, and a deadly warp there killed a new player on their
    // first tick (warp deaths ignore spawn invulnerability)
    place_at_spawn() {
      for (let n = 1; n <= 1000; n++) {
        this.coords(App.get_random_coords())
        this.check_safe_zone()

        if (!this.in_safe_zone && !App.at_warp(this)) {
          return
        }
      }

      // Fallback if no random spot was found
      this.coords([App.safe_zone.x, App.safe_zone.y])
      this.check_safe_zone()
    }

    respawn() {
      // Guarded like the game loops, an exception in a timer would stop the whole server
      setTimeout(() => {
        App.safe_run(`respawn`, () => {
          if (!App.ships.includes(this)) {
            return
          }

          this.reset_arrows(true)
          this.health = this.max_health
          this.place_at_spawn()
          this.update_model()
          this.visible = true
          this.destroyed = false
          this.spawn_time = Date.now()

          App.emit_all(`update`, {
            type: `respawn`,
            date: Date.now(),
            ship: this.to_obj(),
          })
        })
      }, RESPAWN_TIME)
    }

    start_self_destruct() {
      if (!this.visible || this.destroyed) {
        return
      }

      if (this.about_to_explode) {
        return
      }

      if (this.health <= App.vars.low_health) {
        this.about_to_explode = true
      }
    }

    self_destruct() {
      if (!this.visible || !this.about_to_explode) {
        return
      }

      this.remove_attached_lasers()
      this.health = 0
      this.visible = false
      this.deaths += 1
      this.self_destructs += 1
      this.boom_charge = 0
      this.laser_charge = 0
      this.laser_charging = false
      this.destroyed = true

      App.emit_all(`update`, {
        type: `self_destroy`,
        date: Date.now(),
        ship: this.to_obj(),
      })

      let ships = this.get_nearby_ships(App.vars.boom_distance)
      let kills_before = this.kills

      for (let p of ships) {
        if (p.in_safe_zone || p.is_invulnerable()) {
          continue
        }

        p.health -= BOOM_ATTACK
        p.damage_date = Date.now()

        if (p.health < 0) {
          p.health = 0
        }

        if (p.health <= 0) {
          App.destroyed(p, this, `explosion`)
        }
      }

      // Ships taken along in this one blast
      App.check_record?.(this, `kamikaze`, this.kills - kills_before)

      let warps = App.get_nearby_warps(this, App.vars.boom_distance)

      for (let w of warps) {
        if (!w.active) {
          continue
        }

        w.health -= BOOM_ATTACK

        if (w.health <= 0) {
          w.on_destroy(this)
        }
        else {
          App.emit_all(`update`, {
            type: `warp_hit`,
            ship: this.to_obj(),
            warps: App.warp_objs(),
            warp: w.to_obj(),
          })
        }
      }

      this.reset()
      this.respawn()
    }

    // Send the laser back out on the side it hit from. Rotation is compass style
    // (0 = up, 90 = right, y grows downward). The vertical halves used to be swapped,
    // which sent lasers back through the ship: 43% were still touching it next tick,
    // where it rolled again and about 1 in 7 reflections turned into a hit anyway
    reflect_laser(laser, amount = 1) {
      let above = laser.y < this.y
      let left = laser.x < this.x

      if (above) {
        laser.rotation = left ? App.random_int(270, 360) : App.random_int(0, 90)
      }
      else {
        laser.rotation = left ? App.random_int(180, 270) : App.random_int(90, 180)
      }

      // Never collides with this ship again, even if it's still overlapping it
      laser.reflected_by = this

      let velocities = laser.get_vector_velocities()
      laser.vx = velocities[0]
      laser.vy = velocities[1]
      laser.course_seq = (laser.course_seq || 0) + 1

      if (laser.type === `ripple`) {
        laser.sync_ripple_wave()
      }
      else if (laser.type === `spores`) {
        laser.seek_turn = 0
        laser.seeking = false
      }

      laser.movetimes(amount)
    }
  }

  App.move_ships = () => {
    for (let ship of App.ships) {
      if (!ship.visible) {
        continue
      }

      if (ship.movetick()) {
        continue
      }

      ship.accel()

      if (ship.left_arrow && ship.right_arrow) {
        // Rest in this line of code
      }
      else if (ship.left_arrow) {
        ship.on_left_arrow()
      }
      else if (ship.right_arrow) {
        ship.on_right_arrow()
      }
    }
  }

  App.ship_crash = (attacker, target) => {
    if (target.visible) {
      let dmg = CRASH_DAMAGE + attacker.full_speed()

      if (attacker.big) {
        dmg *= 2
      }

      let now = Date.now()
      target.health -= dmg
      target.damage_date = now

      if (attacker && (attacker !== target)) {
        target.last_attacker = attacker
        target.last_attacker_date = now
      }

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

      App.emit_all(`update`, {
        type: `crash`,
        attacker: attacker.to_obj(),
        target: target.to_obj(),
      })
    }
  }

  // First ship a thing (laser or ship) hits, or null
  App.check_ship_collision = (thing) => {
    let now = Date.now()
    return App.ships.find(ship => App.thing_hits_ship(thing, ship, now)) || null
  }

  // Every ship a thing hits. Melee lasers burn all of them, a flame passing
  // through two ships burned only the first one
  App.ships_hit_by = (thing) => {
    let now = Date.now()
    return App.ships.filter(ship => App.thing_hits_ship(thing, ship, now))
  }

  App.thing_hits_ship = (thing, ship, now) => {
    if (thing.ship && (thing.ship === ship)) {
      if (thing.source !== `zone`) {
        if ([`mines`].includes(thing.type)) {
          if ((now - thing.date) < MINE_DELAY) {
            return false
          }
        }
        else if (App.melee_lasers.includes(thing.type)) {
          return false
        }
        else if (thing.hits <= 0) {
          return false
        }
      }
    }
    else if (thing === ship) {
      return false
    }

    // A laser this ship reflected can't come back and hit it
    if (thing.reflected_by && (thing.reflected_by === ship)) {
      return false
    }

    if (!ship.box || !thing.box) {
      return false
    }

    if (!ship.visible) {
      return false
    }

    // Ships inside the safe zone are immune. Lasers heading in are absorbed at the rim,
    // but one skimming along it still overlapped a ship parked just inside and hurt it,
    // and a ship flying past outside could ram it
    if (ship.in_safe_zone) {
      return false
    }

    if (ship.is_invulnerable()) {
      return false
    }

    return App.thing_overlaps_box(thing, ship.box)
  }

  App.create_ship = (socket, data) => {
    let ship = new App.Ship(data.username, data.model)
    ship.place_at_spawn()
    ship.socket = socket
    socket.ak_ship = ship
    App.ships.push(ship)
  }

  App.remove_ship = (ship) => {
    let index = App.ships.indexOf(ship)

    if (index !== -1) {
      App.ships.splice(index, 1)
    }

    // Nothing it fired stays behind: flames and blades are attached to it, and
    // mines or shots still in flight would score for a player who already left
    ship.remove_all_lasers()

    // Burns it started go out with it
    for (let other of App.ships) {
      if (other.burner && (other.burner.ship === ship)) {
        other.burning = false
        other.burner = null
      }
    }

    ship.burner = null
    ship.last_attacker = null
    ship.socket = null
  }

  App.wrap_coords = (thing) => {
    let mh = App.vars.bg_height
    let mw = App.vars.bg_width
    let wrapped = false

    // Check both axes independently, an else-if chain skipped
    // the y wrap whenever x wrapped on the same tick.
    // Shift by the map size instead of snapping to the edge so the
    // overshoot is kept, otherwise things jump back a bit after wrapping
    if (thing.x < 0) {
      thing.x += mw
      wrapped = true
    }
    else if (thing.x >= mw) {
      thing.x -= mw
      wrapped = true
    }

    if (thing.y < 0) {
      thing.y += mh
      wrapped = true
    }
    else if (thing.y >= mh) {
      thing.y -= mh
      wrapped = true
    }

    // Keep the hitbox in sync with the wrapped position instead of leaving it on the old edge
    if (wrapped && thing.update_box) {
      thing.update_box()
    }
  }

  App.destroyed = (destroyed_ship, destroyer, mode) => {
    if (destroyed_ship.destroyed) {
      return
    }

    destroyed_ship.on_destroyed()
    destroyer.kills += 1
    let sudoku = destroyer === destroyed_ship

    if (destroyer.kills >= App.vars.skull_kills) {
      destroyer.skull = true
    }

    if (!sudoku) {
      App.check_record?.(destroyer, `streak`, destroyer.kills)
    }

    App.emit_all(`update`, {
      type: `destroyed`,
      date: Date.now(),
      destroyer_ship: destroyer.to_obj(),
      destroyed_ship: destroyed_ship.to_obj(),
      warp: {},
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
        destroyer.upgrade(num === 1)
      }
    }

    destroyed_ship.reset()
    destroyed_ship.respawn()
    App.on_bot_kill_event?.(destroyed_ship, destroyer, mode)
  }

  App.start_boost_loop = () => {
    function boost() {
      App.safe_run(`boost`, do_boost)

      setTimeout(() => {
        boost()
      }, BOOST_DELAY)
    }

    function do_boost() {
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
    }

    boost()
  }

  App.start_boom_loop = () => {
    function charge() {
      App.safe_run(`boom`, do_charge)

      setTimeout(() => {
        charge()
      }, BOOM_DELAY)
    }

    function do_charge() {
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
    }

    charge()
  }

  App.ship_update = (socket, data) => {
    let ship = socket.ak_ship

    if (!ship || !data) {
      return
    }

    let up_arrow = Boolean(data.up_arrow)
    let down_arrow = Boolean(data.down_arrow)
    let left_arrow = Boolean(data.left_arrow)
    let right_arrow = Boolean(data.right_arrow)
    let charge_press = Boolean(data.charge_press)
    let shift_press = Boolean(data.shift_press)
    let fire_press = Boolean(data.fire_press)

    let changed = (ship.up_arrow !== up_arrow) ||
      (ship.down_arrow !== down_arrow) ||
      (ship.left_arrow !== left_arrow) ||
      (ship.right_arrow !== right_arrow) ||
      (ship.charge_press !== charge_press) ||
      (ship.shift_press !== shift_press) ||
      (ship.fire_press !== fire_press)

    ship.up_arrow = up_arrow
    ship.down_arrow = down_arrow
    ship.left_arrow = left_arrow
    ship.right_arrow = right_arrow
    ship.charge_press = charge_press
    ship.shift_press = shift_press
    ship.fire_press = fire_press

    if (changed) {
      ship.last_input_date = Date.now()
    }

    if (ship.charge_unloaded) {
      if (!ship.charge_press) {
        ship.charge_unloaded = false
      }
    }
  }
}