const MIN_VEL_LASER = 0.05
const COLOR_DELAY = 200
const LASER_THRESHOLD = 80
const INTERPOLATION_FACTOR_LASER = 0.3
const INTERPOLATION_FACTOR_POSITION = 0.25
const LASER_SNAP_THRESHOLD = 120
const ROTATION_SNAP_THRESHOLD = 30
const RIPPLE_STEP_LERP = 0.15
const RIPPLE_JITTER_STEPS = 18
const RIPPLE_RAY_TOLERANCE = 12
const RIPPLE_EXTRAPOLATION_GRACE = 15
const SPORE_JITTER_STEPS = 18
const SPORE_CATCHUP_STEPS = 4
const SPORE_EXTRAPOLATION_GRACE = 15
const LOCAL_REFLECT_GRACE_MS = 350

// Wrap a single world coordinate into [0, size)
function wrap_coord(v, size) {
  if (!size) {
    return v
  }

  return ((v % size) + size) % size
}

// Recover the straight centerline point behind a ripple bolt's current wave offset
function ripple_center_from_data(data, mw, mh) {
  if (!App.ripple_center) {
    return [data.x, data.y]
  }

  return App.ripple_center(data.x, data.y, data.base_vx, data.base_vy, data.ripple_step, data.mode, mw, mh)
}

// Apply destroyed-warp reflection to a spore simulator step so lookahead and loop ticks stay aligned
function apply_spore_warp_reflect(laser, mw, mh, now) {
  let bvx = laser.sim_base_vx !== undefined ? laser.sim_base_vx : laser.base_vx || 0
  let bvy = laser.sim_base_vy !== undefined ? laser.sim_base_vy : laser.base_vy || 0

  let warp_hit = reflect_off_destroyed_warps(
    laser.sim_x,
    laser.sim_y,
    bvx,
    bvy,
    laser.width,
    laser.height,
    laser.prev_sim_x,
    laser.prev_sim_y,
    laser.sim_drift_vx,
    laser.sim_drift_vy,
  )

  if (!warp_hit) {
    return
  }

  laser.sim_x = wrap_coord(warp_hit.x, mw)
  laser.sim_y = wrap_coord(warp_hit.y, mh)
  laser.base_vx = warp_hit.vx
  laser.base_vy = warp_hit.vy
  laser.sim_base_vx = warp_hit.vx
  laser.sim_base_vy = warp_hit.vy
  laser.sim_drift_vx = warp_hit.drift_vx
  laser.sim_drift_vy = warp_hit.drift_vy
  laser.seek_turn = 0
  laser.seeking = false
  laser.vx = warp_hit.vx + warp_hit.drift_vx
  laser.vy = warp_hit.vy + warp_hit.drift_vy
  laser.local_course_seq = (laser.local_course_seq ?? laser.course_seq ?? 0) + 1
  laser.local_reflect_time = now
}

// Initialize or reset a spore's deterministic simulator with optional lag catch-up
// plus one lookahead tick so sub-frame interpolation glides smoothly between ticks
function init_spore_sim(laser, data, mw, mh, now = Date.now(), catchup_steps = 0, keep_frac = false) {
  let x = data.x
  let y = data.y
  let bvx = data.base_vx || 0
  let bvy = data.base_vy || 0
  let dvx = data.drift_vx || 0
  let dvy = data.drift_vy || 0
  let rng = data.rng_state || 0
  let step = data.spore_step || 0
  let seek_turn = data.seek_turn || 0
  laser.seek_turn = seek_turn

  for (let i = 0; i < catchup_steps; i++) {
    let cur = App.step_spore(bvx, bvy, dvx, dvy, rng, step, seek_turn)
    laser.prev_sim_x = x
    laser.prev_sim_y = y
    laser.sim_x = wrap_coord(x + cur.vx, mw)
    laser.sim_y = wrap_coord(y + cur.vy, mh)
    laser.sim_base_vx = cur.base_vx
    laser.sim_base_vy = cur.base_vy
    laser.sim_drift_vx = cur.drift_vx
    laser.sim_drift_vy = cur.drift_vy
    apply_spore_warp_reflect(laser, mw, mh, now)
    x = laser.sim_x
    y = laser.sim_y
    bvx = laser.sim_base_vx
    bvy = laser.sim_base_vy
    dvx = laser.sim_drift_vx
    dvy = laser.sim_drift_vy
    rng = cur.rng_state
    step = cur.spore_step
    seek_turn = laser.seek_turn || 0
  }

  let next = App.step_spore(bvx, bvy, dvx, dvy, rng, step, seek_turn)
  laser.prev_sim_x = x
  laser.prev_sim_y = y
  laser.sim_x = wrap_coord(x + next.vx, mw)
  laser.sim_y = wrap_coord(y + next.vy, mh)
  laser.sim_base_vx = next.base_vx
  laser.sim_base_vy = next.base_vy
  laser.sim_drift_vx = next.drift_vx
  laser.sim_drift_vy = next.drift_vy
  laser.sim_rng_state = next.rng_state
  laser.sim_spore_step = next.spore_step
  laser.sim_frac = keep_frac ? laser.sim_frac || 0 : 0
  apply_spore_warp_reflect(laser, mw, mh, now)
}

