module.exports = (io, App) => {
  App.run_command = (cmd) => {
    if (cmd === `prev`) {
      App.read_file(`command`)

      if (!App.command) {
        return
      }

      App.run_command(App.command)
      return
    }

    App.write_file(`command`, cmd)
    let split = cmd.split(` `)

    if (split.length === 1) {
      if (cmd === `instance`) {
        App.read_file(`image_instance`)
        console.info(App.image_instance || `No instance set`)
      }
      else if (cmd === `scraper`) {
        App.read_file(`image_scraper`)
        console.info(App.image_scraper || `No scraper set`)
      }
      else if (cmd === `clear_images`) {
        App.clear_images()
      }
      else if (cmd === `stop_youtube`) {
        App.stop_youtube()
      }
      else if (cmd === `enable_nsfw`) {
        App.enable_nsfw()
      }
      else if (cmd === `disable_nsfw`) {
        App.disable_nsfw()
      }
      else if (split[0] === `bans`) {
        App.list_banned_ips()
      }
    }
    else if (split[0] === `kick`) {
      let value = split.slice(1).join(` `).trim()
      let socket = App.get_socket_by_username(value)

      if (socket) {
        App.kick_socket(socket)
      }
    }
    else if (split[0] === `ban`) {
      let value = split.slice(1).join(` `).trim()
      let socket = App.get_socket_by_username(value)

      if (socket) {
        App.ban_ip(socket.request.connection.remoteAddress)
        App.kick_socket(socket)
      }
    }
    else if (split[0] === `unban`) {
      let ip = split.slice(1).join(` `).trim()
      App.unban_ip(ip)
    }
    else if (split[0] === `uplaser`) {
      let type = ``

      if (split.length >= 2) {
        type = split.at(-1)

        if (Object.hasOwn(App.Laser.types, type)) {
          split.pop()
        }
        else {
          type = ``
        }
      }

      let uname = split.slice(1).join(` `).trim()
      let socket = App.get_socket_by_username(uname)

      if (!socket) {
        return
      }

      let ship = socket.ak_ship

      if (!ship) {
        return
      }

      ship.change_laser_type(true, type)
    }
    else if (split[0] === `instance`) {
      let value = split.slice(1).join(` `).trim()
      App.write_file(`image_instance`, value)
      console.info(`Instance set to: ${value}`)
    }
    else if (split[0] === `scraper`) {
      let value = split.slice(1).join(` `).trim()
      App.write_file(`image_scraper`, value)
      console.info(`Scraper set to: ${value}`)
    }
    else if (split[0] === `youtube`) {
      let data = {}
      data.query = split.slice(1).join(` `).trim()
      data.username = `👾`
      App.do_youtube_search(data)
    }
    else if (split[0] === `youtube_key`) {
      let value = split.slice(1).join(` `).trim()
      App.write_file(`youtube_key`, value)
      console.info(`YouTube key updated`)
    }
    else if (split[0] === `skull`) {
      let value = split.slice(1).join(` `).trim()
      let socket = App.get_socket_by_username(value)

      if (!socket) {
        return
      }

      let ship = socket.ak_ship

      if (!ship) {
        return
      }

      ship.skull = true
    }
    else if (split[0] === `picker`) {
      let value = split.slice(1).join(` `).trim()
      let socket = App.get_socket_by_username(value)

      if (!socket) {
        return
      }

      let ship = socket.ak_ship

      if (!ship) {
        return
      }

      ship.pick_laser()
    }
  }
}