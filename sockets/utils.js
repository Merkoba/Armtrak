const fs = require(`fs`)
const path = require(`path`)
const LETTERS = `0123456789ABCDEF`

module.exports = (io, App) => {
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
      if (typeof str !== `string`) {
        return null
      }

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

        if (!parts || (parts.length < 3)) {
          return null
        }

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

  App.get_socket_ip = (socket) => {
    let remote = (socket.request && socket.request.socket && socket.request.socket.remoteAddress) ||
      (socket.handshake && socket.handshake.address) || ``

    let is_local_proxy = (remote === `127.0.0.1`) || (remote === `::1`) || (remote === `::ffff:127.0.0.1`)
    let forwarded = socket.handshake && socket.handshake.headers && socket.handshake.headers[`x-forwarded-for`]

    if (is_local_proxy && (typeof forwarded === `string`) && forwarded.trim()) {
      // With 1 reverse proxy hop (trust proxy = 1), the last entry is the proxy-observed client IP.
      let parts = forwarded.split(`,`).map(s => s.trim()).filter(Boolean)

      if (parts.length > 0) {
        return parts[parts.length - 1]
      }
    }

    return remote
  }

  // Bans are cached in memory, they were previously re-read from disk
  // (synchronously) on every connection and upload
  App.load_bans = () => {
    App.read_file(`bans`, `json`, [])

    if (!Array.isArray(App.bans)) {
      App.bans = []
    }
  }

  App.ban_ip = (ip, out = console.info) => {
    if (!ip) {
      return
    }

    if (!App.bans.includes(ip)) {
      App.bans.push(ip)
      App.write_file(`bans`, JSON.stringify(App.bans), false)
      out(`Banned IP: ${ip}`)
    }
  }

  App.unban_ip = (ip, out = console.info) => {
    if (!ip) {
      out(`No IP provided`)
      return
    }

    let index = App.bans.indexOf(ip)

    if (index !== -1) {
      App.bans.splice(index, 1)
      App.write_file(`bans`, JSON.stringify(App.bans), false)
      out(`Unbanned IP: ${ip}`)
    }
    else {
      out(`IP not found in ban list: ${ip}`)
    }
  }

  App.list_banned_ips = (out = console.info) => {
    // Reload from disk so manual edits to bans.txt are picked up
    App.load_bans()

    if (App.bans.length === 0) {
      out(`No banned IPs`)
    }
    else {
      out(`Banned IPs (${App.bans.length}):`)

      for (let ip of App.bans) {
        out(`  ${ip}`)
      }
    }
  }

  // Behind the reverse proxy a loopback address means the real client IP wasn't forwarded,
  // every player would share it, so banning it would ban everyone
  App.is_loopback_ip = (ip) => {
    if (typeof ip !== `string`) {
      return false
    }

    return (ip === `::1`) || ip.startsWith(`127.`) || ip.startsWith(`::ffff:127.`)
  }

  App.is_ip_banned = (ip) => {
    if (!ip) {
      return false
    }

    return App.bans.includes(ip)
  }
}