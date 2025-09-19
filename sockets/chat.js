module.exports = (io, App) => {
  App.on_chat_message = (socket, data) => {
    let ship = socket.ak_ship

    if (!ship) {
      return
    }

    if (data.msg.length > App.vars.max_chat_message_length) {
      return
    }

    socket.broadcast.emit(`update`, {
      type: `chat_msg`,
      username: ship.username,
      msg: App.clean_string(data.msg),
    })
  }
}