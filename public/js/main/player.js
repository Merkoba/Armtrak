App.get_username = () => {
  let keep_naming = true

  while (keep_naming) {
    let uname = App.config.username || ``
    App.username = App.clean_username(prompt(`Pick Your Name`, uname))

    if ((App.username === null) || (App.username.length < 1) ||
      (App.username.length > App.max_username_length) ||
      (App.username.indexOf(`<`) !== -1)) {
      keep_naming = true
    }
    else {
      keep_naming = false
    }
  }

  let model = App.config.model || `random`
  App.socket.emit(`add_user`, {username: App.username, model})
}

App.update_hud = () => {
  if (!App.ship) {
    return
  }

  let health = App.padnum(App.ship.health, 3)
  let booster = App.padnum(App.ship.booster, 3)
  let speed = App.ship.max_speed + App.ship.boost
  DOM.el(`#health`).innerText = `Health: ${health}/${App.ship.max_health}`
  DOM.el(`#max_speed`).innerText = speed.toFixed(2)
  DOM.el(`#booster`).innerText = booster
  DOM.el(`#laser_level`).innerText = `Laser: ${App.ship.laser_level}`
  App.hud_updated = true
}

App.on_respawn = (data) => {
  App.copy_ship(data.ship, App.ship)
  let coords_1 = App.ship.container.x - App.stage.canvas.width / 2
  let coords_2 = App.ship.container.y - App.stage.canvas.height / 2
  App.move_stage(coords_1, coords_2)
}

App.reduce_ship_speed = () => {
  App.ship.speed -= 0.2

  if (App.ship.speed < 0) {
    App.ship.speed = 0
  }
}

App.increase_ship_speed = () => {
  if (App.ship.speed < App.ship.max_speed) {
    App.ship.speed += App.ship.max_speed * 0.10
  }
}

App.turn_left = () => {
  App.ship.image.rotation -= 3
}

App.turn_right = () => {
  App.ship.image.rotation += 3
}

App.on_join = (data) => {
  App.started = true
  App.username = data.username
  App.youtube = data.youtube
  App.warps = data.warps
  App.safe_zone_locked = data.safe_zone_locked
  App.show_safe_zone()
  App.ship = App.create_ship(data.ship)
  App.update_warps()
  App.update_minimap()
  App.setup_stats()
  App.setup_self_destruct()
  App.on_player_join(data.username)
  App.config.username = data.username
  App.save_config()
  App.show_intro()
  App.do_game_update()
  App.do_stage_update()

  setTimeout(() => {
    App.refresh_stage()
  }, 800)
}

App.on_upgrade = (data) => {
  App.chat_msg(`👽 Upgraded ${data.what}`)
  App.copy_ship(data.ship)
}

App.my_thing = (thing) => {
  if (!App.ship) {
    return false
  }

  return thing.username === App.ship.username
}

App.setup_self_destruct = () => {
  DOM.ev(`#self_destruct`, `click`, () => {
    App.self_destruct()
  })
}

App.self_destruct = () => {
  App.socket.emit(`self_destruct`, {})
}