const tps = (t) => 1000 / t
const UPDATE_GAME_FPS = 30
const STATS_PANEL_DELAY = 1 * App.SECOND
const STATS_INTERVAL = 1 * App.SECOND
const TICK_ERROR_LOG_DELAY = 5 * App.SECOND

App.prepare_game = async () => {
  await App.create_stage()
  App.setup_images()
  App.scroll_to_bottom()
  App.sync_spectator_ui()
  App.start_socket()
  App.check_rejoin()
}

// One-time world bootstrap shared by spectator load and active join
App.init_world = () => {
  if (App.world_ready) {
    return
  }

  App.world_ready = true
  App.show_safe_zone()
  App.update_warps()
  App.update_minimap()
  App.setup_minimap_drag()
  App.setup_stats()
  App.start_safe_zone_loop()
  App.start_ticker()
}

// Start rendering the live arena in spectator mode on connect
App.on_observe = (data) => {
  if (App.joined) {
    return
  }

  App.started = true
  App.youtube = data.youtube
  App.update_player()
  App.warps = data.warps || []
  App.safe_zone_locked = Boolean(data.safe_zone_locked)
  App.init_world()
  App.update_safe_zone_color()
  App.update_warps()
  App.update_ships({ships: data.ships || []})
  App.update_lasers({lasers: data.lasers || [], removed_lasers: [], full_lasers: true})
  App.init_board_state(data)
  App.set_records?.(data.records)
  App.sync_spectator_ui()
  App.update_stats()

  if (!App.spectator_intro_shown && !App.rejoining) {
    App.spectator_intro_shown = true
    App.show_spectator_intro()
  }

  // Late visitors only hear the current song if it was picked recently (join_music_minutes)
  if (data.youtube_recent && (App.loaded_youtube !== data.youtube?.id)) {
    App.play_youtube(true)
  }

  if (!App.joined) {
    App.center_camera_on_safe_zone()
  }

  setTimeout(() => {
    App.refresh_stage()

    // Not once the spectator camera is following a ship, it would snap back to the center
    if (!App.joined && !App.camera_dragging && !App.minimap_dragging && !App.last_drag_time && !App.spectate_target) {
      App.center_camera_on_safe_zone()
    }
  }, 250)
}

App.on_join = (data) => {
  if (App.joined) {
    return
  }

  App.rejoining = false
  App.joined = true
  App.started = true
  App.last_sent_activity = null
  App.hud_updated = false
  App.msg_settings?.close()
  App.msg_username?.close()

  // Close the board when launching so the new ship isn't hidden behind it
  if (App.board_open && App.board_open()) {
    App.close_board()
  }

  App.youtube = data.youtube
  App.update_player()
  App.set_media_grace(data.media_grace_left)

  if (data.media_state) {
    App.set_media_state(data.media_state)
  }

  App.warps = data.warps
  App.safe_zone_locked = data.safe_zone_locked
  App.init_world()
  App.update_safe_zone_color()
  App.ship = App.get_or_create_ship(data.ship)
  App.copy_ship(data.ship, App.ship)
  App.update_warps()
  App.update_minimap()
  App.init_board_state(data)
  App.set_records?.(data.records)
  App.on_player_join(data.username)
  App.config.username = data.username
  App.save_config()

  if (!App.intro_shown) {
    App.intro_shown = true
    App.show_intro()
  }

  App.update_name()
  App.update_hud()
  App.sync_spectator_ui()
  App.update_stats()

  // Late joiners only hear the current song if it was picked recently (join_music_minutes).
  // If autoplay is blocked it resumes on the first input
  if (data.youtube_recent && (App.loaded_youtube !== data.youtube?.id)) {
    App.play_youtube(true)
  }

  App.last_drag_time = 0
  App.refresh_stage()
  App.refresh_camera()

  setTimeout(() => {
    if (!App.joined) {
      return
    }

    App.refresh_stage()
    App.focus_canvas()
    App.refresh_camera()
  }, 250)
}

// Cleanly drop the player's ship and return to spectator mode
App.on_leave = (data) => {
  App.stopper()
  App.last_sent_activity = null
  App.msg_spectate?.close()

  if (App.hide_laser_picker) {
    App.hide_laser_picker()
  }

  if (App.close_rift) {
    App.close_rift(true)
  }

  if (App.close_media) {
    App.close_media()
  }

  if (data?.username) {
    App.remove_ship(data.username, data.id)
  }

  App.joined = false
  App.ship = {}
  App.hud_updated = false

  // A drag made while flying must not keep the spectator camera from following
  App.last_drag_time = 0
  DOM.el(`#canvas_wrap`)?.classList.remove(`low_health`)
  DOM.el(`#hit_flash`)?.classList.remove(`flash`)
  DOM.el(`#afk_button`)?.classList.remove(`active`, `disabled`)
  DOM.el(`#name_chip`)?.classList.remove(`dangerous`)

  if (App.chat_mode === `local`) {
    App.show_global_chat()
  }

  App.sync_spectator_ui()
  App.update_stats()
  App.chat_msg({icon: `👁️`, msg: `You returned to spectator mode`})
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
  App.update_touch()
  App.send_activity()

  // Move things first so the frame shows this tick's positions
  App.update_simulation(delta)
  App.update_spectator_camera(delta)
  App.update_rift_rings?.(delta)
  App.update_stage()
  App.animate_warps()
  App.animate_image_badges()

  // Update stats every second of real time, so the readout keeps going even at low frame rates
  if ((performance.now() - App.fps_since) >= STATS_INTERVAL) {
    App.update_stats()
  }
}

