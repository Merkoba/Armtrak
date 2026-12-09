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

        // Local chat is a whisper: local_area (vars.json) is deliberately small,
        // so hidden spots are hard to find and only nearby ships can listen in.
        // Distance is intentionally measured WITHOUT wrapping around the map edges,
        // even though ships themselves wrap. This makes each corner of the arena its
        // own secret place: ships in different corners never hear each other, even
        // when they appear right next to each other across an edge.
        let dx = Math.abs(ship.x - ship_2.x)
        let dy = Math.abs(ship.y - ship_2.y)

        if ((dx <= App.vars.local_area) && (dy <= App.vars.local_area)) {
          App.emit(socc, `update`, {
            type: `local_chat_msg`,
            username: ship.username,
            msg,
          })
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