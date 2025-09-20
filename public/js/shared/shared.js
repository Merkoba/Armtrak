if ((typeof module !== `undefined`) && module.exports) {
  module.exports = (io, App) => {
    shared_funcs(App)
  }
}
else {
  shared_funcs(App)
}

function shared_funcs(App) {
  App.to_radians = (degrees) => {
    return degrees * (Math.PI / 180)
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

  App.get_random_coords = () => {
    let x = App.random_int(10, App.vars.bg_width - 10)
    let y = App.random_int(10, App.vars.bg_height - 10)
    return [x, y]
  }

  App.get_random_model = (model) => {
    return App.random_number({min: 1, max: App.vars.num_models, exclude: [model]})
  }

  App.model_change = (socket, data) => {
    let ship = socket.ak_ship

    if (!ship) {
      return
    }

    ship.model_mode = data.model
    ship.update_model()
  }
}