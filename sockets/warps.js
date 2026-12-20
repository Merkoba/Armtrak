const MINUTE = 60 * 1000
const WARP_DELAY = 5 * MINUTE
const WARP_HEALTH = 300
const RIFT_DEFAULT_TIME = 16000
const RIFT_GRACE_MS = 1500
const RIFT_EXIT_ANIM_MS = 850
const RIFT_DIRS = [`up`, `right`, `down`, `left`]

// Signal Echo is played on the client but judged here: the server owns the patterns,
// checks every press, and decides the outcome. No mistakes are allowed
const ECHO_LENGTHS = [6, 7]

// Playback timing shared with the client (sent in rift_enter) so both sides agree on
// when a round's pattern has finished playing and input may start
const ECHO_TIMING = {
  lead_ms: 350,
  next_lead_ms: 700,
  lit_ms: 300,
  gap_ms: 100,
}

// Presses may arrive this much before the computed end of playback (timer jitter)
const ECHO_INPUT_SLACK_MS = 120

// Short unlock flash on the client before the Laser Picker opens
const RIFT_WIN_PAUSE_MS = 380

let next_rift_id = 1

// Pick a random sequence of directions, avoiding 3 identical directions in a row
function random_dir_sequence(App, length) {
  let seq = []

  for (let i = 0; i < length; i++) {
    let pool = RIFT_DIRS

    if ((i >= 2) && (seq[i - 1] === seq[i - 2])) {
      pool = RIFT_DIRS.filter(d => d !== seq[i - 1])
    }

    seq.push(pool[App.random_int(0, pool.length - 1)])
  }

  return seq
}

// How long the client takes to play a pattern of this length after the given lead-in
function echo_playback_ms(length, lead_ms) {
  return lead_ms + (length * (ECHO_TIMING.lit_ms + ECHO_TIMING.gap_ms))
}

