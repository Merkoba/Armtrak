module.exports = (io, App) => {
  function is_obj(val) {
    return (typeof val === `object`) && (val !== null) && !Array.isArray(val)
  }

  io.on(`connection`, (socket) => {
    // Check if IP is banned
    let ip = App.get_socket_ip(socket)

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
      if (!is_obj(data) || (typeof data.username !== `string`)) {
        return
      }

      if (App.ships.length >= App.vars.max_players) {
        return
      }

      App.on_add_user(socket, data)
    })

    socket.on(`sendchat`, (data) => {
      let ship = socket.ak_ship

      if (!ship || !is_obj(data) || (typeof data.msg !== `string`)) {
        return
      }

      App.on_chat_message(socket, data)
    })

    socket.on(`ship_update`, (data) => {
      let ship = socket.ak_ship

      if (!ship || !is_obj(data)) {
        return
      }

      App.ship_update(socket, data)
    })

    socket.on(`fire_laser`, () => {
      let ship = socket.ak_ship

      if (!ship) {
        return
      }

      App.fire_laser(ship)
    })

    socket.on(`image_url`, (data) => {
      let ship = socket.ak_ship

      if (!ship || !is_obj(data) || (typeof data.url !== `string`)) {
        return
      }

      if (App.media_level >= App.max_media_level) {
        return
      }

      let url = data.url.trim()

      if (!url.startsWith(`http://`) && !url.startsWith(`https://`)) {
        return
      }

      App.media_level += 1
      let x = Number.isFinite(Number(data.x)) ? Number(data.x) : ship.x
      let y = Number.isFinite(Number(data.y)) ? Number(data.y) : ship.y
      let title = typeof data.title === `string` ? data.title.slice(0, 100) : `Image`

      App.image_worker.postMessage({
        type: `download`,
        data: {
          url,
          x,
          y,
          title,
          username: ship.username,
        },
      })
    })

    socket.on(`get_images`, () => {
      if (socket.ak_ship) {
        App.emit(socket, `update`, {type: `images`, images: App.images})
      }
    })

    socket.on(`youtube_search`, (data) => {
      if (socket.ak_ship && is_obj(data) && ((typeof data.query === `string`) || (typeof data.video_id === `string`))) {
        App.do_youtube_search(socket, data)
      }
    })

    socket.on(`image_search`, (data) => {
      if (socket.ak_ship && is_obj(data) && (typeof data.query === `string`) && data.query) {
        App.do_image_search(socket, data)
      }
    })

    socket.on(`model_change`, (data) => {
      if (socket.ak_ship && is_obj(data)) {
        App.model_change(socket, data)
      }
    })

    socket.on(`get_instance`, () => {
      if (!socket.ak_ship) {
        return
      }

      let v = App.image_instance || `Empty`
      App.emit(socket, `update`, {type: `success`, message: `Instance: ${v}`})
    })

    socket.on(`get_scraper`, () => {
      if (!socket.ak_ship) {
        return
      }

      let v = App.image_scraper || `Empty`
      App.emit(socket, `update`, {type: `success`, message: `Scraper: ${v}`})
    })

    socket.on(`change_name`, (data) => {
      if (!socket.ak_ship || !is_obj(data) || (typeof data.username !== `string`)) {
        return
      }

      App.change_name(socket, data)
    })

    socket.on(`afk`, () => {
      App.go_afk(socket)
    })

    socket.on(`pick_laser`, (data) => {
      if (socket.ak_ship && is_obj(data) && (typeof data.laser === `string`)) {
        App.pick_laser(socket, data)
      }
    })

    socket.on(`self_destruct`, () => {
      let ship = socket.ak_ship

      if (!ship) {
        return
      }

      ship.start_self_destruct()
    })
  })
}