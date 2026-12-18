// Fallback when max_connections_per_ip is missing from vars.json
const DEFAULT_MAX_CONNECTIONS = 8

module.exports = (io, App) => {
  // Socket event -> rate limit bucket (see limits.js)
  let event_limits = {
    add_user: `add_user`,
    leave_game: `leave_game`,
    ship_update: `ship_update`,
    fire_laser: `fire_laser`,
    sendchat: `sendchat`,
    change_name: `change_name`,
    model_change: `model_change`,
    image_url: `image_place`,
    image_search: `image_place`,
    youtube_search: `youtube_play`,
    media_results: `media_search`,
    get_images: `get_images`,
    pick_laser: `pick_laser`,
    rift_press: `rift_press`,
    rift_abort: `rift_abort`,
    rift_dismiss: `rift_dismiss`,
    afk: `afk`,
    presence: `presence`,
    self_destruct: `self_destruct`,
    admin_remove_image: `admin_action`,
    board_list: `board_read`,
    board_thread: `board_read`,
    board_create_thread: `board_post`,
    board_reply: `board_post`,
    board_delete: `admin_action`,
  }

  // Deliberate actions that show a pilot is at the keyboard, they reset the idle timer
  // used by idle eviction and bot freezing. Flight input (ship_update) is stamped only
  // when keys actually change, and passive events (presence, board reads) don't count
  let activity_events = new Set([
    `sendchat`,
    `fire_laser`,
    `change_name`,
    `model_change`,
    `image_url`,
    `image_search`,
    `youtube_search`,
    `media_results`,
    `pick_laser`,
    `rift_press`,
    `rift_abort`,
    `rift_dismiss`,
    `afk`,
    `self_destruct`,
    `board_create_thread`,
    `board_reply`,
  ])

  // Whether this IP holds more sockets than max_connections_per_ip (the new one included,
  // it's already registered when "connection" fires). Loopback is skipped: behind the
  // proxy it means the real IP wasn't forwarded, and every player would share it
  App.too_many_connections = (ip) => {
    let max = Number(App.vars.max_connections_per_ip) || DEFAULT_MAX_CONNECTIONS

    if (!ip || App.is_loopback_ip(ip)) {
      return false
    }

    let count = 0

    for (let other of io.sockets.sockets.values()) {
      if (other.ak_ip === ip) {
        count += 1
      }
    }

    return count > max
  }

  function is_obj(val) {
    return (typeof val === `object`) && (val !== null) && !Array.isArray(val)
  }

  io.on(`connection`, (socket) => {
    // Check if IP is banned
    let ip = App.get_socket_ip(socket)

    if (App.is_ip_banned(ip)) {
      socket.disconnect()
      return
    }

    socket.ak_ip = ip

    // Every socket gets the full game state broadcast, joined or not, so a script
    // opening thousands of idle connections could flood the server's bandwidth
    if (App.too_many_connections(ip)) {
      App.emit(socket, `update`, {type: `error`, message: `Too many connections from your network`})
      socket.disconnect()
      return
    }

    // Rate limit every incoming event, events that aren't
    // dropped (by not calling next) or unknown ones pass through
    socket.use(([event, data], next) => {
      let key = event_limits[event]

      if (key && !App.rate_limit(socket, key)) {
        if ((event === `media_results`) && is_obj(data)) {
          App.emit_media_error(socket, data, `Too many searches, wait a bit`)
        }
        else if ((event === `board_create_thread`) || (event === `board_reply`)) {
          App.emit(socket, `update`, {
            type: `board_error`,
            scope: event === `board_create_thread` ? `create` : `reply`,
            message: `Too many requests, wait a bit`,
          })
        }

        return
      }

      next()
    })

    // Send live world state right away so visitors start in spectator mode.
    // This runs outside the guarded handlers below, so it gets its own guard: a failure
    // here (the board database, a broken session) would also take the whole server down
    try {
      if (App.on_observe) {
        App.on_observe(socket)
      }
    }
    catch (err) {
      console.error(`Error sending the spectator snapshot:`, err)
    }

    // An exception thrown inside an event handler is uncaught, which takes the whole
    // server down and disconnects everyone (the game loops have App.safe_run for the
    // same reason). Log it and drop that one event instead
    let on = (event, handler) => {
      socket.on(event, (...args) => {
        try {
          // Spectators have no ship, so there's no idle timer to reset
          if (socket.ak_ship && activity_events.has(event)) {
            socket.ak_ship.last_input_date = Date.now()
          }

          handler(...args)
        }
        catch (err) {
          console.error(`Error in ${event} handler:`, err)
        }
      })
    }

    on(`disconnect`, () => {
      let ship = socket.ak_ship

      if (!ship) {
        return
      }

      App.remove_ship(ship)

      App.emit_all(`update`, {
        type: `disconnection`,
        id: ship.id,
        username: ship.username,
      })

      if (App.broadcast_media_state) {
        App.broadcast_media_state()
      }
    })

    on(`add_user`, (data) => {
      if (!is_obj(data) || (typeof data.username !== `string`)) {
        return
      }

      App.on_add_user(socket, data)
    })

    on(`leave_game`, () => {
      App.on_leave_game(socket)
    })

    on(`sendchat`, (data) => {
      let ship = socket.ak_ship

      if (!ship || !is_obj(data) || (typeof data.msg !== `string`)) {
        return
      }

      App.on_chat_message(socket, data)
    })

    on(`ship_update`, (data) => {
      let ship = socket.ak_ship

      if (!ship || !is_obj(data)) {
        return
      }

      App.ship_update(socket, data)
    })

    on(`fire_laser`, () => {
      let ship = socket.ak_ship

      if (!ship) {
        return
      }

      ship.last_input_date = Date.now()
      App.fire_laser(ship)
    })

    on(`image_url`, (data) => {
      let ship = socket.ak_ship

      if (!ship || !is_obj(data) || (typeof data.url !== `string`)) {
        return
      }

      let url = data.url.trim()

      if (!url.startsWith(`http://`) && !url.startsWith(`https://`)) {
        return
      }

      if (!App.check_media_grace(socket)) {
        return
      }

      let reserve = App.try_reserve_image(socket)

      if (!reserve.ok) {
        App.emit(socket, `update`, {type: `error`, message: reserve.message})
        return
      }

      let x = Number.isFinite(Number(data.x)) ? Number(data.x) : ship.x
      let y = Number.isFinite(Number(data.y)) ? Number(data.y) : ship.y
      let title = typeof data.title === `string` ? data.title.slice(0, 100) : `Image`

      App.image_worker.postMessage({
        type: `download`,
        data: {
          url,
          x,
          y,
          title,
          username: ship.username,
          ship_id: ship.id,
          owner: reserve.owner,
          spent: reserve.spent,
          global_spent: reserve.global_spent,
          is_admin: reserve.is_admin,
        },
      })
    })

    on(`get_images`, () => {
      if (socket.ak_ship) {
        let images = App.images.map(image => (App.public_image ? App.public_image(image) : image))
        App.emit(socket, `update`, {type: `images`, images})
      }
    })

    on(`youtube_search`, (data) => {
      if (socket.ak_ship && is_obj(data) && ((typeof data.query === `string`) || (typeof data.video_id === `string`))) {
        if (App.check_media_grace(socket)) {
          App.do_youtube_search(socket, data)
        }
      }
    })

    // Search only, the results go back to this player to pick from
    on(`media_results`, (data) => {
      if (!socket.ak_ship || !is_obj(data) || (typeof data.query !== `string`)) {
        return
      }

      if (![`image`, `youtube`].includes(data.kind)) {
        return
      }

      let query = data.query.trim().slice(0, 200).trim()
      let id = Number.isInteger(data.id) ? data.id : undefined

      if (!query) {
        App.emit_media_error(socket, {kind: data.kind, query, id}, `Type something to search for`)
        return
      }

      if (!App.check_media_grace(socket)) {
        App.emit_media_error(socket, {kind: data.kind, query, id}, `You can't share media yet, wait a bit`)
        return
      }

      // An unhandled rejection would crash the whole server (Node's default), so log it
      // and still answer the client so the search popup never hangs
      App.do_media_results(socket, data.kind, query, id).catch(err => {
        console.error(`Media search failed:`, err)
        App.emit_media_error(socket, {kind: data.kind, query, id}, `Search failed, try again`)
      })
    })

    on(`image_search`, (data) => {
      if (socket.ak_ship && is_obj(data) && (typeof data.query === `string`) && data.query) {
        // An unhandled rejection would crash the whole server (Node's default), so log it
        if (App.check_media_grace(socket)) {
          App.do_image_search(socket, data).catch(err => {
            console.error(`Image search failed:`, err)
          })
        }
      }
    })

    on(`model_change`, (data) => {
      if (socket.ak_ship && is_obj(data)) {
        App.model_change(socket, data)
      }
    })

    on(`change_name`, (data) => {
      if (!socket.ak_ship || !is_obj(data) || (typeof data.username !== `string`)) {
        return
      }

      App.change_name(socket, data)
    })

    on(`afk`, () => {
      App.go_afk(socket)
    })

    // Whether this client's tab is hidden, spectators with a visible tab keep the bots running
    on(`presence`, (data) => {
      socket.ak_hidden = is_obj(data) && (data.hidden === true)
    })

    on(`pick_laser`, (data) => {
      if (socket.ak_ship && is_obj(data) && (typeof data.laser === `string`)) {
        App.pick_laser(socket, data)
      }
    })

    on(`rift_press`, (data) => {
      if (socket.ak_ship && is_obj(data) && (typeof data.dir === `string`)) {
        App.on_rift_press(socket, data)
      }
    })

    on(`rift_abort`, (data) => {
      if (socket.ak_ship && is_obj(data)) {
        App.on_rift_abort(socket, data)
      }
    })

    on(`rift_dismiss`, (data) => {
      if (socket.ak_ship) {
        App.on_rift_dismiss(socket, is_obj(data) ? data : {})
      }
    })

    on(`admin_remove_image`, (data) => {
      if (socket.ak_ship && is_obj(data) && (typeof data.name === `string`)) {
        App.admin_remove_image(socket, data.name)
      }
    })

    // The anonymous board works both while spectating and while playing
    on(`board_list`, () => {
      App.on_board_list(socket)
    })

    on(`board_thread`, (data) => {
      if (is_obj(data)) {
        App.on_board_thread(socket, data)
      }
    })

    on(`board_create_thread`, (data) => {
      if (is_obj(data)) {
        App.on_board_create_thread(socket, data)
      }
    })

    on(`board_reply`, (data) => {
      if (is_obj(data)) {
        App.on_board_reply(socket, data)
      }
    })

    on(`board_delete`, (data) => {
      if (is_obj(data)) {
        App.on_board_delete(socket, data)
      }
    })

    on(`self_destruct`, () => {
      let ship = socket.ak_ship

      if (!ship) {
        return
      }

      ship.start_self_destruct()
    })
  })
}