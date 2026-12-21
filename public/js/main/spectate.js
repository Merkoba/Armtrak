// Spectator camera. Spectators used to sit on the Safe Zone, the one place ships avoid,
// so the first thing a visitor saw was an empty screen. While nobody has touched the
// camera it acts like a director: it follows the hottest fight (shots, hits and kills,
// not just ships being near each other), frames both fighters, stays on a kill long
// enough to see it and then follows the killer, and cuts instead of panning across
// empty map. Dragging the map or the minimap takes over, and resetting the camera
// (middle click) hands it back
const SPECTATE_RANGE = 450
const SPECTATE_THINK_DELAY = 1 * App.SECOND
const SPECTATE_MIN_HOLD = 6 * App.SECOND
const SPECTATE_MAX_HOLD = 25 * App.SECOND
const SPECTATE_GLIDE = 0.05
const SPECTATE_SNAP = 0.5

// Heat: combat events add to a ship's heat, which halves every few seconds
const SPECTATE_HEAT_HALF_LIFE = 4 * App.SECOND
const SPECTATE_FIRE_HEAT = 1
const SPECTATE_HIT_HEAT = 4
const SPECTATE_KILL_HEAT = 8

// A ship's last opponent counts as its fight partner for this long
const SPECTATE_FOE_MEMORY = 5 * App.SECOND
const SPECTATE_FOE_SHARE = 0.5
const SPECTATE_NEAR_SCORE = 0.5

// A fight at or above this score is never cut away from for something only a bit better
const SPECTATE_HOT = 3
const SPECTATE_HOT_MULT = 1.5
const SPECTATE_SWITCH_MARGIN = 2
const SPECTATE_QUIET = 1

// After the followed ship is destroyed, stay on the explosion this long
const SPECTATE_LINGER = 2.5 * App.SECOND

// A followed ship that vanished is given this long for its kill event to arrive
const SPECTATE_LOST_GRACE = 600

// Framing: how far toward the opponent to aim, and the margin that keeps the followed ship on screen
const SPECTATE_FOE_WEIGHT = 0.4
const SPECTATE_FRAME_MARGIN = 80

// Moves longer than this many screens cut instead of gliding through empty map
const SPECTATE_CUT_SCREENS = 1.25

// A followed ship that crosses the map edge again this soon after the camera followed it
// across is left for another scene, and kept off camera for a while
const SPECTATE_RECROSS_WINDOW = 3 * App.SECOND
const SPECTATE_AVOID = 8 * App.SECOND

// Id of the ship being followed, if any
App.spectate_target = null
App.spectate_since = 0
App.spectate_thought = 0

// Per ship id: {heat, date, foe_id, foe_date}
App.spectate_heat = new Map()

// Where the camera rests after the followed ship died: {x, y, until, killer_id}
App.spectate_linger = null

// The followed ship that just vanished: {id, date}
App.spectate_lost = null

// Last point the camera aimed at (and the ship it was for), held while waiting on a vanished ship
App.spectate_last_focus = null
App.spectate_focus_target = null

// The followed ship's last crossing of the map edge: {id, date}
App.spectate_edge_cross = null

// A ship the director leaves alone for a while after it bounced across the edge: {id, until}
App.spectate_avoid = null

// Whether a ship is on the map to be watched (not destroyed, AFK or inside a rift)
App.spectate_watchable = (ship) => {
  return Boolean(ship && ship.visible && ship.container && !ship.container.destroyed)
}

// A ship's heat right now, after decay
App.spectate_get_heat = (id, now = Date.now()) => {
  let entry = App.spectate_heat.get(id)

  if (!entry) {
    return 0
  }

  return entry.heat * Math.pow(0.5, (now - entry.date) / SPECTATE_HEAT_HALF_LIFE)
}

