module.exports = (io, App) => {
  App.add_username = (username) => {
    let taken = new Set(App.ships.map(ship => ship.username))
    let base = username

    // Previously the suffix was appended to the already suffixed name (bob2 -> bob23 -> bob234)
    for (let n = 2; taken.has(username); n++) {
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

  App.on_add_user = (socket, data) => {
    if (socket.ak_ship) {
      return
    }

    let session = socket.request.session
    let username = App.clean_username(data.username)

    if (!username || (username.length > App.vars.max_username_length)) {
      socket.disconnect()
      return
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

    session.ak_id = ship.id
    session.ak_username = ship.username

    // Kept in the session so page reloads don't restart the media grace period
    if (!session.ak_first_seen) {
      session.ak_first_seen = Date.now()
    }

    socket.ak_first_seen = session.ak_first_seen
    session.save()

    // Only songs picked recently start for players joining, judged on the server's clock
    let join_music_ms = (Number(App.vars.join_music_minutes) || 0) * 60 * 1000
    let youtube_recent = Boolean(App.youtube) && ((Date.now() - App.youtube.date) <= join_music_ms)

    App.emit(socket, `update`, {
      type: `on_join`,
      username: ship.username,
      youtube: App.youtube,
      youtube_recent,
      safe_zone_locked: App.safe_zone.locked,
      warps: App.warp_objs(),
      ship: ship.to_obj(),
    })

    socket.broadcast.emit(`update`, {
      type: `joined`,
      username: ship.username,
    })

    if (App.images.length) {
      for (let image of App.images) {
        // Don't mutate the stored image objects
        App.emit(socket, `update`, {...image, silent: true})
      }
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

    let username = App.add_username(cleaned)

    if (!username || (username === ship.username)) {
      return
    }

    let old_username = ship.username
    ship.username = username
    let session = socket.request.session
    session.ak_username = ship.username
    session.save()

    if (App.get_socket_by_username(username)) {
      App.emit_all(`update`, {
        type: `name_change`,
        old_username,
        username,
      })
    }
  }
}