const fs = require(`fs`)
const fsp = require(`fs`).promises
const path = require(`path`)
const express = require(`express`)
const session = require(`express-session`)
const bodyParser = require(`body-parser`)
const multer = require(`multer`)
const upload = multer()
const {get_temp_path} = require(`./workers/images`)
const routes = {}

// Custom Map-based session store
class MapStore extends session.Store {
  constructor(options = {}) {
    super(options)
    this.sessions = new Map()
    this.ttl = options.ttl || 86400 // 24 hours in seconds

    // Clean up expired sessions every hour
    setInterval(() => {
      this.cleanup()
    }, 3600000)
  }

  get(sid, callback) {
    try {
      let session = this.sessions.get(sid)

      if (!session) {
        return callback()
      }

      // Check if session has expired
      if (Date.now() > session.expires) {
        this.sessions.delete(sid)
        return callback()
      }

      callback(null, session.data)
    }
    catch (error) {
      callback(error)
    }
  }

  set(sid, session, callback) {
    try {
      const expires = Date.now() + (this.ttl * 1000)

      this.sessions.set(sid, {
        data: session,
        expires,
      })
      callback && callback()
    }
    catch (error) {
      callback && callback(error)
    }
  }

  destroy(sid, callback) {
    try {
      this.sessions.delete(sid)
      callback && callback()
    }
    catch (error) {
      callback && callback(error)
    }
  }

  clear(callback) {
    try {
      this.sessions.clear()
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
          sessions[sid] = session.data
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

  App.session_mw = session({
    name: `armtrak.sid`, // Explicit session name for reverse proxy
    store: new MapStore({
      ttl: 86400, // 24 hours in seconds
    }),
    secret: App.vars.session_secret,
    resave: false,
    saveUninitialized: true,
    cookie: {
      secure: false, // Keep false unless Apache is forwarding HTTPS properly
      sameSite: `lax`,
      httpOnly: false,
      maxAge: 86400000, // 24 hours in milliseconds
    },
  })

  app.use(App.session_mw)
  App.session = session

  // view engine setup
  app.set(`views`, path.join(__dirname, `views`))
  app.set(`view engine`, `ejs`)

  app.use(bodyParser.json())
  app.use(bodyParser.urlencoded({extended: false}))
  app.use(express.static(path.join(__dirname, `public`)))
  app.use(`/`, routes.router)

  // Endpoint to handle image blob upload
  app.post(`/upload`, async (req, res, next) => {
    if (App.media_level >= App.max_media_level) {
      return res.status(429).json({error: `Media limit reached`})
    }

    next()
  }, upload.single(`image`), async (req, res) => {
    App.media_level += 1

    try {
      if (!req.file) {
        return res.status(400).send(`No file uploaded.`)
      }

      if (req.file.size > MAX_IMAGE_BYTES) {
        return res.status(400).send(`File size exceeds limit.`)
      }

      let temp_path = get_temp_path(req.file.originalname)
      let temp_name = path.basename(temp_path)
      await fsp.writeFile(temp_path, req.file.buffer) // Asynchronous write
      res.status(200).send({message: `Image saved successfully.`, temp_path})
      let fname = path.basename(req.file.originalname, path.extname(req.file.originalname))
      fname = fname.substring(0, 20). trim().replace(/[-_]+$/, ``)
      let title = fname || `Uploaded`

      App.image_worker.postMessage({
        type: `process`,
        data: {
          name: temp_name,
          username: req.session.ak_username,
          x: req.body.x,
          y: req.body.y,
          title,
        },
      })
    }
    catch (error) {
      console.error(`Error saving image:`, error)
      res.status(500).send(`Failed to save image.`)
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
    let files = fs.readdirSync(dir)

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

    contents.push(`App.vars = ${JSON.stringify(App.vars, null, 2)}`)

    let bundle = contents.join(`\n\n`)
    let bundle_path = path.join(__dirname, `public`, `js`, `bundle.main.js`)

    fs.writeFileSync(bundle_path, bundle)
  }

  bundle_main()
  App.app = app
}