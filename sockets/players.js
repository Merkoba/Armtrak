class Score {
  constructor(username, kills) {
    this.username = username
    this.kills = kills
  }
}

module.exports = (io, App) => {
  App.add_username = (username) => {
    let keep_going = true
    let matched = false

    while (keep_going) {
      for (let socket of io.sockets.sockets.values()) {
        if (socket.ak_username && (socket.ak_username === username)) {
          matched = true
          break
        }
      }

      if (matched) {
        username = username + App.get_random_int(2, 9)
        keep_going = true
        matched = false
      }
      else {
        keep_going = false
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
}