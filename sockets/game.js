const REGEN_DELAY = 1000
const REGEN_STEP = 3
const REGEN_STEP_EXTRA = 6
const REGEN_COOLDOWN = 2 * 1000
const REGEN_KILLS_LIMIT = 5

module.exports = (io, App) => {
  App.start_game = () => {
    App.setup_safe_zone()
    App.start_warps()
    App.start_game_loop()
    App.start_network_loop()
    App.start_regen_loop()
    App.start_boost_loop()
    App.start_warp_loop()
    App.start_boom_loop()
  }

  App.start_game_loop = () => {
    App.last_update_time_ns = process.hrtime.bigint()
    App.tick_rate = 1000000000n / BigInt(App.vars.game_fps)
    App.game_loop()
  }

  App.game_loop = () => {
    let now_ns = process.hrtime.bigint()
    let elapsed_ns = now_ns - App.last_update_time_ns

    // Run the simulation update if enough time has passed
    while (elapsed_ns >= App.tick_rate) {
      App.update_simulation()
      App.last_update_time_ns += App.tick_rate
      elapsed_ns = now_ns - App.last_update_time_ns // Re-check elapsed time for the next iteration
    }

    // Schedule the next check. setImmediate is often better than setTimeout(..., 0) for tight loops
    setImmediate(App.game_loop)
  }

  App.start_network_loop = () => {
    let network_delay = 1000 / App.vars.network_fps

    let network_loop = () => {
      App.emit_game_state()
      setTimeout(network_loop, network_delay)
    }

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

    let warps = []

    if (force) {
      warps = App.warp_objs()
    }

    App.emit_all(`update`, {
      type: `game_update`,
      warps,
      ships,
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

  App.go_afk = (socket) => {
    let ship = socket.ak_ship

    if (!ship) {
      return
    }

    if (ship.health !== ship.max_health) {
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
}