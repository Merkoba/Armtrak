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

  return s.replace(/</g, `&lt;`).trim().replace(/\s+/g, ` `)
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

App.colorize = (thing, rgb_color) => {
  let sprite = thing.image || thing

  // Simple check to avoid re-rendering if the exact same color object is passed
  if (sprite._rgb_color === rgb_color) {
    return
  }

  // Check if we've already set up the filter on this sprite
  if (!sprite._colorize_filter) {
    let color_matrix = new createjs.ColorMatrix()

    // Store properties with a more accurate name
    sprite._colorize_matrix = color_matrix
    sprite._colorize_filter = new createjs.ColorMatrixFilter(color_matrix)
    sprite.filters = [sprite._colorize_filter]

    let frame_bounds = sprite.spriteSheet.getFrameBounds(sprite.currentFrame)

    if (frame_bounds) {
      sprite.cache(frame_bounds.x, frame_bounds.y, frame_bounds.width, frame_bounds.height)
    }
  }

  sprite._rgb_color = rgb_color

  // Destructure the RGB values directly from the input array
  let [r, g, b] = rgb_color

  let lum_r = 0.299
  let lum_g = 0.587
  let lum_b = 0.114

  let colorize_matrix = [
    r * lum_r, r * lum_g, r * lum_b, 0, 0,
    g * lum_r, g * lum_g, g * lum_b, 0, 0,
    b * lum_r, b * lum_g, b * lum_b, 0, 0,
    0, 0, 0, 1, 0,
  ]

  sprite._colorize_matrix.reset()
  sprite._colorize_matrix.concat(colorize_matrix)

  sprite.updateCache()
}

App.uncolorize = (thing) => {
  let sprite = thing.image || thing

  if (!sprite._colorize_filter) {
    return
  }

  sprite._rgb_color = null

  if (sprite._colorize_matrix) {
    sprite._colorize_matrix.reset()
  }

  if (Array.isArray(sprite.filters)) {
    sprite.filters = sprite.filters.filter(filter => filter !== sprite._colorize_filter)

    if (sprite.filters.length === 0) {
      sprite.filters = null
    }
  }
  else {
    sprite.filters = null
  }

  if (sprite.filters) {
    sprite.updateCache()
  }
  else if (sprite.uncache) {
    sprite.uncache()
  }

  delete sprite._colorize_filter
  delete sprite._colorize_matrix
}

App.get_time = () => {
  let now = new Date()
  let hours = App.padnum(now.getHours(), 2)
  let minutes = App.padnum(now.getMinutes(), 2)
  let seconds = App.padnum(now.getSeconds(), 2)
  return `${hours}:${minutes}:${seconds}`
}

App.toggle_blur = (thing, enable, blur_x = 2, blur_y = 2, quality = 2) => {
  let sprite = thing.image

  if (!enable) {
    sprite.filters = null
    sprite.uncache()
  }
  else {
    let blur_filter = new createjs.BlurFilter(blur_x, blur_y, quality)
    sprite.filters = [blur_filter]

    let bounds = sprite.getBounds()

    // Add a check to ensure the bounds are valid and have dimensions
    if (bounds && (bounds.width > 0) && (bounds.height > 0)) {
      sprite.cache(bounds.x, bounds.y, bounds.width, bounds.height)
    }
  }
}

App.setup_context = () => {
  NeedContext.init()
}

App.show_context = (args) => {
  NeedContext.show(args)
}