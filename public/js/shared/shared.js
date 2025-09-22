const SAFE_ZONE_LOCK = 250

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
      t ^= (t >>> 14)

      return (t >>> 0) / 4294967296
    }
  }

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

  App.on_safe_zone_hit = (laser) => {
    if ((laser.type === `charge`) || [`bomb`].includes(laser.type)) {
      App.safe_zone_reflect(laser)
      return false
    }

    if ((Date.now() - App.safe_zone.hit_date) > SAFE_ZONE_LOCK) {
      App.safe_zone.hit_date = Date.now()
      App.safe_zone.locked = !App.safe_zone.locked

      App.emit_all(`update`, {
        type: `laser_hit_safe_zone`,
        laser: laser.to_obj(),
        locked: App.safe_zone.locked,
      })
    }

    return true
  }

  App.get_safe_zone_coords = (num) => {
    let coords = []
    let {centerX, centerY, radius} = App.safe_zone
    let angle_step = (2 * Math.PI) / num

    for (let i = 0; i < num; i++) {
      let current_angle = (i * angle_step) - (Math.PI / 2)
      let x = centerX + radius * Math.cos(current_angle)
      let y = centerY + radius * Math.sin(current_angle)
      coords.push({x, y})
    }

    return coords
  }

  App.safe_zone_reflect = (laser) => {
    App.safe_zone_bounce(laser)
    laser.source = `zone`
  }

  App.safe_zone_bounce = (thing) => {
    // Get the collision point and circle center
    let collision_point = {x: thing.x, y: thing.y}
    let center = {x: App.safe_zone.centerX, y: App.safe_zone.centerY}

    // Calculate the normal vector at the collision point
    let normal_x = collision_point.x - center.x
    let normal_y = collision_point.y - center.y

    // Normalize the normal vector
    let normal_length = Math.sqrt((normal_x * normal_x) + (normal_y * normal_y))
    normal_x /= normal_length
    normal_y /= normal_length

    // Get current velocity components
    let vel_x = thing.vx
    let vel_y = thing.vy

    // Reflect velocity: v' = v - 2(v·n)n
    let dot_product = (vel_x * normal_x) + (vel_y * normal_y)
    let reflected_vx = vel_x - (2 * dot_product * normal_x)
    let reflected_vy = vel_y - (2 * dot_product * normal_y)

    // The reflection formula preserves speed, so re-normalization isn't strictly
    // necessary, but it can correct for floating-point inaccuracies.
    let speed = Math.sqrt((thing.vx * thing.vx) + (thing.vy * thing.vy))
    let reflected_length = Math.sqrt((reflected_vx * reflected_vx) + (reflected_vy * reflected_vy))

    // Directly assign the new velocities
    thing.vx = (reflected_vx / reflected_length) * speed
    thing.vy = (reflected_vy / reflected_length) * speed

    // Convert velocity vector to a rotation in degrees
    let new_rotation = (Math.atan2(thing.vy, thing.vx) * (180 / Math.PI)) + 90

    // Normalize the angle to be between 0 and 360
    thing.rotation = (new_rotation + 360) % 360

    // Push thing outside the circle to prevent it from getting stuck
    let vx = normal_x * App.vars.bounce_push
    let vy = normal_y * App.vars.bounce_push

    thing.move([vx, vy])
    thing.check_safe_zone()
  }

  App.reflect_angle_horizontal = (heading) => {
    let reflected = 360 - heading
    return (reflected + 180) % 360
  }

  App.reflect_angle_vertical = (heading) => {
    let reflected = 360 - heading
    return reflected % 360
  }

  App.get_far_coords = (thing, min_distance, padding) => {
    let x, y
    let distance_squared

    // We compare squared distances to avoid the expensive Math.sqrt() calculation inside the loop.
    let min_distance_squared = min_distance * min_distance

    do {
      // 1. Generate a random candidate point within the padded boundaries.
      // The range for the random number now respects the padding.
      x = App.random_int(padding, App.vars.bg_width - padding)
      y = App.random_int(padding, App.vars.bg_height - padding)

      // 2. Calculate the squared distance from the thing to the new point.
      let dx = x - thing.x
      let dy = y - thing.y
      distance_squared = dx * dx + dy * dy

      // 3. If the point is too close, the loop will repeat and try again.
    } while (distance_squared < min_distance_squared)

    // 4. Return the coordinates once a suitable point is found.
    return [x, y]
  }

  App.get_socket_by_username = (username) => {
    if (!io) {
      return
    }

    for (let [id, socket] of io.sockets.sockets) {
      let ship = socket.ak_ship

      if (!ship) {
        continue
      }

      if (ship.username === username) {
        return socket
      }
    }

    return null
  }

  App.setup_safe_zone = () => {
    let height = App.vars.safe_zone_height + (App.vars.safe_zone_border * 2)

    App.safe_zone = {}
    App.safe_zone.width = height
    App.safe_zone.height = height
    App.safe_zone.x = (App.vars.bg_width / 2) - (height / 2)
    App.safe_zone.y = (App.vars.bg_height / 2) - (height / 2)
    App.safe_zone.radius = height / 2
    App.safe_zone.centerX = App.vars.bg_width / 2
    App.safe_zone.centerY = App.vars.bg_height / 2
    App.safe_zone.radius_squared = Math.pow(height / 2, 2)
    App.safe_zone.hit_date = Date.now()
    App.safe_zone.locked = false
  }

  App.my_thing = (thing) => {
    if (!App.ship) {
      return false
    }

    return thing.username === App.ship.username
  }
}