// Check if a moving laser hits any destroyed warp on the client and return the reflection
function reflect_off_destroyed_warps(x, y, vx, vy, width, height, prev_x, prev_y, drift_vx = 0, drift_vy = 0) {
  if (!App.reflect_off_box || !Array.isArray(App.warps) || !App.warps.length) {
    return null
  }

  let hx = (width || 0) / 4
  let hy = (height || 0) / 4

  for (let warp of App.warps) {
    if (warp.active || (warp.health > 0)) {
      continue
    }

    let half_w = (warp.width || App.vars.warp_size || 80) / 2
    let half_h = (warp.height || App.vars.warp_size || 80) / 2

    let hit = App.reflect_off_box(
      x,
      y,
      vx,
      vy,
      warp.x,
      warp.y,
      half_w,
      half_h,
      hx,
      hy,
      prev_x,
      prev_y,
      drift_vx,
      drift_vy,
    )

    if (hit) {
      return hit
    }
  }

  return null
}

// How long a new flame takes to shoot out to full length, and a spore to bloom in
const FLAME_IGNITE_MS = 180
const SPORE_BLOOM_MS = 160

// The server skips lasers whose path is predictable and resends them at least
// once a second, so keep dead-reckoning a bit longer than that
const MAX_LASER_EXTRAPOLATION_MS = 1500

class Laser {
  constructor(data) {
    this.id = data.id
    this.group = data.group
    this.username = data.username
    this.rotation = data.rotation
    this.speed = data.speed
    this.max_distance = data.max_distance
    this.width = data.width
    this.height = data.height
    this.type = data.type
    this.vx = data.vx
    this.vy = data.vy
    this.x = data.x
    this.y = data.y
    this.target_x = data.x
    this.target_y = data.y
    this.spin_speed = data.spin_speed || 0
    this.blade_index = data.blade_index || 1
    this.course_seq = data.course_seq || 0
    this.local_course_seq = this.course_seq
    this.local_reflect_time = 0
    this.last_server_update = Date.now()
    this.color_change = 0
    this.color_timeout = null
    this.color = ``
    this.distance = 0
    this.active = true
    let width = this.width
    let height = this.height

    if ([`charge`, `skull`].includes(data.type)) {
      this.image = App.create_sprite(App.charge_sheet, 1)
    }
    else if ([`big`].includes(data.type)) {
      width /= 2
      height /= 2
      this.image = App.create_sprite(App.big_sheet, 0)
    }
    else if ([`mines`].includes(data.type)) {
      this.image = App.create_sprite(App.mine_sheet, 0)
    }
    else if ([`flame`].includes(data.type)) {
      this.image = App.create_animation(App.flame_sheet, `burn`)

      // Start on a random frame so flames from different ships don't burn in sync
      this.image.gotoAndPlay(Math.floor(Math.random() * this.image.totalFrames))
      this.flicker_seed = Math.random() * 1000
      this.born = Date.now()
    }
    else if ([`spores`].includes(data.type)) {
      this.image = App.create_animation(App.spore_sheet, `pulse`)

      // Seed starting frame and pulse phase from laser id so all clients see the same cadence
      let frames = Math.max(1, this.image.totalFrames || 1)
      this.image.gotoAndPlay((this.id || 0) % frames)
      this.pulse_seed = ((this.id || 0) * 1.6180339) % 100
      this.born = Date.now()
    }
    else {
      this.image = App.create_sprite(App.laser_sheet, 0)
    }

    if ((data.type === `blade`) && App.blade_layout) {
      let edge_angle = App.blade_layout(0, 0, 1, 0, this.blade_index).rotation
      this.blade_spin = App.normalize_angle(this.rotation - edge_angle)
    }

    if ((data.type === `ripple`) && App.ripple_wave && (data.base_vx !== undefined)) {
      this.base_vx = data.base_vx
      this.base_vy = data.base_vy
      this.mode = data.mode || 1
      this.ripple_step = data.ripple_step || 0
      this.wave_step = this.ripple_step
      let [cx, cy] = ripple_center_from_data(data, App.vars.bg_width, App.vars.bg_height)
      this.center_x = cx
      this.center_y = cy
      this.target_cx = cx
      this.target_cy = cy
    }

    if ((data.type === `spores`) && App.step_spore && (data.rng_state !== undefined)) {
      this.base_vx = data.base_vx
      this.base_vy = data.base_vy
      this.drift_vx = data.drift_vx || 0
      this.drift_vy = data.drift_vy || 0
      this.rng_state = data.rng_state
      this.spore_step = data.spore_step || 0
      this.seek_turn = data.seek_turn || 0
      this.seeking = Boolean(data.seeking)
      init_spore_sim(this, data, App.vars.bg_width, App.vars.bg_height)
    }

    this.image.x = this.x
    this.image.y = this.y
    this.image.angle = this.rotation
    this.base_scale_x = width / this.image.texture.width
    this.base_scale_y = height / this.image.texture.height
    this.image.scale.set(this.base_scale_x, this.base_scale_y)
    this.updated = false
    this.colorize()
  }

  // Layered sines on top of the frame animation make the flame breathe in length,
  // width and brightness. It also shoots out from the nose over the first moments
  flame_flicker(now) {
    let t = (now / 1000) + this.flicker_seed
    let ignite = Math.min(1, (now - this.born) / FLAME_IGNITE_MS)
    let grow = 1 - Math.pow(1 - ignite, 3)
    let length = 0.92 + (0.06 * Math.sin(t * 11)) + (0.04 * Math.sin(t * 27.3))
    let width = 1 + (0.05 * Math.sin(t * 17.1)) + (0.03 * Math.sin(t * 31.7))
    let alpha = 0.88 + (0.08 * Math.sin(t * 23.9)) + (0.04 * Math.sin(t * 41.3))

    return {
      length: length * (0.35 + (0.65 * grow)),
      width: width * (0.6 + (0.4 * grow)),
      alpha,
    }
  }

