const fs = require(`fs`)
const path = require(`path`)
const express = require(`express`)
const session = require(`express-session`)
const FileStore = require(`session-file-store`)(session)
const bodyParser = require(`body-parser`)
const multer = require(`multer`)
const upload = multer()
const {get_temp_path} = require(`./workers/images`)
const routes = {}

module.exports = (App) => {
  require(`./routes/index`)(routes, App)

  let app = express()

  // Trust proxy for reverse proxy setups
  app.set('trust proxy', 1)

  const MAX_IMAGE_BYTES = App.vars.max_image_size * 1024 * 1024

  App.session_mw = session({
    name: 'armtrak.sid', // Explicit session name for reverse proxy
    store: new FileStore({
      path: path.join(__dirname, `sessions`),
      ttl: 86400, // 24 hours in seconds
      retries: 3,
      logFn() {}, // Disable logging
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

  // Debug middleware for production reverse proxy issues
  if (process.env.NODE_ENV === 'production') {
    app.use((req, res, next) => {
      console.log(`[PROXY DEBUG] URL: ${req.url}`)
      console.log(`[PROXY DEBUG] X-Forwarded-For: ${req.headers['x-forwarded-for']}`)
      console.log(`[PROXY DEBUG] X-Real-IP: ${req.headers['x-real-ip']}`)
      console.log(`[PROXY DEBUG] Cookie: ${req.headers.cookie}`)
      console.log(`[PROXY DEBUG] Session ID: ${req.sessionID}`)
      console.log(`[PROXY DEBUG] Session exists: ${!!req.session}`)
      if (req.session) {
        console.log(`[PROXY DEBUG] Session ak_username: ${req.session.ak_username}`)
      }
      next()
    })
  }

  // view engine setup
  app.set(`views`, path.join(__dirname, `views`))
  app.set(`view engine`, `ejs`)

  app.use(bodyParser.json())
  app.use(bodyParser.urlencoded({extended: false}))
  app.use(express.static(path.join(__dirname, `public`)))
  app.use(`/`, routes.router)

  // Endpoint to handle image blob upload
  app.post(`/upload`, (req, res, next) => {
    if (App.media_level >= App.max_media_level) {
      return res.status(429).json({error: `Media limit reached`})
    }

    next()
  }, upload.single(`image`), (req, res) => {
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
      fs.writeFileSync(temp_path, req.file.buffer)
      res.status(200).send({message: `Image saved successfully.`, temp_path})

      console.log(`[UPLOAD] Session ID:`, req.sessionID)
      console.log(`[UPLOAD] Session data:`, req.session)
      console.log(`[UPLOAD] Username from session:`, req.session.ak_username)
      console.log(`[UPLOAD] Body data:`, req.body)
      console.log(`[UPLOAD] Environment:`, process.env.NODE_ENV)

      App.image_worker.postMessage({
        type: `process`,
        data: {
          name: temp_name,
          username: req.session.ak_username,
          x: req.body.x,
          y: req.body.y,
          title: `Uploaded`,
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

  function bundle_main() {
    let main_dir = path.join(__dirname, `public`, `js`, `main`)
    let files = fs.readdirSync(main_dir)

    let contents = [
      `const App = {}`,
    ]

    for (let file of files) {
      if (file.endsWith(`.js`)) {
        let file_path = path.join(main_dir, file)
        let content = fs.readFileSync(file_path, `utf8`)
        contents.push(content)
      }
    }

    contents.push(`App.vars = ${JSON.stringify(App.vars, null, 2)}`)
    let bundle = contents.join(`\n\n`)
    let bundle_path = path.join(__dirname, `public`, `js`, `bundle.main.js`)
    fs.writeFileSync(bundle_path, bundle)
  }

  bundle_main()
  App.app = app
}