App.send_activity = () => {
  if (!App.joined || (App.rift_open && App.rift_open())) {
    App.activity = false
    return
  }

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
  if (!data.silent) {
    App.chat_msg({icon: `➡️`, msg: [{uname: data.username}, ` has left`]})
  }

  App.remove_ship(data.username, data.id)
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

    if (App.close_rift) {
      App.close_rift(true)
    }
  }

  App.show_explosion(dd.x, dd.y)
  App.spectate_on_kill?.(d.id, dd.id, dd.x, dd.y)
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

  App.new_stats = true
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
  // Everyone gets this event. Stopping unconditionally let any player's self destruct
  // cancel our own charged shot and cut our boost and charge sounds
  if (App.my_thing(data.ship)) {
    App.stop_stuff()
  }

  App.show_explosion(data.ship.x, data.ship.y)
  App.spectate_on_kill?.(null, data.ship.id, data.ship.x, data.ship.y)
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

// Milestones shown in the About window's flight log
App.credits_log = [
  {year: `2015`, title: `First flight`, text: `Initial version`},
  {year: `2025`, title: `Overhaul`, text: `Big improvements`},
  {year: `2026`, title: `AI era`, text: `Changed a lot by AI`},
]

// About window: animated hero banner, live stats, flight log and a parade of every ship model
App.show_credits = () => {
  if (!App.msg_credits) {
    App.msg_credits = Msg.factory({
      class: `blue`,
      window_x: `floating_right`,
      disable_content_padding: true,
    })

    App.msg_credits.set(App.make_credits())
  }

  // Pilot count is live, the rest never changes
  DOM.el(`#credits_pilots`).textContent = App.ships.length
  App.msg_credits.show()
}

// Build the About window's content once
App.make_credits = () => {
  let v = App.vars
  let years = new Date().getFullYear() - parseInt(v.year)
  let c = DOM.create(`div`, ``, `credits_container`)

  // Only static strings and numbers from vars.json go in here, nothing user provided
  c.innerHTML = `
    <div id="credits_hero">
      <div class="credits_stars credits_stars_1"></div>
      <div class="credits_stars credits_stars_2"></div>
      <div class="credits_stars credits_stars_3"></div>
      <div id="credits_nebula"></div>

      <div id="credits_whale" title="Boost!">
        <div id="credits_trail"></div>
        <img src="img/whale.png" alt="" draggable="false">
      </div>

      <div id="credits_heading">
        <div id="credits_title">${v.name}</div>

        <div id="credits_subtitle">
          <span id="credits_version">v${v.version}</span>
          <span>Multiplayer space combat</span>
        </div>
      </div>
    </div>

    <div id="credits_body">
      <div id="credits_stats">
        <div class="credits_stat"><div class="credits_stat_value">${v.num_models}</div><div class="credits_stat_label">Ships</div></div>
        <div class="credits_stat"><div class="credits_stat_value">${Object.keys(App.laser_names).length}</div><div class="credits_stat_label">Lasers</div></div>
        <div class="credits_stat live"><div id="credits_pilots" class="credits_stat_value">0</div><div class="credits_stat_label">Online</div></div>
        <div class="credits_stat"><div class="credits_stat_value">${years}</div><div class="credits_stat_label">Years</div></div>
      </div>

      <div class="credits_section_title">Flight Log</div>
      <div id="credits_log"></div>
    </div>

    <div id="credits_fleet"><div id="credits_fleet_track"></div></div>

    <div id="credits_footer">
      <span>Developed by <a href="https://merkoba.com" target="_blank" rel="noopener">${v.company}</a></span>
      <span class="credits_dot">•</span>
      <a href="https://github.com/Merkoba/Armtrak" target="_blank" rel="noopener">Source</a>
      <span class="credits_dot">•</span>
      <span>AGPL-3.0</span>
    </div>
  `

  let log = DOM.el(`#credits_log`, c)

  for (let item of App.credits_log) {
    let el = DOM.create(`div`, `credits_log_item`)
    let year = DOM.create(`div`, `credits_log_year`)
    year.textContent = item.year
    let title = DOM.create(`div`, `credits_log_title`)
    title.textContent = item.title
    let text = DOM.create(`div`, `credits_log_text`)
    text.textContent = item.text
    el.append(year, title, text)
    log.append(el)
  }

  // The ship list is added twice so the parade can loop without a visible seam
  let track = DOM.el(`#credits_fleet_track`, c)

  for (let i = 0; i < 2; i++) {
    for (let n = 1; n <= v.num_models; n++) {
      let img = DOM.create(`img`, `credits_fleet_ship`)
      img.src = `img/ships/ship${n}.svg`
      img.title = App.ship_model_name(n)
      img.draggable = false
      track.append(img)
    }
  }

  // Clicking the whale fires its engines for a moment
  let whale = DOM.el(`#credits_whale`, c)

  DOM.ev(whale, `click`, () => {
    whale.classList.remove(`boost`)
    void whale.offsetWidth
    whale.classList.add(`boost`)
  })

  DOM.ev(whale, `animationend`, (e) => {
    if (e.animationName === `credits_boost`) {
      whale.classList.remove(`boost`)
    }
  })

  return c
}

App.stopper = () => {
  App.stop_stuff()
  App.reset_arrows()
}

App.update_simulation = (delta) => {
  App.move_ships(delta)
  App.move_lasers(delta)
  App.update_trails(delta)
  App.update_charge_fx(delta)
  App.update_float_texts(delta)
}