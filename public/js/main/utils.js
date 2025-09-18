App.def_args = (def, args) => {
  for (let key in def) {
    if ((args[key] === undefined) && (def[key] !== undefined)) {
      args[key] = def[key]
    }
  }
}

App.get_direction = (container) => {
  let direction = ((container.children[0].rotation / 360) % 1) * 360

  if (direction < 0) {
    direction = 360 - Math.abs(direction)
  }

  if (direction >= 360) {
    direction = 0
  }

  return direction
}

App.to_radians = (degrees) => {
  return degrees * (Math.PI / 180)
}

App.get_vector_velocities = (container, speed) => {
  let direction = App.get_direction(container)
  let angle
  let x, y

  if (direction === 0) {
    x = 0
    y = -speed
    return [x, y]
  }

  if (direction === 90) {
    x = speed
    y = 0
    return [x, y]
  }

  if (direction === 180) {
    x = 0
    y = speed
    return [x, y]
  }

  if (direction === 270) {
    x = -speed
    y = 0
    return [x, y]
  }

  if ((direction > 0) && (direction < 90)) {
    angle = App.to_radians(90 - direction)
    x = Math.cos(angle) * speed
    y = - Math.sin(angle) * speed
    return [x, y]
  }

  if ((direction > 90) && (direction < 180)) {
    angle = App.to_radians(direction - 90)
    x = Math.cos(angle) * speed
    y = Math.sin(angle) * speed
    return [x, y]
  }

  if ((direction >= 181) && (direction <= 269)) {
    angle = App.to_radians(270 - direction)
    x = - Math.cos(angle) * speed
    y = Math.sin(angle) * speed
    return [x, y]
  }

  if ((direction > 270) && (direction < 360)) {
    angle = App.to_radians(direction - 270)
    x = - Math.cos(angle) * speed
    y = - Math.sin(angle) * speed
    return [x, y]
  }
}

App.random_int = (min, max) => {
  return App.random_number({min, max})
}

App.random_number = (args = {}) => {
  let def_args = {
    exclude: [],
  }

  App.def_args(def_args, args)

  let rand_fn = args.rand || App.rand || Math.random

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

    let random_index = Math.floor(rand_fn() * available.length)

    return available[random_index]
  }

  return Math.floor(rand_fn() * (args.max - args.min + 1) + args.min)
}

App.hash_seed = (seed) => {
  if ((seed === undefined) || (seed === null)) {
    App.error(`Invalid seed`)
    return
  }

  let s = 2166136261
  let str = String(seed)

  for (let i = 0; i < str.length; i++) {
    s ^= str.charCodeAt(i)
    s = Math.imul(s, 16777619)
  }

  return s >>> 0
}

App.create_rng = (seed) => {
  let state = App.hash_seed(seed) || 0

  return () => {
    state = (state + 0x6D2B79F5) >>> 0

    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= Math.imul(t ^ (t >>> 7), t | 61)
    t ^= (t >>> 14)

    return (t >>> 0) / 4294967296
  }
}

App.seed_rng = (seed) => {
  App.rand = App.create_rng(seed)
}

App.clear_rng = () => {
  App.rand = undefined
}

App.randnum = () => {
  let rand_fn = App.rand || Math.random
  return rand_fn()
}

App.space_word = (word) => {
  if (!word) {
    return ``
  }

  return Array.from(word).join(` `)
}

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

App.create_debouncer = (func, delay) => {
  if (typeof func !== `function`) {
    App.error(`Invalid debouncer function`)
    return
  }

  if ((typeof delay !== `number`) || (delay < 1)) {
    App.error(`Invalid debouncer delay`)
    return
  }

  let timer
  let obj = {}

  function clear() {
    clearTimeout(timer)
    timer = undefined
  }

  function run(...args) {
    func(...args)
  }

  obj.call = (...args) => {
    clear()

    timer = setTimeout(() => {
      run(...args)
    }, delay)
  }

  obj.call_2 = (...args) => {
    if (timer) {
      return
    }

    obj.call(args)
  }

  obj.now = (...args) => {
    clear()
    run(...args)
  }

  obj.cancel = () => {
    clear()
  }

  return obj
}

App.shuffle_array = (array) => {
  let copy = array.slice()

  for (let i = copy.length - 1; i > 0; i--) {
    let j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]]
  }

  return copy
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
    // If it's not blurred, create a new filter
    let blur_filter = new createjs.BlurFilter(blur_x, blur_y, quality)
    sprite.filters = [blur_filter]

    // Cache the sprite to make the filter visible
    // It's important to get the bounds to define the cache area
    let bounds = sprite.getBounds()

    if (bounds) {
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