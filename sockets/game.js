const tps = (t) => 1000 / t
const SECOND = 1000
const REGEN_DELAY = tps(1)
const REGEN_STEP = 3
const REGEN_STEP_EXTRA = 6
const REGEN_COOLDOWN = 2 * SECOND
const REGEN_KILLS_LIMIT = 5
const SAFE_ZONE_LOCK = 250
const FAR_COORDS_TRIES = 1000

// Lasers are only sent when clients can't predict them: new, changed course,
// drifted from the dead-reckoned path, or this long since the last send
const LASER_RESYNC_MS = 1000
const LASER_DRIFT_PX = 3
const LASER_DRIFT_TICKS = 1.5

module.exports = (io, App) => {
  App.ships = []
  App.lasers = []
  App.lasers_dirty = false

  // Ids of lasers clients know about that were removed since the last network tick
  App.removed_laser_ids = []

  App.start_game = () => {
    App.setup_safe_zone()
    App.start_warps()
    App.start_bots()
    App.start_game_loop()
    App.start_regen_loop()
    App.start_boost_loop()
    App.start_warp_loop()
    App.start_boom_loop()
  }

  App.start_game_loop = () => {
    let network_delay = tps(App.vars.network_fps)
    let simulation_delay = tps(App.vars.simulation_fps)
    let next_sim = Date.now()
    let next_net = Date.now()

    let game_loop = () => {
      App.safe_run(`simulation`, App.update_simulation)
      let now = Date.now()
      next_sim += simulation_delay

      if ((now - next_sim) > 250) {
        next_sim = now + simulation_delay
      }

      setTimeout(game_loop, Math.max(1, next_sim - now))
    }

    let network_loop = () => {
      App.safe_run(`network`, App.emit_game_state)
      let now = Date.now()
      next_net += network_delay

      if ((now - next_net) > 250) {
        next_net = now + network_delay
      }

      setTimeout(network_loop, Math.max(1, next_net - now))
    }

    game_loop()
    network_loop()
  }

  // An exception inside a timer callback would crash the whole server,
  // log it instead so one bad tick doesn't take the game down
  App.safe_run = (name, func) => {
    try {
      func()
    }
    catch (err) {
      console.error(`Error in ${name} loop:`, err)
    }
  }

  App.update_simulation = () => {
    App.update_bots()
    App.check_rifts()
    App.move_ships()
    App.move_lasers()
    App.check_bursts()
    App.check_lasers()
    App.check_laser_charges()
    App.check_fuel()
    App.compact_lasers()
  }

  App.emit_game_state = (force = false) => {
    // Lasers can be removed outside the simulation tick (disconnects, self destructs)
    App.compact_lasers()

    let ships = []

    for (let ship of App.ships) {
      if (ship.changed || force) {
        ships.push(ship.to_obj())
        ship.changed = false
      }
    }

    let lasers = []
    let now = Date.now()

    for (let laser of App.lasers) {
      let obj = laser.to_obj()

      if (force || App.laser_needs_sync(laser, obj, now)) {
        lasers.push(obj)
        laser.net_sent = {obj, date: now}
      }
    }

    let removed_lasers = App.removed_laser_ids
    App.removed_laser_ids = []

    let warps = []

    for (let warp of App.warps) {
      if (warp.changed || force) {
        warps.push(warp.to_obj())
        warp.changed = false
      }
    }

    if (!force && !ships.length && !lasers.length && !warps.length && !removed_lasers.length) {
      return
    }

    // A forced update carries every laser, so clients drop any they still have
    // that aren't in it (joins use this to start from a complete list)
    App.emit_all(`update`, {
      type: `game_update`,
      ships,
      lasers,
      removed_lasers,
      full_lasers: force,
      warps,
    })
  }

  // Whether a laser has to be sent this network tick. Clients dead-reckon lasers
  // from their last x/y and velocity (in simulation steps of wall time), so the same
  // prediction is made here and the laser is only resent when it no longer holds
  App.laser_needs_sync = (laser, obj, now) => {
    let last = laser.net_sent

    if (!last || ((now - last.date) >= LASER_RESYNC_MS)) {
      return true
    }

    let prev = last.obj

    // Flames and blades are attached to and spun around their owner ship on clients,
    // so x, y, and rotation don't need 20Hz resends—only property changes or 1s resync
    if (App.melee_lasers.includes(laser.type)) {
      return (obj.width !== prev.width) ||
        (obj.height !== prev.height) ||
        (obj.username !== prev.username) ||
        (obj.blade_index !== prev.blade_index)
    }

    // Clients simulate spore swoop, spin, and constant-rate seeking arcs locally from
    // rng_state, spore_step, and seek_turn — so only resend on warps, bounces/reflections,
    // seek-state or turn-rate transitions, or the 1s resync heartbeat
    if (laser.type === `spores`) {
      let seeking_arc = (obj.seek_turn || 0) !== 0

      return (obj.course_seq !== prev.course_seq) ||
        ((obj.seek_turn || 0) !== (prev.seek_turn || 0)) ||
        (Boolean(obj.seeking) !== Boolean(prev.seeking)) ||
        (!seeking_arc && ((obj.base_vx !== prev.base_vx) || (obj.base_vy !== prev.base_vy))) ||
        (obj.width !== prev.width) ||
        (obj.height !== prev.height) ||
        (obj.username !== prev.username)
    }

    // Clients simulate ripple's sine wave locally from base velocity and wave step,
    // so only resend on course changes (bounces/reflections), warps, or centerline drift
    if (laser.type === `ripple`) {
      let same_course = (obj.base_vx === prev.base_vx) &&
        (obj.base_vy === prev.base_vy) &&
        (obj.course_seq === prev.course_seq) &&
        (obj.mode === prev.mode) &&
        (obj.width === prev.width) &&
        (obj.height === prev.height) &&
        (obj.username === prev.username)

      if (!same_course) {
        return true
      }

      let mw = App.vars.bg_width
      let mh = App.vars.bg_height
      let [cx, cy] = App.ripple_center(obj.x, obj.y, obj.base_vx, obj.base_vy, obj.ripple_step, obj.mode, mw, mh)
      let [pcx, pcy] = App.ripple_center(prev.x, prev.y, prev.base_vx, prev.base_vy, prev.ripple_step, prev.mode, mw, mh)
      let steps = ((now - last.date) / 1000) * App.vars.simulation_fps
      let dx = App.wrap_delta(cx - (pcx + (prev.base_vx * steps)), mw)
      let dy = App.wrap_delta(cy - (pcy + (prev.base_vy * steps)), mh)
      let tolerance = LASER_DRIFT_PX + (Math.hypot(prev.base_vx, prev.base_vy) * LASER_DRIFT_TICKS)
      return Math.hypot(dx, dy) > tolerance
    }

    // Any change besides the position (velocity, rotation, size, owner) is sent right away
    for (let key in obj) {
      if ((key !== `x`) && (key !== `y`) && (obj[key] !== prev[key])) {
        return true
      }
    }

    let steps = laser.static() ? 0 : ((now - last.date) / 1000) * App.vars.simulation_fps
    let dx = App.wrap_delta(obj.x - (prev.x + (prev.vx * steps)), App.vars.bg_width)
    let dy = App.wrap_delta(obj.y - (prev.y + (prev.vy * steps)), App.vars.bg_height)

    // Timer jitter leaves the simulation a tick ahead of or behind the wall clock,
    // so allow that much movement on top of the base drift. Course changes are
    // already caught by the velocity check above
    let tolerance = LASER_DRIFT_PX + (Math.hypot(prev.vx, prev.vy) * LASER_DRIFT_TICKS)
    return Math.hypot(dx, dy) > tolerance
  }

  App.start_regen_loop = () => {
    function regen() {
      App.safe_run(`regen`, do_regen)

      setTimeout(() => {
        regen()
      }, REGEN_DELAY)
    }

    function do_regen() {
      for (let ship of App.ships) {
        if (!ship.visible) {
          continue
        }

        if ((Date.now() - ship.damage_date) < REGEN_COOLDOWN) {
          continue
        }

        let step

        if (ship.health < ship.max_health) {
          if (ship.in_safe_zone) {
            step = REGEN_STEP_EXTRA
          }
          else {
            step = REGEN_STEP
          }

          if (ship.kills >= REGEN_KILLS_LIMIT) {
            step = parseInt(step / 2)
          }

          ship.health += step

          if (ship.health > ship.max_health) {
            ship.health = ship.max_health
          }
        }
      }
    }

    regen()
  }

  App.get_random_coords = () => {
    let x = App.random_int(10, App.vars.bg_width - 10)
    let y = App.random_int(10, App.vars.bg_height - 10)
    return [x, y]
  }

  App.get_far_coords = (thing, min_distance, padding) => {
    let x, y
    let distance_squared
    let tries = 0

    // We compare squared distances to avoid the expensive Math.sqrt() calculation inside the loop.
    let min_distance_squared = min_distance * min_distance

    do {
      // A distance the padded map can't fit (a smaller bg_width/bg_height in vars.json)
      // used to loop forever and freeze the whole server. Settle for the last point
      if (tries >= FAR_COORDS_TRIES) {
        break
      }

      tries += 1

      // 1. Generate a random candidate point within the padded boundaries.
      // The range for the random number now respects the padding.
      x = App.random_int(padding, App.vars.bg_width - padding)
      y = App.random_int(padding, App.vars.bg_height - padding)

      // 2. Calculate the squared distance from the thing to the new point.
      let dx = x - thing.x
      let dy = y - thing.y
      distance_squared = dx * dx + dy * dy

      // 3. If the point is too close (or touches the safe zone or another warp), try again.
    } while ((distance_squared < min_distance_squared) || App.near_safe_zone(x, y) || App.near_other_warp(x, y, thing))

    // 4. Return the coordinates once a suitable point is found.
    return [x, y]
  }

  // Whether a warp placed here would touch the safe zone. Warps (and their destinations)
  // could land inside it: lasers there only hit the zone, so such a warp couldn't be
  // shot, but it still pulled ships out of the sanctuary. A warp's size is the margin
  App.near_safe_zone = (x, y) => {
    let zone = App.safe_zone

    if (!zone) {
      return false
    }

    let reach = zone.radius + App.vars.warp_size
    let dx = x - zone.centerX
    let dy = y - zone.centerY
    return ((dx * dx) + (dy * dy)) < (reach * reach)
  }

  App.setup_safe_zone = () => {
    let height = App.vars.safe_zone_height + (App.vars.safe_zone_border * 2)
    App.safe_zone = {}
    App.safe_zone.width = height
    App.safe_zone.height = height
    App.safe_zone.x = (App.vars.bg_width / 2) - (height / 2)
    App.safe_zone.y = (App.vars.bg_height / 2) - (height / 2)
    App.safe_zone.radius = height / 2
    App.safe_zone.centerX = App.vars.bg_width / 2
    App.safe_zone.centerY = App.vars.bg_height / 2
    App.safe_zone.radius_squared = Math.pow(height / 2, 2)
    App.safe_zone.hit_date = Date.now()
    App.safe_zone.locked = false
  }

  App.get_random_model = (model) => {
    return App.random_number({min: 1, max: App.vars.num_models, exclude: [model]})
  }

  App.model_change = (socket, data) => {
    let ship = socket.ak_ship

    if (!ship || !data) {
      return
    }

    ship.set_model_mode(data.model)
    ship.update_model()
  }

  App.on_safe_zone_hit = (laser) => {
    if ((laser.type === `charge`) || [`bomb`].includes(laser.type)) {
      App.safe_zone_reflect(laser)
      return false
    }

    // Flames and blades aren't removed inside the zone, so they toggled the lock every
    // SAFE_ZONE_LOCK ms for their whole duration (a flame flipped it ~8 times, landing on
    // a random state). Each laser gets one try, like moving lasers that vanish on contact
    if (laser.zone_hit) {
      return true
    }

    // A blade set is three lasers spinning into the zone one after another,
    // so the whole set shares its one try or it flipped the lock up to three times
    if (laser.type === `blade`) {
      for (let other of App.lasers) {
        if (other.group === laser.group) {
          other.zone_hit = true
        }
      }
    }
    else {
      laser.zone_hit = true
    }

    if ((Date.now() - App.safe_zone.hit_date) > SAFE_ZONE_LOCK) {
      App.safe_zone.hit_date = Date.now()
      App.safe_zone.locked = !App.safe_zone.locked

      App.emit_all(`update`, {
        type: `laser_hit_safe_zone`,
        laser: laser.to_obj(),
        locked: App.safe_zone.locked,
      })
    }

    return true
  }

  App.get_safe_zone_coords = (num) => {
    let coords = []
    let {centerX, centerY, radius} = App.safe_zone
    let angle_step = (2 * Math.PI) / num

    for (let i = 0; i < num; i++) {
      let current_angle = (i * angle_step) - (Math.PI / 2)
      let x = centerX + radius * Math.cos(current_angle)
      let y = centerY + radius * Math.sin(current_angle)
      coords.push({x, y})
    }

    return coords
  }

  // Reflect a projectile off the safe zone rim using the shared circle math so client
  // prediction matches the server without a multi-tick jump away from the border.
  // Returns true when the laser contacted the zone and was reflected or ejected
  App.safe_zone_reflect = (laser) => {
    let margin = laser.safe_zone_margin ? laser.safe_zone_margin() : 0

    let hit = App.reflect_off_circle(
      laser.x,
      laser.y,
      laser.vx,
      laser.vy,
      App.safe_zone.centerX,
      App.safe_zone.centerY,
      App.safe_zone.radius,
      margin,
      laser.prev_x,
      laser.prev_y,
    )

    if (!hit) {
      return false
    }

    laser.x = hit.x
    laser.y = hit.y
    laser.vx = hit.vx
    laser.vy = hit.vy
    laser.rotation = hit.rotation

    if (hit.reflected) {
      laser.source = `zone`
    }

    laser.course_seq = (laser.course_seq || 0) + 1
    laser.update_box()
    laser.check_safe_zone()
    return true
  }

  App.safe_zone_bounce = (thing) => {
    let center = {x: App.safe_zone.centerX, y: App.safe_zone.centerY}
    let margin = thing.safe_zone_margin ? thing.safe_zone_margin() : 0
    let radius = App.safe_zone.radius + margin

    // Vector from the circle's center to the ship
    let normal_x = thing.x - center.x
    let normal_y = thing.y - center.y
    let dist_from_center = Math.sqrt((normal_x * normal_x) + (normal_y * normal_y))

    // Prevent division by zero if the ship is at the exact center
    if (dist_from_center === 0) {
      return
    }

    // Get the direction from the center to the ship (the surface normal)
    let unit_normal_x = normal_x / dist_from_center
    let unit_normal_y = normal_y / dist_from_center

    // --- 1. Reposition the ship to the boundary ---
    // This is a critical step to prevent the ship from tunneling through.
    thing.x = center.x + (radius * unit_normal_x)
    thing.y = center.y + (radius * unit_normal_y)

    let vel_x = thing.vx
    let vel_y = thing.vy

    // Calculate the dot product to see if the ship is moving towards the wall
    let dot_product = (vel_x * unit_normal_x) + (vel_y * unit_normal_y)

    // Only perform the bounce if the ship is heading into the boundary
    if (dot_product < 0) {
      // --- 2. Reflect the velocity vector ---
      let reflected_vx = vel_x - (2 * dot_product * unit_normal_x)
      let reflected_vy = vel_y - (2 * dot_product * unit_normal_y)

      // --- 3. Correct the ship's state ---
      // If your ship uses a 'speed' property, a bounce should make it positive.
      if ((thing.speed !== undefined) && (thing.speed < 0)) {
        thing.speed = -thing.speed
      }

      // Preserve the ship's speed from before the collision
      let speed = Math.sqrt((vel_x * vel_x) + (vel_y * vel_y))
      let reflected_length = Math.sqrt((reflected_vx * reflected_vx) + (reflected_vy * reflected_vy))

      if (reflected_length > 0) {
        thing.vx = (reflected_vx / reflected_length) * speed
        thing.vy = (reflected_vy / reflected_length) * speed
      }

      // Update rotation to match the new direction
      let new_rotation = (Math.atan2(thing.vy, thing.vx) * (180 / Math.PI)) + 90
      thing.rotation = (new_rotation + 360) % 360

      // Apply a small push to ensure it clears the boundary
      thing.movetimes(App.vars.bounce_times)
    }
    else if (thing.update_box) {
      thing.update_box()
    }
  }

  App.calc_edge_distance = (obj1, obj2) => {
    let dx = Math.abs(obj1.x - obj2.x)
    let dy = Math.abs(obj1.y - obj2.y)
    let combined_half_sizes = (obj1.size / 2) + (obj2.size / 2)
    let gap_x = dx - combined_half_sizes
    let gap_y = dy - combined_half_sizes
    let distance_x = Math.max(0, gap_x)
    let distance_y = Math.max(0, gap_y)
    return Math.sqrt(distance_x * distance_x + distance_y * distance_y)
  }

  App.go_afk = (socket) => {
    let ship = socket.ak_ship

    if (!ship || ship.in_rift) {
      return
    }

    // Only require full health when entering AFK, not when exiting
    if (!ship.afk && (ship.health !== ship.max_health)) {
      return
    }

    if (ship.afk) {
      ship.come_back()

      App.emit(socket, `update`, {
        type: `afk_off`,
      })
    }
    else {
      ship.go_afk()

      App.emit(socket, `update`, {
        type: `afk_on`,
      })
    }
  }

  // The socket of the pilot with this name. Case doesn't matter: names are unique
  // without it (see App.add_username), so an admin typing "kick bob" finds "Bob"
  App.get_socket_by_username = (username) => {
    if (!io || (typeof username !== `string`)) {
      return
    }

    let lower = username.toLowerCase()

    for (let [id, socket] of io.sockets.sockets) {
      let ship = socket.ak_ship

      if (!ship) {
        continue
      }

      if (ship.username.toLowerCase() === lower) {
        return socket
      }
    }

    return null
  }
}