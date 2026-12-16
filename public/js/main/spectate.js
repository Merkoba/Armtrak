// Spectator camera. Spectators used to sit on the Safe Zone, the one place ships avoid,
// so the first thing a visitor saw was an empty screen. While nobody has touched the
// camera it follows whichever ship is in the middle of the most action, switching now
// and then. Dragging the map or the minimap takes over, and resetting the camera
// (middle click) hands it back
const SPECTATE_RANGE = 450
const SPECTATE_THINK_DELAY = 1 * App.SECOND
const SPECTATE_MIN_HOLD = 6 * App.SECOND
const SPECTATE_MAX_HOLD = 25 * App.SECOND
const SPECTATE_GLIDE = 0.05
const SPECTATE_STICKY = 1
const SPECTATE_SNAP = 0.5

// Id of the ship being followed, if any
App.spectate_target = null
App.spectate_since = 0
App.spectate_thought = 0

// Whether a ship is on the map to be watched (not destroyed, AFK or inside a rift)
App.spectate_watchable = (ship) => {
  return Boolean(ship && ship.visible && ship.container && !ship.container.destroyed)
}

// How much is going on around a ship: other ships close enough to fight, and a bit
// extra for the ones worth seeing anyway (skulls, ships about to blow up)
App.spectate_interest = (ship) => {
  let score = 0
  let mw = App.vars.bg_width
  let mh = App.vars.bg_height

  for (let other of App.ships) {
    if ((other === ship) || !App.spectate_watchable(other)) {
      continue
    }

    let dx = App.wrap_delta(other.container.x - ship.container.x, mw)
    let dy = App.wrap_delta(other.container.y - ship.container.y, mh)

    if (Math.hypot(dx, dy) <= SPECTATE_RANGE) {
      score += 2
    }
  }

  if (ship.skull) {
    score += 1
  }

  if (ship.boom_charging) {
    score += 1
  }

  return score
}

// The ship to follow. The current one is kept for a while so the camera doesn't jump
// around, then has to earn its place, and is dropped after a long turn so a quiet
// arena still cycles through its ships
App.pick_spectate_target = (now = Date.now()) => {
  let current = App.get_ship_by_id(App.spectate_target)

  if (!App.spectate_watchable(current)) {
    current = null
  }

  let held = now - App.spectate_since

  if (current && (held < SPECTATE_MIN_HOLD)) {
    return current
  }

  let best = null
  let best_score = -Infinity

  for (let ship of App.ships) {
    if (!App.spectate_watchable(ship)) {
      continue
    }

    // The random part breaks ties, so equally quiet ships take turns
    let score = App.spectate_interest(ship) + (Math.random() * 0.5)

    if (ship === current) {
      if (held >= SPECTATE_MAX_HOLD) {
        continue
      }

      score += SPECTATE_STICKY
    }

    if (score > best_score) {
      best_score = score
      best = ship
    }
  }

  // Its turn is over but it's the only ship around
  return best || current
}

// Called every frame. Glides the camera toward the followed ship, or back to the
// Safe Zone when there's nobody to watch
App.update_spectator_camera = (delta) => {
  if (App.joined || !App.stage || !App.view) {
    return
  }

  // The spectator moved the camera, it's theirs until they reset it
  if (App.camera_dragging || App.minimap_dragging || App.last_drag_time) {
    App.spectate_target = null
    return
  }

  let now = Date.now()

  if ((now - App.spectate_thought) >= SPECTATE_THINK_DELAY) {
    App.spectate_thought = now
    let picked = App.pick_spectate_target(now)
    let id = picked ? picked.id : null

    if (id !== App.spectate_target) {
      App.spectate_target = id
      App.spectate_since = now
    }
  }

  let ship = App.get_ship_by_id(App.spectate_target)
  let x = App.vars.bg_width / 2
  let y = App.vars.bg_height / 2

  if (App.spectate_watchable(ship)) {
    x = ship.container.x
    y = ship.container.y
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

  // Same frame rate independent easing the ships use
  let sim_step = Math.min(delta, 0.1) * App.vars.simulation_fps
  let lerp = 1 - Math.pow(1 - SPECTATE_GLIDE, sim_step)
  App.move_stage(App.stage.pivot.x + (dx * lerp), App.stage.pivot.y + (dy * lerp))
}
