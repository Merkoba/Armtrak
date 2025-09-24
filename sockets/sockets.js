module.exports = (io, App) => {
  io.on(`connection`, (socket) => {
    // Check if IP is banned
    let ip = socket.request.connection.remoteAddress

    if (App.is_ip_banned(ip)) {
      socket.disconnect()
      return
    }

    socket.on(`disconnect`, () => {
      let ship = socket.ak_ship

      if (!ship) {
        return
      }

      App.remove_ship(ship.username)

      App.emit_all(`update`, {
        type: `disconnection`,
        username: ship.username,
      })
    })

    socket.on(`add_user`, (data) => {
      if (App.ships.length >= App.vars.max_players) {
        return
      }

      App.on_add_user(socket, data)
    })

    socket.on(`sendchat`, (data) => {
      let ship = socket.ak_ship

      if (!ship) {
        return
      }

      App.on_chat_message(socket, data)
    })

    socket.on(`ship_update`, (data) => {
      let ship = socket.ak_ship

      if (!ship) {
        return
      }

      App.ship_update(socket, data)
    })

    socket.on(`fire_laser`, (data) => {
      let ship = socket.ak_ship

      if (!ship) {
        return
      }

      App.fire_laser(ship)
    })

    socket.on(`image_url`, (data) => {
      let ship = socket.ak_ship

      if (!ship) {
        return
      }

      data.username = ship.username
      App.image_worker.postMessage({type: `download`, data})
    })

    socket.on(`get_images`, (data) => {
      if (socket.ak_ship) {
        App.emit(socket, `update`, {type: `images`, images: App.images})
      }
    })

    socket.on(`youtube_search`, (data) => {
      if (socket.ak_ship && data.query) {
        App.do_youtube_search(socket, data)
      }
    })

    socket.on(`image_search`, (data) => {
      if (socket.ak_ship && data.query) {
        App.do_image_search(socket, data)
      }
    })

    socket.on(`model_change`, (data) => {
      if (socket.ak_ship) {
        App.model_change(socket, data)
      }
    })

    socket.on(`change_instance`, (data) => {
      if (data.query) {
        App.write_file(`image_instance`, data.query)
      }
    })

    socket.on(`get_instance`, (data) => {
      let v = App.image_instance || `Empty`
      App.emit(socket, `update`, {type: `success`, message: `Instance: ${v}`})
    })

    socket.on(`change_scraper`, (data) => {
      if (data.query) {
        App.write_file(`image_scraper`, data.query)
      }
    })

    socket.on(`get_scraper`, (data) => {
      let v = App.image_scraper || `Empty`
      App.emit(socket, `update`, {type: `success`, message: `Scraper: ${v}`})
    })

    socket.on(`change_name`, (data) => {
      App.change_name(socket, data)
    })

    socket.on(`cmd`, (data) => {
      App.check_cmd(socket, data)
    })

    socket.on(`afk`, (data) => {
      App.go_afk(socket)
    })

    socket.on(`pick_laser`, (data) => {
      if (socket.ak_ship) {
        App.pick_laser(socket, data)
      }
    })

    socket.on(`self_destruct`, (data) => {
      let ship = socket.ak_ship

      if (!ship) {
        return
      }

      ship.start_self_destruct()
    })
  })
}