// Add heat to a ship, and remember who it's fighting
App.spectate_add_heat = (id, amount, foe_id = null, now = Date.now()) => {
  if ((id === undefined) || (id === null)) {
    return
  }

  let entry = App.spectate_heat.get(id) || {heat: 0, date: now, foe_id: null, foe_date: 0}
  entry.heat = App.spectate_get_heat(id, now) + amount
  entry.date = now

  if ((foe_id !== null) && (foe_id !== undefined) && (foe_id !== id)) {
    entry.foe_id = foe_id
    entry.foe_date = now
  }

  App.spectate_heat.set(id, entry)
}

// A ship fired a new laser
App.spectate_on_fire = (ship_id) => {
  App.spectate_add_heat(ship_id, SPECTATE_FIRE_HEAT)
}

// A laser hit a ship: both sides of the exchange heat up and become each other's foe
App.spectate_on_hit = (shooter_id, victim_id) => {
  if (shooter_id === victim_id) {
    return
  }

  App.spectate_add_heat(shooter_id, SPECTATE_HIT_HEAT, victim_id)
  App.spectate_add_heat(victim_id, SPECTATE_HIT_HEAT, shooter_id)
}

// A ship was destroyed at (x, y). If it was the one being followed, hold on the
// explosion, then hand the camera to the killer
App.spectate_on_kill = (killer_id, victim_id, x, y) => {
  let now = Date.now()
  let self_kill = (killer_id === null) || (killer_id === undefined) || (killer_id === victim_id)

  if (!self_kill) {
    App.spectate_add_heat(killer_id, SPECTATE_KILL_HEAT)
  }

  App.spectate_heat.delete(victim_id)

  // The ship may have vanished in a game update just before this event arrived
  let lost = App.spectate_lost && (App.spectate_lost.id === victim_id)

  if (App.joined || ((victim_id !== App.spectate_target) && !lost)) {
    return
  }

  App.spectate_lost = null

  App.spectate_linger = {
    x,
    y,
    until: now + SPECTATE_LINGER,
    killer_id: self_kill ? null : killer_id,
  }
}

// The opponent a ship is fighting right now, if it's still around and close enough to frame
App.spectate_foe = (ship, now = Date.now()) => {
  let entry = App.spectate_heat.get(ship.id)

  if (!entry || (entry.foe_id === null) || ((now - entry.foe_date) > SPECTATE_FOE_MEMORY)) {
    return null
  }

  let foe = App.get_ship_by_id(entry.foe_id)
  return App.spectate_watchable(foe) ? foe : null
}

// Wrapped (shortest) vector from one ship to another
App.spectate_delta = (from, to) => {
  let dx = App.wrap_delta(to.container.x - from.container.x, App.vars.bg_width)
  let dy = App.wrap_delta(to.container.y - from.container.y, App.vars.bg_height)
  return {dx, dy, dist: Math.hypot(dx, dy)}
}

// How much is going on around a ship. Mostly real combat (its heat, plus part of its
// opponent's), a little for ships nearby, and extras for the ones worth seeing anyway
App.spectate_interest = (ship, now = Date.now()) => {
  let score = App.spectate_get_heat(ship.id, now)
  let foe = App.spectate_foe(ship, now)

  if (foe) {
    score += App.spectate_get_heat(foe.id, now) * SPECTATE_FOE_SHARE
  }

  for (let other of App.ships) {
    if ((other === ship) || !App.spectate_watchable(other)) {
      continue
    }

    if (App.spectate_delta(ship, other).dist <= SPECTATE_RANGE) {
      score += SPECTATE_NEAR_SCORE
    }
  }

  if (ship.skull) {
    score += 1
  }

  if (ship.boom_charging) {
    score += 1
  }

  if (ship.laser_charging) {
    score += 1
  }

  // Melee hits don't send hit events to everyone, but the burn shows
  if (ship.burning) {
    score += 2
  }

  if ((ship.kills || 0) >= 3) {
    score += 1
  }

  // On the ropes in an active fight
  let low = ship.max_health && (ship.health <= (ship.max_health * 0.35))

  if (low && foe) {
    score += 1
  }

  return score
}

