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
    let ship = socket.ak_ship

    if (!ship) {
      return
    }

    for (let [id, socket] of io.sockets.sockets) {
      if (!ship) {
        continue
      }

      if (ship.username === username) {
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

  App.is_red = (color) => {
    // --- Default options for what "reddish" means ---
    // You can easily override these when calling the function.
    let config = {
      // Defines the total width of the hue window around red (0/360 degrees).
      // Original was 40. A value of 90 accepts from deep orange to magenta.
      hue_range: 40,

      // Minimum saturation (0-1). Prevents grays.
      min_saturation: 0.4,

      // Minimum/maximum lightness (0-1). Prevents black and white.
      min_lightness: 0.1,
      max_lightness: 0.9,
    }

    // Parses a color string (HEX or RGB) into an {r, g, b} object.
    function parse_color(str) {
      if (typeof str !== `string`) {return null}

      if (str.startsWith(`#`)) {
        let long = str.length === 7
        let hex = str.substring(1)

        if (!long && (str.length === 4)) {
          // Expand shorthand form (e.g. "03F") to "0033FF"
          hex = hex.split(``).map(char => char + char).join(``)
        }
        else if (str.length !== 7) {
          return null
        }

        let r = parseInt(hex.substring(0, 2), 16)
        let g = parseInt(hex.substring(2, 4), 16)
        let b = parseInt(hex.substring(4, 6), 16)
        return {r, g, b}
      }

      if (str.startsWith(`rgb`)) {
        let parts = str.match(/\d+/g)
        if (!parts || (parts.length < 3)) {return null}

        let [r, g, b] = parts.map(Number)
        return {r, g, b}
      }

      return null // Return null for invalid formats
    }

    /**
     * Converts RGB color values to HSL.
     */
    function rgb_to_hsl(r, g, b) {
      r /= 255
      g /= 255
      b /= 255

      let max = Math.max(r, g, b)
      let min = Math.min(r, g, b)
      let h = 0, s = 0, l = (max + min) / 2

      if (max !== min) {
        let d = max - min
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min)

        switch (max) {
        case r: h = ((g - b) / d) + (g < b ? 6 : 0); break
        case g: h = ((b - r) / d) + 2; break
        case b: h = ((r - g) / d) + 4; break
        }

        h /= 6
      }

      return {h: h * 360, s, l}
    }

    // --- Main Logic ---
    let rgb = parse_color(color)

    if (!rgb) {
      return false
    }

    let {h, s, l} = rgb_to_hsl(rgb.r, rgb.g, rgb.b)

    // Calculate the hue boundaries
    let half_range = config.hue_range / 2
    let lower_bound = 360 - half_range
    let upper_bound = half_range

    // 1. Check if the hue is within the "red" window.
    let is_in_hue_range = (h >= lower_bound) || (h <= upper_bound)

    // 2. Check if the color is saturated enough (not gray).
    let is_saturated = s >= config.min_saturation

    // 3. Check if the color is not too dark or too light.
    let is_in_lightness_range = (l >= config.min_lightness) && (l < config.max_lightness)

    return is_in_hue_range && is_saturated && is_in_lightness_range
  }

  App.ban_ip = (ip) => {
    if (!ip) {
      return
    }

    App.read_file(`bans`, `json`, [])

    if (!App.bans.includes(ip)) {
      App.bans.push(ip)
      App.write_file(`bans`, JSON.stringify(App.bans))
      console.info(`Banned IP: ${ip}`)
    }
  }

  App.unban_ip = (ip) => {
    if (!ip) {
      console.info(`No IP provided`)
      return
    }

    App.read_file(`bans`, `json`, [])
    let index = App.bans.indexOf(ip)

    if (index !== -1) {
      App.bans.splice(index, 1)
      App.write_file(`bans`, JSON.stringify(App.bans))
      console.info(`Unbanned IP: ${ip}`)
    }
    else {
      console.info(`IP not found in ban list: ${ip}`)
    }
  }

  App.list_banned_ips = () => {
    App.read_file(`bans`, `json`, [])

    if (App.bans.length === 0) {
      console.info(`No banned IPs`)
    }
    else {
      console.info(`Banned IPs (${App.bans.length}):`)

      for (let ip of App.bans) {
        console.info(`  ${ip}`)
      }
    }
  }

  App.is_ip_banned = (ip) => {
    if (!ip) {
      return false
    }

    App.read_file(`bans`, `json`, [])
    return App.bans.includes(ip)
  }

  App.chance = (percentage) => {
    return App.random_int(1, 100) <= percentage
  }
}