  // Soft organic squish-and-breathe modulation on top of the frame loop, plus a quick
  // elastic pop-in when a spore first buds out of the ship and a livelier flare when seeking
  spore_pulse(now) {
    let t = (now / 1000) + (this.pulse_seed || 0)
    let bloom = Math.min(1, (now - (this.born || now)) / SPORE_BLOOM_MS)
    let grow = 1 - Math.pow(1 - bloom, 3)
    let pop = bloom < 1 ? (0.45 + (0.55 * grow)) * (1 + (0.12 * Math.sin(bloom * Math.PI))) : 1
    let seek_boost = this.seeking ? 1.1 : 1
    let speed = this.seeking ? 1.45 : 1
    let breathe = 1 + (0.045 * Math.sin(t * 5.4 * speed))
    let squish = 0.04 * Math.sin((t * 8.7 * speed) + 1.1)
    let alpha = this.seeking ? 0.96 + (0.04 * Math.sin(t * 9)) : 0.92 + (0.08 * Math.sin(t * 6.3))

    return {
      scale_x: pop * seek_boost * (breathe + squish),
      scale_y: pop * seek_boost * (breathe - squish),
      alpha,
    }
  }

  is_static() {
    return [`flame`, `blade`, `mines`].includes(this.type)
  }

  colorize() {
    if (this.type === `single`) {
      this.color = `original`
    }
    else if (this.type === `double`) {
      this.color = `original`
    }
    else if (this.type === `triple`) {
      App.colorize(this, App.colors.yellow)
      this.color = `yellow`
    }
    else if (this.type === `quad`) {
      App.colorize(this, App.colors.green)
      this.color = `green`
    }
    else if (this.type === `big`) {
      App.colorize(this, App.colors.red)
      this.color = `red`
    }
    else if (this.type === `ripple`) {
      App.colorize(this, App.colors.orange)
      this.color = `orange`
    }
    else if (this.type === `bomb`) {
      App.colorize(this, App.colors.magenta)
      this.color = `magenta`
    }
    else if (this.type === `mirror`) {
      App.colorize(this, App.colors.yellow)
      this.color = `yellow`
    }
    else if (this.type === `confusion`) {
      App.colorize(this, App.colors.red)
      this.color = `red`
      this.start_color_cycle()
    }
    else if (this.type === `freeze`) {
      App.colorize(this, App.colors.cyan)
      this.color = `cyan`
      this.start_color_cycle()
    }
    else if (this.type === `charge`) {
      App.colorize(this, App.colors.blue)
      this.color = `blue`
    }
    else if (this.type === `skull`) {
      App.colorize(this, App.colors.white)
      this.color = `white`
    }
    else if (this.type === `flame`) {
      this.color = `original`
    }
    else if (this.type === `mines`) {
      this.color = `original`
    }
    else if (this.type === `blade`) {
      App.colorize(this, App.colors.gray)
      this.color = `gray`
    }
    else if (this.type === `spores`) {
      this.color = `original`
    }
  }

  start_color_cycle() {
    if (this.type !== `confusion`) {
      return
    }

    this.color_timeout = setTimeout(() => {
      this.cycle_color()
    }, COLOR_DELAY)
  }

  cycle_color() {
    if (!this.active) {
      return
    }

    if (this.color === `red`) {
      App.colorize(this, App.colors.green)
      this.color = `green`
    }
    else if (this.color === `green`) {
      App.colorize(this, App.colors.blue)
      this.color = `blue`
    }
    else {
      App.colorize(this, App.colors.red)
      this.color = `red`
    }

    this.start_color_cycle()
  }

  // Stop the color cycle and take the sprite off the stage for good
  cleanup(silent = false) {
    this.active = false
    clearTimeout(this.color_timeout)
    this.color_timeout = null

    if (!silent && (this.type === `spores`) && this.image && (this.image.visible !== false) && App.spawn_spore_burst) {
      App.spawn_spore_burst(this.image.x, this.image.y, this.width || App.vars.laser_width)
    }

    this.image.destroy()

    if (App.melee_lasers.includes(this.type)) {
      App.check_flame_sound()
    }
  }
}

App.fire_laser = () => {
  App.emit(App.socket, `fire_laser`)
}

App.laser_sound = (data) => {
  App.nearby_sound(data.x, data.y, () => {
    if (data.type === `charge`) {
      App.play_audio(`laser_charge`)
    }
    else if (data.type === `flame`) {
      App.play_audio(`laser_flame`)
    }
    else if (data.type === `blade`) {
      App.play_audio(`laser_flame`)
    }
    else if (data.type === `skull`) {
      App.play_audio(`laser_skull`)
    }
    else if (data.type === `confusion`) {
      App.play_audio(`confusion`)
    }
    else {
      App.play_audio(`laser`)
    }
  })
}

App.on_lasers_fired = (data) => {
  if (!data || !Array.isArray(data.lasers)) {
    return
  }

  let applied = App.apply_lasers(data.lasers)
  App.after_lasers_applied(applied)
}

// Game updates only carry new or changed lasers, plus the ids of removed ones.
// A full update (full_lasers) carries all of them, anything missing is gone
App.update_lasers = (data) => {
  let removed_ids = new Set(data.removed_lasers || [])
  let applied = App.apply_lasers(data.lasers)

  App.lasers = App.lasers.filter(laser => {
    let gone = removed_ids.has(laser.id) || (data.full_lasers && !applied.ids.has(laser.id))

    if (!gone) {
      return true
    }

    // Drop it from the list even if its cleanup fails, or it lingers as a ghost
    let silent = Boolean(data.full_lasers && !removed_ids.has(laser.id))

    try {
      laser.cleanup(silent)
    }
    catch (err) {
      console.error(`💥 Laser cleanup failed for ${laser.type}:`, err)
    }

    return false
  })

  App.after_lasers_applied(applied, Boolean(data.full_lasers))
}

