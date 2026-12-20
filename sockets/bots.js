const SECOND = 1000
const DEFAULT_THINK_MS = 100
const BOT_SYNC_MS = 3 * SECOND
const MIN_SKILL = 0.6
const MAX_SKILL = 1.0
const WAYPOINT_REACHED = 80
const WAYPOINT_TIMEOUT_MS = 12 * SECOND
const WAYPOINT_CANDIDATES = 5
const WAYPOINT_PADDING = 120
const TELEPORT_JUMP_PX = 180
const ATTACKER_MEMORY_MS = 6 * SECOND
const RETREAT_EXIT_ZONE = 85
const RETREAT_EXIT_OPEN = 65
const BOOST_MIN_RESERVE = 30
const WARP_SHOOT_RANGE = 450
const WARP_SHOOT_CHANCE = 0.05
const CHARGE_START_CHANCE = 0.05
const CHARGE_MAX_TARGET_SPEED = 1.2
const MINE_COOLDOWN_MS = 1000
const FLAME_RANGE = 130
const BLADE_RANGE = 85
const DEADLY_LOOKAHEAD_TICKS = 36
const DEADLY_MARGIN_PX = 42
const DEADLY_PROXIMITY_PX = 90
const HUMAN_SCORE_MULT = 0.9
const ATTACKER_SCORE_MULT = 0.65
const SKULL_SCORE_MULT = 0.8
const STICKY_SCORE_MULT = 0.7
const FALLBACK_NAMES = [`Vex`, `Orrin`, `Kestrel`, `Nyx`, `Brack`]

// Clamp a number to [min, max]
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

// Shortest signed delta along one wrapping axis of the given size
function wrap_axis_delta(from, to, size) {
  let d = (to - from) % size

  if (d > (size / 2)) {
    d -= size
  }
  else if (d < -(size / 2)) {
    d += size
  }

  return d
}

// Compass bearing in degrees [0, 360) for a (dx, dy) vector (0 = up, 90 = right, y grows down)
function bearing_deg(dx, dy) {
  let deg = (Math.atan2(dx, -dy) * 180) / Math.PI
  return ((deg % 360) + 360) % 360
}

// Shortest distance from point (px, py) to the line segment (sx, sy) -> (ex, ey)
function point_to_segment_dist(px, py, sx, sy, ex, ey) {
  let vx = ex - sx
  let vy = ey - sy
  let len_sq = (vx * vx) + (vy * vy)

  if (len_sq === 0) {
    return Math.hypot(px - sx, py - sy)
  }

  let t = clamp((((px - sx) * vx) + ((py - sy) * vy)) / len_sq, 0, 1)
  return Math.hypot(px - (sx + (t * vx)), py - (sy + (t * vy)))
}

// Build fresh per-bot AI state with a randomized skill rating
function create_brain(bot_index, think_ms, now) {
  let stagger = think_ms > 0 ? (bot_index * 17) % think_ms : 0

  return {
    skill: MIN_SKILL + (Math.random() * (MAX_SKILL - MIN_SKILL)),
    state: `wander`,
    target: null,
    target_kind: null,
    engage_date: 0,
    aim_offset: 0,
    desired_angle: null,
    waypoint: null,
    waypoint_date: 0,
    last_x: null,
    last_y: null,
    was_destroyed: false,
    retreating: false,
    next_think: now + stagger,
    next_fire_date: 0,
    strafe_dir: Math.random() < 0.5 ? 1 : -1,
    last_mine_date: 0,
  }
}

// Pick a random bot name not currently in use, falling back to any configured name
function pick_unused_name(names, ships) {
  let pool = Array.isArray(names) && names.length ? names : FALLBACK_NAMES
  let taken = new Set(ships.map(ship => ship.username.toLowerCase()))
  let unused = pool.filter(name => !taken.has(name.toLowerCase()))
  let source = unused.length ? unused : pool
  return source[Math.floor(Math.random() * source.length)]
}

