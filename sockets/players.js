module.exports = (io, App) => {
  App.add_username = (username) => {
    let matched = false
    let n = 2

    while (true) {
      for (let socket of io.sockets.sockets.values()) {
        let ship = socket.ak_ship

        if (ship && (ship.username === username)) {
          matched = true
          break
        }
      }

      if (matched) {
        username = `${username}${n}`
        matched = false
        n += 1
      }
      else {
        break
      }

      if (n > 999) {
        return ``
      }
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
    session.save()

    App.emit(socket, `update`, {
      type: `on_join`,
      username: ship.username,
      youtube: App.youtube,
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
        image.silent = true
        App.emit(socket, `update`, image)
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