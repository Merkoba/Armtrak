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

  // Organic lateral swoop and launch-surge parameters for spores, shared so clients
  // simulate the exact same trajectory smoothly without 20Hz position resends
  App.spore_config = {
    berserk_ticks: 70,
    launch_ticks: 22,
    launch_boost: 0.45,
    jitter: 0.42,
    max_drift: 2.4,
    spring: 0.04,
    damp: 0.9,
  }

  // Advance one simulation tick of a spore's seeded lateral swoop and optional seeking arc
  // without allocations. Drift stays perpendicular to base velocity so spores never stall
  // backward, while the early launch boost gives each volley a snappy burst out of the ship
  App.step_spore = (base_vx, base_vy, drift_vx, drift_vy, rng_state, spore_step, seek_turn = 0) => {
    let {berserk_ticks, launch_ticks, launch_boost, jitter, max_drift, spring, damp} = App.spore_config
    let [r1, s1] = App.SeededRNG.step(rng_state >>> 0)
    let [r2, s2] = App.SeededRNG.step(s1)

    if (seek_turn) {
      let c = Math.cos(seek_turn)
      let s = Math.sin(seek_turn)
      let next_bvx = (base_vx * c) - (base_vy * s)
      let next_bvy = (base_vx * s) + (base_vy * c)
      base_vx = next_bvx
      base_vy = next_bvy
      drift_vx *= 0.92
      drift_vy *= 0.92
    }

    let base_speed = Math.hypot(base_vx, base_vy)

    if (base_speed > 0.001) {
      let fx = base_vx / base_speed
      let fy = base_vy / base_speed
      let px = -fy
      let py = fx

      // Project drift onto the perpendicular axis so spores swoop smoothly side-to-side
      // instead of canceling out forward speed
      let lat = (drift_vx * px) + (drift_vy * py)

      if (spore_step < berserk_ticks) {
        lat += (((r1 * 2) - 1) * jitter) - (lat * spring)

        if (lat > max_drift) {
          lat = max_drift
        }
        else if (lat < -max_drift) {
          lat = -max_drift
        }
      }
      else {
        lat *= damp
      }

      drift_vx = px * lat
      drift_vy = py * lat
    }
    else {
      drift_vx *= damp
      drift_vy *= damp
    }

    let surge = spore_step < launch_ticks ? launch_boost * (1 - (spore_step / launch_ticks)) : 0
    let vx = (base_vx * (1 + surge)) + drift_vx
    let vy = (base_vy * (1 + surge)) + drift_vy

    return {
      vx,
      vy,
      base_vx,
      base_vy,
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

  // Reflect a moving projectile off a circular obstacle (safe zone) at its outer hitbox rim.
  // Solves exact ray-circle contact from (prev_x, prev_y) when available so 60fps server and
  // higher-fps clients get identical reflection normals and positions
  App.reflect_off_circle = (x, y, vx, vy, cx, cy, radius, margin = 0, prev_x = undefined, prev_y = undefined) => {
    let dx = x - cx
    let dy = y - cy
    let dist = Math.hypot(dx, dy)
    let reach = radius + margin

    if ((dist <= 0) || (dist >= reach)) {
      return null
    }

    let snap = reach + 0.05
    let nx = dx / dist
    let ny = dy / dist
    let hit_x = cx + (nx * reach)
    let hit_y = cy + (ny * reach)
    let rem = 0

    // Exact ray-circle entry when the previous position was outside the contact rim
    if ((prev_x !== undefined) && (prev_y !== undefined)) {
      let pdx = prev_x - cx
      let pdy = prev_y - cy
      let pdist_sq = (pdx * pdx) + (pdy * pdy)
      let step_x = x - prev_x
      let step_y = y - prev_y
      let step_len_sq = (step_x * step_x) + (step_y * step_y)

      if ((pdist_sq >= (reach * reach)) && (step_len_sq > 0.000001) && (step_len_sq < 40000)) {
        let b = 2 * ((pdx * step_x) + (pdy * step_y))
        let c = pdist_sq - (reach * reach)
        let disc = (b * b) - (4 * step_len_sq * c)

        if (disc >= 0) {
          let t = (-b - Math.sqrt(disc)) / (2 * step_len_sq)

          if ((t >= 0) && (t <= 1)) {
            hit_x = prev_x + (t * step_x)
            hit_y = prev_y + (t * step_y)
            let hdx = hit_x - cx
            let hdy = hit_y - cy
            let hdist = Math.hypot(hdx, hdy)

            if (hdist > 0) {
              nx = hdx / hdist
              ny = hdy / hdist
              rem = (1 - t) * Math.sqrt(step_len_sq)
            }
          }
        }
      }
    }

    let dot = (vx * nx) + (vy * ny)
    let inside_core = dist < radius

    // Outward-moving shots grazing the outer contact shell pass by untouched
    if (!inside_core && (dot >= 0)) {
      return null
    }

    let new_x = cx + (nx * snap)
    let new_y = cy + (ny * snap)
    let new_vx = vx
    let new_vy = vy
    let reflected = false

    if (dot < 0) {
      let speed = Math.hypot(vx, vy)
      let rvx = vx - (2 * dot * nx)
      let rvy = vy - (2 * dot * ny)
      let rlen = Math.hypot(rvx, rvy)

      if (rlen > 0) {
        new_vx = (rvx / rlen) * speed
        new_vy = (rvy / rlen) * speed

        if ((rem > 0) && (speed > 0)) {
          new_x = hit_x + ((new_vx / speed) * rem)
          new_y = hit_y + ((new_vy / speed) * rem)
          let out_dx = new_x - cx
          let out_dy = new_y - cy
          let out_dist = Math.hypot(out_dx, out_dy)

          if ((out_dist > 0) && (out_dist < snap)) {
            new_x = cx + ((out_dx / out_dist) * snap)
            new_y = cy + ((out_dy / out_dist) * snap)
          }
        }
      }

      reflected = true
    }

    let rotation = App.normalize_angle((Math.atan2(new_vx, -new_vy) * 180) / Math.PI)
    return {x: new_x, y: new_y, vx: new_vx, vy: new_vy, rotation, reflected}
  }

  // Reflect a moving projectile off an axis-aligned box (destroyed warp) using hitbox margins,
  // swept face entry from the previous position, and outward-only velocity reflection.
  // Shared between server and client so both resolve identical faces and angles
  App.reflect_off_box = (x, y, vx, vy, bx, by, half_w, half_h, hx = 0, hy = 0, prev_x = undefined, prev_y = undefined, drift_vx = 0, drift_vy = 0) => {
    let clear_x = half_w + hx
    let clear_y = half_h + hy
    let dx = x - bx
    let dy = y - by
    let pen_x = clear_x - Math.abs(dx)
    let pen_y = clear_y - Math.abs(dy)

    if ((pen_x <= 0) || (pen_y <= 0)) {
      return null
    }

    let total_vx = vx + drift_vx
    let total_vy = vy + drift_vy
    let sx = dx !== 0 ? dx > 0 ? 1 : -1 : total_vx < 0 ? 1 : -1
    let sy = dy !== 0 ? dy > 0 ? 1 : -1 : total_vy < 0 ? 1 : -1
    let tol = 0.0001
    let hit_x = false
    let hit_y = false
    let swept_x = false
    let swept_y = false

    // Prefer the face actually crossed since the previous step so fast or wide shots
    // grazing near a corner reflect off the entry face instead of the shallower side
    if ((prev_x !== undefined) && (prev_y !== undefined) && (Math.abs(x - prev_x) < 200) && (Math.abs(y - prev_y) < 200)) {
      let pdx = prev_x - bx
      let pdy = prev_y - by
      let was_out_x = Math.abs(pdx) >= clear_x
      let was_out_y = Math.abs(pdy) >= clear_y

      if (was_out_x && !was_out_y) {
        hit_x = true
        swept_x = true
        sx = pdx >= 0 ? 1 : -1
      }
      else if (was_out_y && !was_out_x) {
        hit_y = true
        swept_y = true
        sy = pdy >= 0 ? 1 : -1
      }
      else if (was_out_x && was_out_y) {
        let step_x = x - prev_x
        let step_y = y - prev_y
        let tx = Math.abs(step_x) > tol ? (Math.abs(pdx) - clear_x) / Math.abs(step_x) : -1
        let ty = Math.abs(step_y) > tol ? (Math.abs(pdy) - clear_y) / Math.abs(step_y) : -1
        sx = pdx >= 0 ? 1 : -1
        sy = pdy >= 0 ? 1 : -1

        if (Math.abs(tx - ty) <= tol) {
          hit_x = true
          hit_y = true
          swept_x = true
          swept_y = true
        }
        else if (tx > ty) {
          hit_x = true
          swept_x = true
        }
        else {
          hit_y = true
          swept_y = true
        }
      }
    }

    // Fallback when already inside both axes (e.g. spawned or warped inside)
    if (!hit_x && !hit_y) {
      if (Math.abs(pen_x - pen_y) <= tol) {
        hit_x = true
        hit_y = true
      }
      else if (pen_x < pen_y) {
        hit_x = true
      }
      else {
        hit_y = true
      }
    }

    let heading_in_x = hit_x && ((total_vx * sx) < 0)
    let heading_in_y = hit_y && ((total_vy * sy) < 0)
    let inside_core = (Math.abs(dx) < half_w) && (Math.abs(dy) < half_h)

    // Outward-moving shots whose hitbox merely brushes the warp edge pass untouched
    if (!inside_core && !heading_in_x && !heading_in_y) {
      return null
    }

    let snap = 0.05
    let new_x = x
    let new_y = y
    let new_vx = vx
    let new_vy = vy
    let new_drift_vx = drift_vx
    let new_drift_vy = drift_vy

    if (hit_x) {
      let bounce_x = swept_x && heading_in_x ? Math.max(snap, pen_x) : snap
      new_x = bx + (sx * (clear_x + bounce_x))

      if ((new_vx * sx) < 0) {
        new_vx = -new_vx
      }

      if ((new_drift_vx * sx) < 0) {
        new_drift_vx = -new_drift_vx
      }
    }

    if (hit_y) {
      let bounce_y = swept_y && heading_in_y ? Math.max(snap, pen_y) : snap
      new_y = by + (sy * (clear_y + bounce_y))

      if ((new_vy * sy) < 0) {
        new_vy = -new_vy
      }

      if ((new_drift_vy * sy) < 0) {
        new_drift_vy = -new_drift_vy
      }
    }

    let rotation = App.normalize_angle((Math.atan2(new_vx, -new_vy) * 180) / Math.PI)

    return {
      x: new_x,
      y: new_y,
      vx: new_vx,
      vy: new_vy,
      drift_vx: new_drift_vx,
      drift_vy: new_drift_vy,
      rotation,
      reflected: heading_in_x || heading_in_y,
    }
  }

  // Whether a ship or a laser is ours. Lasers say which ship fired them (ship_id),
  // their name is the one the owner had back then and goes stale after a rename
  App.my_thing = (thing) => {
    if (!App.ship || !App.ship.username || !thing) {
      return false
    }

    if ((thing.ship_id !== undefined) && (thing.ship_id !== null) && (App.ship.id !== undefined)) {
      return thing.ship_id === App.ship.id
    }

    return thing.username === App.ship.username
  }

  App.space_word = (word) => {
    if (!word) {
      return ``
    }

    return Array.from(word).join(` `)
  }

  // Invisible formatting, zero-width spaces, and BiDi override characters that can spoof empty or reversed text
  const INVISIBLE_CHARS = /\u034F|[\u00AD\u061C\u180E\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/gu

  // Combining diacritic runs (Zalgo text): cap to at most 2 combining marks per base character
  const EXCESS_COMBINING = /(\p{Mn}{2})\p{Mn}+/gu

  // Normalize single-line text for chat and inputs: keep "<" and normal punctuation (rendered safely
  // via textContent/createTextNode), while stripping control chars, BiDi/invisible spoofing chars,
  // and Zalgo combining floods
  App.clean_string = (s) => {
    if ((s === null) || (s === undefined)) {
      return ``
    }

    let text = String(s)
      .replace(INVISIBLE_CHARS, ``)
      .replace(EXCESS_COMBINING, `$1`)
      .replace(/\p{Cc}/gu, ` `)
      .trim()
      .replace(/\s+/g, ` `)

    if (!text || !text.replace(/\u200D/g, ``).trim()) {
      return ``
    }

    return text
  }
}