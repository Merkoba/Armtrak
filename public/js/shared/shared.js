if ((typeof module !== `undefined`) && module.exports) {
  module.exports = (io, App) => {
    shared_funcs(App, io)
  }
}
else {
  shared_funcs(App)
}

function shared_funcs(App, io) {
  App.SeededRNG = class {
    constructor(seed) {
      if ((seed === undefined) || (seed === null)) {
        throw new Error(`A seed must be provided.`)
      }

      this.state = this.hash_seed(String(seed))
    }

    // Private method to hash the initial seed
    hash_seed(seed_str) {
      let s = 2166136261

      for (let i = 0; i < seed_str.length; i++) {
        s ^= seed_str.charCodeAt(i)
        s = Math.imul(s, 16777619)
      }

      return s >>> 0
    }

    // Returns the next random number in the sequence (a float between 0 and 1)
    random() {
      this.state = (this.state + 0x6D2B79F5) >>> 0
      let t = this.state
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= Math.imul(t ^ (t >>> 7), t | 61)
      t ^= t >>> 14
      return (t >>> 0) / 4294967296
    }
  }

  App.to_radians = (degrees) => {
    return degrees * (Math.PI / 180)
  }

  // Wrap any angle (including negative or multi-turn values) into [0, 360)
  App.normalize_angle = (degrees) => {
    return ((degrees % 360) + 360) % 360
  }

  // Signed shortest-arc difference from one angle to another, in [-180, 180)
  App.angle_diff = (from, to) => {
    return App.normalize_angle(to - from + 180) - 180
  }

  // Shortest signed distance along a wrapping axis of the given size
  App.wrap_delta = (delta, size) => {
    if (delta > (size / 2)) {
      return delta - size
    }

    if (delta < -(size / 2)) {
      return delta + size
    }

    return delta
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
      console.error(`Invalid debouncer function`)
      return
    }

    if ((typeof delay !== `number`) || (delay < 1)) {
      console.error(`Invalid debouncer delay`)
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

      obj.call(...args)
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

  App.calc_edge_distance = (obj1, obj2) => {
    let dx = Math.abs(obj1.x - obj2.x)
    let dy = Math.abs(obj1.y - obj2.y)
    let combined_half_sizes = (obj1.size / 2) + (obj2.size / 2)
    let gap_x = dx - combined_half_sizes
    let gap_y = dy - combined_half_sizes
    let distance_x = Math.max(0, gap_x)
    let distance_y = Math.max(0, gap_y)
    return Math.sqrt(distance_x * distance_x + distance_y * distance_y)
  }

  App.emit = (socket, what, obj) => {
    if (!socket) {
      return
    }

    socket.emit(what, obj)
  }

  App.emit_all = (what, obj) => {
    if (!io) {
      return
    }

    io.sockets.emit(what, obj)
  }

  App.reflect_angle_horizontal = (heading) => {
    return App.normalize_angle(540 - heading)
  }

  App.reflect_angle_vertical = (heading) => {
    return App.normalize_angle(360 - heading)
  }

  App.my_thing = (thing) => {
    if (!App.ship) {
      return false
    }

    return thing.username === App.ship.username
  }

  App.space_word = (word) => {
    if (!word) {
      return ``
    }

    return Array.from(word).join(` `)
  }
}