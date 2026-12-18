const fs = require(`fs`)
const crypto = require(`crypto`)
const process = require(`process`)
const fsp = require(`fs`).promises
const path = require(`path`)
const express = require(`express`)
const session = require(`express-session`)
const multer = require(`multer`)
const {get_temp_path} = require(`./workers/images`)
const routes = {}

// Custom Map-based session store
class MapStore extends session.Store {
  constructor(options = {}) {
    super(options)
    this.sessions = new Map()
    this.ttl = options.ttl || 86400 // 24 hours in seconds
    this.empty_ttl = options.empty_ttl || this.ttl
    this.file = options.file
    this.dirty = false

    // Clean up expired sessions every 10 minutes
    let cleanup_timer = setInterval(() => {
      this.cleanup()
    }, 600000)

    // The store's timers shouldn't be what keeps a process alive (tests, scripts)
    cleanup_timer.unref()

    // Sessions only lived in memory, so every restart or deploy gave returning players
    // a new one and restarted their media grace period (ak_first_seen). The session
    // secret already survives restarts, so their cookies stay valid if the store does
    if (this.file) {
      this.load()

      let save_timer = setInterval(() => {
        if (this.dirty) {
          this.save()
        }
      }, 60000)

      save_timer.unref()

      process.on(`exit`, () => {
        this.save()
      })
    }
  }

  // Ship ids restart at 1 in a new process, so a saved ak_ids list could match someone
  // else's ship (uploading as them, or replacing them on rejoin). It's never kept
  strip_session(data) {
    let obj = JSON.parse(data)
    delete obj.ak_ids
    return obj
  }

  load() {
    let list

    try {
      list = JSON.parse(fs.readFileSync(this.file, `utf8`))
    }
    catch {
      // No saved sessions yet, or an unreadable file: start empty
      return
    }

    if (!Array.isArray(list)) {
      return
    }

    let now = Date.now()

    for (let item of list) {
      if (!item || (typeof item.sid !== `string`) || !(item.expires > now)) {
        continue
      }

      try {
        let session = this.strip_session(item.data)

        // Only players who joined are saved, files written before
        // ak_joined existed hold them without the mark
        session.ak_joined = true

        let data = JSON.stringify(session)
        this.sessions.set(item.sid, {data, expires: item.expires})
      }
      catch {
        // Skip a corrupted entry
      }
    }
  }

  // Only sessions of players who joined are worth keeping, the rest are anonymous visits.
  // Every connection gets ak_first_seen (spectators too), so it can't be what decides it:
  // a script opening sockets without a cookie filled the file with one session each
  save() {
    let list = []
    let now = Date.now()

    for (let [sid, item] of this.sessions) {
      if ((item.expires <= now) || !item.data.includes(`"ak_joined"`)) {
        continue
      }

      try {
        let data = JSON.stringify(this.strip_session(item.data))
        list.push({sid, data, expires: item.expires})
      }
      catch {
        // Skip a corrupted entry
      }
    }

    try {
      // Written to a temp file first, a crash mid-write would otherwise lose every session
      let temp = `${this.file}.tmp`
      fs.writeFileSync(temp, JSON.stringify(list), {mode: 0o600})
      fs.renameSync(temp, this.file)
      this.dirty = false
    }
    catch (error) {
      console.error(`Failed to save sessions:`, error.message)
    }
  }

  // Sessions are saved uninitialized (the socket handshake needs the cookie before the
  // player joins), so every cookieless request (bots, scanners) stores one. Only sessions
  // of players who joined (ak_joined) get the full TTL, otherwise junk traffic kept
  // growing memory for a whole day. Any ak_ field used to count, but spectators get
  // ak_first_seen as soon as their socket connects, which gave every connection a full day
  get_ttl(session) {
    return session.ak_joined ? this.ttl : this.empty_ttl
  }

  get(sid, callback) {
    let session = this.sessions.get(sid)

    if (!session) {
      return callback()
    }

    // Check if session has expired
    if (Date.now() > session.expires) {
      this.sessions.delete(sid)
      return callback()
    }

    let data

    // Only the parsing is guarded. With the callback inside the try, an error thrown by
    // whatever ran after the session loaded (a join, an upload) called it a second time
    try {
      data = JSON.parse(session.data)
    }
    catch (error) {
      return callback(error)
    }

    callback(null, data)
  }

