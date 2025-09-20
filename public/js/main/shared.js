const SECOND = 1000
const SPEED_STEP = 0.05
const SPEED_STEP_REDUCE = 0.038
const BERSERK_MS = 1 * SECOND
const LASER_STEP = 1
const BLADE_ROT_SPIN = 1080
const BLADE_EASE_MS = 320
const BLADE_LEAP = 160
const RIPPLE_MIN_SEPARATION = 0.2

if ((typeof module !== `undefined`) && module.exports) {
  module.exports = (io, App) => {
    init_app_functions(App)
  }
}
else {
  init_app_functions(App)
}

function init_app_functions(App) {
  App.on_left_arrow = (ship) => {
    if (App.blading(ship)) {
      return
    }

    if (ship.confused) {
      App.turn_right(ship)
    }
    else {
      App.turn_left(ship)
    }
  }

  App.on_right_arrow = (ship) => {
    if (App.blading(ship)) {
      return
    }

    if (ship.confused) {
      App.turn_left(ship)
    }
    else {
      App.turn_right(ship)
    }
  }

  App.turn_left = (ship) => {
    if (ship.speed) {
      ship.rotation -= App.vars.rotation_step_moving
    }
    else {
      ship.rotation -= App.vars.rotation_step
    }

    App.calc_velocities(ship)
  }

  App.turn_right = (ship) => {
    if (ship.speed) {
      ship.rotation += App.vars.rotation_step_moving
    }
    else {
      ship.rotation += App.vars.rotation_step
    }

    App.calc_velocities(ship)
  }

  App.blading = (ship) => {
    return ship.blade_controls_locked
  }

  App.get_direction = (thing) => {
    let direction = ((thing.rotation / 360) % 1) * 360

    if (direction < 0) {
      direction = 360 - Math.abs(direction)
    }

    if (direction >= 360) {
      direction = 0
    }

    return direction
  }

  App.get_vector_velocities = (thing) => {
    let speed = App.full_speed(thing)
    let direction = App.get_direction(thing)
    let angle
    let x, y

    if (direction === 0) {
      x = 0
      y = -speed
      return [x, y]
    }

    if (direction === 90) {
      x = speed
      y = 0
      return [x, y]
    }

    if (direction === 180) {
      x = 0
      y = speed
      return [x, y]
    }

    if (direction === 270) {
      x = -speed
      y = 0
      return [x, y]
    }

    if ((direction > 0) && (direction < 90)) {
      angle = App.to_radians(90 - direction)
      x = Math.cos(angle) * speed
      y = - Math.sin(angle) * speed
      return [x, y]
    }

    if ((direction > 90) && (direction < 180)) {
      angle = App.to_radians(direction - 90)
      x = Math.cos(angle) * speed
      y = Math.sin(angle) * speed
      return [x, y]
    }

    if ((direction > 180) && (direction < 270)) {
      angle = App.to_radians(270 - direction)
      x = - Math.cos(angle) * speed
      y = Math.sin(angle) * speed
      return [x, y]
    }

    if ((direction > 270) && (direction < 360)) {
      angle = App.to_radians(direction - 270)
      x = - Math.cos(angle) * speed
      y = - Math.sin(angle) * speed
      return [x, y]
    }
  }

  App.to_radians = (degrees) => {
    return degrees * (Math.PI / 180)
  }

  App.full_speed = (thing) => {
    if (!thing.speed) {
      return 0
    }

    if (thing.slowdown) {
      return (thing.speed * thing.slowdown) + thing.boost
    }

    return thing.speed + thing.boost
  }

  App.calc_velocities = (thing) => {
    let velocities = App.get_vector_velocities(thing)
    thing.vx = velocities[0]
    thing.vy = velocities[1]
  }

  App.random_int = (min, max) => {
    return App.random_number({min, max})
  }

  App.random_number = (args = {}) => {
    let def_args = {
      exclude: [],
    }

    App.def_args(def_args, args)

    let rand_fn = args.rand || App.rand || Math.random

    if (args.exclude.length > 0) {
      let available = []

      for (let i = args.min; i <= args.max; i++) {
        if (!args.exclude.includes(i)) {
          available.push(i)
        }
      }

      if (available.length === 0) {
        return
      }

      let random_index = Math.floor(rand_fn() * available.length)

      return available[random_index]
    }

    return Math.floor(rand_fn() * (args.max - args.min + 1) + args.min)
  }

  App.chance = (percentage) => {
    return App.random_int(1, 100) <= percentage
  }

  App.hash_seed = (seed) => {
    if ((seed === undefined) || (seed === null)) {
      App.error(`Invalid seed`)
      return
    }

    let s = 2166136261
    let str = String(seed)

    for (let i = 0; i < str.length; i++) {
      s ^= str.charCodeAt(i)
      s = Math.imul(s, 16777619)
    }

    return s >>> 0
  }

  App.create_rng = (seed) => {
    let state = App.hash_seed(seed) || 0

    return () => {
      state = (state + 0x6D2B79F5) >>> 0

      let t = state
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= Math.imul(t ^ (t >>> 7), t | 61)
      t ^= (t >>> 14)

      return (t >>> 0) / 4294967296
    }
  }

  App.seed_rng = (seed) => {
    App.rand = App.create_rng(seed)
  }

  App.clear_rng = () => {
    App.rand = undefined
  }

  App.randnum = () => {
    let rand_fn = App.rand || Math.random
    return rand_fn()
  }

  App.shuffle_array = (array) => {
    let copy = array.slice()

    for (let i = copy.length - 1; i > 0; i--) {
      let j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]]
    }

    return copy
  }

  App.create_debouncer = (func, delay) => {
    if (typeof func !== `function`) {
      App.error(`Invalid debouncer function`)
      return
    }

    if ((typeof delay !== `number`) || (delay < 1)) {
      App.error(`Invalid debouncer delay`)
      return
    }

    let timer
    let obj = {}

    function clear() {
      clearTimeout(timer)
      timer = undefined
    }

    function run(...args) {
      func(...args)
    }

    obj.call = (...args) => {
      clear()

      timer = setTimeout(() => {
        run(...args)
      }, delay)
    }

    obj.call_2 = (...args) => {
      if (timer) {
        return
      }

      obj.call(args)
    }

    obj.now = (...args) => {
      clear()
      run(...args)
    }

    obj.cancel = () => {
      clear()
    }

    return obj
  }

  App.def_args = (def, args) => {
    for (let key in def) {
      if ((args[key] === undefined) && (def[key] !== undefined)) {
        args[key] = def[key]
      }
    }
  }

  App.increase_speed = (ship) => {
    if (ship.speed < ship.max_speed) {
      ship.speed += ship.max_speed * SPEED_STEP
      App.calc_velocities(ship)
    }
  }

  App.decrease_speed = (ship) => {
    let reverse = ship.down_arrow
    let og_speed = ship.speed
    let speed = og_speed

    if (reverse) {
      speed -= ship.max_speed * SPEED_STEP_REDUCE

      if (speed < -ship.max_speed) {
        speed = -ship.max_speed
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
      ship.speed = speed
      App.calc_velocities(ship)
    }
  }

  App.ship_accel = (ship) => {
    if (ship.up_arrow) {
      if (App.blading(ship)) {
        return true
      }

      App.increase_speed(ship)
    }
    else {
      if (App.blading(ship)) {
        return true
      }

      App.decrease_speed(ship)
    }

    return false
  }

  App.move_laser = (laser) => {
    let now = Date.now()

    if (![`charge`, `mines`].includes(laser.type) && (laser.type !== laser.ship.laser_type)) {
      // If a blade is being culled early (e.g., player switched laser type), make sure to unlock controls
      if (laser.type === `blade`) {
        let ship = laser.ship

        if (ship && ship.visible) {
          // restore orientation to origin if set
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

      return App.remove_laser(laser, 1)
    }

    if (App.is_static(laser)) {
      if ((now - laser.date) >= laser.duration) {
        if (laser.type === `blade`) {
          // Only the first (master) blade laser performs cleanup to avoid triple execution
          if (laser.blade_index === 1) {
            let ship = laser.ship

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

        return App.remove_laser(laser, 2)
      }

      if (laser.type === `flame`) {
        laser.reposition_flame()
      }
      else if (laser.type === `blade`) {
        if (laser.ship && laser.ship.visible) {
          let ship = laser.ship
          let is_master = laser.blade_index === 1
          // Only one (master) blade laser performs movement / rotation updates each tick.
          if (is_master) {
            // During blade duration, ship auto-rotates while leaping forward along original heading
            if (!ship.blade_until) {
              ship.blade_until = laser.date + laser.duration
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

              let total = laser.duration || 1
              let elapsed = Math.max(0, Math.min(total, now - laser.date))
              let p = total > 0 ? elapsed / total : 1
              let target_px = ship.blade_origin_x + (ship.blade_end_x - ship.blade_origin_x) * p
              let target_py = ship.blade_origin_y + (ship.blade_end_y - ship.blade_origin_y) * p
              let mx = target_px - ship.x
              let my = target_py - ship.y

              App.move(ship, [mx, my])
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

          let d_rad = App.to_radians(ship.rotation)
          let f_x = Math.cos(d_rad)
          let f_y = Math.sin(d_rad)
          let s_x = -Math.sin(d_rad)
          let s_y = Math.cos(d_rad)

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

          if (!laser.blade_index) {
            laser.blade_index = 1
          }

          if (laser.blade_index === 1) {
            laser.x = (x_top + x_bl) / 2
            laser.y = (y_top + y_bl) / 2
            laser.rotation = edge_rotation(x_bl - x_top, y_bl - y_top)
          }
          else if (laser.blade_index === 2) {
            laser.x = (x_bl + x_br) / 2
            laser.y = (y_bl + y_br) / 2
            laser.rotation = edge_rotation(x_br - x_bl, y_br - y_bl)
          }
          else if (laser.blade_index === 3) {
            laser.x = (x_br + x_top) / 2
            laser.y = (y_br + y_top) / 2
            laser.rotation = edge_rotation(x_top - x_br, y_top - y_br)
          }
        }
      }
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
          // Find the perpendicular push vector
          let perp_vx = (-vy / speed) * laser.ripple_amplitude
          let perp_vy = (vx / speed) * laser.ripple_amplitude
          let half_cycle = laser.ripple_cycle / 2

          // Add minimum separation offset to prevent lasers from getting too close
          let min_separation = laser.ripple_amplitude * RIPPLE_MIN_SEPARATION
          let separation_offset_vx = (-vy / speed) * min_separation
          let separation_offset_vy = (vx / speed) * min_separation

          if (laser.mode === 1) {
            if (laser.ripple_counter < half_cycle) {
              final_vx = vx + perp_vx + separation_offset_vx
              final_vy = vy + perp_vy + separation_offset_vy
            }
            else {
              final_vx = vx - perp_vx + separation_offset_vx
              final_vy = vy - perp_vy + separation_offset_vy
            }
          }
          else if (laser.mode === 2) {
            if (laser.ripple_counter < half_cycle) {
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
        laser.ripple_counter = (laser.ripple_counter + 1) % laser.ripple_cycle

        vx = final_vx
        vy = final_vy
      }

      // Apply chaotic movement for spore shards
      if (laser.type === `spores`) {
        if (!laser.berserk_until) {
          // Initialize 1s berserk window with random spin and drift
          laser.berserk_until = laser.date + BERSERK_MS
          laser.spin_speed = ((240 + Math.random() * (420 - 240))) * (App.chance(0.5) ? 1 : -1) // deg/sec
          let drift_speed = 1.2 + Math.random() * (2.2 - 1.2) // additive drift per tick base
          let drift_angle = Math.random() * 360
          let dr = App.to_radians(drift_angle)
          laser.drift_vx = Math.sin(dr) * drift_speed
          laser.drift_vy = -Math.cos(dr) * drift_speed
        }

        // Autorotate around its point
        let dt = Math.min(60, now - (laser.last_tick || now)) // ms
        laser.last_tick = now
        laser.rotation = (laser.rotation + (laser.spin_speed * (dt / 1000))) % 360

        // Random walk drift changes a bit each tick
        let jitter = 0.35
        laser.drift_vx += (Math.random() * 2 - 1) * jitter
        laser.drift_vy += (Math.random() * 2 - 1) * jitter

        // Slightly clamp drift magnitude
        let dv = Math.hypot(laser.drift_vx, laser.drift_vy)
        if (dv > 3.2) {
          laser.drift_vx *= 3.2 / dv
          laser.drift_vy *= 3.2 / dv
        }

        // Mix base velocity with drift
        vx = vx + laser.drift_vx
        vy = vy + laser.drift_vy

        // After berserk window, gradually damp the drift
        if (now > laser.berserk_until) {
          laser.drift_vx *= 0.90
          laser.drift_vy *= 0.90
        }
      }

      App.move(laser, [vx, vy])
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
        laser.explode()
      }

      App.remove_laser(laser, 3)
    }
  }

  App.remove_laser = (laser, num) => {
    App.lasers = App.lasers.filter(x => x !== laser)
  }

  App.is_static = (laser) => {
    return [`flame`, `mines`, `blade`].includes(laser.type)
  }

  App.move = (thing, vels) => {
    if (vels) {
      thing.x += vels[0]
      thing.y += vels[1]
    }
    else {
      thing.x += thing.vx
      thing.y += thing.vy
    }
  }
}