// Create or update each laser on its own, so one failing (say, a sprite sheet that
// didn't load) can't skip the rest, nor the removals that follow in the same update.
// Returns the ids seen, new lasers to play a sound for, and whether our charge shot fired
App.apply_lasers = (list) => {
  let ids = new Set()
  let origins = []
  let fired_charge = false

  for (let laser_data of list) {
    // A failed laser still counts as present, a full update must not remove its old copy
    ids.add(laser_data.id)

    try {
      let laser = App.get_or_create_laser(laser_data)

      if (!laser.updated && !origins.some(origin => origin.group === laser.group)) {
        origins.push({group: laser.group, laser})
      }

      if ((laser.type === `charge`) && !laser.updated && App.my_thing(laser)) {
        fired_charge = true
      }

      laser.updated = true
    }
    catch (err) {
      console.error(`💥 Laser update failed for ${laser_data.type}:`, err)
    }
  }

  return {ids, origins, fired_charge}
}

// Sounds for newly fired lasers, once per group. Skip release flashes on full
// snapshots (join/resync) so mid-flight charge shots don't flash at the ship's nose
App.after_lasers_applied = (applied, full_snapshot = false) => {
  if (applied.fired_charge) {
    App.stop_audio(`charge`)
  }

  for (let origin of applied.origins) {
    App.laser_sound(origin.laser)

    if (!full_snapshot && (origin.laser.type === `charge`) && App.trigger_charge_flash && App.get_ship_by_username) {
      App.trigger_charge_flash(App.get_ship_by_username(origin.laser.username))
    }

    if (!full_snapshot && (origin.laser.type === `spores`) && App.spawn_spore_launch) {
      let owner = App.get_ship_by_username && App.get_ship_by_username(origin.laser.username)

      if (owner && owner.visible && owner.container && owner.container.visible && owner.image) {
        let rot = owner.image.angle
        let rad = App.to_radians(rot)
        let nose = (owner.height || 24) * 0.52
        App.spawn_spore_launch(owner.container.x + (Math.sin(rad) * nose), owner.container.y - (Math.cos(rad) * nose), rot, origin.laser.width)
      }
      else {
        App.spawn_spore_launch(origin.laser.x, origin.laser.y, origin.laser.rotation, origin.laser.width)
      }
    }
  }
}

