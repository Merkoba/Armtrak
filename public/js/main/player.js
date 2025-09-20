App.get_username = () => {
  App.ship.username = App.prompt_username()

  if (!App.ship.username) {
    return
  }

  let model = App.config.model || `random`
  App.socket.emit(`add_user`, {username: App.ship.username, model})
}

App.prompt_username = (retry = true) => {
  for (let i = 0; i < 999; i++) {
    let uname = App.config.username || ``
    let username = App.clean_username(prompt(`Pick Your Name`, uname))

    if (username && (username.length <= App.vars.max_username_length)) {
      return username
    }

    if (!retry) {
      break
    }
  }
}

App.change_name = () => {
  let username = App.prompt_username(false)

  if (!username || (username === App.ship.username)) {
    return
  }

  App.config.username = username
  App.save_config()
  App.update_name()
  App.socket.emit(`change_name`, {username})
}

App.update_hud = () => {
  if (!App.ship) {
    return
  }

  let health = App.padnum(parseInt(App.ship.health), 3)
  let booster = App.padnum(parseInt(App.ship.booster), 3)
  let speed = App.ship.speed_level + App.ship.boost
  DOM.el(`#health`).innerText = `Health: ${health}/${App.ship.max_health}`
  DOM.el(`#max_speed`).innerText = speed.toFixed(2)
  DOM.el(`#booster`).innerText = booster
  DOM.el(`#laser_type`).innerText = `Laser: ${App.ship.laser_type}`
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

App.on_upgrade = (data) => {
  let action
  let after

  if (data.what === `laser`) {
    action = `Changed`
    after = ` (${data.ship.laser_type})`
  }
  else {
    action = `Upgraded`
    after = ``
  }

  App.chat_msg({icon: `👽`, msg: `${action} ${data.what}${after}`})
  App.copy_ship(data.ship)
}

App.my_thing = (thing) => {
  if (!App.ship) {
    return false
  }

  return thing.username === App.ship.username
}

App.update_name = () => {
  DOM.el(`#name`).textContent = App.ship.username
}

App.toggle_afk = () => {
  App.socket.emit(`afk`, {})
}

App.afk_on = () => {
  App.set_placeholder(`You are AFK`)
  DOM.el(`#afk_button`).classList.add(`active`)
}

App.afk_off = () => {
  App.default_placeholder()
  DOM.el(`#afk_button`).classList.remove(`active`)
}

App.check_afk_cmd = (msg) => {
  if (msg === `afk`) {
    App.toggle_afk()
    return true
  }

  return false
}

App.start_self_destruct = () => {
  if (App.ship.health > App.vars.low_health) {
    return
  }

  if (App.ship.about_to_explode) {
    return
  }

  App.ship.about_to_explode = true
  App.socket.emit(`self_destruct`, {})
  App.start_boom_sound()
}