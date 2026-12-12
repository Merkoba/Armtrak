const SECOND = 1000
const LASER_CHARGE_THR = 50
const LASER_STEP = 1
const LASER_MIN_DISTANCE = 8
const SMALL_LASER = 28
const MID_LASER = 32
const BIG_LASER = 60
const NORMAL_DISTANCE = 110
const MORE_DISTANCE = 120
const BERSERK_MS = 1 * SECOND
const BLADE_ROT_SPIN = 1080
const BLADE_EASE_MS = 320
const BLADE_LEAP = 160
const BLADE_SIDE_SCALE = 4.4
const SPEED_1 = 4
const SPEED_2 = 5
const RIPPLE_MIN_SEPARATION = 0.2
const MAX_MINES = 20

// The flame's hit area: most of its drawn length (the faded tip doesn't count)
// and half its width, like the other hitboxes that are half their sprite size
const FLAME_HIT_LENGTH = 0.85
const FLAME_HIT_WIDTH = 0.25

// A full tank burns for FLAME_BURN_MS and refills from empty in FLAME_REFILL_MS.
// An emptied tank stays locked until it's back to FLAME_UNLOCK_RATIO
const FLAME_BURN_MS = 3 * SECOND
const FLAME_REFILL_MS = 5 * SECOND
const FLAME_UNLOCK_RATIO = 0.25
const FLAME_MIN_BURN = 250