  set(sid, session, callback) {
    try {
      const expires = Date.now() + (this.get_ttl(session) * 1000)

      // Serialize like express-session's MemoryStore does. Storing the Session
      // object itself keeps a reference to its (non-enumerable) req, leaking every
      // request/socket for the whole TTL, and shares mutable state across requests.
      this.sessions.set(sid, {
        data: JSON.stringify(session),
        expires,
      })

      this.dirty = true
      callback && callback()
    }
    catch (error) {
      callback && callback(error)
    }
  }

  destroy(sid, callback) {
    try {
      this.sessions.delete(sid)
      this.dirty = true
      callback && callback()
    }
    catch (error) {
      callback && callback(error)
    }
  }

  clear(callback) {
    try {
      this.sessions.clear()
      this.dirty = true
      callback && callback()
    }
    catch (error) {
      callback && callback(error)
    }
  }

  length(callback) {
    try {
      callback(null, this.sessions.size)
    }
    catch (error) {
      callback(error)
    }
  }

  all(callback) {
    try {
      const sessions = {}

      for (const [sid, session] of this.sessions) {
        if (Date.now() <= session.expires) {
          sessions[sid] = JSON.parse(session.data)
        }
      }

      callback(null, sessions)
    }
    catch (error) {
      callback(error)
    }
  }

  cleanup() {
    const now = Date.now()

    for (const [sid, session] of this.sessions) {
      if (now > session.expires) {
        this.sessions.delete(sid)
        this.dirty = true
      }
    }
  }
}