module.exports = (io, App) => {
  App.warps = []
  App.RIFT_GRACE_MS = RIFT_GRACE_MS
  App.RIFT_EXIT_ANIM_MS = RIFT_EXIT_ANIM_MS
  App.RIFT_WIN_PAUSE_MS = RIFT_WIN_PAUSE_MS
  App.ECHO_LENGTHS = ECHO_LENGTHS
  App.ECHO_TIMING = ECHO_TIMING
  App.echo_playback_ms = echo_playback_ms

  App.Warp = class extends App.Thing {
    constructor(n) {
      super()
      this.name = `Warp ${n}`
      this.number = n
      let coords = App.get_random_coords()
      this.x = coords[0]
      this.y = coords[1]
      this.width = App.vars.warp_size
      this.height = App.vars.warp_size
      this.health = WARP_HEALTH
      this.max_health = WARP_HEALTH
      this.active = true
      this.destroyer = null
      this.destroyer_username = null
      this.deadly = false
      this.destroyed = 0
      this.warps = 0
      this.changed = true
      this.coords()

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
      return {
        name: this.name,
        number: this.number,
        x: this.x,
        y: this.y,
        rx: this.rx,
        ry: this.ry,
        width: this.width,
        height: this.height,
        health: this.health,
        max_health: this.max_health,
        active: this.active,
        deadly: this.deadly,
        destroyer_username: this.destroyer_username,
      }
    }

    coords() {
      let [rx, ry] = App.get_far_coords(this, 500, 500)
      this.rx = rx
      this.ry = ry
    }

    reset() {
      let coords = App.get_far_coords(this, 500, App.vars.warp_size)
      this.x = coords[0]
      this.y = coords[1]
      this.health = WARP_HEALTH
      this.active = true
      this.destroyer = null
      this.destroyer_username = null
      this.deadly = false
      this.coords()
    }

    on_destroy(ship) {
      this.health = 0
      this.active = false
      this.destroyed += 1
      this.destroyer = ship
      this.destroyer_username = ship.username
      this.deadly = [`confusion`].includes(ship.laser_type)

      App.emit_all(`update`, {
        type: `warp_destroyed`,
        ship: ship.to_obj(),
        warps: App.warp_objs(),
        warp: this.to_obj(),
      })

      if (App.warps.every(w => w.health === 0) && App.warps.every(w => w.destroyer === ship)) {
        App.emit_all(`update`, {
          type: `all_warps_destroyed`,
          ship: ship.to_obj(),
        })
      }

      ship.warps_broken = (ship.warps_broken || 0) + 1
      App.check_record?.(ship, `warps`, ship.warps_broken)

      // Destroying a warp always grants one predictable upgrade; the Laser Picker
      // is earned instead by surviving the pocket dimension when flying into a warp
      ship.upgrade()
    }
  }

  App.start_warps = () => {
    for (let n = 1; n <= App.vars.num_warps; n++) {
      App.warps.push(new App.Warp(n))
    }
  }

  // Relocate every warp. A reset picks the warp's destination against where the other
  // warps are at that moment, and the ones after it in the list haven't moved yet, so a
  // destination could end up on top of a warp that moved there later (about 1 in 30
  // cycles). Ships warping there fell straight into that second warp, a deadly one killed
  // them on arrival. Destinations are picked again once every warp is in its final place
  App.move_warps = () => {
    for (let warp of App.warps) {
      warp.reset()
    }

    for (let warp of App.warps) {
      warp.coords()
    }
  }

  App.start_warp_loop = () => {
    function move() {
      App.safe_run(`warp`, () => {
        App.move_warps()

        App.emit_all(`update`, {
          type: `warps_moved`,
          warps: App.warp_objs(),
        })
      })

      setTimeout(() => {
        move()
      }, WARP_DELAY)
    }

    move()
  }

  App.at_warp = (thing) => {
    // Ensure the thing has a bounding box before checking
    if (!thing.box) {
      return null
    }

    let warp_size = App.vars.warp_size
    let half_size = warp_size / 2

    for (let warp of App.warps) {
      let warp_box = {
        x1: warp.x - half_size,
        x2: warp.x + half_size,
        y1: warp.y - half_size,
        y2: warp.y + half_size,
      }

      if (App.thing_overlaps_box(thing, warp_box)) {
        return warp
      }
    }

    return null
  }

  // Decide whether a ship flying through an active warp slips into the pocket dimension
  App.should_enter_rift = (ship, warp) => {
    if (!ship || !warp || !warp.active || ship.is_bot || ship.afk || ship.in_rift || ship.skull || ship.destroyed) {
      return false
    }

    if (!ship.get_socket()) {
      return false
    }

    let chance = Number(App.vars.warp_rift_chance) || 0

    if (chance <= 0) {
      return false
    }

    let cooldown = (Number(App.vars.warp_rift_cooldown_seconds) || 0) * 1000

    if ((cooldown > 0) && ship.last_rift_date && ((Date.now() - ship.last_rift_date) < cooldown)) {
      return false
    }

    return App.random_int(1, 100) <= chance
  }

  // Pull a ship out of arena time into a pocket-dimension trial, locking in the warp's
  // exit coordinates so the destination survives even if the warp moves or is destroyed
  App.enter_rift = (ship, warp = null, options = {}) => {
    if (!ship || ship.destroyed || ship.in_rift) {
      return false
    }

    if (ship.afk && !options.force) {
      return false
    }

    let socket = ship.get_socket()

    if (!socket) {
      return false
    }

    // Clear AFK cleanly when an admin forces an AFK pilot into a rift
    if (ship.afk) {
      ship.afk = false

      App.emit(socket, `update`, {
        type: `afk_off`,
      })
    }

    let exit_x = Number.isFinite(options.exit_x) ? options.exit_x : warp?.rx
    let exit_y = Number.isFinite(options.exit_y) ? options.exit_y : warp?.ry

    if (!Number.isFinite(exit_x) || !Number.isFinite(exit_y)) {
      let [rx, ry] = App.get_far_coords(ship, 500, 500)
      exit_x = rx
      exit_y = ry
    }

    let now = Date.now()
    let duration = Number(App.vars.warp_rift_time) || RIFT_DEFAULT_TIME
    let id = next_rift_id
    next_rift_id += 1

    // Freeze the ship completely in time: hide from the arena and clear transient weapons/state
    ship.remove_attached_lasers()
    ship.laser_charge = 0
    ship.laser_charging = false
    ship.laser_burst = null
    ship.about_to_explode = false
    ship.boom_charge = 0
    ship.boom_charging = false
    ship.burning = false
    ship.burner = null
    ship.boost = 0
    ship.speed = 0
    ship.vx = 0
    ship.vy = 0
    ship.reset_arrows(true)

    // The client hides any open picker on entry, so close its window here too; otherwise a
    // pick_laser sent mid-trial could still swap lasers without solving the rift
    ship.laser_picker_date = 0

    ship.visible = false
    ship.in_rift = true

    if (!options.force) {
      ship.last_rift_date = now
    }

    let rounds = ECHO_LENGTHS.map(length => random_dir_sequence(App, length))

    ship.rift = {
      id,
      phase: `trial`,
      // Server-side Signal Echo state: only the current round's pattern is ever sent
      echo: {
        rounds,
        round: 0,
        index: 0,
        input_at: now + echo_playback_ms(rounds[0].length, ECHO_TIMING.lead_ms) - ECHO_INPUT_SLACK_MS,
      },
      picker_at: 0,
      exit_x,
      exit_y,
      warp_name: warp ? warp.name : `Warp`,
      started_at: now,
      deadline: now + duration + RIFT_GRACE_MS,
      exit_at: 0,
      won: false,
      apply_confusion: false,
      laser: ``,
      kept: false,
      reason: ``,
    }

    if (warp) {
      warp.warps += 1
    }

    App.emit(socket, `update`, {
      type: `rift_enter`,
      id,
      duration,
      pattern: rounds[0],
      lengths: ECHO_LENGTHS,
      timing: ECHO_TIMING,
      exit_x,
      exit_y,
      warp_name: ship.rift.warp_name,
    })

    App.emit_all(`update`, {
      type: `rift_entered`,
      username: ship.username,
      x: warp ? warp.x : ship.x,
      y: warp ? warp.y : ship.y,
    })

    return true
  }

  // Return the ship whose active Signal Echo trial this socket message targets, if any
  function trial_ship(socket, data) {
    let ship = socket?.ak_ship

    if (!ship || !ship.in_rift || !ship.rift || (ship.rift.phase !== `trial`)) {
      return null
    }

    if (!data || (data.id !== ship.rift.id)) {
      return null
    }

    return ship
  }

  // Judge one Signal Echo arrow press. Any wrong press (or one sent before the pattern
  // finished playing, which only a tampered client can do) fails the trial on the spot
  App.on_rift_press = (socket, data) => {
    let ship = trial_ship(socket, data)

    if (!ship) {
      return
    }

    let echo = ship.rift.echo
    let now = Date.now()
    let pattern = echo.rounds[echo.round]

    if ((now < echo.input_at) || (data.dir !== pattern[echo.index])) {
      App.begin_rift_exit(ship, {won: false, confused: true, reason: `echo`})
      return
    }

    echo.index += 1

    if (echo.index < pattern.length) {
      return
    }

    echo.round += 1
    echo.index = 0

    // Every round matched: hold briefly for the client's unlock flash, then open the picker
    if (echo.round >= echo.rounds.length) {
      ship.rift.phase = `unlocked`
      ship.rift.won = true
      ship.rift.picker_at = now + RIFT_WIN_PAUSE_MS
      return
    }

    let next = echo.rounds[echo.round]
    echo.input_at = now + echo_playback_ms(next.length, ECHO_TIMING.next_lead_ms) - ECHO_INPUT_SLACK_MS

    App.emit(socket, `update`, {
      type: `rift_round`,
      id: ship.rift.id,
      round: echo.round,
      pattern: next,
    })
  }

  // The player chose to leave the trial early (Esc / Exit button)
  App.on_rift_abort = (socket, data) => {
    let ship = trial_ship(socket, data)

    if (ship) {
      App.begin_rift_exit(ship, {won: false, confused: true, reason: `woke`})
    }
  }

  // Lift the Laser Picker over the suspended rift after a won trial
  function open_rift_picker(ship, now) {
    let picker_ms = Number(App.vars.laser_picker_time) || 12000
    ship.rift.phase = `picker`
    ship.rift.deadline = now + picker_ms + RIFT_GRACE_MS
    ship.pick_laser(true)
  }

  // Handle dismissing or keeping the current laser after winning a rift trial
  App.on_rift_dismiss = (socket, data) => {
    let ship = socket?.ak_ship

    if (!ship || !ship.in_rift || !ship.rift || (ship.rift.phase !== `picker`)) {
      return
    }

    if (data && data.id && (data.id !== ship.rift.id)) {
      return
    }

    ship.laser_picker_date = 0
    App.begin_rift_exit(ship, {won: true, confused: false, kept: true})
  }

  // Move the ship to its saved warp exit coordinates and play the brief materialization
  // transition while still untouchable, before snapping back into the live arena
  App.begin_rift_exit = (ship, {won = false, confused = false, laser = ``, kept = false, reason = ``} = {}) => {
    if (!ship || !ship.in_rift || !ship.rift || (ship.rift.phase === `exiting`)) {
      return
    }

    let rift = ship.rift

    // The exit was saved on the way in, and the warps may have moved since. Coming out
    // on top of one meant warping again right away, or dying to a deadly one
    if (App.near_other_warp(rift.exit_x, rift.exit_y) || App.near_safe_zone(rift.exit_x, rift.exit_y)) {
      let [x, y] = App.get_far_coords({x: rift.exit_x, y: rift.exit_y}, 0, 500)
      rift.exit_x = x
      rift.exit_y = y
    }

    ship.x = rift.exit_x
    ship.y = rift.exit_y
    ship.rotation = App.random_int(0, 359)
    ship.speed = 0
    ship.calc_velocities()
    ship.update_box()
    ship.check_safe_zone()

    rift.phase = `exiting`
    rift.won = Boolean(won)
    rift.apply_confusion = Boolean(confused)
    rift.laser = laser || ``
    rift.kept = Boolean(kept)
    rift.reason = reason || ``
    rift.exit_at = Date.now() + RIFT_EXIT_ANIM_MS

    let socket = ship.get_socket()

    if (socket) {
      App.emit(socket, `update`, {
        type: `rift_exiting`,
        id: rift.id,
        x: rift.exit_x,
        y: rift.exit_y,
        won: rift.won,
        confused: rift.apply_confusion,
        laser: rift.laser,
        kept: rift.kept,
        reason: rift.reason,
        duration: RIFT_EXIT_ANIM_MS,
      })
    }

    App.emit_all(`update`, {
      type: `rift_materialize`,
      username: ship.username,
      x: rift.exit_x,
      y: rift.exit_y,
      won: rift.won,
      laser: rift.laser,
      duration: RIFT_EXIT_ANIM_MS,
    })
  }

  // Finalize the rift exit: reveal the ship in the arena and apply confusion if failed
  App.finish_rift_exit = (ship) => {
    if (!ship || !ship.in_rift || !ship.rift) {
      return
    }

    let rift = ship.rift
    let x = rift.exit_x
    let y = rift.exit_y
    let won = rift.won
    let confused = rift.apply_confusion
    let laser = rift.laser
    let kept = rift.kept
    let reason = rift.reason

    ship.in_rift = false
    ship.rift = null
    ship.visible = true
    ship.last_input_date = Date.now()
    ship.protect()

    if (confused) {
      ship.confuse()
    }

    let socket = ship.get_socket()

    if (socket) {
      App.emit(socket, `update`, {
        type: `rift_exit`,
        ship: ship.to_obj(),
        x,
        y,
        won,
        confused,
        laser,
        kept,
        reason,
      })
    }
  }

  // Advance rift timeouts and exit materialization timers inside the main simulation loop
  App.check_rifts = () => {
    let now = Date.now()

    for (let ship of App.ships) {
      if (!ship.in_rift || !ship.rift) {
        continue
      }

      let rift = ship.rift

      if (rift.phase === `exiting`) {
        if (now >= rift.exit_at) {
          App.finish_rift_exit(ship)
        }
      }
      else if (((rift.phase === `picker`) || (rift.phase === `unlocked`)) && ship.skull) {
        ship.laser_picker_date = 0
        App.begin_rift_exit(ship, {won: true, confused: false, kept: true})
      }
      else if (rift.phase === `unlocked`) {
        if (now >= rift.picker_at) {
          open_rift_picker(ship, now)
        }
      }
      else if (now >= rift.deadline) {
        if (rift.phase === `trial`) {
          App.begin_rift_exit(ship, {won: false, confused: true, reason: `timeout`})
        }
        else if (rift.phase === `picker`) {
          ship.laser_picker_date = 0
          App.begin_rift_exit(ship, {won: true, confused: false, kept: true})
        }
      }
    }
  }

  App.warp = (ship, warp, feedback = true) => {
    if (!warp.active) {
      return false
    }

    if (feedback && App.should_enter_rift(ship, warp)) {
      return App.enter_rift(ship, warp)
    }

    ship.x = warp.rx
    ship.y = warp.ry
    ship.rotation = App.random_int(0, 359)
    ship.calc_velocities()
    ship.update_box()

    if (feedback) {
      let socket = ship.get_socket()

      if (socket) {
        App.emit(socket, `update`, {
          type: `warp`,
          x: ship.x,
          y: ship.y,
        })
      }
    }

    warp.warps += 1
    return true
  }

  App.warp_laser = (laser, warp) => {
    if (!warp.active) {
      return false
    }

    laser.x = warp.rx
    laser.y = warp.ry
    laser.course_seq = (laser.course_seq || 0) + 1
    laser.calc_velocities()

    // Refresh a spore's range and launch surge on exit (up to twice) so warp ambushes burst out strong
    if (laser.type === `spores`) {
      laser.warps = (laser.warps || 0) + 1
      laser.seek_turn = 0
      laser.seeking = false

      if (laser.warps <= 2) {
        laser.distance = Math.min(laser.distance, Math.floor((laser.max_distance || 130) * 0.2))
        laser.spore_step = 0
      }
    }

    laser.update_box()
    warp.warps += 1
    return true
  }

  App.on_warp_hit = (laser, warp) => {
    if (!warp.active) {
      return
    }

    warp.health -= laser.get_dmg()

    // Warps are targets too, shooting them used to count as missing
    if (laser.fueled()) {
      laser.ship.credit_melee_hit(laser)
    }
    else {
      laser.ship.register_hit()
    }

    if (warp.health > 0) {
      App.emit_all(`update`, {
        type: `warp_hit`,
        ship: laser.ship.to_obj(),
        warps: App.warp_objs(),
        warp: warp.to_obj(),
      })
    }
    else {
      warp.on_destroy(laser.ship)
    }
  }

  App.get_nearby_warps = (target_ship, threshold) => {
    let target = {
      x: target_ship.x,
      y: target_ship.y,
      size: target_ship.width,
    }

    return App.warps.filter(warp => {
      let other = {
        x: warp.x,
        y: warp.y,
        size: App.vars.warp_size,
      }

      let distance = App.calc_edge_distance(target, other)
      return distance <= threshold
    })
  }

  App.warp_objs = () => {
    let objs = []

    for (let warp of App.warps) {
      objs.push(warp.to_obj())
    }

    return objs
  }

  // Whether a point is too close to any warp other than the excluded one,
  // so warps don't overlap each other and destinations don't dump ships into another warp
  App.near_other_warp = (x, y, exclude = null) => {
    if (!Array.isArray(App.warps)) {
      return false
    }

    let margin = App.vars.warp_size * 1.5

    for (let warp of App.warps) {
      if ((warp === exclude) || (exclude && (warp.number === exclude.number))) {
        continue
      }

      if ((Math.abs(x - warp.x) < margin) && (Math.abs(y - warp.y) < margin)) {
        return true
      }
    }

    return false
  }

  // Bounce a ship off a destroyed (non-deadly) warp and snap it strictly outside the
  // warp's box along the nearest face, reflecting only velocity components heading into
  // the warp. Without snapping and outward-only reflection, a ship that fails to clear
  // the warp (or gets pushed inside) stayed trapped bouncing inside it forever
  App.warp_bounce = (ship, warp) => {
    let half_x = warp.width / 2
    let half_y = warp.height / 2
    let ship_hx = ship.box ? (ship.box.x2 - ship.box.x1) / 2 : ship.width / 4
    let ship_hy = ship.box ? (ship.box.y2 - ship.box.y1) / 2 : ship.height / 4
    let clear_x = half_x + ship_hx
    let clear_y = half_y + ship_hy
    let push = 2
    let corner_threshold = 5
    let delta_x = ship.x - warp.x
    let delta_y = ship.y - warp.y
    let pen_x = clear_x - Math.abs(delta_x)
    let pen_y = clear_y - Math.abs(delta_y)
    let sx = delta_x !== 0 ? delta_x > 0 ? 1 : -1 : ship.vx < 0 ? 1 : -1
    let sy = delta_y !== 0 ? delta_y > 0 ? 1 : -1 : ship.vy < 0 ? 1 : -1

    // Actual travel direction (reversing flips the heading by 180°)
    let direction = ship.speed < 0 ? App.normalize_angle(ship.rotation + 180) : ship.rotation
    let rad = App.to_radians(direction)
    let tx = Math.sin(rad)
    let ty = -Math.cos(rad)

    let is_corner = (pen_x > 0) && (pen_y > 0) && (pen_x < corner_threshold) && (pen_y < corner_threshold)

    if (is_corner) {
      ship.x = warp.x + (sx * (clear_x + push))
      ship.y = warp.y + (sy * (clear_y + push))

      if ((tx * sx) < 0) {
        tx = -tx
      }

      if ((ty * sy) < 0) {
        ty = -ty
      }
    }
    else if (pen_x <= pen_y) {
      ship.x = warp.x + (sx * (clear_x + push))

      if ((tx * sx) < 0) {
        tx = -tx
      }
    }
    else {
      ship.y = warp.y + (sy * (clear_y + push))

      if ((ty * sy) < 0) {
        ty = -ty
      }
    }

    ship.rotation = App.normalize_angle((Math.atan2(tx, -ty) * 180) / Math.PI)
    ship.speed = Math.max(Math.abs(ship.speed), App.vars.min_max_speed / 2)
    ship.calc_velocities()
    App.wrap_coords(ship)
    ship.update_box()
    ship.check_safe_zone()
  }

  // Reflect a moving laser off a destroyed warp using the shared box math:
  // respects hitbox margins, swept face entry, and outward-only reflection
  App.bounce_from_warp = (warp, laser) => {
    let hx = laser.box ? (laser.box.x2 - laser.box.x1) / 2 : (laser.width || 0) / 4
    let hy = laser.box ? (laser.box.y2 - laser.box.y1) / 2 : (laser.height || 0) / 4
    let drift_vx = laser.type === `spores` ? laser.drift_vx || 0 : 0
    let drift_vy = laser.type === `spores` ? laser.drift_vy || 0 : 0

    let hit = App.reflect_off_box(
      laser.x,
      laser.y,
      laser.vx,
      laser.vy,
      warp.x,
      warp.y,
      warp.width / 2,
      warp.height / 2,
      hx,
      hy,
      laser.prev_x,
      laser.prev_y,
      drift_vx,
      drift_vy,
    )

    if (!hit) {
      return
    }

    laser.x = hit.x
    laser.y = hit.y
    laser.vx = hit.vx
    laser.vy = hit.vy

    if (laser.type === `spores`) {
      laser.drift_vx = hit.drift_vx
      laser.drift_vy = hit.drift_vy
      laser.seek_turn = 0
      laser.seeking = false
    }
    else {
      laser.rotation = hit.rotation
    }

    if (hit.reflected) {
      laser.hits += 1
    }

    laser.course_seq = (laser.course_seq || 0) + 1

    if (laser.type === `ripple`) {
      laser.sync_ripple_wave()
    }

    App.wrap_coords(laser)
    laser.update_box()
    laser.check_safe_zone()
  }
}