App.get_or_create_laser = (data) => {
  let laser = App.get_laser_by_id(data.id)

  if (!laser) {
    laser = new Laser(data)
    App.add_to_stage(laser.image, `laser`)
    App.lasers.push(laser)
  }
  else {
    let now = Date.now()
    let incoming_seq = data.course_seq

    // Ignore stale pre-bounce snapshots still in flight after a local simulated reflection,
    // until the server confirms the new course_seq or the grace window expires
    if (
      (incoming_seq !== undefined) &&
      (laser.local_course_seq !== undefined) &&
      (incoming_seq < laser.local_course_seq) &&
      ((now - (laser.local_reflect_time || 0)) < LOCAL_REFLECT_GRACE_MS)
    ) {
      return laser
    }

    let predicted_match = (incoming_seq !== undefined) &&
      (laser.local_reflect_time > 0) &&
      (incoming_seq === laser.local_course_seq)

    let prev_vx = laser.vx
    let prev_vy = laser.vy
    let prev_bvx = laser.base_vx
    let prev_bvy = laser.base_vy
    let prev_seek_turn = laser.seek_turn || 0
    let prev_seq = laser.course_seq
    App.copy_obj(data, laser)
    laser.local_course_seq = incoming_seq !== undefined ? incoming_seq : laser.course_seq || 0
    laser.local_reflect_time = 0
    laser.target_x = laser.x
    laser.target_y = laser.y
    laser.last_server_update = now

    // Snap visual position and heading on sharp direction changes (safe zone / warp bounce)
    // so the sprite doesn't slowly lerp out from inside the obstacle
    if (laser.image && !laser.is_static() && (laser.type !== `ripple`) && (laser.type !== `spores`)) {
      let prev_speed = Math.hypot(prev_vx || 0, prev_vy || 0)
      let next_speed = Math.hypot(laser.vx || 0, laser.vy || 0)

      if ((prev_speed > MIN_VEL_LASER) && (next_speed > MIN_VEL_LASER)) {
        let dot = ((prev_vx * laser.vx) + (prev_vy * laser.vy)) / (prev_speed * next_speed)

        if (dot < 0.99) {
          laser.image.x = laser.x
          laser.image.y = laser.y
          laser.image.angle = laser.rotation
        }
      }
    }

    // Keep ripple's analytical centerline and wave phase synced with server snapshots
    // without yanking backwards when a packet arrives late on a laggy connection
    if ((laser.type === `ripple`) && App.ripple_wave && (data.base_vx !== undefined)) {
      let mw = App.vars.bg_width
      let mh = App.vars.bg_height
      let [tcx, tcy] = ripple_center_from_data(data, mw, mh)
      let incoming_step = data.ripple_step || 0

      let turned = (prev_bvx !== undefined) &&
        ((Math.abs(data.base_vx - prev_bvx) > 0.05) || (Math.abs(data.base_vy - prev_bvy) > 0.05))

      let course_changed = !predicted_match && (prev_seq !== undefined) && ((data.course_seq || 0) !== prev_seq)

      if (turned || course_changed || (laser.center_x === undefined)) {
        laser.center_x = tcx
        laser.center_y = tcy
        laser.target_cx = tcx
        laser.target_cy = tcy
        laser.wave_step = incoming_step
      }
      else {
        let lag = laser.wave_step - incoming_step
        let proj_x = wrap_coord(tcx + (data.base_vx * lag), mw)
        let proj_y = wrap_coord(tcy + (data.base_vy * lag), mh)

        let ray_err = Math.hypot(
          App.wrap_delta(proj_x - laser.center_x, mw),
          App.wrap_delta(proj_y - laser.center_y, mh),
        )

        let raw_err = Math.hypot(
          App.wrap_delta(tcx - laser.center_x, mw),
          App.wrap_delta(tcy - laser.center_y, mh),
        )

        // If the packet is just slightly late along the exact same straight ray, ignore
        // the backward lag so the wave never hitches on jittery connections
        if ((lag >= 0) && (lag <= RIPPLE_JITTER_STEPS) && (ray_err <= RIPPLE_RAY_TOLERANCE)) {
          laser.target_cx = proj_x
          laser.target_cy = proj_y
        }
        else if ((raw_err > LASER_SNAP_THRESHOLD) || (Math.abs(lag) > RIPPLE_JITTER_STEPS)) {
          // Large desync (e.g. backgrounded tab): snap position and phase together
          laser.center_x = tcx
          laser.center_y = tcy
          laser.target_cx = tcx
          laser.target_cy = tcy
          laser.wave_step = incoming_step
        }
        else {
          laser.target_cx = tcx
          laser.target_cy = tcy
          laser.wave_step += (incoming_step - laser.wave_step) * RIPPLE_STEP_LERP
        }
      }
    }

    // Resync spore simulation immediately on warps/bounces, fast-forward cleanly on
    // discrete seek_turn transitions without backwards jumps, and ignore normal transit lag
    if ((laser.type === `spores`) && App.step_spore && (data.rng_state !== undefined)) {
      let next_seek_turn = data.seek_turn || 0
      let seek_changed = next_seek_turn !== prev_seek_turn
      let turned = !prev_seek_turn && !next_seek_turn && (prev_bvx !== undefined) &&
        ((Math.abs(data.base_vx - prev_bvx) > 0.05) || (Math.abs(data.base_vy - prev_bvy) > 0.05))

      let mw = App.vars.bg_width
      let mh = App.vars.bg_height
      let old_x = laser.image ? laser.image.x : laser.sim_x
      let old_y = laser.image ? laser.image.y : laser.sim_y

      let drift_turned = predicted_match &&
        (Math.hypot((data.drift_vx || 0) - (laser.sim_drift_vx || 0), (data.drift_vy || 0) - (laser.sim_drift_vy || 0)) > 1.5)

      let pos_err = laser.sim_x !== undefined
        ? Math.hypot(App.wrap_delta(data.x - laser.sim_x, mw), App.wrap_delta(data.y - laser.sim_y, mh))
        : 0

      let pos_snapped = pos_err > (predicted_match ? 40 : LASER_SNAP_THRESHOLD)
      let course_changed = !predicted_match && (prev_seq !== undefined) && ((data.course_seq || 0) !== prev_seq)

      if (turned || drift_turned || pos_snapped || course_changed || (laser.sim_x === undefined)) {
        init_spore_sim(laser, data, mw, mh, now)

        // Pop bioluminescent bursts at both ends when a spore teleports through a warp
        if (pos_snapped && course_changed && App.spawn_spore_burst) {
          if (old_x !== undefined) {
            App.spawn_spore_burst(old_x, old_y, laser.width || App.vars.laser_width)
          }

          App.spawn_spore_burst(data.x, data.y, laser.width || App.vars.laser_width)
        }
      }
      else if (seek_changed) {
        // Re-anchor to the server's exact turn-transition state and fast-forward by transit
        // lag so high-latency clients stay on the exact same curve without snapping backwards
        let client_step = (laser.sim_spore_step - 1) + laser.sim_frac
        let incoming_step = data.spore_step || 0
        let lag = client_step - incoming_step

        if ((lag > 0) && (lag <= SPORE_JITTER_STEPS)) {
          init_spore_sim(laser, data, mw, mh, now, Math.floor(lag), true)
        }
        else {
          init_spore_sim(laser, data, mw, mh, now)
        }
      }
      else {
        let client_step = (laser.sim_spore_step - 1) + laser.sim_frac
        let incoming_step = data.spore_step || 0
        let lag = client_step - incoming_step

        if ((lag < -SPORE_CATCHUP_STEPS) || (lag > SPORE_JITTER_STEPS)) {
          init_spore_sim(laser, data, mw, mh, now)
        }
      }
    }
  }

  return laser
}

App.get_laser_by_id = (id) => {
  for (let laser of App.lasers) {
    if (laser.id === id) {
      return laser
    }
  }
}

App.laser_moving = (laser) => {
  return (Math.abs(laser.vx) >= MIN_VEL_LASER) && (Math.abs(laser.vy) >= MIN_VEL_LASER)
}

