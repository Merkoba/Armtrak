const SECOND = 1000
const LASER_CHARGE_THR = 50
const LASER_STEP = 1
const LASER_MIN_DISTANCE = 8
const SMALL_LASER = 28
const MID_LASER = 32
const BIG_LASER = 60
const NORMAL_DISTANCE = 110
const MORE_DISTANCE = 120
const SPEED_1 = 4
const SPEED_2 = 5.5
const SPORE_SPEED = 4.6
const SPORE_DISTANCE = 130
const SPORE_SEEK_RANGE = 135
const SPORE_SEEK_TURN = 0.042
const SPORE_SEEK_DEADZONE = 0.036
const SPORE_SEEK_MIN_DOT = -0.25
const SPORE_SEEK_MIN_STEP = 6
const RIPPLE_SPEED = 3.2
const RIPPLE_DISTANCE = 155
const MAX_MINES = 20
const RIPPLE_LASER = 26

// Staggered burst delays (in simulation ticks) for triple and ripple's trailing wave pair
const TRIPLE_BURST_DELAY = 8
const RIPPLE_BURST_DELAY = 11
const BURST_MAX_DRIFT = 120

// The flame's hit area: most of its drawn length (the faded tip doesn't count)
// and half its width, like the other hitboxes that are half their sprite size
const FLAME_HIT_LENGTH = 0.85
const FLAME_HIT_WIDTH = 0.25

// Flames and blades burn laser fuel while fire is held. A full tank lasts this long
// for each, and refills from empty in FUEL_REFILL_MS. An emptied tank stays
// locked until it's back to FUEL_UNLOCK_RATIO. Taps still burn for FUEL_MIN_BURN
const FUEL_BURN_MS = {flame: 3 * SECOND, blade: 2 * SECOND}
const FUEL_REFILL_MS = 5 * SECOND
const FUEL_UNLOCK_RATIO = 0.25
const FUEL_MIN_BURN = 250

// Melee lasers hurt warps at the pace burns hurt ships
const MELEE_WARP_MS = 200

function round2(n) {
  return Math.round(n * 100) / 100
}

function round3(n) {
  return Math.round(n * 1000) / 1000
}

