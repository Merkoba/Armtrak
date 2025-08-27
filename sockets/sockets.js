const {Worker} = require(`worker_threads`)
const IMAGE_WORKER = new Worker(`${__dirname}/../workers/images.js`)

module.exports = (io, App) => {
  IMAGE_WORKER.on(`message`, (result) => {
    if (result.type === `result`) {
      if (result.data.name) {
        App.on_image_placed(result.data)
      }
    }
  })

  IMAGE_WORKER.on(`error`, (error) => {
    console.error(`Worker error:`, error)
  })

  IMAGE_WORKER.on(`exit`, (code) => {
    if (code !== 0) {
      console.error(`Worker stopped with exit code ${code}.`)
    }
  })

  io.on(`connection`, (socket) => {
    socket.on(`add_user`, (data) => {
      App.on_add_user(socket, data)
    })

    socket.on(`sendchat`, (data) => {
      if (socket.ak_username !== undefined) {
        App.on_chat_message(socket, data)
      }
    })

    socket.on(`ship_update`, (data) => {
      if (socket.ak_username !== undefined) {
        App.ship_update(socket, data)
      }
    })

    socket.on(`fire_laser`, (data) => {
      if (socket.ak_username !== undefined) {
        App.fire_laser(socket.ak_ship)
      }
    })

    socket.on(`destroyed`, (data) => {
      if (socket.ak_username !== undefined) {
        let kills = App.add_kill(data.destroyed_by)
        App.reset_kills(socket.ak_username)

        io.sockets.emit(`update`, {
          type: `destroyed`,
          username: socket.ak_username,
          destroyed_by: data.destroyed_by,
          kills,
        })
      }
    })

    socket.on(`image_placed`, (data) => {
      data.username = socket.ak_username
      IMAGE_WORKER.postMessage({type: `download`, data})
    })

    socket.on(`get_images`, (data) => {
      if (socket.ak_username !== undefined) {
        socket.emit(`update`, {type: `images`, images: App.images})
      }
    })

    socket.on(`youtube_search`, (data) => {
      if ((socket.ak_username !== undefined) && data.query) {
        App.do_youtube_search(data, socket)
      }
    })

    socket.on(`image_search`, (data) => {
      if ((socket.ak_username !== undefined) && data.query) {
        App.perform_image_search(data.query, socket.ak_username, (result) => {
          if (result.success) {
            socket.emit(`update`, {
              type: `image_result`,
              image_url: result.imageUrl,
              title: result.title,
              username: socket.ak_username,
            })
          }
          else {
            socket.emit(`update`, {
              type: `image_error`,
              message: result.message,
            })
          }
        })
      }
    })

    socket.on(`change_instance`, (data) => {
      if (data.query) {
        App.write_file(`image_instance`, data.query)
      }
    })

    socket.on(`get_instance`, (data) => {
      let v = App.image_instance || `Empty`
      socket.emit(`update`, {type: `success`, message: `Instance: ${v}`})
    })

    socket.on(`change_scraper`, (data) => {
      if (data.query) {
        App.write_file(`image_scraper`, data.query)
      }
    })

    socket.on(`get_scraper`, (data) => {
      let v = App.image_scraper || `Empty`
      socket.emit(`update`, {type: `success`, message: `Scraper: ${v}`})
    })

    socket.on(`disconnect`, () => {
      if (socket.ak_username !== undefined) {
        App.remove_ship(socket)

        io.sockets.emit(`update`, {
          type: `disconnection`,
          username: socket.ak_username,
        })
      }
    })
  })
}