module.exports = (App) => {
  require(`./routes/index`)(routes, App)
  let app = express()

  // Trust proxy for reverse proxy setups
  app.set(`trust proxy`, 1)

  const MAX_IMAGE_BYTES = App.vars.max_image_size * 1024 * 1024

  // Session secret: SESSION_SECRET env var, else data/session_secret.txt.
  // When neither exists a random one is generated and saved there, so
  // the secret never lives in the repo and survives restarts
  function get_session_secret() {
    if (process.env.SESSION_SECRET) {
      return process.env.SESSION_SECRET
    }

    let secret_path = path.join(__dirname, `data`, `session_secret.txt`)

    try {
      let secret = fs.readFileSync(secret_path, `utf8`).trim()

      if (secret) {
        return secret
      }
    }
    catch {
      // Missing file, generate one below
    }

    let secret = crypto.randomBytes(32).toString(`hex`)
    fs.writeFileSync(secret_path, secret, {mode: 0o600})
    return secret
  }

  const upload = multer({
    limits: {
      fileSize: MAX_IMAGE_BYTES,
    },
  })

  App.session_mw = session({
    name: `armtrak.sid`, // Explicit session name for reverse proxy
    store: new MapStore({
      ttl: 86400, // 24 hours in seconds
      empty_ttl: 3600, // 1 hour for sessions that never joined
      file: path.join(__dirname, `data`, `sessions.json`),
    }),
    secret: get_session_secret(),
    resave: false,
    saveUninitialized: true,
    cookie: {
      secure: false, // Keep false unless Apache is forwarding HTTPS properly
      sameSite: `lax`,
      httpOnly: true,
      maxAge: 86400000, // 24 hours in milliseconds
    },
  })

  // Serve static files before the session middleware so asset requests
  // don't each create (and store) a new session
  app.use(express.static(path.join(__dirname, `public`)))
  app.use(App.session_mw)
  App.session = session

  // view engine setup
  app.set(`views`, path.join(__dirname, `views`))
  app.set(`view engine`, `ejs`)

  app.use(express.json())
  app.use(express.urlencoded({extended: false}))
  app.use(`/`, routes.router)

  // Endpoint to handle image blob upload
  app.post(`/upload`, (req, res, next) => {
    // The uploading tab names its ship (in the query, multer hasn't parsed the body yet).
    // It only counts if this browser session joined with it, so it can't be used to
    // upload as someone else, and tabs sharing the session each upload as their own ship
    let ship_id = Number(req.query.ship_id)
    let owned = App.session_ship_ids(req.session).includes(ship_id)
    let ship = owned ? App.ships.find(s => s.id === ship_id) : null
    let socket = ship ? ship.get_socket() : null

    if (!socket || (socket.ak_ship !== ship)) {
      return res.status(401).json({error: `Not connected`})
    }

    if (App.is_ip_banned(req.ip)) {
      return res.status(403).json({error: `Banned`})
    }

    if (!App.check_media_grace(socket)) {
      return res.status(403).json({error: `Too new to share media`})
    }

    if (!App.rate_limit(socket, `image_place`)) {
      return res.status(429).json({error: `Too many image requests, wait a bit`})
    }

    let reserve = App.try_reserve_image(socket)

    if (!reserve.ok) {
      return res.status(429).json({error: reserve.message})
    }

    req.ak_ship = socket.ak_ship
    req.ak_socket = socket
    req.ak_image_reserve = reserve
    next()
  }, (req, res, next) => {
    upload.single(`image`)(req, res, (err) => {
      if (err) {
        App.refund_image_slot(req.ak_image_reserve.owner, {
          spent: req.ak_image_reserve.spent,
          global_spent: req.ak_image_reserve.global_spent,
          socket: req.ak_socket,
        })

        if (err instanceof multer.MulterError) {
          return res.status(400).json({error: `File size exceeds limit`})
        }

        return res.status(400).json({error: `Invalid upload`})
      }

      next()
    })
  }, async (req, res) => {
    let refund = () => {
      App.refund_image_slot(req.ak_image_reserve.owner, {
        spent: req.ak_image_reserve.spent,
        global_spent: req.ak_image_reserve.global_spent,
        socket: req.ak_socket,
      })
    }

    try {
      if (!req.file) {
        refund()
        return res.status(400).json({error: `No file uploaded`})
      }

      if (req.file.size > MAX_IMAGE_BYTES) {
        refund()
        return res.status(400).json({error: `File size exceeds limit`})
      }

      let temp_path = get_temp_path(req.file.originalname)
      let temp_name = path.basename(temp_path)
      await fsp.writeFile(temp_path, req.file.buffer) // Asynchronous write
      res.status(200).send({message: `Image saved successfully.`})
      let fname = path.basename(req.file.originalname, path.extname(req.file.originalname))
      fname = fname.substring(0, 20).trim().replace(/[-_]+$/, ``)
      let title = fname || `Uploaded`
      let x = Number.isFinite(Number(req.body.x)) ? Number(req.body.x) : req.ak_ship.x
      let y = Number.isFinite(Number(req.body.y)) ? Number(req.body.y) : req.ak_ship.y

      App.image_worker.postMessage({
        type: `process`,
        data: {
          name: temp_name,
          username: req.ak_ship.username,
          ship_id: req.ak_ship.id,
          owner: req.ak_image_reserve.owner,
          spent: req.ak_image_reserve.spent,
          global_spent: req.ak_image_reserve.global_spent,
          is_admin: req.ak_image_reserve.is_admin,
          x,
          y,
          title,
        },
      })
    }
    catch (error) {
      refund()
      console.error(`Error saving image:`, error)

      if (!res.headersSent) {
        res.status(500).json({error: `Failed to save image`})
      }
    }
  })

  // catch 404 and forward to error handler
  app.use(function(req, res, next) {
    let err = new Error(`Not Found`)
    err.status = 404
    next(err)
  })

  // error handlers

  // development error handler
  // will print stacktrace
  if (app.get(`env`) === `development`) {
    app.use(function(err, req, res, next) {
      res.status(err.status || 500)

      res.render(`error`, {
        message: err.message,
        error: err,
      })
    })
  }

  // production error handler
  // no stacktraces leaked to user
  app.use(function(err, req, res, next) {
    res.status(err.status || 500)

    res.render(`error`, {
      message: err.message,
      error: {},
    })
  })

  let contents = [
    `const App = {}`,
  ]

  function bundle_content(dir, priority_file = `base.js`) {
    let files = fs.readdirSync(dir).sort()

    // Move priority_file to the front of the array to ensure it's loaded first
    let index = files.indexOf(priority_file)

    if (index > -1) {
      files.splice(index, 1)
      files.unshift(priority_file)
    }

    for (let file of files) {
      if (file.endsWith(`.js`)) {
        let file_path = path.join(dir, file)
        let content = fs.readFileSync(file_path, `utf8`)
        contents.push(content)
      }
    }
  }

  function bundle_main() {
    let main_dir = path.join(__dirname, `public`, `js`, `main`)
    let shared_dir = path.join(__dirname, `public`, `js`, `shared`)
    bundle_content(main_dir)
    bundle_content(shared_dir, `thing.js`)
    let {allowed_domains, ...client_vars} = App.vars
    contents.push(`App.vars = ${JSON.stringify(client_vars, null, 2)}`)
    let bundle = contents.join(`\n\n`)
    let bundle_path = path.join(__dirname, `public`, `js`, `bundle.main.js`)
    fs.writeFileSync(bundle_path, bundle)
  }

  bundle_main()
  App.app = app
}

module.exports.MapStore = MapStore