App.move_lasers = (delta) => {
  let dt = Math.min(delta, 0.1)
  let sim_step = dt * App.vars.simulation_fps
  let pos_lerp = 1 - Math.pow(1 - INTERPOLATION_FACTOR_POSITION, sim_step)
  let rot_lerp = 1 - Math.pow(1 - INTERPOLATION_FACTOR_LASER, sim_step)
  let now = Date.now()
  let mw = App.vars.bg_width
  let mh = App.vars.bg_height

  for (let laser of App.lasers) {
    if (!laser.image) {
      continue
    }

    if (laser.type === `flame`) {
      let owner = App.get_ship_by_username(laser.username)

      if (owner && owner.visible && owner.container && owner.image) {
        let rot = owner.image.angle
        let rad = App.to_radians(rot)
        let flicker = laser.flame_flicker(now)
        laser.image.scale.set(laser.base_scale_x * flicker.width, laser.base_scale_y * flicker.length)
        laser.image.alpha = flicker.alpha

        // Offset by the drawn length so the flame's base stays on the nose while it flickers
        let total_offset = (owner.height / 2) + ((laser.height * flicker.length) / 2)

        laser.image.angle = rot
        laser.image.x = owner.container.x + (Math.sin(rad) * total_offset)
        laser.image.y = owner.container.y - (Math.cos(rad) * total_offset)
        continue
      }
    }

    // Blades spin smoothly around the drawn ship at blade_spin_speed on their own.
    // Advancing a local spin angle avoids phase snaps when 1s resyncs arrive with latency
    if (laser.type === `blade`) {
      let owner = App.get_ship_by_username(laser.username)

      if (owner && owner.visible && owner.container && owner.image) {
        if (laser.blade_spin === undefined) {
          let edge_angle = App.blade_layout(0, 0, 1, 0, laser.blade_index).rotation
          laser.blade_spin = App.normalize_angle(laser.rotation - edge_angle)
        }

        laser.blade_spin = App.normalize_angle(laser.blade_spin + (App.vars.blade_spin_speed * dt))
        let width = owner.width || App.vars.ship_width
        let spot = App.blade_layout(owner.container.x, owner.container.y, width, laser.blade_spin, laser.blade_index)
        laser.image.x = spot.x
        laser.image.y = spot.y
        laser.image.angle = spot.rotation
        continue
      }
    }

    if (laser.is_static()) {
      laser.image.x = laser.x
      laser.image.y = laser.y
      laser.image.angle = laser.rotation
      continue
    }

    // Evaluate ripple's exact analytical sine curve and tangent every render frame
    // so the wave stays butter-smooth even on high-latency or lossy connections
    if ((laser.type === `ripple`) && App.ripple_wave && (laser.base_vx !== undefined)) {
      let bvx = laser.base_vx || 0
      let bvy = laser.base_vy || 0
      let speed = Math.hypot(bvx, bvy)

      if (speed > 0) {
        if (laser.center_x === undefined) {
          let [cx, cy] = ripple_center_from_data(laser, mw, mh)
          laser.center_x = cx
          laser.center_y = cy
          laser.target_cx = cx
          laser.target_cy = cy
          laser.wave_step = laser.ripple_step || 0
        }

        // Keep simulating deterministically across the full flight even if a resync
        // packet is dropped; cap just past max_distance so a lost removal can't drift forever
        let max_steps = (laser.max_distance || 155) + RIPPLE_EXTRAPOLATION_GRACE
        let step_inc = laser.wave_step < max_steps ? Math.min(sim_step, max_steps - laser.wave_step) : 0
        laser.target_cx = wrap_coord(laser.target_cx + (bvx * step_inc), mw)
        laser.target_cy = wrap_coord(laser.target_cy + (bvy * step_inc), mh)
        laser.center_x = wrap_coord(laser.center_x + (bvx * step_inc), mw)
        laser.center_y = wrap_coord(laser.center_y + (bvy * step_inc), mh)
        let cdx = App.wrap_delta(laser.target_cx - laser.center_x, mw)
        let cdy = App.wrap_delta(laser.target_cy - laser.center_y, mh)

        if (Math.hypot(cdx, cdy) > LASER_SNAP_THRESHOLD) {
          laser.center_x = laser.target_cx
          laser.center_y = laser.target_cy
        }
        else {
          laser.center_x = wrap_coord(laser.center_x + (cdx * pos_lerp), mw)
          laser.center_y = wrap_coord(laser.center_y + (cdy * pos_lerp), mh)
        }

        let prev_x = laser.image.x
        let prev_y = laser.image.y
        laser.wave_step += step_inc
        let {offset, slope} = App.ripple_wave(laser.wave_step, laser.mode || 1)
        let perp_x = -bvy / speed
        let perp_y = bvx / speed
        laser.image.x = wrap_coord(laser.center_x + (perp_x * offset), mw)
        laser.image.y = wrap_coord(laser.center_y + (perp_y * offset), mh)

        // Simulate destroyed-warp reflection locally so ripple bolts rebound immediately
        let warp_hit = reflect_off_destroyed_warps(
          laser.image.x,
          laser.image.y,
          bvx,
          bvy,
          laser.width,
          laser.height,
          prev_x,
          prev_y,
        )

        if (warp_hit) {
          bvx = warp_hit.vx
          bvy = warp_hit.vy
          laser.base_vx = bvx
          laser.base_vy = bvy
          let rx = wrap_coord(warp_hit.x, mw)
          let ry = wrap_coord(warp_hit.y, mh)
          let [cx, cy] = App.ripple_center(rx, ry, bvx, bvy, laser.wave_step, laser.mode || 1, mw, mh)
          laser.x = rx
          laser.y = ry
          laser.center_x = cx
          laser.center_y = cy
          laser.target_cx = cx
          laser.target_cy = cy
          laser.image.x = rx
          laser.image.y = ry
          speed = Math.hypot(bvx, bvy)
          perp_x = speed > 0 ? -bvy / speed : 0
          perp_y = speed > 0 ? bvx / speed : 0
          laser.local_course_seq = (laser.local_course_seq ?? laser.course_seq ?? 0) + 1
          laser.local_reflect_time = now
        }

        let tvx = bvx + (perp_x * slope)
        let tvy = bvy + (perp_y * slope)
        laser.image.angle = App.normalize_angle((Math.atan2(tvx, -tvy) * 180) / Math.PI)
        laser.distance += step_inc
        continue
      }
    }

    // Simulate spores deterministically tick-by-tick and interpolate sub-frames so
    // their chaotic drift stays silky smooth even on laggy or lossy connections
    if ((laser.type === `spores`) && App.step_spore && (laser.rng_state !== undefined)) {
      if (laser.sim_x === undefined) {
        init_spore_sim(laser, laser, mw, mh)
      }

      let max_steps = (laser.max_distance || 120) + SPORE_EXTRAPOLATION_GRACE
      let current_step = (laser.sim_spore_step - 1) + laser.sim_frac
      let step_inc = current_step < max_steps ? Math.min(sim_step, max_steps - current_step) : 0
      laser.sim_frac += step_inc

      while (laser.sim_frac >= 1) {
        laser.sim_frac -= 1
        laser.prev_sim_x = laser.sim_x
        laser.prev_sim_y = laser.sim_y

        let next = App.step_spore(
          laser.sim_base_vx !== undefined ? laser.sim_base_vx : laser.base_vx || 0,
          laser.sim_base_vy !== undefined ? laser.sim_base_vy : laser.base_vy || 0,
          laser.sim_drift_vx,
          laser.sim_drift_vy,
          laser.sim_rng_state,
          laser.sim_spore_step,
          laser.seek_turn || 0,
        )

        laser.sim_x = wrap_coord(laser.sim_x + next.vx, mw)
        laser.sim_y = wrap_coord(laser.sim_y + next.vy, mh)
        laser.sim_base_vx = next.base_vx
        laser.sim_base_vy = next.base_vy
        laser.sim_drift_vx = next.drift_vx
        laser.sim_drift_vy = next.drift_vy
        laser.sim_rng_state = next.rng_state
        laser.sim_spore_step = next.spore_step
        apply_spore_warp_reflect(laser, mw, mh, now)
      }

      let sdx = App.wrap_delta(laser.sim_x - laser.prev_sim_x, mw)
      let sdy = App.wrap_delta(laser.sim_y - laser.prev_sim_y, mh)
      laser.image.x = wrap_coord(laser.prev_sim_x + (sdx * laser.sim_frac), mw)
      laser.image.y = wrap_coord(laser.prev_sim_y + (sdy * laser.sim_frac), mh)

      if (laser.spin_speed) {
        laser.image.angle = App.normalize_angle(laser.image.angle + (laser.spin_speed * dt))
      }

      if (laser.spore_pulse && laser.image.scale && laser.base_scale_x) {
        let pulse = laser.spore_pulse(now)
        laser.image.scale.set(laser.base_scale_x * pulse.scale_x, laser.base_scale_y * pulse.scale_y)
        laser.image.alpha = pulse.alpha
      }

      laser.distance += step_inc
      continue
    }

    let vx = laser.vx || 0
    let vy = laser.vy || 0
    let prev_x = laser.image.x
    let prev_y = laser.image.y

    if (laser.target_x === undefined) {
      laser.target_x = laser.x
    }

    if (laser.target_y === undefined) {
      laser.target_y = laser.y
    }

    // 1. Dead-reckon authoritative server target between snapshots (prevents backwards snaps on lag)
    if ((now - (laser.last_server_update || 0)) <= MAX_LASER_EXTRAPOLATION_MS) {
      laser.target_x += vx * sim_step
      laser.target_y += vy * sim_step

      if (laser.target_x >= mw) {
        laser.target_x -= mw
      }
      else if (laser.target_x < 0) {
        laser.target_x += mw
      }

      if (laser.target_y >= mh) {
        laser.target_y -= mh
      }
      else if (laser.target_y < 0) {
        laser.target_y += mh
      }
    }

    // 2. Predict visual sprite position at full velocity
    laser.image.x += vx * sim_step
    laser.image.y += vy * sim_step

    if (laser.image.x >= mw) {
      laser.image.x -= mw
    }
    else if (laser.image.x < 0) {
      laser.image.x += mw
    }

    if (laser.image.y >= mh) {
      laser.image.y -= mh
    }
    else if (laser.image.y < 0) {
      laser.image.y += mh
    }

    // 3. Smoothly correct toward dead-reckoned target using toroidal shortest delta
    let dx = laser.target_x - laser.image.x
    let dy = laser.target_y - laser.image.y

    if (dx > (mw / 2)) {
      dx -= mw
    }
    else if (dx < -(mw / 2)) {
      dx += mw
    }

    if (dy > (mh / 2)) {
      dy -= mh
    }
    else if (dy < -(mh / 2)) {
      dy += mh
    }

    let dist = Math.hypot(dx, dy)

    if (dist > LASER_SNAP_THRESHOLD) {
      laser.image.x = laser.target_x
      laser.image.y = laser.target_y
    }
    else {
      laser.image.x += dx * pos_lerp
      laser.image.y += dy * pos_lerp

      if (laser.image.x >= mw) {
        laser.image.x -= mw
      }
      else if (laser.image.x < 0) {
        laser.image.x += mw
      }

      if (laser.image.y >= mh) {
        laser.image.y -= mh
      }
      else if (laser.image.y < 0) {
        laser.image.y += mh
      }
    }

    // Simulate safe-zone reflection for charge and bomb shots locally so they bounce
    // crisply at the outer rim instead of waiting for the next 20Hz server snapshot
    let reflected_zone = false

    if (((laser.type === `charge`) || (laser.type === `bomb`)) && App.reflect_off_circle && App.safe_zone_center && App.safe_zone_border_radius) {
      let margin = Math.min(laser.width || 0, laser.height || 0) / 4

      let hit = App.reflect_off_circle(
        laser.image.x,
        laser.image.y,
        laser.vx || 0,
        laser.vy || 0,
        App.safe_zone_center.x,
        App.safe_zone_center.y,
        App.safe_zone_border_radius,
        margin,
        prev_x,
        prev_y,
      )

      if (hit) {
        reflected_zone = true
        laser.x = hit.x
        laser.y = hit.y
        laser.target_x = hit.x
        laser.target_y = hit.y
        laser.image.x = hit.x
        laser.image.y = hit.y
        laser.vx = hit.vx
        laser.vy = hit.vy
        laser.rotation = hit.rotation
        laser.image.angle = hit.rotation
        laser.local_course_seq = (laser.local_course_seq ?? laser.course_seq ?? 0) + 1
        laser.local_reflect_time = now
      }
    }

    // Simulate destroyed-warp reflection locally for all moving projectiles
    if (!reflected_zone) {
      let warp_hit = reflect_off_destroyed_warps(
        laser.image.x,
        laser.image.y,
        laser.vx || 0,
        laser.vy || 0,
        laser.width,
        laser.height,
        prev_x,
        prev_y,
      )

      if (warp_hit) {
        let rx = wrap_coord(warp_hit.x, mw)
        let ry = wrap_coord(warp_hit.y, mh)
        laser.x = rx
        laser.y = ry
        laser.target_x = rx
        laser.target_y = ry
        laser.image.x = rx
        laser.image.y = ry
        laser.vx = warp_hit.vx
        laser.vy = warp_hit.vy
        laser.rotation = warp_hit.rotation
        laser.image.angle = warp_hit.rotation
        laser.local_course_seq = (laser.local_course_seq ?? laser.course_seq ?? 0) + 1
        laser.local_reflect_time = now
      }
    }

    // 4. Rotation: continuous spin for spores, smooth shortest-arc for other projectiles
    if ((laser.type === `spores`) && laser.spin_speed) {
      laser.image.angle = (laser.image.angle + (laser.spin_speed * dt) + 360) % 360

      if (laser.spore_pulse && laser.image.scale && laser.base_scale_x) {
        let pulse = laser.spore_pulse(now)
        laser.image.scale.set(laser.base_scale_x * pulse.scale_x, laser.base_scale_y * pulse.scale_y)
        laser.image.alpha = pulse.alpha
      }
    }
    else {
      let rot_diff = App.angle_diff(laser.image.angle, laser.rotation)

      if (Math.abs(rot_diff) > ROTATION_SNAP_THRESHOLD) {
        laser.image.angle = laser.rotation
      }
      else {
        laser.image.angle = (laser.image.angle + (rot_diff * rot_lerp) + 360) % 360
      }
    }

    laser.distance += sim_step
  }
}

