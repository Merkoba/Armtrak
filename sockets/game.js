const tps = (t) => 1000 / t
const SECOND = 1000
const REGEN_DELAY = tps(1)
const REGEN_STEP = 3
const REGEN_STEP_EXTRA = 6
const REGEN_COOLDOWN = 2 * SECOND
const REGEN_KILLS_LIMIT = 5
const SAFE_ZONE_LOCK = 250

module.exports = (io, App) => {
  App.ships = []
  App.lasers = []
  App.had_lasers = false

  App.start_game = () => {
    App.setup_safe_zone()
    App.start_warps()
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
      App.update_simulation()
      let now = Date.now()
      next_sim += simulation_delay

      if ((now - next_sim) > 250) {
        next_sim = now + simulation_delay
      }

      setTimeout(game_loop, Math.max(1, next_sim - now))
    }

    let network_loop = () => {
      App.emit_game_state()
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

  App.update_simulation = () => {
    App.move_ships()
    App.move_lasers()
    App.check_lasers()
    App.check_laser_charges()
  }

  App.emit_game_state = (force = false) => {
    let ships = []

    for (let ship of App.ships) {
      if (ship.needs_movement) {
        continue
      }

      if (ship.changed || force) {
        ships.push(ship.to_obj())
        ship.changed = false
      }
    }

    let lasers = []

    for (let laser of App.lasers) {
      lasers.push(laser.to_obj())
      laser.changed = false
    }

    let warps = []

    for (let warp of App.warps) {
      if (warp.changed || force) {
        warps.push(warp.to_obj())
        warp.changed = false
      }
    }

    if (!force && !ships.length && !lasers.length && !warps.length && !App.had_lasers) {
      return
    }

    App.had_lasers = lasers.length > 0

    App.emit_all(`update`, {
      type: `game_update`,
      ships,
      lasers,
      warps,
    })
  }

  App.start_regen_loop = () => {
    function regen() {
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

      setTimeout(() => {
        regen()
      }, REGEN_DELAY)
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

    // We compare squared distances to avoid the expensive Math.sqrt() calculation inside the loop.
    let min_distance_squared = min_distance * min_distance

    do {
      // 1. Generate a random candidate point within the padded boundaries.
      // The range for the random number now respects the padding.
      x = App.random_int(padding, App.vars.bg_width - padding)
      y = App.random_int(padding, App.vars.bg_height - padding)

      // 2. Calculate the squared distance from the thing to the new point.
      let dx = x - thing.x
      let dy = y - thing.y
      distance_squared = dx * dx + dy * dy

      // 3. If the point is too close, the loop will repeat and try again.
    } while (distance_squared < min_distance_squared)

    // 4. Return the coordinates once a suitable point is found.
    return [x, y]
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
    App.safe_zone.bounce_date = 0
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

  App.safe_zone_reflect = (laser) => {
    App.safe_zone_bounce(laser)
    laser.source = `zone`
  }

  App.safe_zone_bounce = (thing) => {
    let center = {x: App.safe_zone.centerX, y: App.safe_zone.centerY}
    let radius = App.safe_zone.radius // Assumes the safe zone has a radius property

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

  App.reflect_angle_horizontal = (heading) => {
    let reflected = 360 - heading
    return (reflected + 180) % 360
  }

  App.reflect_angle_vertical = (heading) => {
    let reflected = 360 - heading
    return reflected % 360
  }

  App.go_afk = (socket) => {
    let ship = socket.ak_ship

    if (!ship) {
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

  App.get_far_coords = (thing, min_distance, padding) => {
    let x, y
    let distance_squared

    // We compare squared distances to avoid the expensive Math.sqrt() calculation inside the loop.
    let min_distance_squared = min_distance * min_distance

    do {
      // 1. Generate a random candidate point within the padded boundaries.
      // The range for the random number now respects the padding.
      x = App.random_int(padding, App.vars.bg_width - padding)
      y = App.random_int(padding, App.vars.bg_height - padding)

      // 2. Calculate the squared distance from the thing to the new point.
      let dx = x - thing.x
      let dy = y - thing.y
      distance_squared = dx * dx + dy * dy

      // 3. If the point is too close, the loop will repeat and try again.
    } while (distance_squared < min_distance_squared)

    // 4. Return the coordinates once a suitable point is found.
    return [x, y]
  }

  App.get_socket_by_username = (username) => {
    if (!io) {
      return
    }

    for (let [id, socket] of io.sockets.sockets) {
      let ship = socket.ak_ship

      if (!ship) {
        continue
      }

      if (ship.username === username) {
        return socket
      }
    }

    return null
  }
}