function round2(n) {
  return Math.round(n * 100) / 100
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
        lock: 400,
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
        speed: SPEED_1,
        max_distance: NORMAL_DISTANCE,
        width: MID_LASER,
        height: MID_LASER,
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
      // Burns while fire is held, drawing from the ship's flame fuel (see App.check_flames)
      flame: {
        lock: 300,
        damage: 7,
        width: MID_LASER,
        height: MID_LASER * 4,
      },
      blade: {
        damage: 7,
        width: BIG_LASER,
        height: BIG_LASER,
        duration: 1.25 * SECOND,
      },
      spores: {
        lock: 500,
        damage: 12,
        speed: SPEED_1,
        max_distance: MORE_DISTANCE,
        width: BIG_LASER * 1.2,
        height: BIG_LASER * 1.2,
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
      laser.ripple_counter = 0
      laser.ripple_amplitude = 1.2
      laser.ripple_cycle = 33
      laser.hits = 0
      laser.slowdown = 0
      laser.mode = 1
      laser.date = Date.now()
      laser.berserk_until = 0
      laser.spin_speed = 0
      laser.drift_vx = 0
      laser.drift_vy = 0
      laser.last_tick = laser.date
      laser.prepare()
      App.Laser.id += 1

      let handler = {
        set: (target, property, value) => {
          if (target[property] === value) {
            return true
          }

          target[property] = value

          if (![`changed`, `box`, `obb`].includes(property)) {
            target.changed = true
          }

          return true
        },
      }

      return new Proxy(laser, handler)
    }

    to_obj() {
      let is_spores = this.type === `spores`

      let obj = {
        id: this.id,
        group: this.group,
        username: this.username,
        type: this.type,
        x: round2(this.x),
        y: round2(this.y),
        vx: round2(is_spores ? this.vx + this.drift_vx : this.vx),
        vy: round2(is_spores ? this.vy + this.drift_vy : this.vy),
        rotation: round2(this.rotation),
        speed: this.speed,
        max_distance: this.max_distance,
        width: this.width,
        height: this.height,
      }

      if (is_spores) {
        obj.spin_speed = round2(this.spin_speed)
      }

      return obj
    }

    prepare() {
      this.calc_velocities()
      this.update_box()

      if ([`spores`].includes(this.type)) {
        this.rng = new App.SeededRNG(`${this.date}_${this.id}`)
        this.berserk_until = this.date + BERSERK_MS
        this.spin_speed = (240 + (this.rng.random() * (420 - 240))) * (this.rng.random() < 0.5 ? 1 : -1)
        let drift_speed = 1.2 + (this.rng.random() * (2.2 - 1.2))
        let drift_angle = this.rng.random() * 360
        let dr = App.to_radians(drift_angle)
        this.drift_vx = Math.sin(dr) * drift_speed
        this.drift_vy = -Math.cos(dr) * drift_speed
      }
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
      return [`flame`, `blade`].includes(this.type)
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

        ship.register_hit()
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

        ship.health -= this.get_dmg()
        ship.damage_date = Date.now()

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

    // Place this blade on its edge of an equilateral triangle
    // whose centroid is the ship's center, pointing where the ship faces
    position_blade() {
      let ship = this.ship

      if (!ship) {
        return
      }

      let d_rad = App.to_radians(ship.rotation)
      let f_x = Math.sin(d_rad)
      let f_y = -Math.cos(d_rad)
      let s_x = Math.cos(d_rad)
      let s_y = Math.sin(d_rad)
      let side = ship.width * BLADE_SIDE_SCALE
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

      if (!this.blade_index) {
        this.blade_index = 1
      }

      if (this.blade_index === 1) {
        this.x = (x_top + x_bl) / 2
        this.y = (y_top + y_bl) / 2
        this.rotation = edge_rotation(x_bl - x_top, y_bl - y_top)
      }
      else if (this.blade_index === 2) {
        this.x = (x_bl + x_br) / 2
        this.y = (y_bl + y_br) / 2
        this.rotation = edge_rotation(x_br - x_bl, y_br - y_bl)
      }
      else if (this.blade_index === 3) {
        this.x = (x_br + x_top) / 2
        this.y = (y_br + y_top) / 2
        this.rotation = edge_rotation(x_top - x_br, y_top - y_br)
      }
    }

    do_move() {
      let now = Date.now()

      if (this.static()) {
        if (this.type === `flame`) {
          this.reposition_flame()
        }
        else if (this.type === `blade`) {
          if (this.ship && this.ship.visible) {
            let ship = this.ship
            let is_master = this.blade_index === 1

            // Only one (master) blade laser performs movement / rotation updates each tick.
            if (is_master) {
              // During blade duration, ship auto-rotates while leaping forward along original heading
              if (!ship.blade_until) {
                ship.blade_until = this.date + this.duration
                ship.blade_origin_rot = ship.rotation
                ship.blade_origin_x = ship.x
                ship.blade_origin_y = ship.y
                ship.blade_rot_spin = BLADE_ROT_SPIN
                ship.blade_ease_ms = BLADE_EASE_MS
                let f0 = App.to_radians(ship.blade_origin_rot)
                let fdx0 = Math.sin(f0)
                let fdy0 = -Math.cos(f0)

                // Keep the ship's momentum: leap at its current speed (boost included),
                // or at the base leap pace if it's slower than that. Speed is left
                // untouched so nothing has to be restored when the blade ends
                let ticks = (this.duration / 1000) * App.vars.simulation_fps
                let leap_speed = Math.max(ship.full_speed(), BLADE_LEAP / ticks)
                ship.blade_leap = leap_speed * ticks
                ship.blade_vx = fdx0 * leap_speed
                ship.blade_vy = fdy0 * leap_speed
                ship.blade_end_x = ship.blade_origin_x + fdx0 * ship.blade_leap
                ship.blade_end_y = ship.blade_origin_y + fdy0 * ship.blade_leap
                ship.blade_last = now
                ship.blade_controls_locked = true
              }

              if (now <= ship.blade_until) {
                let dt = Math.min(60, now - (ship.blade_last || now))
                ship.blade_last = now
                let dt_sec = dt / 1000
                let ms_left = ship.blade_until - now
                let easing = 0

                if (ms_left <= (ship.blade_ease_ms || BLADE_EASE_MS)) {
                  let ease_ms = ship.blade_ease_ms || BLADE_EASE_MS
                  let t = Math.max(0, Math.min(1, 1 - (ms_left / ease_ms)))
                  easing = 1 - Math.pow(1 - t, 3)
                }

                let spin_rate = ship.blade_rot_spin * (1 - easing)
                let spin_rot = (ship.rotation + spin_rate * dt_sec) % 360

                if (easing > 0) {
                  let a = spin_rot
                  let b = ship.blade_origin_rot
                  let diff = ((b - a + 540) % 360) - 180
                  ship.rotation = (a + diff * easing + 360) % 360
                }
                else {
                  ship.rotation = spin_rot
                }

                let total = this.duration || 1
                let elapsed = Math.max(0, Math.min(total, now - this.date))
                let p = total > 0 ? elapsed / total : 1
                let target_px = ship.blade_origin_x + (ship.blade_end_x - ship.blade_origin_x) * p
                let target_py = ship.blade_origin_y + (ship.blade_end_y - ship.blade_origin_y) * p

                // The leap path is unwrapped while the ship is kept inside the map,
                // so step along the shortest wrapped distance and wrap after moving
                let mx = App.wrap_delta(target_px - ship.x, App.vars.bg_width)
                let my = App.wrap_delta(target_py - ship.y, App.vars.bg_height)
                ship.move([mx, my])
                App.wrap_coords(ship)
                ship.update_box()

                // Report the real leap velocity, clients dead-reckon with it.
                // A zero velocity here made the ship stall then rubber-band
                ship.vx = ship.blade_vx
                ship.vy = ship.blade_vy
              }
              else {
                ship.end_blade_leap()
              }
            }

            this.position_blade()
          }
        }

        // Flames have no duration, they burn until their fuel runs out or fire is released
        if ((this.type !== `flame`) && ((now - this.date) >= this.duration)) {
          if (this.type === `blade`) {
            // Only the first (master) blade laser performs cleanup to avoid triple execution
            if (this.blade_index === 1) {
              if (this.ship) {
                this.ship.end_blade_leap()
              }
            }
          }

          this.remove()
          return
        }
      }
      else if (this.distance < this.max_distance) {
        let vx = this.vx
        let vy = this.vy

        // Check for either ripple type
        if ([`ripple`].includes(this.type)) {
          let speed = Math.sqrt((vx * vx) + (vy * vy))
          let final_vx = vx
          let final_vy = vy

          if (speed > 0) {
            // Find the perpendicular push vector
            let perp_vx = (-vy / speed) * this.ripple_amplitude
            let perp_vy = (vx / speed) * this.ripple_amplitude
            let half_cycle = this.ripple_cycle / 2

            // Add minimum separation offset to prevent lasers from getting too close
            let min_separation = this.ripple_amplitude * RIPPLE_MIN_SEPARATION
            let separation_offset_vx = (-vy / speed) * min_separation
            let separation_offset_vy = (vx / speed) * min_separation

            if (this.mode === 1) {
              if (this.ripple_counter < half_cycle) {
                final_vx = vx + perp_vx + separation_offset_vx
                final_vy = vy + perp_vy + separation_offset_vy
              }
              else {
                final_vx = vx - perp_vx + separation_offset_vx
                final_vy = vy - perp_vy + separation_offset_vy
              }
            }
            else if (this.mode === 2) {
              if (this.ripple_counter < half_cycle) {
                final_vx = vx - perp_vx - separation_offset_vx
                final_vy = vy - perp_vy - separation_offset_vy
              }
              else {
                final_vx = vx + perp_vx - separation_offset_vx
                final_vy = vy + perp_vy - separation_offset_vy
              }
            }
          }

          // Counter update is the same for both
          this.ripple_counter = (this.ripple_counter + 1) % this.ripple_cycle

          vx = final_vx
          vy = final_vy
        }

        // Apply chaotic movement for spore shards
        if (this.type === `spores`) {
          // Autorotate around its point
          let dt = Math.min(60, now - (this.last_tick || now)) // ms
          this.last_tick = now
          this.rotation = (this.rotation + (this.spin_speed * (dt / 1000)) + 360) % 360

          // Random walk drift changes a bit each tick
          let jitter = 0.35
          this.drift_vx += (this.rng.random() * 2 - 1) * jitter
          this.drift_vy += (this.rng.random() * 2 - 1) * jitter

          // Slightly clamp drift magnitude
          let dv = Math.hypot(this.drift_vx, this.drift_vy)

          if (dv > 3.2) {
            this.drift_vx *= 3.2 / dv
            this.drift_vy *= 3.2 / dv
          }

          // Mix base velocity with drift
          vx = vx + this.drift_vx
          vy = vy + this.drift_vy

          // After berserk window, gradually damp the drift
          if (now > this.berserk_until) {
            this.drift_vx *= 0.90
            this.drift_vy *= 0.90
          }
        }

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

      if (laser.in_safe_zone) {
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
          laser.remove()
          laser_hit.remove()
          continue
        }
      }

      let ship_hit = App.check_ship_collision(laser)

      if (ship_hit) {
        if (laser.burns()) {
          ship_hit.burn(laser)
        }
        else if ((laser.distance >= LASER_MIN_DISTANCE) || laser.static()) {
          if (laser.on_hit(ship_hit)) {
            laser.remove()
          }
        }

        continue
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
        else {
          App.on_warp_hit(laser, warp)

          if (!laser.static()) {
            laser.remove()
          }
        }

        continue
      }
    }
  }

  App.check_laser_charges = () => {
    for (let ship of App.ships) {
      if (ship.charge_press) {
        if (ship.in_safe_zone || ship.boost) {
          continue
        }

        let has_static = ship.has_lasers() && [`flame`, `blade`].includes(ship.laser_type)

        // Holding fire with the flame equipped burns fuel, it never charges a shot
        let flame_held = (ship.laser_type === `flame`) && !ship.skull

        if (ship.charge_unloaded || has_static || flame_held) {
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

  // The flame works like boost: it burns while fire is held, draining fuel, and the
  // fuel refills while it's out. Running dry puts it out and locks it until the tank
  // is back to FLAME_UNLOCK_RATIO, and fire has to be pressed again like boost's Shift
  App.check_flames = () => {
    let now = Date.now()
    let max = App.vars.max_flame_fuel

    for (let ship of App.ships) {
      let dt = now - (ship.flame_tick || now)
      ship.flame_tick = now
      let flame = ship.get_flame()

      // Switching away from the flame (or getting the skull) puts it out
      if (flame && ((ship.laser_type !== `flame`) || ship.skull || !ship.visible)) {
        flame.remove()
        flame = null
      }

      // The skull replaces every shot, holding fire must not turn into a skull stream
      let wants_flame = ship.fire_press && ship.visible && !ship.skull && (ship.laser_type === `flame`)

      if (!flame && wants_flame) {
        App.fire_laser(ship)
        flame = ship.get_flame()
      }

      if (flame) {
        ship.set_flame_tank(ship.flame_tank - ((max / FLAME_BURN_MS) * dt))

        if (ship.flame_tank <= 0) {
          ship.flame_locked = true
          ship.fire_press = false
          flame.remove()
        }
        else if (!ship.fire_press && ((now - flame.date) >= FLAME_MIN_BURN)) {
          // Quick taps still give a short burst before going out
          flame.remove()
        }

        continue
      }

      if (ship.flame_tank < max) {
        ship.set_flame_tank(ship.flame_tank + ((max / FLAME_REFILL_MS) * dt))
      }

      if (ship.flame_locked && (ship.flame_tank >= (max * FLAME_UNLOCK_RATIO))) {
        ship.flame_locked = false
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

    if ((laser_type === `flame`) && !ship.can_ignite_flame()) {
      return false
    }

    let lasers = []
    ship.laser_charge = 0
    let source = `ship`

    // 1. Get ship's forward direction vector (assuming 0 degrees is UP)
    let forward_rad = App.to_radians(ship.rotation)
    let sin_fwd = Math.sin(forward_rad)
    let cos_fwd = Math.cos(forward_rad)

    // 2. Calculate the spawn position.
    //    Multiply by a value less than 1.0 to move it back from the nose.
    let nose_offset = (ship.height / 2) * 0.5 // <-- ADJUST THIS MULTIPLIER
    let nose_x = ship.x + nose_offset * sin_fwd
    let nose_y = ship.y - nose_offset * cos_fwd // Use minus because Y increases downwards

    // 3. Get ship's "right" direction vector for side-mounted lasers
    let side_offset = ship.width / 2 * 0.75 // A good distance for wing cannons
    let right_rad = App.to_radians(ship.rotation + 90)
    let sin_right = Math.sin(right_rad)
    let cos_right = Math.cos(right_rad)

    // 4. Define the final spawn coordinates
    let x_1 = nose_x // Center of the nose
    let y_1 = nose_y

    let x_2 = nose_x + side_offset * sin_right // Right side of the nose
    let y_2 = nose_y - side_offset * cos_right
    let x_3 = nose_x - side_offset * sin_right // Left side of the nose
    let y_3 = nose_y + side_offset * cos_right

    // --- END OF FIX ---

    function triple(times) {
      let laser = App.Laser.build(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1, // Spawns from the nose now
        y_1,
      )

      laser.movetimes(times)
      lasers.push(laser)
    }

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
      triple(1)
      triple(4)
      triple(8)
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
        ship.rotation,
        x_1,
        y_1,
      )

      laser.mode = 2
      lasers.push(laser)

      laser = App.Laser.build(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      laser.movetimes(6)
      lasers.push(laser)

      laser = App.Laser.build(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      laser.mode = 2
      laser.movetimes(6)
      lasers.push(laser)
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

      laser.reposition_flame()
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
      // Use the same layout as the per-tick update so the
      // first frame is already centered on the ship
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

      for (let k = 0; k < 3; k++) {
        let rot = base_rot + offsets[k]

        let l = App.Laser.build(
          laser_type,
          source,
          ship,
          rot,
          x_1,
          y_1,
        )

        l.movetimes(k * 2)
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

  App.send_lasers = (ship, lasers) => {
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
      ship.lasers_fired += 1
      ship.lasers_fired_total += 1
      App.lasers.push(laser)
    }

    App.Laser.group += 1
    ship.last_fired = Date.now()
    let lock = lasers[0].laser_obj().lock || 0

    if (lasers[0].type === `blade`) {
      lock = Math.max(lock, lasers[0].duration || 0)
    }

    ship.laser_lock = ship.last_fired + lock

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

    let disallowed = [`charge`, `skull`]
    let keys = Object.keys(App.Laser.types).filter(k => !disallowed.includes(k))

    if (keys.includes(data.laser)) {
      if ((Date.now() - ship.laser_picker_date) <= App.vars.laser_picker_time) {
        ship.laser_picker_date = 0
        ship.change_laser_type(true, data.laser)
      }
    }
  }

  // Only mines react to other lasers. Returning the first overlapping laser of any
  // type meant a mine was missed whenever a sibling laser (double, ripple, etc) overlapped first
  App.check_laser_collision = (olaser) => {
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