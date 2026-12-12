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

    // Stateless mulberry32 step: returns [value_in_0_1, next_state]
    static step(state) {
      let next = (state + 0x6D2B79F5) >>> 0
      let t = next
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= Math.imul(t ^ (t >>> 7), t | 61)
      t ^= t >>> 14
      return [(t >>> 0) / 4294967296, next]
    }

    // Returns the next random number in the sequence (a float between 0 and 1)
    random() {
      let [val, next] = App.SeededRNG.step(this.state)
      this.state = next
      return val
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

  // Melee lasers stay attached to the ship (the flame on its nose, the blades spinning
  // around it) and last while fire is held, draining laser fuel. Holding fire is what
  // keeps them going, so they have no charged shot: with one equipped, holding Space
  // never charges, unless the skull is replacing every shot anyway
  App.melee_lasers = [`flame`, `blade`]

  // Blades sit on the edges of an equilateral triangle around their ship, this
  // many ship widths per side. Shared so clients can spin them smoothly by themselves
  App.blade_side_scale = 4.4

  // Smooth blooming sine wave for ripple lasers, shared so clients render the exact
  // continuous curve and tangent angle every frame instead of 20Hz stepped snapshots
  App.ripple_config = {
    cycle: 38,
    start_amp: 7,
    end_amp: 13,
    bloom_steps: 80,
  }

  // Lateral offset (px) and exact derivative (px/tick) along a ripple wave at `step`
  App.ripple_wave = (step, mode = 1) => {
    let {cycle, start_amp, end_amp, bloom_steps} = App.ripple_config
    let sign = mode === 2 ? -1 : 1
    let progress = Math.min(1, Math.max(0, step / bloom_steps))
    let ease = progress * progress * (3 - (2 * progress))
    let amp = start_amp + ((end_amp - start_amp) * ease)
    let omega = (Math.PI * 2) / cycle
    let phase = step * omega

    let damp = (step > 0) && (step < bloom_steps)
      ? ((end_amp - start_amp) * 6 * progress * (1 - progress)) / bloom_steps
      : 0

    let offset = sign * amp * Math.sin(phase)
    let slope = sign * ((damp * Math.sin(phase)) + (amp * omega * Math.cos(phase)))
    return {offset, slope}
  }

  // Recover the straight centerline point behind a ripple bolt's wave offset
  App.ripple_center = (x, y, base_vx, base_vy, step, mode, mw, mh) => {
    let speed = Math.hypot(base_vx || 0, base_vy || 0)

    if (speed <= 0) {
      return [x, y]
    }

    let {offset} = App.ripple_wave(step || 0, mode || 1)
    let cx = x - ((-base_vy / speed) * offset)
    let cy = y - ((base_vx / speed) * offset)

    if (mw) {
      cx = ((cx % mw) + mw) % mw
    }

    if (mh) {
      cy = ((cy % mh) + mh) % mh
    }

    return [cx, cy]
  }

  // Chaotic random-walk drift parameters for spores, shared so clients simulate
  // the exact same trajectory smoothly without 20Hz position resends
  App.spore_config = {
    berserk_ticks: 60,
    jitter: 0.35,
    max_drift: 3.2,
    damp: 0.9,
  }

  // Advance one simulation tick of a spore's seeded random-walk drift without allocations
  App.step_spore = (base_vx, base_vy, drift_vx, drift_vy, rng_state, spore_step) => {
    let {berserk_ticks, jitter, max_drift, damp} = App.spore_config
    let [r1, s1] = App.SeededRNG.step(rng_state >>> 0)
    let [r2, s2] = App.SeededRNG.step(s1)
    drift_vx += ((r1 * 2) - 1) * jitter
    drift_vy += ((r2 * 2) - 1) * jitter
    let dv = Math.hypot(drift_vx, drift_vy)

    if (dv > max_drift) {
      drift_vx *= max_drift / dv
      drift_vy *= max_drift / dv
    }

    let vx = base_vx + drift_vx
    let vy = base_vy + drift_vy

    if (spore_step >= berserk_ticks) {
      drift_vx *= damp
      drift_vy *= damp
    }

    return {
      vx,
      vy,
      drift_vx,
      drift_vy,
      rng_state: s2,
      spore_step: spore_step + 1,
    }
  }

  // Center and angle of one blade (index 1 to 3) on the triangle around (x, y)
  // whose top vertex points at `spin` degrees (0 is up)
  App.blade_layout = (x, y, ship_width, spin, index) => {
    let rad = App.to_radians(spin)
    let f_x = Math.sin(rad)
    let f_y = -Math.cos(rad)
    let s_x = Math.cos(rad)
    let s_y = Math.sin(rad)
    let side = ship_width * App.blade_side_scale
    let height = side * Math.sqrt(3) / 2
    let top_dist = (2 / 3) * height
    let base_dist = (1 / 3) * height
    let half_base = side / 2
    let top = [x + (f_x * top_dist), y + (f_y * top_dist)]
    let base_x = x - (f_x * base_dist)
    let base_y = y - (f_y * base_dist)
    let bl = [base_x + (s_x * half_base), base_y + (s_y * half_base)]
    let br = [base_x - (s_x * half_base), base_y - (s_y * half_base)]

    // Each blade runs along its edge, from the first corner to the second
    let edges = {
      1: [top, bl],
      2: [bl, br],
      3: [br, top],
    }

    let [a, b] = edges[index] || edges[1]

    return {
      x: (a[0] + b[0]) / 2,
      y: (a[1] + b[1]) / 2,
      rotation: App.normalize_angle(Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180 / Math.PI),
    }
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