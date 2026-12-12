App.clean_username = (s) => {
  if (!s) {
    return ``
  }

  s = s.replace(/[^a-zA-Z0-9 ]/g, ``).trim()
  return s.replace(/\s+/g, ` `)
}

App.clean_string = (s) => {
  if (!s) {
    return ``
  }

  return String(s).trim().replace(/\s+/g, ` `)
}

App.padnum = (num, amount = 3) => {
  return String(num).padStart(amount, `0`)
}

App.copy_obj = (from, to, exclude = []) => {
  let changed = []

  Object.keys(from).forEach(key => {
    if (exclude.includes(key)) {
      return
    }

    if (to[key] !== from[key]) {
      to[key] = from[key]
      changed.push(key)
    }
  })

  return changed
}

App.reload = () => {
  location.reload()
}

App.any_modal_open = () => {
  return App.msg_image_viewer.any_open()
}

App.colors = {
  red: [1, 0.3, 0.3],
  orange: [1, 0.7, 0.3],
  yellow: [1, 1, 0.4],
  lime: [0.7, 1, 0.3],
  green: [0.3, 1, 0.3],
  cyan: [0.3, 1, 1],
  blue: [0.4, 0.4, 1],
  purple: [0.7, 0.3, 1],
  magenta: [1, 0.3, 1],
  pink: [1, 0.8, 0.85],
  white: [1, 1, 1],
  brown: [0.6, 0.4, 0.2],
  gray: [0.6, 0.6, 0.6],
  black: [0.2, 0.2, 0.2],
  light_blue: [0.5, 0.7, 1],
}

// Bright per-player tints that stay readable on the dark UI (map labels stay white)
App.player_colors = [
  `#5ee1f5`,
  `#a68bfa`,
  `#86efac`,
  `#fcd34d`,
  `#f7869d`,
  `#fdba74`,
  `#93c5fd`,
  `#f0abfc`,
  `#5eead4`,
  `#bef264`,
  `#fca5a5`,
  `#d8b4fe`,
]

// Pick a stable tint from the username so every client agrees without syncing it
App.get_player_color = (username) => {
  let hash = 0

  // Guard against a missing name, the old string messages just printed "undefined"
  for (let char of String(username ?? ``)) {
    hash = ((hash * 31) + char.codePointAt(0)) | 0
  }

  return App.player_colors[Math.abs(hash) % App.player_colors.length]
}

// Show a sprite in a color, using a cached tinted copy of its frame
App.colorize = (thing, rgb_color) => {
  let sprite = thing.image || thing

  if (sprite.rgb_color === rgb_color) {
    return
  }

  sprite.rgb_color = rgb_color
  App.apply_sprite_texture(sprite)
}

App.uncolorize = (thing) => {
  let sprite = thing.image || thing

  if (!sprite.rgb_color) {
    return
  }

  sprite.rgb_color = null
  App.apply_sprite_texture(sprite)
}

App.get_time = () => {
  let now = new Date()
  let hours = App.padnum(now.getHours(), 2)
  let minutes = App.padnum(now.getMinutes(), 2)
  let seconds = App.padnum(now.getSeconds(), 2)
  return `${hours}:${minutes}:${seconds}`
}

App.setup_context = () => {
  NeedContext.init()
}

App.show_context = (args) => {
  NeedContext.show(args)
}