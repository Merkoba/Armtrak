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
    App.start_regen_loop()
    App.start_boost_loop()
    App.start_warp_loop()
    App.start_boom_loop()
  }

  App.start_game_loop = () => {
    let network_delay = 1000 / App.vars.update_fps
    let fps = 1000 / App.vars.game_fps

    let game_loop = () => {
      App.update_simulation()
      setTimeout(game_loop, fps)
    }

    let network_loop = () => {
      App.emit_game_state()
      setTimeout(network_loop, network_delay)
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