// Choose which bot to remove first: dead bots first, then lowest kills, then lowest upgrades
function pick_bot_to_remove(bots) {
  if (!bots.length) {
    return null
  }

  let sorted = bots.slice().sort((a, b) => {
    let dead_diff = Number(Boolean(b.destroyed)) - Number(Boolean(a.destroyed))

    if (dead_diff !== 0) {
      return dead_diff
    }

    if (a.kills !== b.kills) {
      return a.kills - b.kills
    }

    return a.upgrades - b.upgrades
  })

  return sorted[0]
}

module.exports = (io, App) => {
  App.bots_enabled = Boolean(App.vars.bots_enabled)
  App.bot_fixed_count = null
  App.bots_idle = false
  App.bots_started = false
  let last_sync_date = 0

  // Shortest wrapped vector and Euclidean distance from (ax, ay) to (bx, by)
  App.wrapped_delta = (ax, ay, bx, by) => {
    let dx = wrap_axis_delta(ax, bx, App.vars.bg_width)
    let dy = wrap_axis_delta(ay, by, App.vars.bg_height)
    return {dx, dy, dist: Math.hypot(dx, dy)}
  }

  // All bot ships currently on the server
  App.get_bots = () => {
    return App.ships.filter(ship => ship.is_bot)
  }

  // How many bots the server currently wants based on mode, humans, and max_players
  App.wanted_bot_count = () => {
    if (!App.bots_enabled) {
      return 0
    }

    let max_players = Number(App.vars.max_players) || 0
    let humans = App.ships.filter(ship => !ship.is_bot).length
    let max_allowed = Math.max(0, max_players - humans)
    let wanted

    let show = Number(App.vars.bot_spectator_ships) || 0

    if (App.bot_fixed_count !== null) {
      wanted = App.bot_fixed_count
    }
    else if ((humans === 0) && (show > 0)) {
      // Nobody is flying, so the bots are the whole show for whoever is spectating.
      // A bigger crowd makes fights frequent, and it thins out again as pilots launch
      wanted = show
    }
    else {
      let target = Number(App.vars.bot_target_ships) || 0
      let min = Number(App.vars.bot_min) || 0
      let max = Number(App.vars.bot_max) || 0
      wanted = clamp(target - humans, min, max)
    }

    return clamp(wanted, 0, max_allowed)
  }

  // Whether someone is watching without flying. Visitors land in spectator mode, and with
  // nobody in the arena they were shown frozen bots. Clients report when their tab is
  // hidden (the "presence" event), so a forgotten background tab doesn't count
  App.has_watching_spectator = () => {
    let sockets = io?.sockets?.sockets

    if (!sockets) {
      return false
    }

    for (let socket of sockets.values()) {
      if (!socket.ak_ship && !socket.ak_hidden) {
        return true
      }
    }

    return false
  }

  // True when nobody is watching and there are no humans flying, or every one of them is AFK or inactive
  App.are_bots_idle = () => {
    if (App.has_watching_spectator()) {
      return false
    }

    let now = Date.now()
    let idle_ms = (Number(App.vars.bot_idle_minutes) || 0) * 60 * SECOND
    let humans = App.ships.filter(ship => !ship.is_bot)

    let active = humans.filter(ship => {
      if (ship.afk) {
        return false
      }

      if (idle_ms > 0) {
        let last = ship.last_input_date || ship.spawn_time || 0

        if ((now - last) >= idle_ms) {
          return false
        }
      }

      return true
    })

    return active.length === 0
  }

  // Make a socketless ship driven by the bot brain (no join chat message)
  App.create_bot = () => {
    let base = pick_unused_name(App.vars.bot_names, App.ships)
    let name = App.add_username(base)

    if (!name) {
      return null
    }

    let think_ms = Number(App.vars.bot_think_ms) || DEFAULT_THINK_MS
    let bot_index = App.get_bots().length
    let ship = new App.Ship(name, `random`)
    ship.is_bot = true
    ship.socket = null
    ship.brain = create_brain(bot_index, think_ms, Date.now())
    ship.place_at_spawn()
    App.ships.push(ship)
    return ship
  }

  // Silently remove a specific bot ship from the game and clients
  App.remove_bot = (ship) => {
    if (!ship || !ship.is_bot) {
      return false
    }

    App.clear_bot_chat?.(ship)
    App.remove_ship(ship)

    App.emit_all(`update`, {
      type: `disconnection`,
      id: ship.id,
      username: ship.username,
      silent: true,
    })

    return true
  }

  // Silently evict one bot (dead first, then lowest kills)
  App.evict_bot = () => {
    let victim = pick_bot_to_remove(App.get_bots())

    if (!victim) {
      return false
    }

    return App.remove_bot(victim)
  }

  // Reconcile live bot count with wanted_bot_count; gradual in auto ticks, instant for admin/startup
  App.sync_bots = (immediate = false) => {
    let now = Date.now()
    let wanted = App.wanted_bot_count()
    let bots = App.get_bots()

    if (bots.length === wanted) {
      return
    }

    if (immediate) {
      while (bots.length < wanted) {
        if (!App.create_bot()) {
          break
        }

        bots = App.get_bots()
      }

      while (bots.length > wanted) {
        if (!App.evict_bot()) {
          break
        }

        bots = App.get_bots()
      }

      last_sync_date = now
      return
    }

    if ((now - last_sync_date) < BOT_SYNC_MS) {
      return
    }

    if (bots.length < wanted) {
      App.create_bot()
      last_sync_date = now
    }
    else if (bots.length > wanted) {
      App.evict_bot()
      last_sync_date = now
    }
  }

  // Initialize bots on server startup
  App.start_bots = () => {
    App.bots_started = true
    App.bots_enabled = Boolean(App.vars.bots_enabled)
    App.bot_fixed_count = null
    last_sync_date = Date.now()
    App.sync_bots(true)
    App.bots_idle = App.are_bots_idle()

    if (App.bots_idle) {
      for (let bot of App.get_bots()) {
        bot.reset_arrows(true)
      }
    }
  }

  // Update left/right turn flags to align smoothly with an angle (called every tick so
  // bots don't overshoot between 100ms thinks, since 6 ticks is ~20° of turn)
  function apply_turn(ship, desired_angle) {
    let diff = App.angle_diff(ship.rotation, desired_angle)
    let deadzone = ship.speed ? App.vars.rotation_step_moving : App.vars.rotation_step
    ship.left_arrow = diff < -deadzone
    ship.right_arrow = diff > deadzone
  }

  // Set movement/turn/boost flags to steer toward a compass angle
  function steer_toward(ship, desired_angle, forward, boost, reverse = false) {
    if (ship.brain) {
      ship.brain.desired_angle = desired_angle
    }

    apply_turn(ship, desired_angle)
    ship.up_arrow = Boolean(forward)
    ship.down_arrow = Boolean(reverse) && !forward

    let can_boost = Boolean(boost) && !ship.boost_locked && !ship.charge_press &&
      (ship.booster > BOOST_MIN_RESERVE)

    ship.shift_press = can_boost
  }

  // If a deadly warp threatens the bot's position or near-term path, return an avoidance steering plan
  function find_deadly_warp_escape(ship) {
    if (!Array.isArray(App.warps) || !App.warps.length) {
      return null
    }

    let rad = App.to_radians(ship.rotation)
    let look_speed = Math.max(Math.abs(ship.full_speed()), App.vars.min_max_speed || 1.5)
    let look_dist = look_speed * DEADLY_LOOKAHEAD_TICKS
    let vel_ex = (ship.vx || 0) * DEADLY_LOOKAHEAD_TICKS
    let vel_ey = (ship.vy || 0) * DEADLY_LOOKAHEAD_TICKS
    let face_ex = Math.sin(rad) * look_dist
    let face_ey = -Math.cos(rad) * look_dist
    let worst = null

    for (let warp of App.warps) {
      if (!warp.deadly) {
        continue
      }

      let {dx, dy, dist} = App.wrapped_delta(ship.x, ship.y, warp.x, warp.y)
      let half_w = (warp.width || App.vars.warp_size) / 2
      let half_s = ship.width / 2
      let clear_r = half_w + half_s + DEADLY_MARGIN_PX
      let prox_r = half_w + half_s + DEADLY_PROXIMITY_PX
      let vel_dist = point_to_segment_dist(dx, dy, 0, 0, vel_ex, vel_ey)
      let face_dist = point_to_segment_dist(dx, dy, 0, 0, face_ex, face_ey)
      let threatened = (dist < prox_r) || (vel_dist < clear_r) || (face_dist < clear_r)

      if (threatened && (!worst || (dist < worst.dist))) {
        worst = {dx, dy, dist, half_w}
      }
    }

    if (!worst) {
      return null
    }

    let to_warp = bearing_deg(worst.dx, worst.dy)
    let left_escape = App.normalize_angle(to_warp - 110)
    let right_escape = App.normalize_angle(to_warp + 110)
    let left_turn = Math.abs(App.angle_diff(ship.rotation, left_escape))
    let right_turn = Math.abs(App.angle_diff(ship.rotation, right_escape))
    let escape_angle = left_turn <= right_turn ? left_escape : right_escape

    // Very close to a deadly warp: steer straight away from its center
    if (worst.dist < (worst.half_w + 55)) {
      escape_angle = App.normalize_angle(to_warp + 180)
    }

    let facing_warp = Math.abs(App.angle_diff(ship.rotation, to_warp)) < 75
    let braking = facing_warp && (worst.dist < (worst.half_w + 80)) && (ship.speed > 0)
    let very_close = worst.dist < (worst.half_w + 50)
    let forward = !facing_warp
    let reverse = braking || (facing_warp && very_close)
    let boost = !facing_warp && (worst.dist < (worst.half_w + 75))
    return {angle: escape_angle, forward, reverse, boost}
  }

  // Pick a wander waypoint away from the safe zone, warps, and other bots
  function pick_waypoint(ship) {
    let pad = Math.min(WAYPOINT_PADDING, Math.floor(Math.min(App.vars.bg_width, App.vars.bg_height) / 4))
    let others = App.ships.filter(s => s.is_bot && (s !== ship) && s.visible)
    let warp_margin = (App.vars.warp_size || 80) * 1.5
    let best = null
    let best_score = -1

    for (let i = 0; i < WAYPOINT_CANDIDATES; i++) {
      let x = App.random_int(pad, App.vars.bg_width - pad)
      let y = App.random_int(pad, App.vars.bg_height - pad)

      if (App.near_safe_zone(x, y)) {
        continue
      }

      let near_warp = Array.isArray(App.warps) && App.warps.some(warp => {
        return App.wrapped_delta(x, y, warp.x, warp.y).dist < warp_margin
      })

      if (near_warp) {
        continue
      }

      let min_other = Infinity

      for (let other of others) {
        let d = App.wrapped_delta(x, y, other.x, other.y).dist

        if (d < min_other) {
          min_other = d
        }
      }

      if (min_other > best_score) {
        best_score = min_other
        best = {x, y}
      }
    }

    if (best) {
      return best
    }

    let [fx, fy] = App.get_random_coords()
    return {x: fx, y: fy}
  }

  // Choose the highest-priority enemy ship within view distance, or null
  function select_target(ship, brain, now) {
    let view_dist = Number(App.vars.bot_view_distance) || 700
    let best = null
    let best_score = Infinity

    let recent_attacker = ship.last_attacker &&
      ((now - ship.last_attacker_date) < ATTACKER_MEMORY_MS)
      ? ship.last_attacker
      : null

    for (let other of App.ships) {
      if ((other === ship) || !other.visible || other.destroyed || other.in_safe_zone || other.is_invulnerable()) {
        continue
      }

      let {dist} = App.wrapped_delta(ship.x, ship.y, other.x, other.y)

      if (dist > view_dist) {
        continue
      }

      let score = dist

      if (!other.is_bot) {
        score *= HUMAN_SCORE_MULT
      }

      if (other === recent_attacker) {
        score *= ATTACKER_SCORE_MULT
      }

      if (other.skull) {
        score *= SKULL_SCORE_MULT
      }

      if ((brain.target_kind === `ship`) && (brain.target === other)) {
        score *= STICKY_SCORE_MULT
      }

      if (score < best_score) {
        best_score = score
        best = other
      }
    }

    return best
  }

  // Drop a mine periodically when carrying mines (used while fleeing or circling)
  function maybe_drop_mine(ship, brain, now) {
    if (ship.skull || (ship.laser_type !== `mines`) || ship.confused || ship.in_safe_zone) {
      return
    }

    if ((now >= ship.laser_lock) && ((now - brain.last_mine_date) >= MINE_COOLDOWN_MS)) {
      App.fire_laser(ship)
      brain.last_mine_date = now
    }
  }

  // Retreat to the safe zone when possible, or break contact outside to start health regen
  function think_retreat(ship, brain, now) {
    brain.state = `retreat`
    brain.target = null
    brain.target_kind = null
    ship.fire_press = false
    ship.charge_press = false
    // Already inside sanctuary: stay put and heal even if the zone gets locked (locks only block entry)
    if (ship.in_safe_zone && !ship.skull) {
      brain.desired_angle = null
      ship.reset_arrows(true)
      return
    }

    let can_use_zone = App.safe_zone && !App.safe_zone.locked && !ship.skull

    if (can_use_zone) {
      let {dx, dy} = App.wrapped_delta(ship.x, ship.y, App.safe_zone.centerX, App.safe_zone.centerY)
      let angle = bearing_deg(dx, dy)
      let threat = select_target(ship, brain, now)
      let threat_dist = threat ? App.wrapped_delta(ship.x, ship.y, threat.x, threat.y).dist : Infinity
      steer_toward(ship, angle, true, threat_dist < 400)
      maybe_drop_mine(ship, brain, now)
      return
    }

    let threat = select_target(ship, brain, now)

    if (threat) {
      let {dx, dy, dist} = App.wrapped_delta(ship.x, ship.y, threat.x, threat.y)
      let away_angle = App.normalize_angle(bearing_deg(dx, dy) + 180)
      steer_toward(ship, away_angle, true, dist < 350)
      maybe_drop_mine(ship, brain, now)
      return
    }

    think_wander(ship, brain, now, false)
  }

  // Engage an enemy ship using weapon-specific range, lead aiming, boost, melee fuel, or mines
  function think_engage_ship(ship, brain, target, now) {
    brain.state = `engage`
    let {dx, dy, dist} = App.wrapped_delta(ship.x, ship.y, target.x, target.y)
    let skill_mult = 2 - brain.skill
    let reaction_ms = (Number(App.vars.bot_reaction_ms) || 0) * skill_mult
    let max_jitter = (Number(App.vars.bot_aim_jitter) || 0) * skill_mult
    let fire_cone = Number(App.vars.bot_fire_cone) || 12
    brain.aim_offset = ((Math.random() * 2) - 1) * max_jitter
    let reacted = (now - brain.engage_date) >= reaction_ms
    let weapon = ship.skull ? `skull` : ship.laser_type

    // Melee lasers (flame, blade): close to range and hold fire_press while fuel is unlocked
    if (App.melee_lasers.includes(weapon)) {
      ship.charge_press = false

      if (ship.fuel_locked) {
        ship.fire_press = false
        let away = App.normalize_angle(bearing_deg(dx, dy) + (135 * brain.strafe_dir))
        steer_toward(ship, away, true, dist < 160)
        return
      }

      let lead_t = Math.min(dist / 4, 20)
      let aim_angle = App.normalize_angle(bearing_deg(dx + ((target.vx || 0) * lead_t), dy + ((target.vy || 0) * lead_t)) + brain.aim_offset)
      let aim_err = Math.abs(App.angle_diff(ship.rotation, aim_angle))

      if (weapon === `blade`) {
        // Blades spin at ~30px inradius (~51px hit reach) and shield lasers, so press right in
        steer_toward(ship, aim_angle, ship.in_safe_zone || (dist > 25), dist > 110)
        let hold_range = ship.fire_press ? BLADE_RANGE + 20 : BLADE_RANGE
        ship.fire_press = reacted && !ship.confused && !ship.in_safe_zone && (dist <= hold_range)
      }
      else {
        steer_toward(ship, aim_angle, ship.in_safe_zone || (dist > 65), dist > 150)
        let hold_range = ship.fire_press ? FLAME_RANGE + 25 : FLAME_RANGE
        ship.fire_press = reacted && !ship.confused && !ship.in_safe_zone && (dist <= hold_range) && (aim_err <= (fire_cone * 1.5))
      }

      return
    }

    ship.fire_press = false

    // Mines: orbit at close-medium range and drop mines along the path
    if (weapon === `mines`) {
      ship.charge_press = false
      let to_target = bearing_deg(dx, dy)
      let orbit_offset = 70

      if (dist > 160) {
        orbit_offset = 25
      }
      else if (dist < 90) {
        orbit_offset = 115
      }

      let move_angle = App.normalize_angle(to_target + (orbit_offset * brain.strafe_dir))
      steer_toward(ship, move_angle, true, dist > 260)

      if (reacted && (dist <= 220)) {
        maybe_drop_mine(ship, brain, now)
      }

      return
    }

    // Projectile lasers (including skull)
    let spec = App.Laser.types[weapon] || App.Laser.types.single
    let laser_speed = spec.speed || 4
    let pixel_range = (spec.max_distance || 110) * laser_speed
    let preferred = pixel_range * 0.5

    // Imperfect lead (scaled by skill) so dodging and strafing actually throw bots off
    let lead_scale = 0.6 + (0.3 * brain.skill)
    let lead_t = Math.min(dist / laser_speed, 60) * lead_scale
    let lead_dx = dx + ((target.vx || 0) * lead_t)
    let lead_dy = dy + ((target.vy || 0) * lead_t)
    let aim_angle = App.normalize_angle(bearing_deg(lead_dx, lead_dy) + brain.aim_offset)
    let aim_err = Math.abs(App.angle_diff(ship.rotation, aim_angle))

    // Charged shot: occasionally build a charge on a slower mid/far target
    if (ship.charge_press) {
      let keep_charging = reacted && !ship.confused && !ship.in_safe_zone &&
        (dist <= (pixel_range * 1.05)) && (aim_err <= (fire_cone * 2.5))

      if (!keep_charging) {
        ship.charge_press = false
      }
    }
    else if (reacted && !ship.confused && !ship.boost && !ship.in_safe_zone && !ship.charge_unloaded) {
      let target_speed = Math.hypot(target.vx || 0, target.vy || 0)

      let good_charge = (dist > (preferred * 0.85)) && (dist < (pixel_range * 0.95)) &&
        (target_speed < CHARGE_MAX_TARGET_SPEED) && (aim_err <= (fire_cone * 1.5))

      if (good_charge && (Math.random() < CHARGE_START_CHANCE)) {
        ship.charge_press = true
      }
    }

    // Never back deeper into the safe zone while healthy and trying to fight
    let forward = ship.in_safe_zone || (dist > (preferred - 40))
    let reverse = !ship.in_safe_zone && (dist < (preferred - 80))
    let boost = !ship.charge_press && (dist > (preferred + 180))
    steer_toward(ship, aim_angle, forward, boost, reverse)

    if (reacted && !ship.confused && !ship.charge_press && !ship.in_safe_zone) {
      let ready = (now >= ship.laser_lock) && (now >= brain.next_fire_date)

      if ((dist <= (pixel_range * 0.95)) && (aim_err <= fire_cone) && ready) {
        App.fire_laser(ship)
        let extra = (Number(App.vars.bot_fire_delay_ms) || 0) * skill_mult * (0.75 + (Math.random() * 0.6))
        brain.next_fire_date = ship.laser_lock + extra
      }
    }
  }

  // Shoot an active warp from a safe standoff distance to earn an upgrade
  function think_engage_warp(ship, brain, warp, now) {
    brain.state = `engage_warp`
    let {dx, dy, dist} = App.wrapped_delta(ship.x, ship.y, warp.x, warp.y)
    let angle = bearing_deg(dx, dy)
    let aim_err = Math.abs(App.angle_diff(ship.rotation, angle))
    let fire_cone = Number(App.vars.bot_fire_cone) || 12
    let half_w = (warp.width || App.vars.warp_size) / 2
    let weapon = ship.skull ? `skull` : ship.laser_type
    ship.charge_press = false

    if (App.melee_lasers.includes(weapon)) {
      // Blade hits ~45px past ship center; flame reaches ~120px ahead. Keep outside the warp's box
      let standoff = weapon === `blade` ? half_w + 32 : half_w + 65
      let fire_reach = weapon === `blade` ? half_w + 50 : half_w + 100

      if (ship.fuel_locked) {
        ship.fire_press = false
        steer_toward(ship, App.normalize_angle(angle + 180), true, false)
        return
      }

      steer_toward(ship, angle, dist > (standoff + 12), false, dist < (standoff - 12))
      ship.fire_press = !ship.confused && (dist <= fire_reach) && ((weapon === `blade`) || (aim_err <= (fire_cone * 1.5)))
      return
    }

    ship.fire_press = false
    let standoff = half_w + 150
    steer_toward(ship, angle, dist > (standoff + 40), false, dist < (standoff - 40))

    let ready = (now >= ship.laser_lock) && (now >= brain.next_fire_date)

    if (!ship.confused && (dist <= WARP_SHOOT_RANGE) && (aim_err <= fire_cone) && ready) {
      App.fire_laser(ship)
      let extra = (Number(App.vars.bot_fire_delay_ms) || 0) * (0.75 + (Math.random() * 0.6))
      brain.next_fire_date = ship.laser_lock + extra
    }
  }

  // Roam between random waypoints, occasionally stopping to shoot nearby active warps
  function think_wander(ship, brain, now, allow_warps = true) {
    brain.state = `wander`
    ship.fire_press = false
    ship.charge_press = false

    // Don't camp in the safe zone when healthy
    if (ship.in_safe_zone && App.safe_zone) {
      let {dx, dy} = App.wrapped_delta(App.safe_zone.centerX, App.safe_zone.centerY, ship.x, ship.y)
      let out_angle = dx || dy ? bearing_deg(dx, dy) : ship.rotation
      steer_toward(ship, out_angle, true, false)
      return
    }

    // Continue or pick an active warp to shoot for upgrades (mines and spores can't damage warps)
    let can_damage_warp = !ship.skull && (ship.laser_type !== `mines`) && (ship.laser_type !== `spores`)

    if (!can_damage_warp && (brain.target_kind === `warp`)) {
      brain.target = null
      brain.target_kind = null
    }

    if (allow_warps && can_damage_warp && Array.isArray(App.warps)) {
      let current_warp = brain.target_kind === `warp` ? brain.target : null

      if (current_warp && current_warp.active) {
        let {dist} = App.wrapped_delta(ship.x, ship.y, current_warp.x, current_warp.y)

        if (dist <= (Number(App.vars.bot_view_distance) || 700)) {
          think_engage_warp(ship, brain, current_warp, now)
          return
        }
      }

      brain.target = null
      brain.target_kind = null

      if (Math.random() < WARP_SHOOT_CHANCE) {
        let nearest = null
        let nearest_dist = WARP_SHOOT_RANGE

        for (let warp of App.warps) {
          if (!warp.active) {
            continue
          }

          let {dist} = App.wrapped_delta(ship.x, ship.y, warp.x, warp.y)

          if (dist < nearest_dist) {
            nearest_dist = dist
            nearest = warp
          }
        }

        if (nearest) {
          brain.target = nearest
          brain.target_kind = `warp`
          brain.engage_date = now
          think_engage_warp(ship, brain, nearest, now)
          return
        }
      }
    }

    let need_waypoint = !brain.waypoint || ((now - brain.waypoint_date) >= WAYPOINT_TIMEOUT_MS)

    if (!need_waypoint) {
      let {dist} = App.wrapped_delta(ship.x, ship.y, brain.waypoint.x, brain.waypoint.y)

      if (dist < WAYPOINT_REACHED) {
        need_waypoint = true
      }
    }

    if (need_waypoint) {
      brain.waypoint = pick_waypoint(ship)
      brain.waypoint_date = now
    }

    let {dx, dy} = App.wrapped_delta(ship.x, ship.y, brain.waypoint.x, brain.waypoint.y)
    steer_toward(ship, bearing_deg(dx, dy), true, false)
  }

  // Run one decision cycle for a single bot
  function think_bot(ship, brain, now) {
    // Drop stale waypoint and target if the ship just jumped across the map (e.g. through a live warp)
    if ((brain.last_x !== null) && (brain.last_y !== null)) {
      let jumped = App.wrapped_delta(brain.last_x, brain.last_y, ship.x, ship.y).dist

      if (jumped > TELEPORT_JUMP_PX) {
        brain.waypoint = null
        brain.target = null
        brain.target_kind = null
      }
    }

    brain.last_x = ship.x
    brain.last_y = ship.y

    // Clear charge_unloaded once the bot isn't holding charge (ship_update handles this for humans)
    if (ship.charge_unloaded && !ship.charge_press) {
      ship.charge_unloaded = false
    }

    // Retreat hysteresis: enter below low_health%, leave once recovered
    let hp_pct = ship.health_percentage()

    if (hp_pct <= App.vars.low_health) {
      brain.retreating = true
    }
    else if (brain.retreating) {
      let exit_pct = ship.in_safe_zone ? RETREAT_EXIT_ZONE : RETREAT_EXIT_OPEN

      if (hp_pct >= exit_pct) {
        brain.retreating = false
      }
    }

    if (brain.retreating) {
      think_retreat(ship, brain, now)
    }
    else {
      let target = select_target(ship, brain, now)

      if (target) {
        if ((brain.target_kind !== `ship`) || (brain.target !== target)) {
          brain.target = target
          brain.target_kind = `ship`
          brain.engage_date = now
        }

        think_engage_ship(ship, brain, target, now)
      }
      else {
        if (brain.target_kind === `ship`) {
          brain.target = null
          brain.target_kind = null
        }

        think_wander(ship, brain, now)
      }
    }

    // Deadly warp avoidance overrides steering so bots never fly into a trap
    let escape = find_deadly_warp_escape(ship)

    if (escape) {
      ship.charge_press = false
      ship.fire_press = false
      steer_toward(ship, escape.angle, escape.forward, escape.boost, escape.reverse)
    }
  }

  // Called once per simulation tick before move_ships
  App.update_bots = () => {
    if (App.bots_started) {
      App.sync_bots(false)
    }

    let bots = App.get_bots()

    if (!bots.length) {
      App.bots_idle = App.are_bots_idle()
      App.clear_bot_chat?.()
      return
    }

    let now = Date.now()
    let think_ms = Number(App.vars.bot_think_ms) || DEFAULT_THINK_MS
    let idle = App.are_bots_idle()

    if (idle) {
      App.clear_bot_chat?.()

      if (!App.bots_idle) {
        App.bots_idle = true

        for (let bot of bots) {
          bot.reset_arrows(true)
        }
      }

      return
    }

    // Leaving idle: reset every bot's brain so they don't snap onto a returning player
    if (App.bots_idle) {
      App.bots_idle = false

      for (let [index, bot] of bots.entries()) {
        bot.brain = create_brain(index, think_ms, now)
        bot.reset_arrows(true)
      }
    }

    App.update_bot_chat?.(now)

    for (let [index, bot] of bots.entries()) {
      try {
        if (!bot.brain) {
          bot.brain = create_brain(index, think_ms, now)
        }

        if (bot.destroyed || !bot.visible) {
          bot.brain.was_destroyed = true
          bot.reset_arrows(true)
          continue
        }

        if (bot.brain.was_destroyed) {
          bot.brain = create_brain(index, think_ms, now)
        }

        if (now < bot.brain.next_think) {
          if (bot.brain.desired_angle !== null) {
            apply_turn(bot, bot.brain.desired_angle)
          }

          continue
        }

        bot.brain.next_think = now + think_ms
        think_bot(bot, bot.brain, now)
      }
      catch (err) {
        console.error(`Error updating bot ${bot.username}:`, err)
      }
    }
  }
}