module.exports = (io, App) => {
  App.Laser = class extends App.Thing {
    static id = 1
    static group = 1

    static types = {
      charge: {
        lock: 600,
        damage: 100,
        speed: SPEED_1,
        max_distance: MORE_DISTANCE,
        width: MID_LASER,
        height: MID_LASER,
      },
      skull: {
        lock: 600,
        damage: 80,
        speed: SPEED_1,
        max_distance: MORE_DISTANCE,
        width: MID_LASER,
        height: MID_LASER,
      },
      single: {
        lock: 300,
        damage: 12,
        speed: SPEED_1,
        max_distance: NORMAL_DISTANCE,
        width: SMALL_LASER,
        height: SMALL_LASER,
      },
      double: {
        lock: 300,
        damage: 12,
        speed: SPEED_1,
        max_distance: NORMAL_DISTANCE,
        width: SMALL_LASER,
        height: SMALL_LASER,
      },
      triple: {
        lock: 500,
        damage: 12,
        speed: SPEED_2,
        max_distance: NORMAL_DISTANCE,
        width: MID_LASER,
        height: MID_LASER,
      },
      quad: {
        lock: 400,
        damage: 12,
        speed: SPEED_1,
        max_distance: NORMAL_DISTANCE,
        width: SMALL_LASER,
        height: SMALL_LASER,
      },
      big: {
        lock: 500,
        damage: 20,
        speed: SPEED_1,
        max_distance: NORMAL_DISTANCE,
        width: BIG_LASER,
        height: BIG_LASER,
      },
      ripple: {
        lock: 500,
        damage: 12,
        speed: RIPPLE_SPEED,
        max_distance: RIPPLE_DISTANCE,
        width: RIPPLE_LASER,
        height: RIPPLE_LASER,
      },
      bomb: {
        lock: 600,
        damage: 100,
        speed: SPEED_1,
        max_distance: 105,
        width: BIG_LASER,
        height: BIG_LASER,
      },
      mirror: {
        lock: 400,
        damage: 12,
        speed: SPEED_1,
        max_distance: NORMAL_DISTANCE,
        width: BIG_LASER,
        height: BIG_LASER,
      },
      freeze: {
        lock: 400,
        damage: 12,
        speed: SPEED_1,
        max_distance: NORMAL_DISTANCE,
        width: BIG_LASER,
        height: BIG_LASER,
      },
      confusion: {
        lock: 300,
        damage: 12,
        speed: SPEED_1,
        max_distance: NORMAL_DISTANCE,
        width: BIG_LASER,
        height: BIG_LASER,
      },
      // Burns while fire is held, drawing from the ship's laser fuel (see App.check_fuel)
      flame: {
        lock: 300,
        damage: 7,
        width: MID_LASER,
        height: MID_LASER * 4,
      },
      // Spins around the ship while fire is held, also drawing laser fuel
      blade: {
        lock: 300,
        damage: 7,
        width: BIG_LASER,
        height: BIG_LASER,
      },
      spores: {
        lock: 500,
        damage: 12,
        speed: SPORE_SPEED,
        max_distance: SPORE_DISTANCE,
        width: MID_LASER,
        height: MID_LASER,
      },
      mines: {
        lock: 600,
        damage: 100,
        width: MID_LASER,
        height: MID_LASER,
        duration: 60 * SECOND,
      },
    }

    static num_types() {
      return Object.keys(App.Laser.types).length
    }

    constructor() {
      super()
      return this
    }

    static build(type, source, ship, rotation, x, y) {
      let laser = new App.Laser()
      let obj = App.get_laser(type)
      let width = obj.width
      let height = obj.height

      if (ship.big) {
        width *= 2
        height *= 2
      }

      laser.id = App.Laser.id
      laser.type = type
      laser.speed = obj.speed
      laser.max_distance = obj.max_distance
      laser.width = width
      laser.height = height
      laser.duration = obj.duration
      laser.damage = obj.damage
      laser.source = source
      laser.ship = ship
      laser.ship_id = ship.id
      laser.username = ship.username
      laser.boost = 0
      laser.rotation = rotation
      laser.x = x
      laser.y = y
      laser.distance = 0
      laser.in_safe_zone = false
      laser.vx = 0
      laser.vy = 0
      laser.changed = true
      laser.ripple_step = 0
      laser.wave_vx = 0
      laser.wave_vy = 0
      laser.hits = 0
      laser.slowdown = 0
      laser.mode = 1
      laser.date = Date.now()
      laser.spin_speed = 0
      laser.drift_vx = 0
      laser.drift_vy = 0
      laser.spore_step = 0
      laser.seek_turn = 0
      laser.seeking = false
      laser.warps = 0
      laser.course_seq = 0
      laser.last_tick = laser.date
      laser.prepare()
      App.Laser.id += 1

      let handler = {
        set: (target, property, value) => {
          if (target[property] === value) {
            return true
          }

          target[property] = value

          if (![`changed`, `box`, `obb`, `prev_x`, `prev_y`].includes(property)) {
            target.changed = true
          }

          return true
        },
      }

      return new Proxy(laser, handler)
    }

    to_obj() {
      let is_spores = this.type === `spores`
      let is_ripple = this.type === `ripple`
      let vx = this.vx
      let vy = this.vy
      let rotation = this.rotation

      if (is_spores) {
        vx += this.drift_vx
        vy += this.drift_vy
      }
      else if (is_ripple) {
        vx += this.wave_vx
        vy += this.wave_vy

        if ((vx !== 0) || (vy !== 0)) {
          rotation = App.normalize_angle((Math.atan2(vx, -vy) * 180) / Math.PI)
        }
      }

      let obj = {
        id: this.id,
        group: this.group,
        // Clients find the owner by ship id, the name is only as it was when fired
        ship_id: this.ship_id,
        username: this.username,
        type: this.type,
        x: round2(this.x),
        y: round2(this.y),
        vx: round2(vx),
        vy: round2(vy),
        rotation: round2(rotation),
        speed: this.speed,
        max_distance: this.max_distance,
        width: this.width,
        height: this.height,
      }

      if (!this.static()) {
        obj.course_seq = this.course_seq
      }

      if (is_spores) {
        obj.spin_speed = round2(this.spin_speed)
        obj.base_vx = round3(this.vx)
        obj.base_vy = round3(this.vy)
        obj.drift_vx = round3(this.drift_vx)
        obj.drift_vy = round3(this.drift_vy)
        obj.rng_state = this.rng ? this.rng.state : 0
        obj.spore_step = this.spore_step
        obj.seek_turn = round3(this.seek_turn || 0)
        obj.seeking = Boolean(this.seeking)
      }

      // Clients evaluate the exact sine wave at render fps from the base velocity and step
      if (is_ripple) {
        obj.base_vx = round2(this.vx)
        obj.base_vy = round2(this.vy)
        obj.mode = this.mode
        obj.ripple_step = this.ripple_step
      }

      // Clients spin blades on their own and need to know which edge each one is
      if (this.type === `blade`) {
        obj.blade_index = this.blade_index
      }

      return obj
    }

    prepare() {
      this.calc_velocities()
      this.update_box()

      if ([`spores`].includes(this.type)) {
        this.rng = new App.SeededRNG(`${this.date}_${this.id}`)
        this.spin_speed = (240 + (this.rng.random() * (420 - 240))) * (this.rng.random() < 0.5 ? 1 : -1)
        let base_speed = Math.hypot(this.vx, this.vy)
        let lat = (0.7 + (this.rng.random() * 1.1)) * (this.rng.random() < 0.5 ? 1 : -1)

        if (base_speed > 0.001) {
          this.drift_vx = (-this.vy / base_speed) * lat
          this.drift_vy = (this.vx / base_speed) * lat
        }
      }
    }

    // Select a discrete seek_turn (-SPORE_SEEK_TURN, 0, or +SPORE_SEEK_TURN) toward the
    // nearest exposed enemy ship within close range. Keeping turn rate discrete lets clients
    // simulate the exact same seeking arc via App.step_spore without 20Hz velocity resends
    seek_spore_target() {
      if (this.spore_step < SPORE_SEEK_MIN_STEP) {
        this.seek_turn = 0
        this.seeking = false
        return
      }

      let base_speed = Math.hypot(this.vx, this.vy)

      if (base_speed <= 0.001) {
        this.seek_turn = 0
        this.seeking = false
        return
      }

      let fx = this.vx / base_speed
      let fy = this.vy / base_speed
      let mw = App.vars.bg_width
      let mh = App.vars.bg_height
      let best_dx = 0
      let best_dy = 0
      let best_dist = SPORE_SEEK_RANGE

      for (let ship of App.ships) {
        if ((ship === this.ship) || (ship === this.reflected_by) || !ship.visible || ship.in_safe_zone || ship.is_invulnerable()) {
          continue
        }

        let dx = App.wrap_delta(ship.x - this.x, mw)
        let dy = App.wrap_delta(ship.y - this.y, mh)
        let dist = Math.hypot(dx, dy)

        if ((dist <= 1) || (dist >= best_dist)) {
          continue
        }

        let dot = ((dx * fx) + (dy * fy)) / dist

        if (dot < SPORE_SEEK_MIN_DOT) {
          continue
        }

        best_dist = dist
        best_dx = dx
        best_dy = dy
      }

      if (best_dist >= SPORE_SEEK_RANGE) {
        this.seek_turn = 0
        this.seeking = false
        return
      }

      let cur_ang = Math.atan2(this.vy, this.vx)
      let tgt_ang = Math.atan2(best_dy, best_dx)
      let diff = tgt_ang - cur_ang

      while (diff > Math.PI) {
        diff -= Math.PI * 2
      }

      while (diff < -Math.PI) {
        diff += Math.PI * 2
      }

      if (diff > SPORE_SEEK_DEADZONE) {
        this.seek_turn = SPORE_SEEK_TURN
      }
      else if (diff < -SPORE_SEEK_DEADZONE) {
        this.seek_turn = -SPORE_SEEK_TURN
      }
      else {
        this.seek_turn = 0
      }

      this.seeking = true
    }

    laser_obj() {
      return App.Laser.types[this.type]
    }

    get_dmg() {
      let obj = this.laser_obj()
      let dmg = obj.damage

      if (this.ship.big) {
        dmg *= 2
      }

      return dmg
    }

    remove() {
      // Only flag it here. Rebuilding App.lasers while a loop iterates over it
      // let removed lasers keep acting for the rest of the tick (e.g. a mine
      // exploding twice). The array is compacted by App.compact_lasers()
      this.removed = true
      App.lasers_dirty = true
    }

    // A flame is a long strip pointing out of the nose at any angle, and the generic box
    // is never rotated, so it covered a small upright patch around the flame's middle.
    // Keep an oriented box over the drawn flame, plus its bounding box for broad checks
    update_box() {
      if (this.type !== `flame`) {
        super.update_box()
        this.obb = null
        return
      }

      let rad = App.to_radians(this.rotation)
      let ux = Math.sin(rad)
      let uy = -Math.cos(rad)
      let length = this.height * FLAME_HIT_LENGTH
      let hl = length / 2
      let hw = this.width * FLAME_HIT_WIDTH

      // The position is the drawn flame's center, the hit area starts at its base (the nose)
      let base_x = this.x - (ux * (this.height / 2))
      let base_y = this.y - (uy * (this.height / 2))
      let cx = base_x + (ux * hl)
      let cy = base_y + (uy * hl)

      let ex = (Math.abs(ux) * hl) + (Math.abs(uy) * hw)
      let ey = (Math.abs(uy) * hl) + (Math.abs(ux) * hw)
      this.obb = {x: cx, y: cy, ux, uy, hl, hw}

      this.box = {
        x1: cx - ex,
        x2: cx + ex,
        y1: cy - ey,
        y2: cy + ey,
      }
    }

    static() {
      return [`flame`, `mines`, `blade`].includes(this.type)
    }

    burns() {
      return App.melee_lasers.includes(this.type)
    }

    // Melee lasers last while fire is held and drain the ship's laser fuel
    fueled() {
      return App.melee_lasers.includes(this.type)
    }

    on_hit(ship) {
      if (ship !== this.ship) {
        this.hits += 1
      }

      if (this.burns()) {
        return false
      }

      let can_reflect = (ship.boost || ship.shielded()) && !this.static() &&
      App.chance(App.vars.reflection_chance)

      if (can_reflect) {
        ship.reflect_laser(this)
        return false
      }

      if ([`bomb`, `mines`].includes(this.type)) {
        if (this.type === `mines`) {
          let now = Date.now()

          if ((ship === this.ship) && ((now - this.date) < 1000)) {
            return false // Don't explode and don't get removed
          }
        }

        // The hit belongs to whoever fired it. Crediting the ship that was hit raised
        // the victim's accuracy and never counted bombs and mines for their owner
        this.ship.register_hit()
        this.explode()
      }
      else {
        if (this.type === `freeze`) {
          ship.freeze()
        }
        else if (this.type === `confusion`) {
          ship.confuse()
        }
        else if (this.type === `big`) {
          ship.grow()
        }

        ship.on_hit(this)

        App.emit_all(`update`, {
          type: `laser_hit`,
          ship_hit: ship.to_obj(),
          laser: this.to_obj(),
        })

        if (this.burns()) {
          return false
        }
      }

      return true
    }

    explode() {
      let ships = this.get_nearby_ships(App.vars.boom_distance)
      let killed_any = false

      for (let ship of ships) {
        if (ship.in_safe_zone || ship.is_invulnerable()) {
          continue
        }

        let now = Date.now()
        ship.health -= this.get_dmg()
        ship.damage_date = now

        if (this.ship && (this.ship !== ship)) {
          ship.last_attacker = this.ship
          ship.last_attacker_date = now
        }

        if (ship.health < 0) {
          ship.health = 0
        }

        if (ship.health <= 0) {
          App.destroyed(ship, this.ship, `explosion`)
          killed_any = true
        }
      }

      // A kill shows its own explosion (the destroyed event). Skipping it whenever a
      // ship was merely damaged made those blasts invisible and silent to everyone
      if (!killed_any) {
        App.emit_all(`update`, {
          type: `explosion`,
          laser: this.to_obj(),
        })
      }
    }

    reposition_flame() {
      if (this.type !== `flame`) {
        return
      }

      if (this.ship && this.ship.visible) {
        let rot = this.ship.rotation
        let rad = App.to_radians(rot)
        let dx = Math.sin(rad)
        let dy = -Math.cos(rad)

        // --- START OF FIX ---
        // The old offset only moved the flame's center from the ship's center.
        // The new offset moves the flame's center far enough so its base
        // is aligned with the ship's nose.
        let ship_to_nose_dist = this.ship.height / 2
        let flame_base_to_center_dist = this.height / 2
        let total_offset = ship_to_nose_dist + flame_base_to_center_dist

        // --- END OF FIX ---

        this.rotation = rot
        this.x = this.ship.x + dx * total_offset
        this.y = this.ship.y + dy * total_offset
      }
    }

    // Place this blade on its edge of the triangle around the ship. The triangle
    // spins on its own (ship.blade_spin), the ship keeps its heading and controls
    position_blade() {
      let ship = this.ship

      if (!ship) {
        return
      }

      let spot = App.blade_layout(ship.x, ship.y, ship.width, ship.blade_spin || 0, this.blade_index || 1)
      this.x = spot.x
      this.y = spot.y
      this.rotation = spot.rotation
    }

    // Lateral offset (px) from the base travel line at a given wave tick
    ripple_lateral(step) {
      return App.ripple_wave(step, this.mode).offset
    }

    // Instantaneous perpendicular wave velocity for one tick along the sine curve
    ripple_wave_velocity(step) {
      let speed = Math.hypot(this.vx, this.vy)

      if (speed <= 0) {
        return [0, 0]
      }

      let delta = this.ripple_lateral(step + 1) - this.ripple_lateral(step)
      return [(-this.vy / speed) * delta, (this.vx / speed) * delta]
    }

    // Cache the upcoming step's wave velocity so to_obj() carries the live tangent
    sync_ripple_wave() {
      let [wvx, wvy] = this.ripple_wave_velocity(this.ripple_step)
      this.wave_vx = wvx
      this.wave_vy = wvy
    }

    do_move() {
      let now = Date.now()

      if (this.static()) {
        if (this.type === `flame`) {
          this.reposition_flame()
        }
        else if (this.type === `blade`) {
          let ship = this.ship

          if (ship && ship.visible) {
            // Only the first live blade advances the shared spin, so it turns once per
            // tick, and keeps turning even if the set somehow lost a blade
            if (ship.get_fueled_laser() === this) {
              let dt = Math.min(60, now - (ship.blade_last || now))
              ship.blade_last = now
              ship.blade_spin = App.normalize_angle((ship.blade_spin || 0) + ((App.vars.blade_spin_speed * dt) / 1000))
            }

            this.position_blade()
          }
        }

        // Flames and blades have no duration, they last until their fuel runs out or fire is released
        if (!this.fueled() && ((now - this.date) >= this.duration)) {
          this.remove()
          return
        }
      }
      else if (this.distance < this.max_distance) {
        let vx = this.vx
        let vy = this.vy

        if (this.type === `ripple`) {
          let [wvx, wvy] = this.ripple_wave_velocity(this.ripple_step)
          vx += wvx
          vy += wvy
          this.ripple_step += 1
          this.sync_ripple_wave()
        }

        // Apply deterministic organic swoop and close-range bio-seeking for spores
        if (this.type === `spores`) {
          let dt = Math.min(60, now - (this.last_tick || now))
          this.last_tick = now
          this.rotation = (this.rotation + (this.spin_speed * (dt / 1000)) + 360) % 360
          this.seek_spore_target()
          let next = App.step_spore(this.vx, this.vy, this.drift_vx, this.drift_vy, this.rng.state, this.spore_step, this.seek_turn)
          vx = next.vx
          vy = next.vy
          this.vx = next.base_vx
          this.vy = next.base_vy
          this.drift_vx = next.drift_vx
          this.drift_vy = next.drift_vy
          this.rng.state = next.rng_state
          this.spore_step = next.spore_step
        }

        this.prev_x = this.x
        this.prev_y = this.y
        this.move([vx, vy])
        this.distance += LASER_STEP
        App.wrap_coords(this)
      }
      else {
        if (this.type === `bomb`) {
          this.explode()
        }

        this.remove()
      }
    }
  }

  App.compact_lasers = () => {
    if (!App.lasers_dirty) {
      return
    }

    App.lasers = App.lasers.filter(laser => {
      if (!laser.removed) {
        return true
      }

      // Clients only need to hear about lasers they were sent
      if (laser.net_sent) {
        App.removed_laser_ids.push(laser.id)
      }

      return false
    })

    App.lasers_dirty = false
  }

  App.move_lasers = () => {
    for (let laser of App.lasers) {
      if (laser.removed) {
        continue
      }

      laser.do_move()
    }
  }

  App.check_lasers = () => {
    for (let laser of App.lasers) {
      if (laser.removed) {
        continue
      }

      laser.update_box()
      laser.check_safe_zone()

      // Check reflecting shots through the shared circle test directly so ultra-grazing
      // chords that cross the equator mid-tick match client reflection behavior
      if (((laser.type === `charge`) || (laser.type === `bomb`)) && App.safe_zone_reflect(laser)) {
        continue
      }

      if (laser.in_safe_zone || (!laser.static() && laser.hits_safe_zone_edge())) {
        if (App.on_safe_zone_hit(laser)) {
          // Mines never move, so a mine inside the zone would keep
          // toggling the lock every few ms for its whole duration
          if (!laser.static() || (laser.type === `mines`)) {
            laser.remove()
          }
        }

        continue
      }

      let laser_hit = App.check_laser_collision(laser)

      if (laser_hit) {
        if (laser_hit.type === `mines`) {
          laser_hit.explode()
          laser_hit.remove()

          // Flames and blades set the mine off and keep going. Removing one blade
          // left a gap in the triangle while fire was still held
          if (!laser.fueled()) {
            laser.remove()
          }

          continue
        }
      }

      // Melee lasers burn every ship they touch, other lasers hit the first one
      if (laser.burns()) {
        let burned = App.ships_hit_by(laser)

        for (let ship of burned) {
          ship.burn(laser)
        }

        if (burned.length) {
          continue
        }
      }
      else {
        let ship_hit = App.check_ship_collision(laser)

        if (ship_hit) {
          // Only delay self-hits (e.g. a shot bounced back off a warp or safe zone at
          // point-blank range); enemy ships can always be hit at any distance
          if ((ship_hit !== laser.ship) || (laser.distance >= LASER_MIN_DISTANCE) || laser.static()) {
            if (laser.on_hit(ship_hit)) {
              laser.remove()
            }
          }

          continue
        }
      }

      let warp = App.at_warp(laser)

      if (warp) {
        if (warp.health === 0) {
          if (!laser.static()) {
            App.bounce_from_warp(warp, laser)
          }
        }
        else if (laser.type === `spores`) {
          App.warp_laser(laser, warp, false)
        }
        else if (laser.fueled()) {
          // A flame or blade stays on the warp, hitting it every tick took ~7 HP per
          // tick per laser and broke a warp in a moment. Hurt it at the burn pace instead,
          // once per ship (a blade set is three lasers)
          if (App.melee_warp_ready(laser.ship, warp)) {
            App.on_warp_hit(laser, warp)
          }
        }
        else {
          // Mines too: one sitting on a warp hit it on every tick, 100 damage each,
          // which broke a warp in three ticks
          App.on_warp_hit(laser, warp)
          laser.remove()
        }

        continue
      }
    }
  }

  App.check_laser_charges = () => {
    let threshold = App.vars.laser_charge_ticks || LASER_CHARGE_THR

    for (let ship of App.ships) {
      if (!ship.visible || !ship.charge_press) {
        ship.laser_charge = 0
        ship.laser_charging = false
        continue
      }

      if (ship.in_safe_zone || ship.boost) {
        ship.laser_charge = 0
        ship.laser_charging = false
        continue
      }

      // Melee lasers (flame, blade) have no charged shot: holding fire is what keeps
      // them going. The skull replaces every shot, so it can still charge
      let fuel_held = App.melee_lasers.includes(ship.laser_type) && !ship.skull

      if (ship.charge_unloaded || fuel_held) {
        ship.laser_charge = 0
        ship.laser_charging = false
        continue
      }

      if (ship.laser_charge < threshold) {
        ship.laser_charge += 1

        if (ship.laser_charge >= threshold) {
          App.fire_laser(ship, `charge`)
          ship.charge_press = false
          ship.laser_charge = 0
          ship.laser_charging = false
          ship.charge_unloaded = true
        }
        else {
          ship.laser_charging = true
        }
      }
    }
  }

  // Flames and blades work like boost: they last while fire is held, draining laser fuel,
  // and the fuel refills while they're off. Running dry ends them and locks the tank
  // until it's back to FUEL_UNLOCK_RATIO, and fire has to be pressed again like boost's Shift
  App.check_fuel = () => {
    let now = Date.now()
    let max = App.vars.max_laser_fuel

    for (let ship of App.ships) {
      let dt = now - (ship.fuel_tick || now)
      ship.fuel_tick = now
      let active = ship.get_fueled_laser()

      // Switching to another laser, getting the skull, or entering the safe zone ends it.
      // A ship inside the zone is immune, its flame or blades reaching past the edge
      // must not keep burning ships outside
      let ends = (ship.laser_type !== active?.type) || ship.skull || !ship.visible || ship.in_safe_zone

      if (active && ends) {
        ship.remove_attached_lasers()
        active = null
      }

      // The skull replaces every shot, holding fire must not turn into a skull stream
      let wants = ship.fire_press && ship.visible && !ship.skull && !ship.in_safe_zone &&
        App.melee_lasers.includes(ship.laser_type)

      if (!active && wants) {
        App.fire_laser(ship)
        active = ship.get_fueled_laser()
      }

      if (active) {
        ship.set_fuel_tank(ship.fuel_tank - ((max / FUEL_BURN_MS[active.type]) * dt))

        if (ship.fuel_tank <= 0) {
          ship.fuel_locked = true
          ship.fire_press = false
          ship.remove_attached_lasers()
        }
        else if (!ship.fire_press && ((now - active.date) >= FUEL_MIN_BURN)) {
          // Quick taps still give a short burst before it ends
          ship.remove_attached_lasers()
        }

        continue
      }

      if (ship.fuel_tank < max) {
        ship.set_fuel_tank(ship.fuel_tank + ((max / FUEL_REFILL_MS) * dt))
      }

      if (ship.fuel_locked && (ship.fuel_tank >= (max * FUEL_UNLOCK_RATIO))) {
        ship.fuel_locked = false
      }
    }
  }

  // Last melee hit per warp, per ship. Kept off the warp itself, whose
  // proxy would mark it changed and resend it to everyone
  let melee_warp_dates = new WeakMap()

  // Whether this ship's melee laser can hurt this warp again, at most every MELEE_WARP_MS
  App.melee_warp_ready = (ship, warp) => {
    let now = Date.now()
    let dates = melee_warp_dates.get(warp)

    if (!dates) {
      dates = new WeakMap()
      melee_warp_dates.set(warp, dates)
    }

    if ((now - (dates.get(ship) || 0)) < MELEE_WARP_MS) {
      return false
    }

    dates.set(ship, now)
    return true
  }

  // Compute the nose spawn point for a ship's current position and heading
  App.ship_nose = (ship) => {
    let forward_rad = App.to_radians(ship.rotation)
    let nose_offset = (ship.height / 2) * 0.5
    return [
      ship.x + (nose_offset * Math.sin(forward_rad)),
      ship.y - (nose_offset * Math.cos(forward_rad)),
    ]
  }

  // Build one opposing pair of ripple bolts (mode 1 and mode 2) ready for flight
  App.build_ripple_pair = (ship, x, y, rotation = ship.rotation, source = `ship`) => {
    let pair = []

    for (let mode of [1, 2]) {
      let laser = App.Laser.build(`ripple`, source, ship, rotation, x, y)
      laser.mode = mode
      laser.sync_ripple_wave()
      pair.push(laser)
    }

    return pair
  }

  // Fire queued follow-up rounds for staggered burst weapons (triple, ripple)
  App.check_bursts = () => {
    for (let ship of App.ships) {
      let burst = ship.laser_burst

      if (!burst) {
        continue
      }

      // Cancel remaining shots if the ship died, went AFK, entered safety, or switched weapons
      if (!ship.visible || ship.in_safe_zone || ship.skull || (ship.laser_type !== burst.expected_type)) {
        ship.laser_burst = null
        continue
      }

      burst.wait -= 1

      if (burst.wait > 0) {
        continue
      }

      // Lock follow-up shots to the original firing angle and ray so rotating the ship
      // never bends an in-flight volley, while forward movement keeps them near the nose
      let dx = App.wrap_delta(ship.x - burst.origin_x, App.vars.bg_width)
      let dy = App.wrap_delta(ship.y - burst.origin_y, App.vars.bg_height)

      // Cancel if the ship warped far away mid-burst
      if (Math.hypot(dx, dy) > BURST_MAX_DRIFT) {
        ship.laser_burst = null
        continue
      }

      let rad = App.to_radians(burst.rotation)
      let sin_r = Math.sin(rad)
      let cos_r = Math.cos(rad)
      let fwd = Math.max(0, (dx * sin_r) - (dy * cos_r))
      let x = burst.nose_x + (fwd * sin_r)
      let y = burst.nose_y - (fwd * cos_r)
      let lasers = []

      if (burst.type === `triple`) {
        lasers.push(App.Laser.build(`triple`, `ship`, ship, burst.rotation, x, y))
      }
      else if (burst.type === `ripple`) {
        lasers.push(...App.build_ripple_pair(ship, x, y, burst.rotation))
      }

      for (let laser of lasers) {
        App.wrap_coords(laser)
        laser.update_box()
      }

      // Follow-up rounds keep the original trigger's cooldown lock
      App.send_lasers(ship, lasers, false)
      burst.remaining -= 1

      if (burst.remaining <= 0) {
        ship.laser_burst = null
      }
      else {
        burst.wait = burst.delay
      }
    }
  }

  App.fire_laser = (ship, laser_type = ``) => {
    if (!ship.visible || ship.in_safe_zone) {
      return false
    }

    if (Date.now() < ship.laser_lock) {
      return false
    }

    if (ship.skull && (laser_type !== `charge`)) {
      laser_type = `skull`
    }

    if (!laser_type) {
      laser_type = ship.laser_type
    }

    if (App.melee_lasers.includes(laser_type) && !ship.can_ignite()) {
      return false
    }

    let lasers = []
    ship.laser_charge = 0
    ship.laser_charging = false
    let source = `ship`

    let [x_1, y_1] = App.ship_nose(ship)

    // Side-mounted wing cannon offsets perpendicular to the ship's heading
    let side_offset = (ship.width / 2) * 0.75
    let right_rad = App.to_radians(ship.rotation + 90)
    let sin_right = Math.sin(right_rad)
    let cos_right = Math.cos(right_rad)
    let x_2 = x_1 + (side_offset * sin_right)
    let y_2 = y_1 - (side_offset * cos_right)
    let x_3 = x_1 - (side_offset * sin_right)
    let y_3 = y_1 + (side_offset * cos_right)

    function quad() {
      // Spawn two from the side positions (now relative to the nose)
      lasers.push(App.Laser.build(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_2,
        y_2,
      ))

      lasers.push(App.Laser.build(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_3,
        y_3,
      ))

      // Spawn two more angled slightly outwards
      lasers.push(App.Laser.build(
        laser_type,
        source,
        ship,
        ship.rotation + 15,
        x_2,
        y_2,
      ))

      lasers.push(App.Laser.build(
        laser_type,
        source,
        ship,
        ship.rotation - 15,
        x_3,
        y_3,
      ))
    }

    if (laser_type === `skull`) {
      ship.laser_type = laser_type

      let laser = App.Laser.build(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      lasers.push(laser)

      laser = App.Laser.build(
        laser_type,
        source,
        ship,
        ship.rotation + 15,
        x_1,
        y_1,
      )

      lasers.push(laser)

      laser = App.Laser.build(
        laser_type,
        source,
        ship,
        ship.rotation - 15,
        x_1,
        y_1,
      )

      lasers.push(laser)
    }
    else if (laser_type === `charge`) {
      lasers.push(App.Laser.build(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      ))
    }
    else if (laser_type === `single`) {
      lasers.push(App.Laser.build(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      ))
    }
    else if (laser_type === `double`) {
      lasers.push(App.Laser.build(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_2,
        y_2,
      ))

      lasers.push(App.Laser.build(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_3,
        y_3,
      ))
    }
    else if (laser_type === `triple`) {
      lasers.push(App.Laser.build(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      ))

      // Queue two follow-up bolts locked to this trigger's aim ray
      ship.laser_burst = {
        type: `triple`,
        expected_type: ship.laser_type,
        rotation: ship.rotation,
        origin_x: ship.x,
        origin_y: ship.y,
        nose_x: x_1,
        nose_y: y_1,
        remaining: 2,
        delay: TRIPLE_BURST_DELAY,
        wait: TRIPLE_BURST_DELAY,
      }
    }
    else if (laser_type === `quad`) {
      quad(4, 100)
    }
    else if (laser_type === `big`) {
      lasers.push(App.Laser.build(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      ))
    }
    else if (laser_type === `ripple`) {
      lasers.push(...App.build_ripple_pair(ship, x_1, y_1, ship.rotation, source))

      // Launch a second opposing pair locked to the same wave axis shortly behind
      ship.laser_burst = {
        type: `ripple`,
        expected_type: ship.laser_type,
        rotation: ship.rotation,
        origin_x: ship.x,
        origin_y: ship.y,
        nose_x: x_1,
        nose_y: y_1,
        remaining: 1,
        delay: RIPPLE_BURST_DELAY,
        wait: RIPPLE_BURST_DELAY,
      }
    }
    else if (laser_type === `bomb`) {
      let laser = App.Laser.build(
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
      let laser = App.Laser.build(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      lasers.push(laser)

      laser = App.Laser.build(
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
      let laser = App.Laser.build(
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
      let laser = App.Laser.build(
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
      let laser = App.Laser.build(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      // Its box was made where it was built, move it onto the nose with the flame
      laser.reposition_flame()
      laser.update_box()
      lasers.push(laser)
    }
    else if (laser_type === `mines`) {
      App.limit_mines(ship)

      let laser = App.Laser.build(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      lasers.push(laser)
    }
    else if (laser_type === `blade`) {
      // The triangle starts out pointing where the ship faces, then spins from there.
      // Laying it out like the per-tick update centers the first frame on the ship
      ship.blade_spin = ship.rotation
      ship.blade_last = Date.now()

      for (let index = 1; index <= 3; index++) {
        let laser = App.Laser.build(laser_type, source, ship, ship.rotation, ship.x, ship.y)
        laser.blade_index = index
        laser.position_blade()
        laser.update_box()
        lasers.push(laser)
      }
    }
    else if (laser_type === `spores`) {
      let base_rot = ship.rotation
      let offsets = [-18, 0, 18]
      let leads = [0, 2, 0]

      for (let k = 0; k < offsets.length; k++) {
        let rot = base_rot + offsets[k]

        let l = App.Laser.build(
          laser_type,
          source,
          ship,
          rot,
          x_1,
          y_1,
        )

        l.movetimes(leads[k])
        App.wrap_coords(l)
        lasers.push(l)
      }
    }

    App.send_lasers(ship, lasers)
  }

  // Mines last a minute and can be laid every 0.6s, so one player could keep ~100 alive,
  // each costing collision checks every tick and a resend to every client each second.
  // Before laying a new one, remove this ship's oldest so it keeps at most MAX_MINES
  App.limit_mines = (ship) => {
    let mines = App.lasers.filter(laser => !laser.removed && (laser.ship === ship) && (laser.type === `mines`))

    // Lasers are pushed in firing order, so the first ones are the oldest
    let excess = mines.length - (MAX_MINES - 1)

    for (let i = 0; i < excess; i++) {
      mines[i].remove()
    }
  }

  App.send_lasers = (ship, lasers, update_lock = true) => {
    if (!lasers.length) {
      return
    }

    let laser_objs = []
    let now = Date.now()

    for (let laser of lasers) {
      laser.group = App.Laser.group
      let obj = laser.to_obj()
      laser_objs.push(obj)

      // Clients learn about the laser from this event, so count it as sent. Otherwise
      // one removed before the next network tick (a point blank hit) never gets its
      // removal sent, and clients keep a ghost laser
      laser.net_sent = {obj, date: now}
      App.lasers.push(laser)
    }

    // A blade set is three lasers but one press, it counts as one shot like the flame
    let fired = App.melee_lasers.includes(lasers[0].type) ? 1 : lasers.length
    ship.lasers_fired += fired
    ship.lasers_fired_total += fired
    App.Laser.group += 1

    // Firing gives up the shield of a ship that just reappeared (see Ship.protect)
    ship.protected_until = 0

    if (update_lock) {
      ship.last_fired = Date.now()
      let lock = lasers[0].laser_obj().lock || 0
      ship.laser_lock = ship.last_fired + lock
    }

    App.emit_all(`update`, {
      type: `lasers_fired`,
      lasers: laser_objs,
    })
  }

  App.get_laser = (type) => {
    return App.Laser.types[type]
  }

  App.pick_laser = (socket, data) => {
    let ship = socket.ak_ship

    if (!ship || ship.skull || !data || (typeof data.laser !== `string`)) {
      return
    }

    let disallowed = [`charge`, `skull`, `single`]
    let keys = Object.keys(App.Laser.types).filter(k => !disallowed.includes(k))

    let in_rift_picker = Boolean(ship.in_rift && ship.rift && (ship.rift.phase === `picker`))
    let window_ms = App.vars.laser_picker_time + (in_rift_picker ? App.RIFT_GRACE_MS || 1500 : 0)

    if (keys.includes(data.laser)) {
      if ((Date.now() - ship.laser_picker_date) <= window_ms) {
        ship.laser_picker_date = 0
        ship.change_laser_type(true, data.laser)

        if (in_rift_picker) {
          App.begin_rift_exit(ship, {won: true, confused: false, laser: data.laser})
        }
      }
      else if (in_rift_picker) {
        ship.laser_picker_date = 0
        App.begin_rift_exit(ship, {won: true, confused: false, kept: true})
      }
    }
  }

  // Only mines react to other lasers. Returning the first overlapping laser of any
  // type meant a mine was missed whenever a sibling laser (double, ripple, etc) overlapped first
  App.check_laser_collision = (olaser) => {
    // A mine isn't a shot. Two mines laid on the same spot (a ship standing still or
    // turning in place) counted as one hitting the other: the second blew up next to
    // its own ship, which killed it at base health
    if (olaser.type === `mines`) {
      return
    }

    for (let laser of App.lasers) {
      if ((laser === olaser) || laser.removed || (laser.type !== `mines`)) {
        continue
      }

      if (App.thing_overlaps_box(olaser, laser.box)) {
        return laser
      }
    }
  }
}