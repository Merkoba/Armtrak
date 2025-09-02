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

App.space_word = (word) => {
  if (!word) {
    return ``
  }

  return Array.from(word).join(` `)
}

App.clean_username = (s) => {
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