// The most interesting watchable ship, leaving out the given ids: {ship, score}
App.best_spectate_ship = (now, skip_ids) => {
  let best = null
  let best_score = -Infinity

  for (let ship of App.ships) {
    if (skip_ids.includes(ship.id) || !App.spectate_watchable(ship)) {
      continue
    }

    let score = App.spectate_interest(ship, now)

    // Quiet ships take turns: the random part only breaks ties between them
    if (score < SPECTATE_QUIET) {
      score += Math.random() * 0.5
    }

    if (score > best_score) {
      best_score = score
      best = ship
    }
  }

  return {ship: best, score: best_score}
}

// The ship to follow. The current one keeps the camera for a while, and while its fight
// is hot it only loses it to something clearly better. A quiet ship is dropped after a
// long turn so a quiet arena still cycles through its ships
App.pick_spectate_target = (now = Date.now()) => {
  let current = App.get_ship_by_id(App.spectate_target)

  if (!App.spectate_watchable(current)) {
    current = null
  }

  let held = now - App.spectate_since

  if (current && (held < SPECTATE_MIN_HOLD)) {
    return current
  }

  let current_score = current ? App.spectate_interest(current, now) : -Infinity
  let hot = current_score >= SPECTATE_HOT
  let skip = current ? [current.id] : []
  let avoid = App.spectate_avoid

  if (avoid && (now < avoid.until)) {
    skip.push(avoid.id)
  }

  let {ship: best, score: best_score} = App.best_spectate_ship(now, skip)

  // Only the avoided ship is left to watch
  if (!current && !best && avoid) {
    return App.best_spectate_ship(now, []).ship
  }

  if (!current) {
    return best
  }

  if (!best) {
    return current
  }

  if (hot) {
    let clearly_better = best_score >= ((current_score * SPECTATE_HOT_MULT) + SPECTATE_SWITCH_MARGIN)
    return clearly_better ? best : current
  }

  // A quiet ship's turn is over
  if (held >= SPECTATE_MAX_HOLD) {
    return best
  }

  return best_score >= (current_score + SPECTATE_SWITCH_MARGIN) ? best : current
}

// Point the camera at a ship, or between it and its opponent so both are in the
// shot, never letting the followed ship itself slip off screen
App.spectate_focus = (ship, now = Date.now()) => {
  let x = ship.container.x
  let y = ship.container.y
  let foe = App.spectate_foe(ship, now)

  if (!foe) {
    return {x, y}
  }

  let {dx, dy} = App.spectate_delta(ship, foe)
  let max_x = Math.max(0, (App.view.width / 2) - SPECTATE_FRAME_MARGIN)
  let max_y = Math.max(0, (App.view.height / 2) - SPECTATE_FRAME_MARGIN)
  let off_x = Math.max(-max_x, Math.min(max_x, dx * SPECTATE_FOE_WEIGHT))
  let off_y = Math.max(-max_y, Math.min(max_y, dy * SPECTATE_FOE_WEIGHT))
  return {x: x + off_x, y: y + off_y}
}

// The camera stops at the map's edges, so a followed ship crossing one flips the view to
// the far side of the map. Follow it across once, but a ship that dips straight back
// would flip the view again, so then switch to a different scene instead
App.spectate_edge_focus = (focus, now) => {
  let last = App.spectate_last_focus

  if (!last || (App.spectate_focus_target !== App.spectate_target)) {
    return focus
  }

  let jumped = (Math.abs(focus.x - last.x) > (App.vars.bg_width / 2)) ||
    (Math.abs(focus.y - last.y) > (App.vars.bg_height / 2))

  if (!jumped) {
    return focus
  }

  let id = App.spectate_target
  let cross = App.spectate_edge_cross
  let recrossed = cross && (cross.id === id) && ((now - cross.date) < SPECTATE_RECROSS_WINDOW)
  App.spectate_edge_cross = {id, date: now}

  if (!recrossed) {
    return focus
  }

  let other = App.best_spectate_ship(now, [id]).ship

  // Nothing else to watch, keep following it
  if (!other) {
    return focus
  }

  App.spectate_avoid = {id, until: now + SPECTATE_AVOID}
  App.set_spectate_target(other.id, now)
  return App.spectate_focus(other, now)
}

