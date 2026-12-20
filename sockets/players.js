// Ship ids remembered per browser session, more than the per-IP connection cap
const MAX_SESSION_SHIPS = 10

module.exports = (io, App) => {
  // A free name based on the one asked for, with a number added when it's taken.
  // Names differing only in case count as the same: "Bob" and "bob" could both be
  // online, which made impersonating someone easy. `exclude` is the ship being
  // renamed, so it can change the case of its own name
  App.add_username = (username, exclude = null) => {
    let others = App.ships.filter(ship => ship !== exclude)
    let taken = new Set(others.map(ship => ship.username.toLowerCase()))
    let base = username

    // Previously the suffix was appended to the already suffixed name (bob2 -> bob23 -> bob234)
    for (let n = 2; taken.has(username.toLowerCase()); n++) {
      if (n > 999) {
        return ``
      }

      username = `${base}${n}`
    }

    return username
  }

  App.kick_socket = (socket) => {
    App.emit(socket, `update`, {
      type: `kicked`,
    })

    socket.disconnect()
  }

  // Frees a slot on a full server by removing the human who has been idle the longest
  // (no flight input or other deliberate action for idle_evict_minutes, see activity_events). AFK and Safe Zone parking
  // count as idle like anything else, so a hidden room only lasts while people talk.
  // Returns true when someone was removed
  App.evict_idle_human = () => {
    let idle_ms = (Number(App.vars.idle_evict_minutes) || 0) * 60 * 1000

    if (idle_ms <= 0) {
      return false
    }

    let now = Date.now()
    let victim = null
    let victim_last = Infinity

    for (let ship of App.ships) {
      if (ship.is_bot) {
        continue
      }

      let last = ship.last_input_date || ship.spawn_time || 0

      if (((now - last) >= idle_ms) && (last < victim_last)) {
        victim = ship
        victim_last = last
      }
    }

    if (!victim) {
      return false
    }

    let old_socket = victim.socket

    // Removed here rather than by the disconnect handler, so the slot is free
    // before the joining player is counted. A namespace disconnect (not a transport
    // close) tells the client the server ended it, so it never tries to reconnect
    if (old_socket) {
      App.emit(old_socket, `update`, {
        type: `evicted`,
      })

      old_socket.ak_ship = null

      if (old_socket.disconnect) {
        old_socket.disconnect()
      }
    }

    App.remove_ship(victim)

    App.emit_all(`update`, {
      type: `disconnection`,
      id: victim.id,
      username: victim.username,
    })

    // Same as a normal disconnect: media limits scale with the human count
    if (App.broadcast_media_state) {
      App.broadcast_media_state()
    }

    return true
  }

  // A reconnecting player's old ship can still be here when the server hasn't noticed
  // the dropped connection yet. Replace it (same browser session and name) so they keep
  // their name instead of coming back as name2. The old socket is told why, so a tab
  // that is still open doesn't try to reconnect and take the name back
  App.replace_stale_ship = (socket, username) => {
    let ids = App.session_ship_ids(socket.request.session)

    let stale = App.ships.find(ship => {
      return (ship.username === username) && ids.includes(ship.id)
    })

    if (!stale) {
      return
    }

    let old_socket = stale.socket

    if (old_socket && (old_socket !== socket)) {
      App.emit(old_socket, `update`, {
        type: `replaced`,
      })

      // Its disconnect handler would remove the ship again, it's done here instead
      old_socket.ak_ship = null
      old_socket.disconnect(true)
    }

    App.remove_ship(stale)

    App.emit_all(`update`, {
      type: `disconnection`,
      id: stale.id,
      username: stale.username,
    })
  }

  // Ships joined from this browser session. Tabs share the session cookie, so it keeps
  // one id per tab: a single slot made a tab's uploads land on whichever tab joined last,
  // and a reconnecting tab missed its stale ship and came back as name2
  App.session_ship_ids = (session) => {
    return Array.isArray(session?.ak_ids) ? session.ak_ids : []
  }

  // Change the stored session and save it. Each tab's socket holds its own copy of the
  // session, loaded when it connected, so saving that copy would undo whatever another
  // tab saved since. Reload it first (reload swaps in a new socket.request.session).
  // `done` runs once the change is applied
  App.update_session = (socket, change, done) => {
    let session = socket.request.session

    session.reload((err) => {
      // Missing from the store (expired, or a new session never saved), change our copy
      let fresh = err ? session : socket.request.session
      change(fresh)
      fresh.save()
      done(fresh)
    })
  }

  App.on_add_user = (socket, data) => {
    if (socket.ak_ship) {
      return
    }

    let username = App.clean_username(data.username)

    if (!username || (username.length > App.vars.max_username_length)) {
      socket.disconnect()
      return
    }

    if (data.rejoin === true) {
      App.replace_stale_ship(socket, username)
    }

    // Checked after a stale ship is replaced, so a rejoin isn't refused by its own old ship.
    // Only humans count toward the cap; bots yield their slot to joining players.
    // Tell the player, a silent refusal looked like the game hanging.
    // A full server first makes room by removing its longest idle pilot, if any
    let humans = App.ships.filter(ship => !ship.is_bot).length

    if ((humans >= App.vars.max_players) && App.evict_idle_human()) {
      humans -= 1
    }

    if (humans >= App.vars.max_players) {
      App.emit(socket, `update`, {
        type: `error`,
        message: `The server is full, try again later`,
      })

      return
    }

    while (App.ships.length >= App.vars.max_players) {
      if (!App.evict_bot || !App.evict_bot()) {
        break
      }
    }

    username = App.add_username(username)

    if (!username) {
      socket.disconnect()
      return
    }

    data.username = username
    App.create_ship(socket, data)
    let ship = socket.ak_ship

    if (!ship) {
      return
    }

    App.update_session(socket, (session) => {
      // Ships that left are dropped, a stale one being replaced is still listed here
      let alive = new Set(App.ships.map(s => s.id))
      let ids = App.session_ship_ids(session).filter(id => alive.has(id) && (id !== ship.id))
      ids.push(ship.id)
      session.ak_ids = ids.slice(-MAX_SESSION_SHIPS)

      // Marks the session as a player's: the store keeps those for a full day and
      // saves them across restarts, sessions that only watched expire much sooner
      session.ak_joined = true

      // Kept in the session so page reloads don't restart the media grace period
      if (!session.ak_first_seen) {
        session.ak_first_seen = Date.now()
      }
    }, (session) => {
      socket.ak_first_seen = session.ak_first_seen
      App.finish_join(socket, ship)
    })
  }

  // Whether the current song was picked recently enough to start automatically
  function is_youtube_recent() {
    let join_music_ms = (Number(App.vars.join_music_minutes) || 0) * 60 * 1000
    return Boolean(App.youtube) && ((Date.now() - App.youtube.date) <= join_music_ms)
  }

  // Send placed images once per socket so joining after spectating doesn't duplicate them
  function send_existing_images(socket) {
    if (socket.ak_images_sent) {
      return
    }

    socket.ak_images_sent = true

    if (Array.isArray(App.images) && App.images.length) {
      for (let image of App.images) {
        // Don't mutate the stored image objects or expose server-only owner keys
        let pub = App.public_image ? App.public_image(image) : image
        App.emit(socket, `update`, {...pub, silent: true})
      }
    }
  }

  // Send the initial world snapshot on connect so visitors land directly in spectator mode
  App.on_observe = (socket) => {
    let emit_snapshot = () => {
      // Skip if disconnected or already joined (e.g. fast reconnect rejoin)
      if (!socket.connected || socket.ak_ship) {
        return
      }

      App.emit(socket, `update`, {
        type: `on_observe`,
        youtube: App.public_youtube ? App.public_youtube(App.youtube) : App.youtube,
        youtube_recent: is_youtube_recent(),
        safe_zone_locked: Boolean(App.safe_zone?.locked),
        warps: App.warp_objs ? App.warp_objs() : [],
        ships: App.ships.map(ship => ship.to_obj()),
        lasers: App.lasers.filter(laser => !laser.removed).map(laser => laser.to_obj()),
        board_latest_id: App.board_latest_id ? App.board_latest_id() : 0,
        board_thread_count: App.board_thread_count ? App.board_thread_count() : 0,
        board_image_threads: App.board_image_threads ? App.board_image_threads() : {},
        records: App.public_records ? App.public_records() : [],
      })

      send_existing_images(socket)
    }

    if (socket.request?.session) {
      App.update_session(socket, (session) => {
        if (!session.ak_first_seen) {
          session.ak_first_seen = Date.now()
        }
      }, (session) => {
        socket.ak_first_seen = session.ak_first_seen
        emit_snapshot()
      })
    }
    else {
      if (!socket.ak_first_seen) {
        socket.ak_first_seen = Date.now()
      }

      emit_snapshot()
    }
  }

  // Remove the player's ship and return their socket to spectator mode without disconnecting
  App.on_leave_game = (socket) => {
    let ship = socket.ak_ship

    if (!ship) {
      return
    }

    let username = ship.username
    let ship_id = ship.id
    socket.ak_ship = null
    App.remove_ship(ship)

    if (socket.request?.session) {
      App.update_session(socket, (session) => {
        let ids = App.session_ship_ids(session).filter(id => id !== ship_id)
        session.ak_ids = ids
      }, () => {})
    }

    // Clients remove the ship by id. By name, a rename they hadn't heard of yet
    // (it travels with the next game update) left the ship on their screen for good
    App.emit(socket, `update`, {
      type: `on_leave`,
      id: ship_id,
      username,
    })

    if (socket.broadcast) {
      socket.broadcast.emit(`update`, {
        type: `disconnection`,
        id: ship_id,
        username,
      })
    }
    else {
      App.emit_all(`update`, {
        type: `disconnection`,
        id: ship_id,
        username,
      })
    }

    if (App.broadcast_media_state) {
      App.broadcast_media_state()
    }
  }

  // The rest of a join, once the session is saved (media grace needs ak_first_seen)
  App.finish_join = (socket, ship) => {
    // The player may have disconnected while the session was loading
    if (!socket.connected || (socket.ak_ship !== ship)) {
      return
    }

    App.emit(socket, `update`, {
      type: `on_join`,
      username: ship.username,
      youtube: App.public_youtube ? App.public_youtube(App.youtube) : App.youtube,
      youtube_recent: is_youtube_recent(),
      media_grace_left: App.media_grace_left(socket),
      media_state: App.media_state_for ? App.media_state_for(socket) : undefined,
      safe_zone_locked: App.safe_zone.locked,
      warps: App.warp_objs(),
      ship: ship.to_obj(),
      board_latest_id: App.board_latest_id ? App.board_latest_id() : 0,
      board_thread_count: App.board_thread_count ? App.board_thread_count() : 0,
      board_image_threads: App.board_image_threads ? App.board_image_threads() : {},
      records: App.public_records ? App.public_records() : [],
    })

    socket.broadcast.emit(`update`, {
      type: `joined`,
      username: ship.username,
    })

    send_existing_images(socket)

    if (App.broadcast_media_state) {
      App.broadcast_media_state(socket)
    }

    App.emit_game_state(true)
  }

  App.change_name = (socket, data) => {
    let ship = socket.ak_ship

    if (!ship || !data || (typeof data.username !== `string`)) {
      return
    }

    let cleaned = App.clean_username(data.username)

    if (!cleaned || (cleaned.length > App.vars.max_username_length) || (cleaned === ship.username)) {
      return
    }

    let username = App.add_username(cleaned, ship)

    if (!username || (username === ship.username)) {
      return
    }

    // The session tracks ships by id, so a rename doesn't need to touch it
    let old_username = ship.username
    ship.username = username

    if (App.get_socket_by_username(username)) {
      App.emit_all(`update`, {
        type: `name_change`,
        old_username,
        username,
      })
    }
  }
}