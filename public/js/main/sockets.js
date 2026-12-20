const RECONNECT_MIN_DELAY = 1000
const RECONNECT_MAX_DELAY = 10 * 1000
const REJOIN_KEY = `armtrak_rejoin`
const CONNECT_FAILS_KEY = `armtrak_connect_fails`
const MAX_CONNECT_FAILS = 5

App.start_socket = () => {
  App.socket = io({reconnection: false})

  App.socket.on(`update`, (data) => {
    if (App.debug && ![
      `chat_msg`,
      `local_chat_msg`,
      `game_update`,
      `lasers_fired`,
      `laser_hit`,
      `laser_hit_safe_zone`,
    ].includes(data.type)) {
      console.info(data.type)
    }

    if (data.type === `chat_msg`) {
      App.on_player_chat_msg(data, `global`)
    }
    else if (data.type === `local_chat_msg`) {
      App.on_player_chat_msg(data, `local`)
    }
    else if (data.type === `joined`) {
      App.on_player_join(data.username)
    }
    else if (data.type === `on_observe`) {
      App.on_observe(data)
    }
    else if (data.type === `on_join`) {
      App.on_join(data)
    }
    else if (data.type === `on_leave`) {
      App.on_leave(data)
    }
    else if (data.type === `youtube_result`) {
      App.youtube = data
      App.play_youtube(true)
    }
    else if (data.type === `media_results`) {
      App.on_media_results(data)
    }
    else if (data.type === `media_state`) {
      App.set_media_state(data)
    }
    else if (data.type === `search_error`) {
      App.chat_msg({msg: `(Nothing was found)`})
    }
    else if (data.type === `game_update`) {
      App.on_game_update(data)
    }
    else if (data.type === `lasers_fired`) {
      App.on_lasers_fired(data)
    }
    else if (data.type === `laser_hit`) {
      App.on_laser_hit(data)
    }
    else if (data.type === `laser_hit_safe_zone`) {
      App.on_laser_hit_safe_zone(data)
    }
    else if (data.type === `success`) {
      App.chat_msg({msg: data.message})
    }
    else if (data.type === `error`) {
      App.rejoining = false
      App.chat_msg({msg: data.message})
    }
    else if (data.type === `destroyed`) {
      App.on_destroyed(data)
    }
    else if (data.type === `self_destroy`) {
      App.on_self_destroy(data)
    }
    else if (data.type === `respawn`) {
      App.on_respawn(data)
    }
    else if (data.type === `bounce`) {
      App.on_bounce(data)
    }
    else if (data.type === `upgrade`) {
      App.on_upgrade(data)
    }
    else if (data.type === `add_image`) {
      App.add_image(data)
    }
    else if (data.type === `connection_lost`) {
      window.location = `/`
    }
    else if (data.type === `disconnection`) {
      App.on_disconnection(data)
    }
    else if (data.type === `kicked`) {
      App.on_kicked()
    }
    else if (data.type === `evicted`) {
      App.on_evicted()
    }
    else if (data.type === `replaced`) {
      App.on_replaced()
    }
    else if (data.type === `crash`) {
      App.on_crash(data)
    }
    else if (data.type === `warp`) {
      App.on_warped(data)
    }
    else if (data.type === `warp_hit`) {
      App.on_warp_hit(data)
    }
    else if (data.type === `warp_destroyed`) {
      App.on_warp_destroyed(data)
    }
    else if (data.type === `warp_update`) {
      App.on_warp_update(data)
    }
    else if (data.type === `warps_moved`) {
      App.on_warps_moved(data)
    }
    else if (data.type === `clear_images`) {
      App.clear_images()
    }
    else if (data.type === `remove_images`) {
      App.remove_images(data.names)
    }
    else if (data.type === `admin_status`) {
      App.on_admin_status(data)
    }
    else if (data.type === `stop_youtube`) {
      App.stop_youtube()
    }
    else if (data.type === `name_change`) {
      App.name_change(data)
    }
    else if (data.type === `explosion`) {
      App.laser_explosion(data)
    }
    else if (data.type === `all_warps_destroyed`) {
      App.all_warps_destroyed(data)
    }
    else if (data.type === `afk_on`) {
      App.afk_on()
    }
    else if (data.type === `afk_off`) {
      App.afk_off()
    }
    else if (data.type === `pick_laser`) {
      App.pick_laser(data)
    }
    else if (data.type === `rift_enter`) {
      App.on_rift_enter(data)
    }
    else if (data.type === `rift_round`) {
      App.on_rift_round(data)
    }
    else if (data.type === `rift_entered`) {
      App.on_rift_entered(data)
    }
    else if (data.type === `rift_exiting`) {
      App.on_rift_exiting(data)
    }
    else if (data.type === `rift_materialize`) {
      App.on_rift_materialize(data)
    }
    else if (data.type === `rift_exit`) {
      App.on_rift_exit(data)
    }
    else if (data.type === `burning`) {
      App.ship_burning(data)
    }
    else if (data.type === `records`) {
      App.on_records(data)
    }
    else if (data.type === `board_list`) {
      App.on_board_list(data)
    }
    else if (data.type === `board_thread`) {
      App.on_board_thread(data)
    }
    else if (data.type === `board_new_thread`) {
      App.on_board_new_thread(data)
    }
    else if (data.type === `board_created`) {
      App.on_board_created(data)
    }
    else if (data.type === `board_new_reply`) {
      App.on_board_new_reply(data)
    }
    else if (data.type === `board_replied`) {
      App.on_board_replied(data)
    }
    else if (data.type === `board_deleted`) {
      App.on_board_deleted(data)
    }
    else if (data.type === `board_cleared`) {
      App.on_board_cleared(data)
    }
    else if (data.type === `board_error`) {
      App.on_board_error(data)
    }
  })

  // Also handled before joining, a server restart at the name prompt left the page stuck
  App.socket.on(`disconnect`, (reason) => {
    App.fail_media_search(`Connection lost`)

    if (App.reset_board_submit) {
      App.reset_board_submit(`Connection lost`)
    }

    if (App.hide_laser_picker) {
      App.hide_laser_picker()
    }

    if (App.close_rift) {
      App.close_rift(true)
    }

    App.close_mention_menu?.()
    App.rejoining = false
    App.msg_spectate?.close()

    if (App.reconnecting || (reason === `io client disconnect`)) {
      return
    }

    App.started = false
    DOM.el(`#canvas_container`).classList.add(`disabled`)

    // Only reconnect when the connection was lost (server restart, network drop).
    // A disconnect done by the server on purpose (kick, ban, rejected name, replaced
    // by another tab) would otherwise reload forever
    if (App.kicked || (reason === `io server disconnect`)) {
      return
    }

    App.reconnecting = true
    DOM.el(`#canvas_container`).classList.add(`reconnecting`)
    App.chat_msg({icon: `⛓️‍💥`, msg: `Connection lost. Reconnecting...`})
    App.start_reconnect()
  })

  App.socket.on(`connect`, () => {
    App.set_connect_fails(0)

    // Visible is the server's default, only a tab opened in the background has to say so
    if (document.hidden) {
      App.send_presence()
    }
  })

  DOM.ev(document, `visibilitychange`, () => {
    App.send_presence()
  })

  // With reconnection off, a failed first connection (server down or restarting while
  // the page loaded) fires this instead of disconnect, and the page used to sit there forever.
  // Retry through the same reload loop, but give up after a few tries in case the server
  // answers HTTP while the socket itself keeps failing, which would reload endlessly
  App.socket.on(`connect_error`, () => {
    if (App.reconnecting || App.kicked) {
      return
    }

    let fails = App.get_connect_fails() + 1
    App.set_connect_fails(fails)

    if (fails > MAX_CONNECT_FAILS) {
      App.set_connect_fails(0)
      App.chat_msg({icon: `⛓️‍💥`, msg: `Can't connect to the server, reload the page to try again`})
      return
    }

    App.reconnecting = true
    DOM.el(`#canvas_container`).classList.add(`reconnecting`)
    App.chat_msg({icon: `⛓️‍💥`, msg: `Can't reach the server. Retrying...`})
    App.start_reconnect()
  })
}

