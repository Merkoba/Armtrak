const tps = (t) => 1000 / t
const UPDATE_GAME_FPS = 30
const STATS_PANEL_DELAY = 1 * App.SECOND
const STATS_INTERVAL = 1 * App.SECOND
const TICK_ERROR_LOG_DELAY = 5 * App.SECOND

App.prepare_game = async () => {
  await App.create_stage()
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
  App.last_sent_activity = null
  App.youtube = data.youtube
  App.update_player()
  App.set_media_grace(data.media_grace_left)
  App.warps = data.warps
  App.safe_zone_locked = data.safe_zone_locked
  App.show_safe_zone()
  App.ship = App.create_ship(data.ship)
  App.update_warps()
  App.update_minimap()
  App.setup_minimap_drag()
  App.setup_stats()
  App.on_player_join(data.username)
  App.config.username = data.username
  App.save_config()
  App.show_intro()
  App.update_name()
  App.start_safe_zone_loop()
  App.start_ticker()

  // Late joiners only hear the current song if it was picked recently (join_music_minutes).
  // If autoplay is blocked it resumes on the first input
  if (data.youtube_recent) {
    App.play_youtube(true)
  }

  setTimeout(() => {
    App.refresh_stage()
    App.focus_canvas()
    App.refresh_camera()
  }, 250)
}

// The shared ticker also drives sprite animations, so everything advances in the same frame
App.start_ticker = () => {
  App.ticker = PIXI.Ticker.shared
  App.ticker.maxFPS = App.vars.game_fps
  App.fps_ticks = 0
  App.fps_since = performance.now()
  App.ticker.add(App.handle_tick)
}

// Average frame rate since the last call. The ticker's own FPS only reflects the last frame
App.measure_fps = () => {
  let now = performance.now()
  let elapsed = (now - App.fps_since) / 1000
  let fps = elapsed > 0 ? App.fps_ticks / elapsed : 0
  App.fps_ticks = 0
  App.fps_since = now
  return fps
}

// Pixi's ticker stops scheduling frames for good if a listener throws, which froze the
// whole game (rendering and sprite animations) over a single bad frame. Log and keep going
App.handle_tick = (ticker) => {
  try {
    App.game_tick(ticker)
  }
  catch (err) {
    App.report_tick_error(err)
  }
}

// Log tick errors at most once every few seconds, a persistent one would flood the console
App.report_tick_error = (err) => {
  let now = Date.now()

  if ((now - (App.last_tick_error || 0)) < TICK_ERROR_LOG_DELAY) {
    return
  }

  App.last_tick_error = now
  console.error(`Game tick failed:`, err)
}

App.game_tick = (ticker) => {
  if (!App.started) {
    return
  }

  let delta = ticker.deltaMS / 1000
  App.fps_ticks += 1
  App.send_activity()

  // Move things first so the frame shows this tick's positions
  App.update_simulation(delta)
  App.update_stage()
  App.animate_warps()

  // Update stats every second of real time, so the readout keeps going even at low frame rates
  if ((performance.now() - App.fps_since) >= STATS_INTERVAL) {
    App.update_stats()
  }
}

App.send_activity = () => {
  if (App.activity) {
    let state = {
      up_arrow: App.up_arrow,
      down_arrow: App.down_arrow,
      left_arrow: App.left_arrow,
      right_arrow: App.right_arrow,
      charge_press: App.charge_press,
      shift_press: App.shift_press,
      fire_press: App.fire_press,
    }

    let prev = App.last_sent_activity

    let changed = !prev ||
      (prev.up_arrow !== state.up_arrow) ||
      (prev.down_arrow !== state.down_arrow) ||
      (prev.left_arrow !== state.left_arrow) ||
      (prev.right_arrow !== state.right_arrow) ||
      (prev.charge_press !== state.charge_press) ||
      (prev.shift_press !== state.shift_press) ||
      (prev.fire_press !== state.fire_press)

    if (changed) {
      App.emit(App.socket, `ship_update`, state)
      App.last_sent_activity = state
    }

    App.activity = false
  }
}

App.on_player_join = (username) => {
  App.chat_msg({icon: `🚀`, msg: [{uname: username}, ` has joined`]})
}

App.on_disconnection = (data) => {
  App.chat_msg({icon: `➡️`, msg: [{uname: data.username}, ` has left`]})
  App.remove_ship(data.username)
}

// Updates are deltas: a removed laser's id is only sent once. If one step threw,
// the steps after it never saw this update, and a removed flame stayed drawn
// forever. Run each step on its own so one failure can't drop the others
App.on_game_update = (data) => {
  let steps = [
    [`ships`, () => App.update_ships(data)],
    [`lasers`, () => App.update_lasers(data)],
    [`warps`, () => App.refresh_warps(data)],
    [`stage`, () => App.refresh_stage()],
  ]

  for (let [name, step] of steps) {
    try {
      step()
    }
    catch (err) {
      console.error(`💥 Game update failed at ${name}:`, err)
    }
  }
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
    kills += ` (${d.kills} streak)`
  }

  if (App.my_thing(dd)) {
    App.activity = false
    App.stopper()
  }

  App.show_explosion(dd.x, dd.y)
  let icon = ``
  let msg = []

  if (sudoku) {
    icon = `😵`
    msg = [` ${App.get_sudoku_msg(data.date)}`]
  }
  else if (data.mode === `laser`) {
    icon = `💥`
    msg = [` destroyed `, {uname: uu}]
  }
  else if (data.mode === `explosion`) {
    icon = `❤️‍🔥`
    msg = [` OBLITERATED `, {uname: uu}]
  }
  else if (data.mode === `crash`) {
    icon = `🚛`
    msg = [` SMASHED `, {uname: uu}]
  }
  else if (data.mode === `warp`) {
    icon = `📡`
    msg = [` ZAPPED `, {uname: uu}]
  }

  // Kills go to the kill feed so they don't push chat messages away
  App.feed(icon, [{uname: u}, ...msg, kills], App.my_thing(d) || App.my_thing(dd))

  // The destroyer may have already left (its lasers can outlive it).
  // Passing undefined to copy_ship would default to App.ship and overwrite our own ship
  let des = App.get_ship_by_id(d.id)

  if (des) {
    App.copy_ship(d, des)
  }

  let dey = App.get_ship_by_id(dd.id)

  if (dey) {
    App.copy_ship(dd, dey)
  }

  if (des) {
    App.update_label(des)
  }

  App.update_minimap()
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
  App.feed(`🤪`, [{uname: data.ship.username}, ` went crazy`], App.my_thing(data.ship))
  App.update_minimap()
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
  App.chat_msg({icon: `🧑‍✈️`, msg: [{uname: data.old_username}, ` is now known as `, {uname: data.username}]})
}

App.show_credits = () => {
  if (!App.msg_credits) {
    App.msg_credits = Msg.factory({
      class: `blue`,
    })

    let c = DOM.create(`div`, ``, `credits_container`)
    let title = DOM.create(`div`, ``, `credits_title`)
    title.textContent = `${App.vars.name} v${App.vars.version}`
    let s = `Developed by Merkoba<br>Initial version in 2015<br>Big improvements in 2025<br>Changed a lot in 2026 by AI`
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

App.update_simulation = (delta) => {
  App.move_ships(delta)
  App.move_lasers(delta)
  App.update_trails(delta)
  App.update_float_texts(delta)
}