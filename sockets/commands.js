// Shown by the "help" command
const HELP = [
  `kick <user> | ban <user> | unban <ip> | bans`,
  `images | rmimage <name> | rmimages <user> | clear_images`,
  `stop_youtube | youtube <query>`,
  `enable_nsfw | disable_nsfw`,
  `laser <user> [type] | skull <user> | picker <user>`,
  `instance [url] | scraper [name] | youtube_key <key>`,
  `admin_password <password> | admin_disable`,
  `prev (repeat the last command)`,
]

// Commands whose arguments are secrets, never saved for "prev"
const SECRET_COMMANDS = [`admin_password`, `youtube_key`]

// Shown when a command that needs arguments is run without them
const USAGE = {
  kick: `kick <user>`,
  ban: `ban <user>`,
  unban: `unban <ip>`,
  laser: `laser <user> [type]`,
  skull: `skull <user>`,
  picker: `picker <user>`,
  youtube: `youtube <query>`,
  youtube_key: `youtube_key <key>`,
  admin_password: `admin_password <password>`,
  rmimage: `rmimage <name> (see "images" for names)`,
  rmimages: `rmimages <user> (the name they had when placing them)`,
}

// Strips control characters from user-provided text before printing it, so titles can't
// inject terminal escape codes or break the line-based control socket protocol
function printable(text) {
  return String(text).replace(/\p{Cc}/gu, ``)
}

// Short relative age like "5m" or "2h" for image listings
function format_age(date) {
  let secs = Math.max(0, Math.floor((Date.now() - date) / 1000))

  if (secs < 60) {
    return `${secs}s`
  }

  let mins = Math.floor(secs / 60)

  if (mins < 60) {
    return `${mins}m`
  }

  let hours = Math.floor(mins / 60)

  if (hours < 48) {
    return `${hours}h`
  }

  return `${Math.floor(hours / 24)}d`
}