// Tell the server whether this tab is showing. Bots keep the arena alive for
// spectators, but not for a tab nobody is looking at
App.send_presence = () => {
  if (App.socket && App.socket.connected) {
    App.emit(App.socket, `presence`, {hidden: document.hidden})
  }
}

// Consecutive failed first connections, kept across the retry reloads
App.get_connect_fails = () => {
  try {
    return parseInt(sessionStorage.getItem(CONNECT_FAILS_KEY)) || 0
  }
  catch {
    return 0
  }
}

App.set_connect_fails = (num) => {
  try {
    sessionStorage.setItem(CONNECT_FAILS_KEY, String(num))
  }
  catch {
    // Storage blocked, the retries just aren't capped across reloads
  }
}

// Poll the server after losing the connection and reload the page once it answers.
// Reloading (instead of reconnecting the socket) also picks up a new version after
// a deploy. The name is kept in sessionStorage so the reload rejoins without the prompt
App.start_reconnect = () => {
  let delay = RECONNECT_MIN_DELAY

  let attempt = async () => {
    try {
      let res = await fetch(`/`, {method: `HEAD`, cache: `no-store`})

      if (res.ok) {
        App.save_rejoin_name()
        window.location.reload()
        return
      }
    }
    catch {
      // Server still down, try again later
    }

    delay = Math.min(delay * 2, RECONNECT_MAX_DELAY)
    setTimeout(attempt, delay)
  }

  setTimeout(attempt, delay)
}

App.save_rejoin_name = () => {
  try {
    // Only a confirmed join is resumed, a name the server never accepted could loop
    sessionStorage.setItem(REJOIN_KEY, App.joined ? App.ship.username : ``)
  }
  catch {
    // Storage blocked, the reload will just show the name prompt
  }
}

// Returns (and clears) the name saved by a reconnect reload, if any
App.take_rejoin_name = () => {
  try {
    let name = sessionStorage.getItem(REJOIN_KEY)
    sessionStorage.removeItem(REJOIN_KEY)
    return App.clean_username(name || ``)
  }
  catch {
    return ``
  }
}
