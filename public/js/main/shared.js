const SPEED_STEP = 0.05
const SPEED_STEP_REDUCE = 0.038

if ((typeof module !== `undefined`) && module.exports) {
  module.exports = (io, App) => {
    init_app_functions(App)
  }
}
else {
  init_app_functions(App)
}

function init_app_functions(App) {
  App.on_left_arrow = (ship) => {
    if (App.blading(ship)) {
      return
    }

    if (ship.confused) {
      App.turn_right(ship)
    }
    else {
      App.turn_left(ship)
    }
  }

  App.on_right_arrow = (ship) => {
    if (App.blading(ship)) {
      return
    }

    if (ship.confused) {
      App.turn_left(ship)
    }
    else {
      App.turn_right(ship)
    }
  }

  App.turn_left = (ship) => {
    if (ship.speed) {
      ship.rotation -= App.vars.rotation_step_moving
    }
    else {
      ship.rotation -= App.vars.rotation_step
    }

    App.calc_velocities(ship)
  }

  App.turn_right = (ship) => {
    if (ship.speed) {
      ship.rotation += App.vars.rotation_step_moving
    }
    else {
      ship.rotation += App.vars.rotation_step
    }

    App.calc_velocities(ship)
  }

  App.blading = (ship) => {
    return ship.blade_controls_locked
  }

  App.get_direction = (thing) => {
    let direction = ((thing.rotation / 360) % 1) * 360

    if (direction < 0) {
      direction = 360 - Math.abs(direction)
    }

    if (direction >= 360) {
      direction = 0
    }

    return direction
  }

  App.get_vector_velocities = (thing) => {
    let speed = App.full_speed(thing)
    let direction = App.get_direction(thing)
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

    if ((direction > 180) && (direction < 270)) {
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

  App.to_radians = (degrees) => {
    return degrees * (Math.PI / 180)
  }

  App.full_speed = (thing) => {
    if (!thing.speed) {
      return 0
    }

    if (thing.slowdown) {
      return (thing.speed * thing.slowdown) + thing.boost
    }

    return thing.speed + thing.boost
  }

  App.calc_velocities = (thing) => {
    let velocities = App.get_vector_velocities(thing)
    thing.vx = velocities[0]
    thing.vy = velocities[1]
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

  App.chance = (percentage) => {
    return App.random_int(1, 100) <= percentage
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

  App.shuffle_array = (array) => {
    let copy = array.slice()

    for (let i = copy.length - 1; i > 0; i--) {
      let j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]]
    }

    return copy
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

  App.def_args = (def, args) => {
    for (let key in def) {
      if ((args[key] === undefined) && (def[key] !== undefined)) {
        args[key] = def[key]
      }
    }
  }

  App.increase_speed = (ship) => {
    if (ship.speed < ship.max_speed) {
      ship.speed += ship.max_speed * SPEED_STEP
      App.calc_velocities(ship)
    }
  }

  App.decrease_speed = (ship) => {
    let reverse = ship.down_arrow
    let og_speed = ship.speed
    let speed = og_speed

    if (reverse) {
      speed -= ship.max_speed * SPEED_STEP_REDUCE

      if (speed < -ship.max_speed) {
        speed = -ship.max_speed
      }
    }
    else if (speed < 0) {
      speed += SPEED_STEP_REDUCE

      if (speed > 0) {
        speed = 0
      }
    }
    else {
      speed -= SPEED_STEP_REDUCE

      if (speed < 0) {
        speed = 0
      }
    }

    if (speed !== og_speed) {
      ship.speed = speed
      App.calc_velocities(ship)
    }
  }

  App.ship_accel = (ship) => {
    if (ship.up_arrow) {
      if (App.blading(ship)) {
        return true
      }

      App.increase_speed(ship)
    }
    else {
      if (App.blading(ship)) {
        return true
      }

      App.decrease_speed(ship)
    }

    return false
  }
}