module.exports = (io, App) => {
  App.on_chat_message = (socket, data) => {
    let ship = socket.ak_ship

    if (!ship || !data || (typeof data.msg !== `string`)) {
      return
    }

    if (data.msg.length > App.vars.max_chat_message_length) {
      return
    }

    let msg = App.clean_string(data.msg)

    if (!msg) {
      return
    }

    // Login and admin commands are handled privately, never broadcast
    if (App.check_admin_chat(socket, msg)) {
      return
    }

    if (data.mode === `local`) {
      for (let socc of io.sockets.sockets.values()) {
        let ship_2 = socc.ak_ship

        if (!ship_2) {
          continue
        }

        if (Math.abs(ship.x - ship_2.x) <= App.vars.local_area) {
          if (Math.abs(ship.y - ship_2.y) <= App.vars.local_area) {
            App.emit(socc, `update`, {
              type: `local_chat_msg`,
              username: ship.username,
              msg,
            })
          }
        }
      }
    }
    else if (data.mode === `global`) {
      App.emit_all(`update`, {
        type: `chat_msg`,
        username: ship.username,
        msg,
      })
    }
  }
}