module.exports = (io, App) => {
  // Runs an admin command from the terminal, the control socket (bin/console) or an in-game admin.
  // Feedback goes through `out` so it reaches whoever ran the command.
  App.run_command = async (cmd, out = console.info) => {
    if (cmd === `prev`) {
      App.read_file(`command`)

      if (!App.command) {
        out(`No previous command`)
        return
      }

      return App.run_command(App.command, out)
    }

    let split = cmd.split(` `)

    if (!SECRET_COMMANDS.includes(split[0])) {
      App.write_file(`command`, cmd)
    }

    // Finds the socket of the user named in the arguments, or reports it's not there
    let get_target = () => {
      let value = split.slice(1).join(` `).trim()
      let socket = App.get_socket_by_username(value)

      if (!socket) {
        out(`User not found: ${value}`)
      }

      return socket
    }

    if (split.length === 1) {
      if (cmd === `help`) {
        for (let line of HELP) {
          out(line)
        }
      }
      else if (cmd === `instance`) {
        App.read_file(`image_instance`)
        out(App.image_instance || `No instance set`)
      }
      else if (cmd === `scraper`) {
        App.read_file(`image_scraper`)
        out(App.image_scraper || `No scraper set`)
      }
      else if (cmd === `clear_images`) {
        App.clear_images()
        out(`Images cleared`)
      }
      else if (cmd === `stop_youtube`) {
        App.stop_youtube()
        out(`YouTube stopped`)
      }
      else if (cmd === `enable_nsfw`) {
        App.enable_nsfw()
        out(`NSFW search enabled`)
      }
      else if (cmd === `disable_nsfw`) {
        App.disable_nsfw()
        out(`NSFW search disabled`)
      }
      else if (cmd === `bans`) {
        App.list_banned_ips(out)
      }
      else if (cmd === `images`) {
        if (!App.images.length) {
          out(`No images`)
        }

        // Newest first, the name is what rmimage takes
        for (let image of [...App.images].reverse()) {
          out(`${image.name} | ${printable(image.title || `Image`)} (${image.username}) ${format_age(image.date)} ago`)
        }
      }
      else if (Object.hasOwn(USAGE, cmd)) {
        out(`Usage: ${USAGE[cmd]}`)
      }
      else if (cmd === `admin_disable`) {
        App.disable_admin_login(out)
      }
      else {
        out(`Unknown command: ${cmd} (try "help")`)
      }
    }
    else if (split[0] === `kick`) {
      let socket = get_target()

      if (socket) {
        App.kick_socket(socket)
        out(`Kicked ${socket.ak_ship.username}`)
      }
    }
    else if (split[0] === `ban`) {
      let socket = get_target()

      if (socket) {
        let username = socket.ak_ship.username
        let ip = App.get_socket_ip(socket)

        if (App.is_loopback_ip(ip)) {
          App.kick_socket(socket)
          out(`Kicked ${username} but didn't ban: their IP is ${ip}, banning it could ban every player (is the proxy forwarding X-Forwarded-For?)`)
          return
        }

        App.ban_ip(ip, out)

        // Also drop other tabs/alts from the same IP, not just the named player
        for (let other of io.sockets.sockets.values()) {
          if (App.get_socket_ip(other) === ip) {
            App.kick_socket(other)
          }
        }

        out(`Banned ${username}`)
      }
    }
    else if (split[0] === `unban`) {
      let ip = split.slice(1).join(` `).trim()
      App.unban_ip(ip, out)
    }
    else if (split[0] === `laser`) {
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

      let socket = get_target()

      if (!socket) {
        return
      }

      socket.ak_ship.change_laser_type(true, type)
      out(`Changed laser of ${socket.ak_ship.username}`)
    }
    else if (split[0] === `instance`) {
      let value = split.slice(1).join(` `).trim()
      App.write_file(`image_instance`, value)
      out(`Instance set to: ${App.image_instance}`)
    }
    else if (split[0] === `scraper`) {
      let value = split.slice(1).join(` `).trim()
      App.write_file(`image_scraper`, value)
      out(`Scraper set to: ${value}`)
    }
    else if (split[0] === `youtube`) {
      let data = {}
      data.query = split.slice(1).join(` `).trim()
      data.username = `👾`
      App.do_youtube_search(null, data)
      out(`Searching YouTube: ${data.query}`)
    }
    else if (split[0] === `youtube_key`) {
      let value = split.slice(1).join(` `).trim()
      App.write_file(`youtube_key`, value)
      out(`YouTube key updated`)
    }
    else if (split[0] === `admin_password`) {
      await App.set_admin_password(split.slice(1).join(` `).trim(), out)
    }
    else if (split[0] === `rmimage`) {
      let names = split.slice(1).map(name => name.trim()).filter(Boolean)

      // The extension is optional, "1758725782145" matches "1758725782145.jpg"
      let matches = (image, name) => {
        if (typeof image.name !== `string`) {
          return false
        }

        return (image.name === name) || (image.name.replace(/\.[^.]+$/, ``) === name)
      }

      let removed = App.remove_images(image => names.some(name => matches(image, name)))

      for (let name of names) {
        if (!removed.some(image => matches(image, name))) {
          out(`Image not found: ${name}`)
        }
      }

      for (let image of removed) {
        out(`Removed ${image.name} (${image.username})`)
      }
    }
    else if (split[0] === `rmimages`) {
      let username = split.slice(1).join(` `).trim()
      let lower = username.toLowerCase()

      // Case-insensitive so a quickly typed name still works
      let removed = App.remove_images(image => (typeof image.username === `string`) && (image.username.toLowerCase() === lower))
      out(removed.length ? `Removed ${removed.length} image(s) by ${username}` : `No images by ${username}`)
    }
    else if (split[0] === `skull`) {
      let socket = get_target()

      if (socket) {
        socket.ak_ship.skull = true
        out(`${socket.ak_ship.username} is now a skull`)
      }
    }
    else if (split[0] === `picker`) {
      let socket = get_target()

      if (socket) {
        socket.ak_ship.pick_laser()
        out(`Laser picker shown to ${socket.ak_ship.username}`)
      }
    }
    else {
      out(`Unknown command: ${split[0]} (try "help")`)
    }
  }
}
