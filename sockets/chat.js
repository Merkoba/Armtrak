const LOCAL_AREA = 120

module.exports = (io, App) => {
  App.on_chat_message = (socket, data) => {
    let ship = socket.ak_ship

    if (!ship) {
      return
    }

    if (data.msg.length > App.vars.max_chat_message_length) {
      return
    }

    let msg = App.clean_string(data.msg)

    for (let socc of io.sockets.sockets.values()) {
      let ship_2 = socc.ak_ship

      if (!ship_2) {
        continue
      }

      if (Math.abs(ship.x - ship_2.x) <= LOCAL_AREA) {
        if (Math.abs(ship.y - ship_2.y) <= LOCAL_AREA) {
          App.emit(socc, `update`, {
            type: `local_chat_msg`,
            username: ship_2.username,
            msg,
          })
        }
      }
    }

    socket.broadcast.emit(`update`, {
      type: `chat_msg`,
      username: ship.username,
      msg,
    })
  }
}