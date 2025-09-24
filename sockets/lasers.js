const SECOND = 1000
const LASER_CHARGE_THR = 50
const LASER_STEP = 1
const LASER_MIN_DISTANCE = 8
const SMALL_LASER = 28
const MID_LASER = 32
const BIG_LASER = 72
const NORMAL_DISTANCE = 110
const MORE_DISTANCE = 120
const BERSERK_MS = 1 * SECOND
const BLADE_ROT_SPIN = 1080
const BLADE_EASE_MS = 320
const BLADE_LEAP = 160
const BLADE_SIDE_SCALE = 4.4
const SPEED_1 = 4
const SPEED_2 = 4
const RIPPLE_MIN_SEPARATION = 0.2

module.exports = (io, App) => {
  App.Laser = class extends App.Thing {
    static id = 1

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
        max_distance: 80,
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
      flame: {
        damage: 7,
        width: MID_LASER,
        height: MID_LASER * 4,
        duration: 2.2 * SECOND,
      },
      blade: {
        damage: 7,
        width: BIG_LASER * 1.5,
        height: BIG_LASER * 1.5,
        duration: 1.25 * SECOND,
      },
      spores: {
        lock: 500,
        damage: 14,
        speed: SPEED_2,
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
      Object.keys(App.Laser.types).length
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
      laser.color_change = 0
      laser.color_timeout = null
      laser.color = ``

      laser.prepare()
      App.Laser.id += 1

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

      return new Proxy(laser, handler)
    }

    prepare() {
      this.calc_velocities()
      this.update_box()

      if ([`spores`].includes(this.type)) {
        this.rng = new App.SeededRNG(this.date)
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
      App.lasers = App.lasers.filter(x => x !== this)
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

        io.sockets.emit(`update`, {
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

      for (let ship of ships) {
        ship.health -= this.get_dmg()

        if (ship.health <= 0) {
          App.destroyed(ship, this.ship, `explosion`)
        }
      }

      if (!ships.length) {
        io.sockets.emit(`update`, {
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

                ship.blade_leap = BLADE_LEAP
                ship.blade_end_x = ship.blade_origin_x + fdx0 * ship.blade_leap
                ship.blade_end_y = ship.blade_origin_y + fdy0 * ship.blade_leap

                ship.blade_last = now

                ship.blade_controls_locked = true
                ship.blade_prev_speed = ship.speed
                ship.speed = 0

                ship.calc_velocities()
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
                let mx = target_px - ship.x
                let my = target_py - ship.y

                ship.move([mx, my])
                ship.update_box()
              }
              else {
                ship.blade_until = 0
                ship.blade_last = 0

                if (ship.blade_controls_locked) {
                  ship.blade_controls_locked = false

                  let f0 = App.to_radians(ship.blade_origin_rot)
                  let blade_dx = Math.sin(f0)
                  let blade_dy = -Math.cos(f0)

                  if (typeof ship.blade_prev_speed === `number`) {
                    ship.speed = ship.blade_prev_speed
                    ship.vx = blade_dx * ship.speed
                    ship.vy = blade_dy * ship.speed
                  }
                  else {
                    ship.vx = blade_dx * 0.5
                    ship.vy = blade_dy * 0.5
                    ship.speed = 0.5
                  }

                  ship.blade_prev_speed = null
                }
              }
            }

            // This block runs on BOTH client and server to position the lasers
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
        }

        if ((now - this.date) >= this.duration) {
          if (this.type === `blade`) {
            // Only the first (master) blade laser performs cleanup to avoid triple execution
            if (this.blade_index === 1) {
              let ship = this.ship

              if (ship && ship.visible) {
                ship.rotation = ship.blade_origin_rot || ship.rotation

                ship.blade_until = 0
                ship.blade_last = 0
                ship.blade_rot_spin = 0
                ship.blade_origin_x = 0
                ship.blade_origin_y = 0
                ship.blade_end_x = 0
                ship.blade_end_y = 0
                ship.blade_leap = 0
                ship.blade_ease_ms = 0

                if (ship.blade_controls_locked) {
                  ship.blade_controls_locked = false

                  if (typeof ship.blade_prev_speed === `number`) {
                    ship.speed = ship.blade_prev_speed
                  }

                  ship.blade_prev_speed = null
                  ship.calc_velocities()
                }
              }
            }
          }

          this.remove()
          return
        }
      }
      else { // This is the block for non-static lasers
        if (this.distance < this.max_distance) {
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
            if (!this.berserk_until) {
              // Initialize 1s berserk window with random spin and drift
              this.berserk_until = this.date + BERSERK_MS
              this.spin_speed = ((240 + this.rng.random() * (420 - 240))) * (App.chance(0.5) ? 1 : -1) // deg/sec
              let drift_speed = 1.2 + this.rng.random() * (2.2 - 1.2) // additive drift per tick base
              let drift_angle = this.rng.random() * 360
              let dr = App.to_radians(drift_angle)
              this.drift_vx = Math.sin(dr) * drift_speed
              this.drift_vy = -Math.cos(dr) * drift_speed
            }

            // Autorotate around its point
            let dt = Math.min(60, now - (this.last_tick || now)) // ms
            this.last_tick = now
            this.rotation = (this.rotation + (this.spin_speed * (dt / 1000))) % 360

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

          if (this.x <= 0) {
            this.x = App.vars.bg_width
          }
          else if (this.x >= App.vars.bg_width) {
            this.x = 0
          }
          else if (this.y <= 0) {
            this.y = App.vars.bg_height
          }
          else if (this.y >= App.vars.bg_height) {
            this.y = 0
          }
        }
        else {
          if (this.type === `bomb`) {
            this.explode()
          }

          this.remove()
        }
      }
    }
  }

  App.move_lasers = () => {
    for (let laser of App.lasers) {
      laser.do_move()
    }
  }

  App.check_lasers = () => {
    for (let laser of App.lasers) {
      laser.update_box()
      laser.check_safe_zone()

      if (laser.in_safe_zone) {
        if (App.on_safe_zone_hit(laser)) {
          if (!laser.static()) {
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
          App.warp(laser, warp, false)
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

        if (ship.charge_blocked || ship.charge_unloaded || has_static) {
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
      laser.group = App.Laser.group
      laser_objs.push(laser.to_obj())
      ship.lasers_fired += 1
      ship.lasers_fired_total += 1
      App.lasers.push(laser)
    }

    App.Laser.group += 1
    ship.last_fired = Date.now()
    let lock = lasers[0].laser_obj().lock

    if (lasers[0].type === `blade`) {
      lock = Math.max(lock || 0, lasers[0].duration || 0)
    }

    ship.laser_lock = ship.last_fired + lock

    App.emit_all(`update`, {
      type: `lasers_fired`,
      lasers: laser_objs,
    })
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

      lasers.push(laser)
    }
    else if (laser_type === `mines`) {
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
      let d_rad = App.to_radians(ship.rotation)

      // --- ADJUSTABLE OFFSET ---
      // We're shifting the center point backwards along the ship's axis to compensate
      // for the ship's origin being at its nose instead of its center.
      // Tweak this scale value until the blades look perfectly centered.
      let visual_center_offset_scale = 0.5 // Try values like 0.4, 0.6, etc.
      let offset_distance = ship.width * visual_center_offset_scale

      // This is the new, visually-correct center we'll use for calculations
      let visual_center_x = ship.x - offset_distance * Math.cos(d_rad)
      let visual_center_y = ship.y - offset_distance * Math.sin(d_rad)

      // --- Calculations are now relative to the new visual center ---
      let side = ship.width * BLADE_SIDE_SCALE
      let height = side * Math.sqrt(3) / 2
      let dist_to_vertex = (2 / 3) * height

      let vertices = []

      for (let i = 0; i < 3; i++) {
        let angle = d_rad + (i * 2 * Math.PI / 3)
        vertices.push({
          x: visual_center_x + dist_to_vertex * Math.cos(angle),
          y: visual_center_y + dist_to_vertex * Math.sin(angle),
        })
      }

      let [v1, v2, v3] = vertices

      let edge_rotation = (dx, dy) => {
        return (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360
      }

      // --- Blade 1 (between v1 and v2) ---
      let e1_mx = (v1.x + v2.x) / 2
      let e1_my = (v1.y + v2.y) / 2
      let e1_rot = edge_rotation(v2.x - v1.x, v2.y - v1.y)

      let l1 = App.Laser.build(laser_type, source, ship, e1_rot, e1_mx, e1_my)
      l1.blade_index = 1
      lasers.push(l1)

      // --- Blade 2 (between v2 and v3) ---
      let e2_mx = (v2.x + v3.x) / 2
      let e2_my = (v2.y + v3.y) / 2
      let e2_rot = edge_rotation(v3.x - v2.x, v3.y - v2.y)

      let l2 = App.Laser.build(laser_type, source, ship, e2_rot, e2_mx, e2_my)
      l2.blade_index = 2
      lasers.push(l2)

      // --- Blade 3 (between v3 and v1) ---
      let e3_mx = (v3.x + v1.x) / 2
      let e3_my = (v3.y + v1.y) / 2
      let e3_rot = edge_rotation(v1.x - v3.x, v1.y - v3.y)

      let l3 = App.Laser.build(laser_type, source, ship, e3_rot, e3_mx, e3_my)
      l3.blade_index = 3
      lasers.push(l3)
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

  App.get_laser = (type) => {
    return App.Laser.types[type]
  }

  App.pick_laser = (socket, data) => {
    let ship = socket.ak_ship

    if (!ship) {
      return
    }

    let keys = Object.keys(App.Laser.types)

    if (keys.includes(data.laser)) {
      if ((Date.now() - ship.laser_picker_date) <= App.vars.laser_picker_time) {
        ship.laser_picker_date = 0
        ship.change_laser_type(true, data.laser)
      }
    }
  }

  App.check_laser_collision = (olaser) => {
    for (let laser of App.lasers) {
      if (laser === olaser) {
        continue
      }

      if (
        (olaser.box.x1 < laser.box.x2) &&
        (olaser.box.x2 > laser.box.x1) &&
        (olaser.box.y1 < laser.box.y2) &&
        (olaser.box.y2 > laser.box.y1)
      ) {
        return laser
      }
    }
  }
}