App.laser_explosion = (data) => {
  App.show_explosion(data.laser.x, data.laser.y)
}

// Display names for laser types, the ids stay lowercase everywhere else
App.laser_names = {
  single: `Single`,
  double: `Double`,
  triple: `Triple`,
  quad: `Quad`,
  big: `Big`,
  ripple: `Ripple`,
  bomb: `Bomb`,
  mirror: `Mirror`,
  freeze: `Freeze`,
  confusion: `Confusion`,
  flame: `Flame`,
  mines: `Mines`,
  blade: `Blade`,
  spores: `Spores`,
  charge: `Charge`,
  skull: `Skull`,
}

// Display name of a laser type, capitalized as a fallback for unknown ones
App.laser_name = (type) => {
  if (!type) {
    return ``
  }

  return App.laser_names[type] || (type.charAt(0).toUpperCase() + type.slice(1))
}

// Types the Laser Picker offers (single is the default starter; charge and skull are earned)
App.pickable_lasers = [
  `double`, `triple`, `quad`, `big`, `ripple`, `bomb`,
  `mirror`, `freeze`, `confusion`, `flame`, `mines`, `blade`, `spores`,
]

App.pick_laser = () => {
  App.reset_arrows()
  clearTimeout(App.context_timeout)
  let c = DOM.el(`#laser_picker`)

  if (!App.pick_laser_created) {
    let opts = App.pickable_lasers.map(type => [type, App.laser_name(type)])

    opts.sort((a, b) => a[1].localeCompare(b[1]))

    for (let o of opts) {
      let el = DOM.create(`div`)
      el.textContent = `👲🏻 Pick ${o[1]}`

      DOM.ev(el, `click`, () => {
        App.emit(App.socket, `pick_laser`, {laser: o[0]})
        App.hide_laser_picker()
      })

      c.append(el)
    }

    App.pick_laser_created = true
  }

  App.show_laser_picker()

  App.context_timeout = setTimeout(() => {
    App.hide_laser_picker()
  }, App.vars.laser_picker_time)
}

// The picker takes the chat's place, tabs included, since switching tabs would do nothing visible
App.show_laser_picker = () => {
  DOM.show(`#laser_picker`)
  DOM.hide(`#chat_tabs`)
  DOM.hide(`#chat_main`)
}

App.hide_laser_picker = () => {
  DOM.hide(`#laser_picker`)
  DOM.show(`#chat_tabs`)
  DOM.show(`#chat_main`)
}

// Flames and blades last for as long as fire is held, so the sound shouldn't outlast them.
// Blades share the sound, so it only stops once neither is left
App.check_flame_sound = () => {
  let burning = App.lasers.some(laser => laser.active && App.melee_lasers.includes(laser.type))

  if (!burning) {
    App.stop_audio(`laser_flame`)
  }
}

App.remove_laser = (id) => {
  App.lasers = App.lasers.filter((laser) => {
    if (laser.id === id) {
      laser.cleanup()
      return false
    }

    return true
  })
}

App.on_laser_hit = (data) => {
  if (App.melee_lasers.includes(data.laser.type)) {
    return
  }

  App.remove_laser(data.laser.id)

  App.nearby_sound(data.ship_hit.x, data.ship_hit.y, () => {
    App.play_audio(`hit`)
  })
}