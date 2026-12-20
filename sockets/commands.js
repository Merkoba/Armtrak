// Shown by the "help" command
const HELP = [
  `kick <user> | ban <user> | unban <ip> | bans`,
  `images | rmimage <name> | rmimages <user> | clear_images`,
  `board | rmpost <id> [id...] | clear_board`,
  `records | clear_records`,
  `stop_youtube | youtube <query>`,
  `enable_nsfw | disable_nsfw | media (status of image search and YouTube)`,
  `laser <user> [type] | upgrade [user] | skull <user> | picker <user> | rift <user>`,
  `bots [on | off | auto | <n>]`,
  `instances | instance <url> | instance add <url> | instance rm <n|url> | instance test [n|url]`,
  `scraper [name] | youtube_key <key>`,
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
  rift: `rift <user>`,
  youtube: `youtube <query>`,
  youtube_key: `youtube_key <key>`,
  admin_password: `admin_password <password>`,
  rmimage: `rmimage <name> (see "images" for names)`,
  rmimages: `rmimages <user> (the name they had when placing them)`,
  rmpost: `rmpost <id> [id...] (see "board" for thread ids)`,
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
  // Print the 4get instances in the order they're tried, with recent failures marked
  let list_instances = (out) => {
    let list = App.load_image_instances()

    if (!list.length) {
      out(`No instances set (use "instance <url>")`)
      return
    }

    for (let [i, instance] of list.entries()) {
      let failed = App.instance_failures.get(instance)
      let note = failed ? ` (failed ${format_age(failed)} ago)` : ``
      out(`${i + 1}. ${instance}${note}`)
    }
  }

  // One look at every media integration. The YouTube key is a secret, only say if it's set
  let media_status = (out) => {
    App.read_file(`image_scraper`)
    App.read_file(`nsfw`)
    App.read_file(`youtube_key`)
    list_instances(out)
    out(`Scraper: ${App.image_scraper || `not set`}`)
    out(`NSFW search: ${App.nsfw === `yes` ? `on` : `off`}`)
    out(`YouTube key: ${App.youtube_key ? `set` : `not set`}`)
  }

  // Find an instance by its list number (1-based) or URL, reporting when there's no match
  let find_instance = (value, out) => {
    let list = App.load_image_instances()
    let index = Number(value)
    let instance

    if (Number.isInteger(index)) {
      instance = list[index - 1]
    }
    else {
      let url = App.normalize_instance_url(value)
      instance = list.find(item => item === url)
    }

    if (!instance) {
      out(`Instance not found: ${value} (see "instances")`)
    }

    return instance
  }

  // "instance <url>" replaces the list with one instance, "add" appends a fallback,
  // "rm" removes one and "test" checks one or all. Every new instance gets a test search
  let instance_command = async (args, out) => {
    let sub = args[0]

    if (sub === `test`) {
      let targets = App.load_image_instances()

      if (args[1]) {
        targets = [find_instance(args[1], out)].filter(Boolean)
      }
      else if (!targets.length) {
        out(`No instances set`)
      }

      for (let instance of targets) {
        out(await App.test_image_instance(instance))
      }

      return
    }

    if (sub === `rm`) {
      if (!args[1]) {
        out(`Usage: instance rm <number|url>`)
        return
      }

      let instance = find_instance(args[1], out)

      if (instance) {
        App.save_image_instances(App.image_instances.filter(item => item !== instance))
        App.instance_failures.delete(instance)
        out(`Removed ${instance}`)
      }

      return
    }

    let adding = sub === `add`
    let value = adding ? args[1] : sub

    if (!value) {
      out(`Usage: instance add <url>`)
      return
    }

    let url = App.normalize_instance_url(value)

    if (!url) {
      out(`Not a valid URL: ${value}`)
      return
    }

    if (adding) {
      let list = App.load_image_instances()

      if (list.includes(url)) {
        out(`Already in the list: ${url}`)
        return
      }

      App.save_image_instances([...list, url])
      out(`Added ${url} (#${list.length + 1})`)
    }
    else {
      App.save_image_instances([url])
      out(`Instance set to: ${url}`)
    }

    out(await App.test_image_instance(url))
  }

  // Manage AI bots: status, on, off, auto, or a fixed count
  let bots_command = (args, out) => {
    let max_players = Number(App.vars.max_players) || 0

    let print_status = () => {
      let state = App.bots_enabled ? `on` : `off`
      let mode = App.bot_fixed_count === null ? `auto` : `fixed (${App.bot_fixed_count})`
      let count = App.get_bots().length
      let idle = App.are_bots_idle() ? `idle (frozen)` : `active`
      out(`Bots: ${state} | mode: ${mode} | count: ${count} | ${idle}`)
    }

    if (!args.length) {
      print_status()
      return
    }

    let sub = args[0]

    if ((args.length === 1) && (sub === `on`)) {
      App.bots_enabled = true
      App.bots_started = true
      App.sync_bots(true)
      print_status()
      return
    }

    if ((args.length === 1) && (sub === `off`)) {
      App.bots_enabled = false
      App.sync_bots(true)
      print_status()
      return
    }

    if ((args.length === 1) && (sub === `auto`)) {
      App.bot_fixed_count = null
      App.sync_bots(true)
      print_status()
      return
    }

    if ((args.length === 1) && /^\d+$/.test(sub)) {
      let n = Number(sub)

      if (Number.isInteger(n) && (n >= 0) && (n <= max_players)) {
        App.bots_enabled = true
        App.bots_started = true
        App.bot_fixed_count = n
        App.sync_bots(true)
        print_status()
        return
      }
    }

    out(`Usage: bots [on | off | auto | 0..${max_players}]`)
  }

  // Runs an admin command from the terminal, the control socket (bin/console) or an in-game admin.
  // Feedback goes through `out` so it reaches whoever ran the command.
  App.run_command = async (cmd, out = console.info, caller = null) => {
    if (cmd === `prev`) {
      App.read_file(`command`)

      if (!App.command) {
        out(`No previous command`)
        return
      }

      return App.run_command(App.command, out, caller)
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

    // Applies one normal upgrade step to a ship and reports the outcome
    let upgrade_ship = (ship) => {
      if (ship.upgrade()) {
        out(`Upgraded ${ship.username}`)
      }
      else {
        out(`${ship.username} can't be upgraded further`)
      }
    }

    if (split.length === 1) {
      if (cmd === `help`) {
        for (let line of HELP) {
          out(line)
        }
      }
      else if ((cmd === `instance`) || (cmd === `instances`)) {
        list_instances(out)
      }
      else if (cmd === `scraper`) {
        App.read_file(`image_scraper`)
        out(App.image_scraper || `No scraper set`)
        out(`Common scrapers: ${App.known_scrapers()}`)
      }
      else if (cmd === `media`) {
        media_status(out)
      }
      else if (cmd === `clear_images`) {
        App.clear_images()
        out(`Images cleared`)
      }
      else if (cmd === `board`) {
        let threads = App.board_list_threads()

        if (!threads.length) {
          out(`No board threads`)
        }

        for (let thread of threads) {
          // Image threads have no text of their own, and their image may be untitled
          let label = thread.subject || thread.body.split(`\n`)[0].slice(0, 50) || thread.image

          out(`No. ${thread.id} | ${printable(label)} (${thread.reply_count} replies) ${format_age(thread.bumped_at)} ago`)
        }
      }
      else if (cmd === `clear_board`) {
        let removed = App.board_clear()
        out(`Board cleared (${removed} post(s) removed)`)
      }
      else if (cmd === `records`) {
        let records = App.public_records()

        if (!records.length) {
          out(`No records yet`)
        }

        for (let record of records) {
          let scope = record.scope === `all` ? `all-time` : `today`
          out(`${scope} ${record.key}: ${record.value} by ${record.username} (${format_age(record.date)} ago)`)
        }
      }
      else if (cmd === `clear_records`) {
        App.clear_records()
        out(`Records cleared`)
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
      else if (cmd === `bots`) {
        bots_command([], out)
      }
      else if (cmd === `upgrade`) {
        if (caller?.ak_ship) {
          upgrade_ship(caller.ak_ship)
        }
        else {
          out(`Usage: upgrade <user>`)
        }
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
    else if (split[0] === `upgrade`) {
      let socket = get_target()

      if (socket) {
        upgrade_ship(socket.ak_ship)
      }
    }
    else if (split[0] === `instance`) {
      await instance_command(split.slice(1).filter(Boolean), out)
    }
    else if (split[0] === `scraper`) {
      let value = split.slice(1).join(` `).trim()
      App.write_file(`image_scraper`, value)
      out(`Scraper set to: ${value}`)

      if (!App.is_known_scraper(value)) {
        out(`Warning: "${value}" isn't a common scraper (${App.known_scrapers()}), checking it anyway`)
      }

      // The instance decides which scrapers exist, so a test search is the real check
      let instance = App.load_image_instances()[0]

      if (instance) {
        out(await App.test_image_instance(instance))
      }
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
    else if (split[0] === `rmpost`) {
      let ids = split.slice(1).map(item => item.trim()).filter(Boolean)

      for (let raw of ids) {
        let id = Number(raw.replace(/^#+/, ``))
        let removed = App.board_remove_post(id)

        if (!removed) {
          out(`Post not found: ${raw}`)
        }
        else {
          let kind = removed.is_thread ? `thread` : `post`
          out(`Removed ${kind} No. ${removed.id}`)
        }
      }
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
        if (socket.ak_ship.in_rift) {
          out(`${socket.ak_ship.username} is currently inside a warp rift`)
        }
        else {
          socket.ak_ship.pick_laser()
          out(`Laser picker shown to ${socket.ak_ship.username}`)
        }
      }
    }
    else if (split[0] === `rift`) {
      let socket = get_target()

      if (socket) {
        let ship = socket.ak_ship

        if (ship.in_rift) {
          out(`${ship.username} is already inside a warp rift`)
        }
        else if (ship.destroyed) {
          out(`${ship.username} is currently destroyed`)
        }
        else {
          let active_warps = App.warps.filter(w => w.active)
          let warp = active_warps.length ? active_warps[App.random_int(0, active_warps.length - 1)] : null
          App.enter_rift(ship, warp, {force: true})
          out(`Sent ${ship.username} into a warp rift`)
        }
      }
    }
    else if (split[0] === `bots`) {
      bots_command(split.slice(1).filter(Boolean), out)
    }
    else {
      out(`Unknown command: ${split[0]} (try "help")`)
    }
  }
}
