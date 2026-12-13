const fs = require(`fs`)
const net = require(`net`)
const path = require(`path`)
const crypto = require(`crypto`)
const readline = require(`readline`)
const process = require(`process`)
const {Buffer} = require(`buffer`)
const MINUTE = 60 * 1000
const KEY_LENGTH = 64
const MIN_PASSWORD_LENGTH = 8
const MAX_LOGIN_FAILS = 5
const LOGIN_LOCKOUT = 15 * MINUTE

// Chat words that are never broadcast, they're handled as admin actions instead
const ADMIN_CHAT_WORDS = [`/login`, `/logout`, `/admin`, `/a`]

// A slipped "/login <password>" (missing or wrong prefix) or a password command typed
// without "/a". Only a single word after it counts, so normal sentences still go through.
const LOOKS_LIKE_SECRET = /^[^\w\s]{0,2}(?:login|admin_password)\s+\S+$/i

module.exports = (io, App) => {
  // IP -> {fails, until, last}, failed login attempts tracked per IP so reconnecting
  // (which resets the per-socket rate limit buckets) doesn't help brute forcing
  let login_fails = new Map()

  // Forget IPs whose last failure and lockout are both old, so the map doesn't grow forever
  setInterval(() => {
    let now = Date.now()

    for (let [ip, entry] of login_fails) {
      if ((entry.until < now) && ((now - entry.last) > LOGIN_LOCKOUT)) {
        login_fails.delete(ip)
      }
    }
  }, LOGIN_LOCKOUT)

  // Line sent after each command's output on the control socket
  App.end_of_output = `\u0004`

  // Path of the local control socket used by bin/console (keep in sync with it).
  // Unix socket paths are limited to ~107 chars, ARMTRAK_CONTROL_SOCKET overrides it for deep install dirs.
  App.control_path = process.env.ARMTRAK_CONTROL_SOCKET || (process.platform === `win32`
    ? `\\\\.\\pipe\\armtrak-admin`
    : path.join(__dirname, `../data/admin.sock`))

  // Derive a scrypt key without blocking the game loop
  function derive_key(password, salt) {
    return new Promise((resolve, reject) => {
      crypto.scrypt(password, salt, KEY_LENGTH, (err, key) => {
        if (err) {
          reject(err)
        }
        else {
          resolve(key)
        }
      })
    })
  }

  // Stores a salted scrypt hash of the admin password ("salt:hash" in hex)
  App.set_admin_password = async (password, out) => {
    if (!password || (password.length < MIN_PASSWORD_LENGTH)) {
      out(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`)
      return
    }

    // Chat input collapses whitespace and strips control/invisible chars, so those could never be typed in-game
    if (/\s/.test(password)) {
      out(`Password can't contain spaces`)
      return
    }

    if (App.clean_string && (App.clean_string(password) !== password)) {
      out(`Password contains unsupported characters`)
      return
    }

    let salt = crypto.randomBytes(16)
    let key = await derive_key(password, salt)
    App.write_file(`admin_hash`, `${salt.toString(`hex`)}:${key.toString(`hex`)}`)
    App.logout_all_admins()
    out(`Admin password updated (in-game admins were logged out)`)
  }

  App.disable_admin_login = (out) => {
    App.write_file(`admin_hash`, ``)
    App.logout_all_admins()
    out(`In-game admin login disabled`)
  }

  App.check_admin_password = async (password) => {
    App.read_file(`admin_hash`)
    let [salt_hex, hash_hex] = (App.admin_hash || ``).split(`:`)

    if (!salt_hex || !hash_hex) {
      return false
    }

    let expected = Buffer.from(hash_hex, `hex`)
    let key = await derive_key(password, Buffer.from(salt_hex, `hex`))
    return (key.length === expected.length) && crypto.timingSafeEqual(key, expected)
  }

  App.admin_login_enabled = () => {
    App.read_file(`admin_hash`)
    return Boolean(App.admin_hash)
  }

  // Changes a socket's admin status and tells its client (to show admin-only UI).
  // Admins skip the media grace period, so its remaining time changes with it
  App.set_admin = (socket, admin) => {
    socket.ak_admin = admin

    App.emit(socket, `update`, {
      type: `admin_status`,
      admin,
      media_grace_left: App.media_grace_left(socket),
      media_state: App.media_state_for ? App.media_state_for(socket) : undefined,
    })
  }

  App.logout_all_admins = () => {
    for (let socket of io.sockets.sockets.values()) {
      if (socket.ak_admin) {
        App.set_admin(socket, false)
        App.emit(socket, `update`, {type: `error`, message: `You were logged out of admin`})
      }
    }
  }

  // Returns the remaining lockout in ms for this IP, 0 if it may try to log in
  function lockout_left(ip) {
    let entry = login_fails.get(ip)

    if (!entry || !entry.until) {
      return 0
    }

    let left = entry.until - Date.now()

    if (left <= 0) {
      login_fails.delete(ip)
      return 0
    }

    return left
  }

  function register_fail(ip) {
    let now = Date.now()
    let entry = login_fails.get(ip) || {fails: 0, until: 0, last: 0}

    // Old failures don't count, only bursts of them trigger the lockout
    if ((now - entry.last) > LOGIN_LOCKOUT) {
      entry.fails = 0
    }

    entry.fails += 1
    entry.last = now

    if (entry.fails >= MAX_LOGIN_FAILS) {
      entry.until = now + LOGIN_LOCKOUT
      entry.fails = 0
    }

    login_fails.set(ip, entry)
  }

  App.admin_login = async (socket, password) => {
    let ship = socket.ak_ship
    let ip = App.get_socket_ip(socket)

    let reply = (message) => {
      App.emit(socket, `update`, {type: `success`, message})
    }

    if (socket.ak_admin) {
      reply(`Already logged in as admin`)
      return
    }

    if (!App.admin_login_enabled()) {
      reply(`Admin login is disabled`)
      return
    }

    let left = lockout_left(ip)

    if (left > 0) {
      reply(`Too many failed attempts, try again in ${Math.ceil(left / MINUTE)} min`)
      return
    }

    if (!password || !await App.check_admin_password(password)) {
      register_fail(ip)
      console.info(`Failed admin login: ${ship.username} (${ip})`)
      reply(`Wrong password`)
      return
    }

    login_fails.delete(ip)
    App.set_admin(socket, true)
    console.info(`Admin login: ${ship.username} (${ip})`)
    reply(`Logged in as admin. Use "/a <command>", "/a help" lists them`)
  }

  // Handles admin chat words, returns true if the message must not be broadcast
  App.check_admin_chat = (socket, msg) => {
    let split = msg.split(` `)
    let word = split[0].toLowerCase()

    let reply = (message) => {
      App.emit(socket, `update`, {type: `success`, message})
    }

    if (!ADMIN_CHAT_WORDS.includes(word)) {
      if (LOOKS_LIKE_SECRET.test(msg)) {
        reply(`Not sent, that looks like a password. To log in use: /login <password>`)
        return true
      }

      return false
    }

    let rest = split.slice(1).join(` `).trim()

    if (word === `/login`) {
      App.admin_login(socket, rest).catch(err => {
        console.error(`Admin login error:`, err)
      })
    }
    else if (word === `/logout`) {
      if (socket.ak_admin) {
        App.set_admin(socket, false)
        reply(`Logged out of admin`)
      }
    }
    else if (!socket.ak_admin) {
      reply(`You're not logged in as admin`)
    }
    else if (!rest) {
      reply(`Usage: /a <command> ("/a help" lists them)`)
    }
    else {
      // Mask secrets so they don't end up in the server logs
      let logged = /^(admin_password|youtube_key)\b/.test(rest) ? rest.split(` `)[0] : rest
      console.info(`Admin command by ${socket.ak_ship.username}: ${logged}`)

      App.run_command(rest, reply, socket).catch(err => {
        reply(`Command failed: ${err.message}`)
      })
    }

    return true
  }

  // Delete button of the image viewer, admins only
  App.admin_remove_image = (socket, name) => {
    if (!socket.ak_admin) {
      return
    }

    let removed = App.remove_images(image => image.name === name)
    let reply = removed.length ? `Removed ${name} (${removed[0].username})` : `Image not found: ${name}`
    App.emit(socket, `update`, {type: `success`, message: reply})

    if (removed.length) {
      console.info(`Admin command by ${socket.ak_ship.username}: rmimage ${name} (${removed[0].username})`)
    }
  }

  // Local control socket so a daemonized server can still take console commands (see bin/console).
  // Only the user running the server can connect, the socket file is chmod 600.
  App.start_control_socket = () => {
    let is_pipe = process.platform === `win32`

    if (is_pipe || !fs.existsSync(App.control_path)) {
      listen_control_socket()
      return
    }

    // A socket file exists: if something answers, another instance (e.g. a dev run
    // next to production) owns it and must keep it. Otherwise it's stale, replace it.
    let probe = net.createConnection(App.control_path)

    probe.on(`connect`, () => {
      probe.destroy()
      console.error(`Control socket ${App.control_path} is used by another running instance, bin/console won't reach this one`)
    })

    probe.on(`error`, () => {
      try {
        fs.unlinkSync(App.control_path)
      }
      catch {
        // Already gone
      }

      listen_control_socket()
    })
  }

  function listen_control_socket() {
    let is_pipe = process.platform === `win32`

    let server = net.createServer((conn) => {
      let out = (message) => {
        if (!conn.destroyed) {
          conn.write(`${message}\n`)
        }
      }

      let rl = readline.createInterface({input: conn})

      rl.on(`line`, async (line) => {
        let cmd = line.trim()

        if (cmd) {
          try {
            // Some commands are async (like admin_password), wait so their output comes first
            await App.run_command(cmd, out)
          }
          catch (err) {
            out(`Command failed: ${err.message}`)
          }
        }

        // Tells bin/console this command's output is complete
        out(App.end_of_output)
      })

      conn.on(`error`, () => {})
    })

    server.on(`error`, (err) => {
      console.error(`Control socket error:`, err.message)

      if (err.code === `EINVAL`) {
        console.error(`The control socket path is probably too long, set ARMTRAK_CONTROL_SOCKET to a shorter one`)
      }
    })

    server.listen(App.control_path, () => {
      if (is_pipe) {
        return
      }

      fs.chmodSync(App.control_path, 0o600)

      // Only remove the socket file once it's ours, never another instance's
      process.on(`exit`, () => {
        try {
          fs.unlinkSync(App.control_path)
        }
        catch {
          // Already gone
        }
      })
    })

    // Without these handlers exit hooks wouldn't run on Ctrl+C or a service stop
    for (let signal of [`SIGINT`, `SIGTERM`]) {
      process.on(signal, () => {
        process.exit(0)
      })
    }
  }

  // Remaining ms before this player may share media (images, uploads, youtube), 0 if allowed
  App.media_grace_left = (socket) => {
    if (!socket || socket.ak_admin || !socket.ak_first_seen) {
      return 0
    }

    // A missing or invalid value disables the grace period instead of blocking everyone (NaN)
    let grace = (Number(App.vars.media_grace_minutes) || 0) * MINUTE
    return Math.max(0, (socket.ak_first_seen + grace) - Date.now())
  }

  // Returns true if the player may share media, otherwise tells them how long to wait
  App.check_media_grace = (socket) => {
    let left = App.media_grace_left(socket)

    if (left <= 0) {
      return true
    }

    let total = Math.ceil(left / 1000)
    let mins = Math.floor(total / 60)
    let secs = total % 60
    let time = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`

    App.emit(socket, `update`, {
      type: `error`,
      message: `New players can share images and music in ${time}`,
    })

    return false
  }
}
