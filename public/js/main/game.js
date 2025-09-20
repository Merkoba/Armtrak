const tps = (t) => 1000 / t
const UPDATE_GAME_FPS = 30
const STATS_PANEL_DELAY = 1 * App.SECOND

App.prepare_game = () => {
  App.create_stage()
  App.setup_images()
  App.scroll_to_bottom()
  App.start_socket()
  App.get_username()
}

App.on_join = (data) => {
  if (App.joined) {
    return
  }

  App.joined = true
  App.started = true
  App.youtube = data.youtube
  App.warps = data.warps
  App.safe_zone_locked = data.safe_zone_locked
  App.show_safe_zone()
  App.ship = App.create_ship_obj(data.ship)
  App.update_warps()
  App.update_minimap()
  App.setup_minimap_drag()
  App.setup_stats()
  App.on_player_join(data.username)
  App.config.username = data.username
  App.save_config()
  App.show_intro()
  App.update_name()
  App.start_game_loop()
  App.start_safe_zone_loop()

  createjs.Ticker.framerate = App.vars.game_fps
  createjs.Ticker.on(`tick`, App.handle_tick)

  setTimeout(() => {
    App.refresh_stage()
    App.focus_canvas()
  }, 800)
}

App.handle_tick = (e) => {
  if (!e.paused) {
    if (!App.started) {
      return
    }

    App.send_activity()
    App.update_stage()

    // Update stats roughly every second
    if ((createjs.Ticker.getTicks() % App.vars.game_fps) === 0) {
      App.update_stats()
    }
  }
}

App.send_activity = () => {
  if (App.activity) {
    App.socket.emit(`ship_update`, {
      up_arrow: App.up_arrow,
      down_arrow: App.down_arrow,
      left_arrow: App.left_arrow,
      right_arrow: App.right_arrow,
      charge_press: App.charge_press,
      shift_press: App.shift_press,
    })

    App.activity = false
  }
}

App.on_player_join = (username) => {
  App.chat_msg({icon: `🚀`, msg: `${username} has joined`})
}

App.on_disconnection = (data) => {
  App.chat_msg({icon: `➡️`, msg: `${data.username} has left`})
  App.remove_ship_obj(data.username)
}

App.on_game_update = (data) => {
  App.update_ships(data)
  App.update_lasers(data)
  App.warps = data.warps
  App.refresh_stage()
}

App.on_destroyed = (data) => {
  let d = data.destroyer_ship
  let dd = data.destroyed_ship
  let u = d.username
  let uu = dd.username
  let sudoku = u === uu
  let kills = ``

  if (!sudoku && dd.skull) {
    kills += ` (Big Kill)`
  }

  if ((d.kills > 1) && !sudoku) {
    kills += ` (${d.kills} kills in a row)`
  }

  if (App.my_thing(dd)) {
    App.activity = false
    App.stopper()
  }

  App.show_explosion(dd.x, dd.y)
  let icon, msg

  if (sudoku) {
    icon = `😵`
    msg = App.get_sudoku_msg(data.date)
  }
  else if (data.mode === `laser`) {
    icon = `💥`
    msg = `destroyed ${uu}`
  }
  else if (data.mode === `explosion`) {
    icon = `❤️‍🔥`
    msg = `OBLITERATED ${uu}`
  }
  else if (data.mode === `crash`) {
    icon = `🚛`
    msg = `SMASHED ${uu}`
  }
  else if (data.mode === `warp`) {
    icon = `📡`
    msg = `ZAPPED ${uu}`
  }

  msg = `${u} ${msg} ${kills}`
  App.chat_msg({icon, msg})

  let des = App.get_ship_by_id(d.id)
  App.copy_ship(d, des)

  let dey = App.get_ship_by_id(dd.id)
  App.copy_ship(dd, dey)

  if (des) {
    App.update_label(des)
  }
}

App.sudoku_msgs = [
  `took a deep breath of plasma`,
  `huffed the exhaust`,
  `sampled the reactor coolant`,
  `got high on their own supply`,
  `overloaded the reactor`,
  `forgot to vent the plasma`,
  `pressed the big red button`,
  `went supernova`,
]

App.get_sudoku_msg = (num) => {
  let index = num % App.sudoku_msgs.length
  return App.sudoku_msgs[index]
}

App.on_self_destroy = (data) => {
  App.stop_stuff()
  App.show_explosion(data.ship.x, data.ship.y)
  App.chat_msg({icon: `🤪`, msg: `${data.ship.username} went crazy`})
}

App.stop_stuff = () => {
  App.cancel_laser_charge()
  App.stop_boost_sound()
  App.stop_charge_sound()
  App.stop_boom_sound()
}

App.on_crash = (data) => {
  App.nearby_sound(data.target.x, data.target.y, () => {
    App.play_audio(`hit`)
  })
}

App.name_change = (data) => {
  App.chat_msg({icon: `🧑‍✈️`, msg: `${data.old_username} is now known as ${data.username}`})
}

App.show_credits = () => {
  if (!App.msg_credits) {
    App.msg_credits = Msg.factory({
      class: `blue`,
    })

    let c = DOM.create(`div`, ``, `credits_container`)

    let title = DOM.create(`div`, ``, `credits_title`)
    title.textContent = `${App.vars.name} v${App.vars.version}`

    let s = `Developed by Merkoba / madprops<br>Initial version in 2015. Big improvements in 2025<br>Lots of feedback and suggestions from whale the playtester<br>Also su, lolcat, ai, and others`
    let el = DOM.create(`div`, ``, `credits_text`)
    el.innerHTML = s

    let img = DOM.create(`img`, ``, `credits_image`)
    img.src = `img/whale.png`

    c.append(title)
    c.append(img)
    c.append(el)

    App.msg_credits.set(c)
  }

  App.msg_credits.show()
}

App.stopper = () => {
  App.stop_stuff()
  App.reset_arrows()
}

App.start_game_loop = () => {
  let delay = tps(App.vars.game_fps)

  let game_loop = () => {
    App.update_simulation()
    setTimeout(game_loop, delay)
  }

  game_loop()
}

App.update_simulation = () => {
  App.move_ships()
  App.move_lasers()
  App.check_lasers()
  App.check_laser_charges()
  App.move_ships_client()
  App.move_lasers_client()
}