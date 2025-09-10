class Score {
  constructor(username, kills) {
    this.username = username
    this.kills = kills
  }
}

module.exports = (io, App) => {
  App.add_username = (username) => {
    let matched = false
    let n = 2

    while (true) {
      for (let socket of io.sockets.sockets.values()) {
        if (socket.ak_username && (socket.ak_username === username)) {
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

  App.get_socket_by_username = (username) => {
    if (!username) {
      return null
    }

    username = username.toLowerCase()

    for (let socket of io.sockets.sockets.values()) {
      if (!socket.ak_username) {
        continue
      }

      if (socket.ak_username.toLowerCase() === username) {
        return socket
      }
    }

    return null
  }

  App.kick_socket = (socket) => {
    socket.emit(`update`, {
      type: `kicked`,
    })

    socket.disconnect()
  }

  App.on_add_user = (socket, data) => {
    let session = socket.request.session
    let username = App.clean_username(data.username)

    if (!username || (username.length > App.max_username_length)) {
      socket.disconnect()
      return
    }

    username = App.add_username(username)

    if (!username) {
      if (App.get_socket_by_username(username)) {
        socket.emit(`update`, {
          type: `already`,
          username,
        })

        socket.disconnect()
        return
      }
    }

    socket.ak_username = username
    session.ak_username = socket.ak_username
    session.save()
    App.create_ship(socket, data)

    socket.emit(`update`, {
      type: `on_join`,
      username: socket.ak_username,
      ship: socket.ak_ship,
      youtube: App.youtube,
      safe_zone_locked: App.safe_zone.locked,
      warps: App.warps,
    })

    socket.broadcast.emit(`update`, {
      type: `joined`,
      username: socket.ak_username,
    })

    if (App.images.length) {
      for (let image of App.images) {
        image.silent = true
        io.sockets.emit(`update`, image)
      }
    }
  }

  App.change_name = (socket, data) => {
    let username = App.add_username(data.username)

    if (!username || (username === socket.ak_username)) {
      if (App.get_socket_by_username(username)) {
        socket.emit(`update`, {
          type: `already`,
          username,
        })

        return
      }
    }

    let old_username = socket.ak_username
    socket.ak_username = username
    socket.ak_ship = username

    if (App.get_socket_by_username(username)) {
      socket.emit(`update`, {
        type: `name_change`,
        old_username,
        username,
      })

      return
    }
  }
}