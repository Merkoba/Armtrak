const fs = require(`fs`)
const path = require(`path`)

const LETTERS = `0123456789ABCDEF`

module.exports = (io, App) => {
  App.def_args = (def, args) => {
    for (let key in def) {
      if ((args[key] === undefined) && (def[key] !== undefined)) {
        args[key] = def[key]
      }
    }
  }

  App.create_file = (file_path) => {
    fs.writeFileSync(file_path, ``, `utf8`)
  }

  App.read_file = (what, mode = `normal`, def_value = ``) => {
    try {
      let file_path = path.join(__dirname, `../data/${what}.txt`)

      if (!fs.existsSync(file_path)) {
        App.create_file(file_path)
      }

      let s = fs.readFileSync(file_path, `utf8`).trim()

      if (mode === `json`) {
        if (s) {
          App[what] = JSON.parse(s)
        }
        else {
          App[what] = def_value
        }
      }
      else {
        App[what] = s
      }
    }
    catch (error) {
      console.error(`Failed to load ${what}:`, error.message)
    }
  }

  App.write_file = (what, value, set = true) => {
    value = value.trim()
    let file_path = path.join(__dirname, `../data/${what}.txt`)

    if (!fs.existsSync(file_path)) {
      App.create_file(file_path)
    }

    if ([`image_instance`].includes(what)) {
      value = App.add_https(value)
    }

    try {
      fs.writeFileSync(file_path, value)

      if (set) {
        App[what] = value
      }
    }
    catch {
      console.error(`Failed to update ${what}.txt:`)
    }
  }

  App.add_https = (url) => {
    if (!url.startsWith(`https://`)) {
      return `https://${url}`
    }

    return url
  }

  App.clean_string = (s) => {
    return s.replace(/</g, ``).trim().replace(/\s+/g, ` `)
  }

  App.clean_username = (s) => {
    s = s.replace(/[^a-zA-Z0-9 ]/g, ``).trim()
    return s.replace(/\s+/g, ` `)
  }

  App.random_int = (min, max) => {
    return App.random_number({min, max})
  }

  App.random_number = (args = {}) => {
    let def_args = {
      exclude: [],
    }

    App.def_args(def_args, args)

    if (args.exclude.length > 0) {
      let available = []

      for (let i = args.min; i <= args.max; i++) {
        if (!args.exclude.includes(i)) {
          available.push(i)
        }
      }

      if (available.length === 0) {
        return
      }

      let random_index

      if (args.rand) {
        random_index = Math.floor(args.rand() * available.length)
      }
      else {
        random_index = Math.floor(Math.random() * available.length)
      }

      return available[random_index]
    }

    if (args.rand) {
      return Math.floor(args.rand() * (args.max - args.min + 1) + args.min)
    }

    return Math.floor(Math.random() * (args.max - args.min + 1) + args.min)
  }

  App.to_radians = (degrees) => {
    return degrees * (Math.PI / 180)
  }

  App.get_socket_by_username = (username) => {
    for (let [id, socket] of io.sockets.sockets) {
      if (socket.ak_username === username) {
        return socket
      }
    }

    return null
  }

  App.get_random_color = () => {
    let color = `#`

    for (let i = 0; i < 6; i++) {
      color += LETTERS[Math.floor(Math.random() * 16)]
    }

    return color
  }
}