// Switch the followed ship
App.set_spectate_target = (id, now) => {
  App.spectate_lost = null

  if (id !== App.spectate_target) {
    App.spectate_target = id
    App.spectate_since = now
  }
}

// Decide what to look at: the kill being lingered on, the killer once that's over,
// or the director's pick
App.spectate_think = (now) => {
  let linger = App.spectate_linger

  if (linger) {
    if (now < linger.until) {
      return
    }

    App.spectate_linger = null
    let killer = App.get_ship_by_id(linger.killer_id)

    if (App.spectate_watchable(killer)) {
      App.set_spectate_target(killer.id, now)
      return
    }

    // Nobody to follow from the kill, let the director pick right away
    App.spectate_since = 0
  }

  let picked = App.pick_spectate_target(now)
  App.set_spectate_target(picked ? picked.id : null, now)
}

// Called every frame. Moves the camera toward what's being watched (or the Safe Zone
// when there's nothing), gliding for short moves and cutting for long ones
App.update_spectator_camera = (delta) => {
  if (App.joined || !App.stage || !App.view) {
    return
  }

  // The spectator moved the camera, it's theirs until they reset it
  if (App.camera_dragging || App.minimap_dragging || App.last_drag_time) {
    App.spectate_target = null
    App.spectate_linger = null
    App.spectate_lost = null
    App.spectate_last_focus = null
    App.spectate_edge_cross = null
    return
  }

  let now = Date.now()
  let lingering = App.spectate_linger && (now < App.spectate_linger.until)
  let lost = App.spectate_target && !App.spectate_watchable(App.get_ship_by_id(App.spectate_target))

  // The followed ship vanished. Hold still briefly in case it was a kill (the event may
  // come a moment later), then move on without waiting for the next regular look
  if (lost && !App.spectate_lost) {
    App.spectate_lost = {id: App.spectate_target, date: now}
  }

  let lost_waiting = lost && ((now - App.spectate_lost.date) < SPECTATE_LOST_GRACE)
  let think_due = lost || ((now - App.spectate_thought) >= SPECTATE_THINK_DELAY)

  if (!lingering && !lost_waiting && think_due) {
    App.spectate_thought = now
    App.spectate_think(now)
  }

  let x = App.vars.bg_width / 2
  let y = App.vars.bg_height / 2
  let ship = App.get_ship_by_id(App.spectate_target)

  if (App.spectate_linger) {
    x = App.spectate_linger.x
    y = App.spectate_linger.y
  }
  else if (App.spectate_watchable(ship)) {
    let focus = App.spectate_edge_focus(App.spectate_focus(ship, now), now)
    App.spectate_last_focus = focus
    App.spectate_focus_target = App.spectate_target
    x = focus.x
    y = focus.y
  }
  else if (App.spectate_lost && App.spectate_last_focus) {
    x = App.spectate_last_focus.x
    y = App.spectate_last_focus.y
  }

  // The camera stops at the map's edges, so aim for where it can actually go
  let width = App.view.width
  let height = App.view.height
  let target_x = Math.max(0, Math.min(x - (width / 2), App.vars.bg_width - width))
  let target_y = Math.max(0, Math.min(y - (height / 2), App.vars.bg_height - height))
  let dx = target_x - App.stage.pivot.x
  let dy = target_y - App.stage.pivot.y

  if ((Math.abs(dx) < SPECTATE_SNAP) && (Math.abs(dy) < SPECTATE_SNAP)) {
    return
  }

  // Far away (a switch across the map, or the followed ship crossing the map edge,
  // which the clamped camera can't follow smoothly): cut instead of a long pan
  if (Math.hypot(dx, dy) > (Math.max(width, height) * SPECTATE_CUT_SCREENS)) {
    App.move_stage(target_x, target_y)
    return
  }

  // Same frame rate independent easing the ships use
  let sim_step = Math.min(delta, 0.1) * App.vars.simulation_fps
  let lerp = 1 - Math.pow(1 - SPECTATE_GLIDE, sim_step)
  App.move_stage(App.stage.pivot.x + (dx * lerp), App.stage.pivot.y + (dy * lerp))
}
