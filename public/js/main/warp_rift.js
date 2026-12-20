// Neon warp-rift unlock minigame triggered randomly when flying through active warps.
// Renders Signal Echo (a keyboard-only pattern memory lock) on a 2D canvas over #center,
// keeps the sleek dark backdrop suspended behind the Laser Picker on victory, and plays a
// luminous re-materialization transition onto the saved warp exit.
// The server owns the patterns and judges every press; this side only plays them back,
// forwards arrow presses, and shows instant local feedback while the verdict travels back.

const RIFT_W = 800
const RIFT_H = 450
const RIFT_DEFAULT_DURATION = 16000
const RIFT_DEFAULT_EXIT_MS = 850

// Fallback playback timing; the server sends the real values in rift_enter
const ECHO_DEFAULT_TIMING = {lead_ms: 350, next_lead_ms: 700, lit_ms: 300, gap_ms: 100}

const RIFT_DIRS = [`up`, `right`, `down`, `left`]

// Half size of a pad's tap area in frame units (the drawn pad is 34)
const RIFT_PAD_HIT = 44

const RIFT_RETURN_KEYS = {
  ArrowUp: `up_arrow`,
  ArrowDown: `down_arrow`,
  ArrowLeft: `left_arrow`,
  ArrowRight: `right_arrow`,
  Shift: `shift_press`,
}

const RIFT_DIR_STYLE = {
  up: {color: `#5ee1f5`, label: `↑`, dx: 0, dy: -1, angle: -Math.PI / 2, tone: `dir_up`},
  right: {color: `#fde047`, label: `→`, dx: 1, dy: 0, angle: 0, tone: `dir_right`},
  down: {color: `#f064ff`, label: `↓`, dx: 0, dy: 1, angle: Math.PI / 2, tone: `dir_down`},
  left: {color: `#4ade80`, label: `←`, dx: -1, dy: 0, angle: Math.PI, tone: `dir_left`},
}

const RIFT_META = {
  title: `SIGNAL ECHO`,
  accent: `#5ee1f5`,
  hint: `Watch the neon pattern · Repeat it with Arrow Keys · One wrong key and you're out`,
  touch_hint: `Watch the neon pattern · Repeat it by tapping the pads · One wrong tap and you're out`,
  fail: `SIGNAL LOST`,
}

let rift_state = null
let rift_raf = null
let rift_last_ts = 0
let rift_keys = {}
let rift_exit_keys = {}

App.rift_rings = []

// Return whether any phase of the warp rift overlay is currently active
App.rift_open = () => {
  return Boolean(rift_state && (rift_state.phase !== `idle`))
}

// Return whether the player is actively playing a rift minigame trial
App.rift_trial_open = () => {
  return Boolean(rift_state && (rift_state.phase === `trial`))
}

// Return whether the rift is in its post-picker or exit materialization return window
function is_rift_returning() {
  return Boolean(rift_state && ((rift_state.phase === `exiting`) || rift_state.returning))
}

// Return whether buffered return movement keys can safely be handed off to ship controls
function can_flush_rift_exit_keys() {
  if (!App.joined) {
    return false
  }

  let input = DOM.el(`#chat_input`)

  if (input && (typeof document !== `undefined`) && (document.activeElement === input)) {
    return false
  }

  if ((typeof document !== `undefined`) && document.activeElement && (document.activeElement.tagName === `SELECT`)) {
    return false
  }

  if ((App.board_open && App.board_open()) ||
    (App.any_modal_open && App.any_modal_open()) ||
    (App.video_open && App.video_open())) {
    return false
  }

  return true
}

// Clear held minigame and buffered return keys (e.g. on window blur so steering never sticks)
App.reset_rift_keys = () => {
  rift_keys = {}
  rift_exit_keys = {}
}

// Build the reusable #warp_rift overlay DOM once
App.make_warp_rift = () => {
  let root = DOM.create(`div`, ``, `warp_rift_stage`)
  let canvas = DOM.create(`canvas`, ``, `warp_rift_canvas`)
  let top = DOM.create(`div`, ``, `warp_rift_top`)
  let title_wrap = DOM.create(`div`, ``, `warp_rift_title_wrap`)
  let dot = DOM.create(`span`, ``, `warp_rift_dot`)
  let title = DOM.create(`div`, ``, `warp_rift_title`)
  title_wrap.append(dot, title)
  let bar = DOM.create(`div`, ``, `warp_rift_progress`)
  let bar_fill = DOM.create(`div`, ``, `warp_rift_progress_fill`)
  bar.append(bar_fill)
  let top_right = DOM.create(`div`, ``, `warp_rift_top_right`)
  let timer = DOM.create(`span`, ``, `warp_rift_timer`)
  let wake = DOM.create(`button`, ``, `warp_rift_wake`)
  wake.type = `button`
  wake.textContent = `Exit (Esc)`
  wake.title = `Abort unlock and return confused (Esc)`
  top_right.append(timer, wake)
  top.append(title_wrap, bar, top_right)
  let bottom = DOM.create(`div`, ``, `warp_rift_bottom`)
  let hint = DOM.create(`div`, ``, `warp_rift_hint`)
  bottom.append(hint)
  root.append(canvas, top, bottom)

  DOM.ev(wake, `mousedown`, (e) => {
    e.preventDefault()
  })

  // Tapping (or clicking) a pad is the same as pressing its arrow key, for touch screens
  DOM.ev(canvas, `pointerdown`, (e) => {
    if (!App.rift_trial_open() || rift_state.returning || rift_state.reported) {
      return
    }

    let dir = get_rift_pad_at(e)

    if (dir) {
      e.preventDefault()
      echo_press(rift_state, dir)
    }
  })

  DOM.ev(wake, `click`, () => {
    wake.blur?.()

    if (App.rift_trial_open()) {
      App.finish_rift_trial(`fail`, `woke`)
    }
  })

  App.warp_rift_els = {root, canvas, top, dot, title, bar_fill, timer, wake, bottom, hint}
  return root
}

// Enter the suspended-in-time pocket dimension for a randomly chosen neon pattern unlock
App.on_rift_enter = (data) => {
  if (!data || !data.id) {
    return
  }

  if (App.reset_arrows) {
    App.reset_arrows()
  }

  if (App.cancel_laser_charge) {
    App.cancel_laser_charge()
  }

  if (App.stop_all_arena_sounds) {
    App.stop_all_arena_sounds()
  }
  else {
    if (App.stop_boost_sound) {
      App.stop_boost_sound()
    }

    if (App.stop_boom_sound) {
      App.stop_boom_sound()
    }
  }

  if (App.ship) {
    App.ship.about_to_explode = false
  }

  // Blur chat input while keeping any draft text intact so Arrow Keys / Space work right away
  let chat_input = DOM.el(`#chat_input`)

  if (chat_input && (typeof document !== `undefined`) && (document.activeElement === chat_input)) {
    chat_input.blur?.()
  }

  if (App.board_open && App.board_open()) {
    App.close_board()
  }

  // Close open modals / video popup so they don't intercept Arrow Keys or Space during the trial
  if (App.msg_image_viewer && App.msg_image_viewer.close_all) {
    App.msg_image_viewer.close_all()
  }

  if (App.video_open && App.video_open() && App.hide_video) {
    App.hide_video()
  }

  if ((typeof NeedContext !== `undefined`) && NeedContext.open && NeedContext.hide) {
    NeedContext.hide()
  }

  if (App.hide_laser_picker) {
    App.hide_laser_picker()
  }

  rift_keys = {}
  rift_exit_keys = {}

  let container = DOM.el(`#warp_rift`)

  if (!container) {
    return
  }

  if (!App.warp_rift_created) {
    container.replaceChildren(App.make_warp_rift())
    App.warp_rift_created = true
  }

  let meta = RIFT_META
  let duration = Number(data.duration) || Number(App.vars?.warp_rift_time) || RIFT_DEFAULT_DURATION
  let now = Date.now()

  rift_state = {
    id: data.id,
    accent: meta.accent,
    phase: `trial`,
    duration,
    started_at: now,
    deadline: now + duration,
    exit_x: data.exit_x,
    exit_y: data.exit_y,
    sim: create_echo_sim(data),
    stars: create_rift_stars(52),
    sparks: [],
    pulses: [],
    shake: 0,
    reported: false,
    returning: false,
    win_flash: 0,
    exit: null,
  }

  let els = App.warp_rift_els
  container.style.setProperty(`--rift_accent`, meta.accent)
  els.title.textContent = meta.title
  els.hint.textContent = App.touch_active?.() ? meta.touch_hint : meta.hint
  els.timer.textContent = `${(duration / 1000).toFixed(1)}s`
  els.bar_fill.style.width = `100%`
  els.bar_fill.classList.remove(`danger`)
  container.classList.remove(`hidden`, `picker_mode`, `exiting_mode`)
  DOM.show(container)

  if (App.show_canvas_cursor) {
    App.show_canvas_cursor()
  }

  if (App.start_rift_drone) {
    App.start_rift_drone()
  }

  if (App.update_hud) {
    App.update_hud()
  }

  start_rift_loop()
}

// Keep the quiet dark-space backdrop suspended behind the Laser Picker after winning a trial
App.set_rift_picker_mode = () => {
  if (!rift_state) {
    return
  }

  rift_state.phase = `picker`
  rift_state.returning = false
  rift_keys = {}
  rift_exit_keys = {}
  let container = DOM.el(`#warp_rift`)

  if (container) {
    container.classList.add(`picker_mode`)
    container.classList.remove(`exiting_mode`)
  }
}

// Mark the rift as returning right after the Laser Picker closes so movement keys
// pressed during the server round-trip before rift_exiting are buffered immediately
App.set_rift_returning = () => {
  if (!rift_state || (rift_state.phase === `trial`)) {
    return
  }

  rift_state.returning = true
}

// Begin the re-materialization transition onto the stored warp exit coordinates
App.on_rift_exiting = (data) => {
  if (!data) {
    return
  }

  if (App.hide_laser_picker) {
    App.hide_laser_picker()
  }

  if (Number.isFinite(data.x) && Number.isFinite(data.y)) {
    // Move the hidden ship container to the exit point and clear any active drag lock
    // so camera ticks/zooming stay locked on the arrival spot during the 850ms transition
    if (App.ship && App.ship.container && !App.ship.container.visible) {
      App.ship.container.x = data.x
      App.ship.container.y = data.y
    }

    App.camera_dragging = false
    App.last_drag_time = 0

    if (App.center_camera_on) {
      App.center_camera_on(data.x, data.y)
    }
  }

  if (App.stop_rift_drone) {
    App.stop_rift_drone(0.28)
  }

  if (App.rift_tone) {
    App.rift_tone(data.confused ? `fail` : `materialize`)
  }

  let container = DOM.el(`#warp_rift`)

  if (!container) {
    return
  }

  if (!App.warp_rift_created) {
    container.replaceChildren(App.make_warp_rift())
    App.warp_rift_created = true
  }

  let laser = data.laser || ``
  let laser_info = laser ? App.laser_info?.[laser] : null
  let accent = data.confused
    ? `#f064ff`
    : laser_info?.color || `#5ee1f5`

  let label

  if (data.confused) {
    if (data.reason === `timeout`) {
      label = `TIME EXPIRED`
    }
    else if (data.reason === `woke`) {
      label = `ABORTED`
    }
    else {
      label = RIFT_META.fail
    }
  }
  else if (laser) {
    label = (App.laser_name ? App.laser_name(laser) : laser).toUpperCase()
  }
  else {
    label = `MATERIALIZING`
  }

  let duration = Number(data.duration) || RIFT_DEFAULT_EXIT_MS

  if (!rift_state) {
    rift_state = {
      id: data.id || 0,
      accent,
      phase: `exiting`,
      stars: create_rift_stars(36),
      sparks: [],
      pulses: [],
      shake: 0,
      reported: true,
    }
  }

  rift_state.phase = `exiting`
  rift_state.returning = true
  rift_keys = {}

  rift_state.exit = {
    started_at: performance.now(),
    duration,
    x: data.x,
    y: data.y,
    won: Boolean(data.won),
    confused: Boolean(data.confused),
    laser,
    accent,
    label,
  }

  container.classList.remove(`hidden`, `picker_mode`)
  container.classList.add(`exiting_mode`)
  DOM.show(container)
  start_rift_loop()
}

// Complete the rift return as the server makes the ship visible again at the exit
App.on_rift_exit = (data) => {
  let buffered = {...rift_exit_keys}
  App.close_rift(false)

  if (!data) {
    return
  }

  // Sync the fresh visible ship snapshot right away instead of waiting for the 20Hz tick
  if (data.ship && App.copy_ship) {
    App.copy_ship(data.ship)
  }

  // Reset the send cache because the server cleared arrows on rift entry, then hand off
  // any movement keys held during the exit transition without waiting for another press
  App.last_sent_activity = null

  if (can_flush_rift_exit_keys()) {
    let any_held = false

    for (let prop of Object.values(RIFT_RETURN_KEYS)) {
      if (buffered[prop]) {
        App[prop] = true
        any_held = true
      }
    }

    if (any_held) {
      App.activity = true

      if (App.send_activity) {
        App.send_activity()
      }
    }
  }

  if (App.center_camera_on && Number.isFinite(data.x) && Number.isFinite(data.y)) {
    App.center_camera_on(data.x, data.y)
  }

  if (data.confused) {
    App.chat_msg({icon: `🌀`, msg: `You were cast out of the rift at x: ${data.x}, y: ${data.y} (confused)`})
  }
  else if (data.laser) {
    let name = App.laser_name ? App.laser_name(data.laser) : data.laser
    App.chat_msg({icon: `🔮`, msg: `You returned from the rift with ${name} at x: ${data.x}, y: ${data.y}`})
  }
  else {
    App.chat_msg({icon: `🔮`, msg: `You returned from the rift at x: ${data.x}, y: ${data.y}`})
  }

  if (App.joined && App.ship && App.float_text) {
    if (data.confused) {
      App.float_text(App.ship, `Confused!`, `#f064ff`)
    }
    else if (data.laser) {
      let name = App.laser_name ? App.laser_name(data.laser) : data.laser
      let color = App.laser_info?.[data.laser]?.color || `#5ee1f5`
      App.float_text(App.ship, `Laser: ${name}`, color)
    }
  }

  if (App.update_hud) {
    App.update_hud()
  }

  if (App.focus_canvas && (!App.board_open || !App.board_open())) {
    App.focus_canvas()
  }
}

// World-space notice when any pilot slips into a warp rift
App.on_rift_entered = (data) => {
  if (!data) {
    return
  }

  let mine = Boolean(App.ship && (App.ship.username === data.username))

  if (App.feed && data.username) {
    App.feed(`🌀`, [{uname: data.username}, ` slipped between warps`], mine)
  }

  if (Number.isFinite(data.x) && Number.isFinite(data.y)) {
    App.spawn_rift_ring(data.x, data.y, {
      color: `#5ee1f5`,
      mode: `expand`,
      duration: 0.75,
      radius: 56,
    })
  }
}

// World-space contracting portal ring shown to everyone just before a ship re-materializes
App.on_rift_materialize = (data) => {
  if (!data || !Number.isFinite(data.x) || !Number.isFinite(data.y)) {
    return
  }

  let color = data.won
    ? App.laser_info?.[data.laser]?.color || `#5ee1f5`
    : `#f064ff`

  App.spawn_rift_ring(data.x, data.y, {
    color,
    mode: `contract`,
    duration: (Number(data.duration) || RIFT_DEFAULT_EXIT_MS) / 1000,
    radius: 64,
  })
}

// Tear down the warp rift overlay, timers, animation frames, and audio pad
App.close_rift = (immediate = false) => {
  if (rift_raf !== null) {
    cancelAnimationFrame(rift_raf)
    rift_raf = null
  }

  if (App.stop_rift_drone) {
    App.stop_rift_drone(immediate ? 0.05 : 0.25)
  }

  rift_state = null
  rift_keys = {}
  rift_exit_keys = {}
  let container = DOM.el(`#warp_rift`)

  if (container) {
    container.classList.remove(`picker_mode`, `exiting_mode`)
    DOM.hide(container)
  }

  if (App.cursor_debouncer) {
    App.cursor_debouncer.call()
  }
}

// Stop taking trial input once the local outcome is known. The server reaches the same
// verdict on its own from the forwarded presses (and opens the picker or casts the ship
// out), so the only thing ever reported from here is the player choosing to abort
App.finish_rift_trial = (outcome, reason = ``) => {
  if (!rift_state || (rift_state.phase !== `trial`) || rift_state.reported) {
    return
  }

  rift_state.reported = true

  if (outcome === `win`) {
    // Brief neon unlock burst while the server lifts the Laser Picker over the scene
    rift_state.win_flash = 1
    spawn_rift_sparks(RIFT_W / 2, RIFT_H / 2, rift_state.accent, 34, 240)
    spawn_rift_pulse(RIFT_W / 2, RIFT_H / 2, rift_state.accent, 220)

    if (App.rift_tone) {
      App.rift_tone(`win`)
    }

    return
  }

  rift_state.returning = true
  rift_keys = {}

  if (reason === `woke`) {
    App.emit(App.socket, `rift_abort`, {id: rift_state.id})
  }
}

// The server confirmed a cleared round and revealed the next pattern to play back
App.on_rift_round = (data) => {
  if (!data || !rift_state || (rift_state.id !== data.id) || !rift_state.sim) {
    return
  }

  if (!Array.isArray(data.pattern) || !data.pattern.every(dir => RIFT_DIRS.includes(dir))) {
    return
  }

  let sim = rift_state.sim
  sim.round = Number(data.round) || 0
  sim.pattern = data.pattern
  sim.input_idx = 0
  sim.show_idx = -1
  sim.lit_dir = ``
  sim.mode = `show`
  sim.show_timer = sim.timing.next_lead_ms / 1000
}

// Route keyboard input to the active rift minigame while keeping chat usable if explicitly focused
App.check_rift_keys = (e, is_up = false) => {
  if (!App.rift_open()) {
    return false
  }

  let input = DOM.el(`#chat_input`)
  let chat_focused = input && (document.activeElement === input)

  if (chat_focused) {
    rift_keys = {}
    rift_exit_keys = {}
    return false
  }

  // While the Laser Picker or exit transition is running, block raw ship controls cleanly,
  // but buffer held movement/boost keys during the return window so they engage right on exit
  if (!App.rift_trial_open() || rift_state.returning) {
    let prop = RIFT_RETURN_KEYS[e.key]

    if (prop) {
      if (is_up) {
        delete rift_exit_keys[prop]
        return true
      }

      if (e.ctrlKey || e.altKey || e.metaKey) {
        return false
      }

      e.preventDefault()

      if (is_rift_returning() && can_flush_rift_exit_keys()) {
        rift_exit_keys[prop] = true
      }

      return true
    }

    if ([` `, `Enter`].includes(e.key)) {
      if (!is_up) {
        e.preventDefault()
      }

      return true
    }

    return false
  }

  if (e.ctrlKey || e.altKey || e.metaKey) {
    return false
  }

  // Let Tab keep switching Global / Local chat tabs during a trial
  if (e.key === `Tab`) {
    return false
  }

  let key = normalize_rift_key(e.key)

  if (key === `escape`) {
    if (!is_up) {
      e.preventDefault()
      App.finish_rift_trial(`fail`, `woke`)
    }

    return true
  }

  if (!key) {
    // Swallow stray non-control keys during an active trial so fat-fingering near WASD
    // doesn't auto-focus #chat_input and steal keyboard control mid-minigame
    return !is_up
  }

  e.preventDefault()

  if (is_up) {
    rift_keys[key] = false
    return true
  }

  // Ignore OS key-repeat so keys already held while flying into the warp never trigger phantom inputs
  if (e.repeat) {
    return true
  }

  if (!rift_keys[key]) {
    rift_keys[key] = true

    if (!rift_state.reported) {
      echo_press(rift_state, key)
    }
  }

  return true
}

// Map keyboard event keys into normalized arrow/space inputs (WASD also accepted)
function normalize_rift_key(raw) {
  if (raw === `Escape`) {
    return `escape`
  }

  if ((raw === `ArrowUp`) || (raw === `w`) || (raw === `W`)) {
    return `up`
  }

  if ((raw === `ArrowDown`) || (raw === `s`) || (raw === `S`)) {
    return `down`
  }

  if ((raw === `ArrowLeft`) || (raw === `a`) || (raw === `A`)) {
    return `left`
  }

  if ((raw === `ArrowRight`) || (raw === `d`) || (raw === `D`)) {
    return `right`
  }

  if (raw === ` `) {
    return `space`
  }

  return ``
}

// Start or resume the 2D canvas animation loop for the rift overlay
function start_rift_loop() {
  if (rift_raf !== null) {
    cancelAnimationFrame(rift_raf)
    rift_raf = null
  }

  if (typeof requestAnimationFrame !== `function`) {
    return
  }

  rift_last_ts = performance.now()

  let step = (ts) => {
    if (!rift_state) {
      rift_raf = null
      return
    }

    let dt = Math.min(0.05, Math.max(0.001, (ts - rift_last_ts) / 1000))
    rift_last_ts = ts
    tick_rift_scene(dt, ts)
    render_rift_scene(ts)

    if (rift_state) {
      rift_raf = requestAnimationFrame(step)
    }
  }

  rift_raf = requestAnimationFrame(step)
}

// Spawn bright neon sparks for tactile hit/lock feedback
function spawn_rift_sparks(x, y, color, count = 14, speed = 170) {
  if (!rift_state) {
    return
  }

  for (let i = 0; i < count; i++) {
    let a = Math.random() * Math.PI * 2
    let spd = (0.35 + (Math.random() * 0.65)) * speed

    rift_state.sparks.push({
      x,
      y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      r: 1.4 + (Math.random() * 2.2),
      color,
      life: 0.35 + (Math.random() * 0.32),
      max_life: 0.65,
    })
  }
}

// Spawn an expanding neon shockwave ring inside the minigame canvas
function spawn_rift_pulse(x, y, color, max_r = 120) {
  if (!rift_state) {
    return
  }

  rift_state.pulses.push({x, y, color, r: 10, max_r, alpha: 0.9})
}

// Trigger a brief screen shake on a misstep
function trigger_rift_shake(amount = 8) {
  if (rift_state) {
    rift_state.shake = Math.max(rift_state.shake, amount)
  }
}

// Advance active minigame animation, particles, and countdown HUD
function tick_rift_scene(dt, ts) {
  let s = rift_state

  for (let star of s.stars) {
    star.twinkle += dt * star.speed
    star.y += star.vy * dt

    if (star.y > (RIFT_H + 8)) {
      star.y = -8
      star.x = Math.random() * RIFT_W
    }
  }

  for (let i = s.sparks.length - 1; i >= 0; i--) {
    let sp = s.sparks[i]
    sp.life -= dt
    sp.x += sp.vx * dt
    sp.y += sp.vy * dt
    sp.vx *= Math.pow(0.08, dt)
    sp.vy *= Math.pow(0.08, dt)

    if (sp.life <= 0) {
      s.sparks.splice(i, 1)
    }
  }

  for (let i = s.pulses.length - 1; i >= 0; i--) {
    let p = s.pulses[i]
    p.r += dt * (p.max_r * 2.4)
    p.alpha -= dt * 1.9

    if ((p.alpha <= 0) || (p.r >= p.max_r)) {
      s.pulses.splice(i, 1)
    }
  }

  if (s.shake > 0) {
    s.shake = Math.max(0, s.shake - (dt * 34))
  }

  if (s.phase === `trial`) {
    let left = Math.max(0, s.deadline - Date.now())
    let ratio = s.duration > 0 ? Math.min(1, left / s.duration) : 0
    let els = App.warp_rift_els

    if (els) {
      els.timer.textContent = `${(left / 1000).toFixed(1)}s`
      els.bar_fill.style.width = `${(ratio * 100).toFixed(2)}%`
      els.bar_fill.classList.toggle(`danger`, left <= 3000)
    }

    if (s.win_flash > 0) {
      s.win_flash = Math.max(0, s.win_flash - (dt * 2.4))
    }

    if (!s.reported) {
      // The server enforces the deadline (plus grace) and sends the exit itself
      if (left <= 0) {
        App.finish_rift_trial(`fail`, `timeout`)
        return
      }

      tick_echo(s.sim, dt)
    }
  }
  else if ((s.phase === `exiting`) && s.exit) {
    let elapsed = ts - s.exit.started_at

    // Safety net: if a server rift_exit packet is ever lost, don't leave the loop running forever
    if (elapsed >= (s.exit.duration + 2500)) {
      App.close_rift(true)
    }
  }
}

// Create twinkling neon backdrop stars
function create_rift_stars(count) {
  let palette = [`#e2e8f0`, `#5ee1f5`, `#a68bfa`, `#4ade80`, `#fde047`]
  let list = []

  for (let i = 0; i < count; i++) {
    list.push({
      x: Math.random() * RIFT_W,
      y: Math.random() * RIFT_H,
      r: 0.7 + (Math.random() * 1.4),
      vy: 4 + (Math.random() * 14),
      color: palette[Math.floor(Math.random() * palette.length)],
      twinkle: Math.random() * Math.PI * 2,
      speed: 1.5 + (Math.random() * 2.8),
    })
  }

  return list
}

// --- SIGNAL ECHO (Neon Simon Memory Pattern) ---

// Build Signal Echo state from the server's rift_enter payload. Only the current round's
// pattern is known; later rounds arrive via rift_round once the server confirms a clear
function create_echo_sim(data) {
  let timing = {...ECHO_DEFAULT_TIMING}

  for (let key of Object.keys(timing)) {
    let value = Number(data?.timing?.[key])

    if (Number.isFinite(value) && (value >= 0)) {
      timing[key] = value
    }
  }

  let pattern = Array.isArray(data?.pattern) ? data.pattern.filter(dir => RIFT_DIRS.includes(dir)) : []
  let lengths = Array.isArray(data?.lengths) && data.lengths.length ? data.lengths.map(n => Number(n) || 0) : [pattern.length]

  return {
    t: 0,
    round: 0,
    lengths,
    pattern,
    timing,
    mode: `show`,
    show_idx: -1,
    show_timer: timing.lead_ms / 1000,
    lit_dir: ``,
    input_idx: 0,
    error_flash: 0,
    won: false,
    failed: false,
    pad_glow: {up: 0, right: 0, down: 0, left: 0},
  }
}

// Advance pattern playback and pad glow decay in Signal Echo
function tick_echo(sim, dt) {
  sim.t += dt
  sim.error_flash = Math.max(0, sim.error_flash - (dt * 2.8))

  for (let dir of RIFT_DIRS) {
    sim.pad_glow[dir] = Math.max(0, sim.pad_glow[dir] - (dt * 2.6))
  }

  if (sim.mode !== `show`) {
    return
  }

  sim.show_timer -= dt

  if (sim.show_timer > 0) {
    return
  }

  // Each step is lit for lit_ms then dark for gap_ms, matching the server's playback math
  if (sim.lit_dir) {
    sim.lit_dir = ``
    sim.show_timer = sim.timing.gap_ms / 1000
    return
  }

  sim.show_idx += 1

  if (sim.show_idx >= sim.pattern.length) {
    sim.mode = `input`
    sim.input_idx = 0
    return
  }

  let dir = sim.pattern[sim.show_idx]
  sim.lit_dir = dir
  sim.pad_glow[dir] = 1
  sim.show_timer = sim.timing.lit_ms / 1000
  let style = RIFT_DIR_STYLE[dir]
  spawn_rift_pulse((RIFT_W / 2) + (style.dx * 102), (RIFT_H / 2) + 8 + (style.dy * 88), style.color, 54)

  if (App.rift_tone) {
    App.rift_tone(style.tone)
  }
}

// Forward an arrow press to the server and mirror its verdict locally for instant feedback.
// There is no replay and no second chance: one wrong key ends the trial
function echo_press(state, key) {
  let sim = state.sim

  if ((sim.mode !== `input`) || !RIFT_DIRS.includes(key)) {
    return
  }

  App.emit(App.socket, `rift_press`, {id: state.id, dir: key})
  let expected = sim.pattern[sim.input_idx]
  let style = RIFT_DIR_STYLE[key]
  let px = (RIFT_W / 2) + (style.dx * 102)
  let py = (RIFT_H / 2) + 8 + (style.dy * 88)
  sim.pad_glow[key] = 1

  if (key !== expected) {
    sim.failed = true
    sim.error_flash = 1
    sim.mode = `done`
    trigger_rift_shake(9)
    spawn_rift_sparks(px, py, `#ff5c6c`, 16, 175)

    if (App.rift_tone) {
      App.rift_tone(`miss`)
    }

    App.finish_rift_trial(`fail`, `echo`)
    return
  }

  sim.input_idx += 1
  spawn_rift_sparks(px, py, style.color, 12, 155)
  spawn_rift_pulse(px, py, style.color, 60)

  if (App.rift_tone) {
    App.rift_tone(style.tone)
  }

  if (sim.input_idx < sim.pattern.length) {
    return
  }

  if ((sim.round + 1) >= sim.lengths.length) {
    sim.won = true
    sim.mode = `done`
    App.finish_rift_trial(`win`)
    return
  }

  // Round cleared: hold until the server confirms and sends the next pattern
  if (App.rift_tone) {
    App.rift_tone(`lock`)
  }

  spawn_rift_pulse(RIFT_W / 2, RIFT_H / 2, `#4ade80`, 150)
  sim.mode = `wait`
}

// Render the neon diamond compass and sequence progress pips for Signal Echo
function render_echo(ctx, sim) {
  let cx = RIFT_W / 2
  let cy = (RIFT_H / 2) + 8
  let seq = sim.pattern
  let total = sim.lengths.length

  // Status badge & round header
  let status_text
  let status_color

  if (sim.won) {
    status_text = `SIGNAL MATCHED  ·  UNLOCKED!`
    status_color = `#4ade80`
  }
  else if (sim.failed) {
    status_text = `WRONG KEY  ·  SIGNAL LOST`
    status_color = `#ff5c6c`
  }
  else if ((sim.mode === `wait`) || ((sim.mode === `show`) && (sim.round > 0) && (sim.show_idx < 0))) {
    status_text = `ROUND CLEAR  ·  NEXT SIGNAL`
    status_color = `#4ade80`
  }
  else if (sim.mode === `show`) {
    status_text = `ROUND ${sim.round + 1} / ${total}  ·  WATCH PATTERN`
    status_color = `#5ee1f5`
  }
  else {
    status_text = `ROUND ${sim.round + 1} / ${total}  ·  REPEAT PATTERN`
    status_color = `#4ade80`
  }

  draw_neon_badge(ctx, cx, 76, status_text, status_color)

  // Glowing geometric diamond circuit connecting the 4 directional pads
  ctx.save()
  ctx.strokeStyle = `rgba(94, 225, 245, 0.2)`
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.moveTo(cx, cy - 88)
  ctx.lineTo(cx + 102, cy)
  ctx.lineTo(cx, cy + 88)
  ctx.lineTo(cx - 102, cy)
  ctx.closePath()
  ctx.stroke()
  ctx.restore()

  // Center reactor core
  let core_r = 28 + (Math.sin(sim.t * 4) * 2.5)
  let core_color = sim.error_flash > 0.2 ? `#ff5c6c` : status_color
  ctx.save()
  ctx.shadowColor = core_color
  ctx.shadowBlur = 22
  ctx.strokeStyle = core_color
  ctx.lineWidth = 2.2
  ctx.fillStyle = `rgba(12, 18, 34, 0.92)`
  ctx.beginPath()
  ctx.arc(cx, cy, core_r, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()

  ctx.fillStyle = core_color
  ctx.beginPath()
  ctx.arc(cx, cy, 7 + (sim.mode === `input` ? 2 : 0), 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // 4 glowing directional neon pads
  for (let dir of RIFT_DIRS) {
    let st = RIFT_DIR_STYLE[dir]
    let px = cx + (st.dx * 102)
    let py = cy + (st.dy * 88)
    let glow = Math.max(sim.pad_glow[dir], sim.lit_dir === dir ? 1 : 0)
    let radius = 34 + (glow * 5)

    ctx.save()
    ctx.shadowColor = st.color
    ctx.shadowBlur = 10 + (glow * 26)
    ctx.fillStyle = glow > 0.05
      ? hex_rgba(st.color, 0.16 + (glow * 0.56))
      : `rgba(14, 20, 38, 0.9)`

    ctx.strokeStyle = glow > 0.05 ? `#ffffff` : st.color
    ctx.lineWidth = 2 + (glow * 1.5)
    draw_rounded_rect(ctx, px - radius, py - radius, radius * 2, radius * 2, 14)
    ctx.fill()
    ctx.stroke()

    ctx.fillStyle = glow > 0.35 ? `#ffffff` : st.color
    ctx.font = `700 28px system-ui, sans-serif`
    ctx.textAlign = `center`
    ctx.textBaseline = `middle`
    ctx.fillText(st.label, px, py + 1)
    ctx.restore()
  }

  // Bottom step progress pips for the current pattern
  let pip_gap = 22
  let start_x = cx - (((seq.length - 1) * pip_gap) / 2)

  for (let i = 0; i < seq.length; i++) {
    let done = (sim.mode !== `show`) && (i < sim.input_idx)
    let showing = (sim.mode === `show`) && (i === sim.show_idx) && Boolean(sim.lit_dir)
    let color = done ? RIFT_DIR_STYLE[seq[i]].color : showing ? `#ffffff` : `rgba(148, 163, 184, 0.32)`
    ctx.save()

    if (done || showing) {
      ctx.shadowColor = color
      ctx.shadowBlur = 12
    }

    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(start_x + (i * pip_gap), cy + 148, done || showing ? 5.5 : 4, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  // Round bars underneath: cleared rounds glow, the rest stay dim
  let bar_gap = 26
  let bars_x = cx - (((total - 1) * bar_gap) / 2)

  for (let i = 0; i < total; i++) {
    let cleared = sim.won || (i < sim.round) || ((i === sim.round) && (sim.mode === `wait`))
    ctx.save()

    if (cleared) {
      ctx.shadowColor = `#5ee1f5`
      ctx.shadowBlur = 10
      ctx.fillStyle = `#5ee1f5`
    }
    else {
      ctx.fillStyle = `rgba(148, 163, 184, 0.3)`
    }

    draw_rounded_rect(ctx, bars_x + (i * bar_gap) - 8, cy + 171, 16, 6, 3)
    ctx.fill()
    ctx.restore()
  }
}

// --- SHARED NEON DRAWING HELPERS ---

// Convert a #rrggbb hex string into an rgba() string
function hex_rgba(hex, alpha) {
  let clean = hex.replace(`#`, ``)
  let r = parseInt(clean.slice(0, 2), 16)
  let g = parseInt(clean.slice(2, 4), 16)
  let b = parseInt(clean.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`
}

// Draw a rounded rectangle path
function draw_rounded_rect(ctx, x, y, w, h, r) {
  let rad = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rad, y)
  ctx.arcTo(x + w, y, x + w, y + h, rad)
  ctx.arcTo(x + w, y + h, x, y + h, rad)
  ctx.arcTo(x, y + h, x, y, rad)
  ctx.arcTo(x, y, x + w, y, rad)
  ctx.closePath()
}

// Draw a glowing status pill centered at (cx, y)
function draw_neon_badge(ctx, cx, y, text, color) {
  ctx.save()
  ctx.font = `700 12px ui-monospace, SFMono-Regular, Menlo, monospace`
  let pad_x = 16
  let w = ctx.measureText(text).width + (pad_x * 2)
  let h = 28
  ctx.fillStyle = hex_rgba(color, 0.12)
  ctx.strokeStyle = hex_rgba(color, 0.58)
  ctx.lineWidth = 1.3
  draw_rounded_rect(ctx, cx - (w / 2), y - (h / 2), w, h, 14)
  ctx.fill()
  ctx.stroke()

  ctx.fillStyle = color
  ctx.shadowColor = color
  ctx.shadowBlur = 10
  ctx.textAlign = `center`
  ctx.textBaseline = `middle`
  ctx.fillText(text, cx, y + 0.5)
  ctx.restore()
}

// Render the dark-space neon grid + starfield backdrop behind the minigame
function render_neon_backdrop(ctx, s, ts) {
  let bg = ctx.createRadialGradient(RIFT_W / 2, RIFT_H / 2, 24, RIFT_W / 2, RIFT_H / 2, 490)
  bg.addColorStop(0, `#10172c`)
  bg.addColorStop(0.6, `#0a0f1e`)
  bg.addColorStop(1, `#060912`)
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, RIFT_W, RIFT_H)

  // Subtle animated sci-fi grid lines
  let drift = ((ts / 1000) * 14) % 40
  ctx.strokeStyle = hex_rgba(s.accent, 0.065)
  ctx.lineWidth = 1
  ctx.beginPath()

  for (let x = 0; x <= RIFT_W; x += 40) {
    ctx.moveTo(x, 0)
    ctx.lineTo(x, RIFT_H)
  }

  for (let y = drift; y <= RIFT_H; y += 40) {
    ctx.moveTo(0, y)
    ctx.lineTo(RIFT_W, y)
  }

  ctx.stroke()
  draw_rift_stars(ctx, s.stars, 1, 1, 1)
}

// Draw twinkling colored stars
function draw_rift_stars(ctx, stars, sx, sy, mult) {
  for (let st of stars) {
    let alpha = (0.25 + (((Math.sin(st.twinkle) + 1) / 2) * 0.65)) * mult
    ctx.fillStyle = hex_rgba(st.color, alpha)
    ctx.beginPath()
    ctx.arc(st.x * sx, st.y * sy, st.r, 0, Math.PI * 2)
    ctx.fill()
  }
}

// Where the 800x450 neon frame sits inside a canvas of this CSS size:
// its scale and top-left offset, fitted between the top and bottom HUD bars
function get_rift_frame(w, h) {
  let els = App.warp_rift_els
  let pad_top = els.top?.offsetHeight || 0
  let pad_bottom = els.bottom?.offsetHeight || 0
  let avail_h = Math.max(120, h - pad_top - pad_bottom)
  let scale = Math.min(w / RIFT_W, avail_h / RIFT_H)
  let ox = (w - (RIFT_W * scale)) / 2
  let oy = pad_top + ((avail_h - (RIFT_H * scale)) / 2)
  return {scale, ox, oy}
}

// Which directional pad (if any) is under a pointer event on the rift canvas.
// The hit area is a bit bigger than the drawn pad so thumbs don't have to be precise
function get_rift_pad_at(e) {
  let canvas = App.warp_rift_els.canvas
  let rect = canvas.getBoundingClientRect()
  let {scale, ox, oy} = get_rift_frame(rect.width, rect.height)
  let x = (e.clientX - rect.left - ox) / scale
  let y = (e.clientY - rect.top - oy) / scale

  for (let dir of RIFT_DIRS) {
    let style = RIFT_DIR_STYLE[dir]
    let px = (RIFT_W / 2) + (style.dx * 102)
    let py = (RIFT_H / 2) + 8 + (style.dy * 88)

    if ((Math.abs(x - px) <= RIFT_PAD_HIT) && (Math.abs(y - py) <= RIFT_PAD_HIT)) {
      return dir
    }
  }

  return ``
}

// Render the active rift phase (minigame, suspended picker backdrop, or re-materialization exit)
function render_rift_scene(ts) {
  let els = App.warp_rift_els
  let s = rift_state

  if (!els || !els.canvas || !s) {
    return
  }

  let canvas = els.canvas
  let dpr = Math.min(2, window.devicePixelRatio || 1)
  let w = canvas.clientWidth || RIFT_W
  let h = canvas.clientHeight || RIFT_H
  let bw = Math.round(w * dpr)
  let bh = Math.round(h * dpr)

  if ((canvas.width !== bw) || (canvas.height !== bh)) {
    canvas.width = bw
    canvas.height = bh
  }

  let ctx = canvas.getContext(`2d`)

  if (!ctx) {
    return
  }

  ctx.save()
  ctx.scale(dpr, dpr)
  ctx.clearRect(0, 0, w, h)

  if ((s.phase === `exiting`) && s.exit) {
    render_rift_exit(ctx, w, h, s.exit, ts)
    ctx.restore()
    return
  }

  if (s.phase === `picker`) {
    // Sleek dark-space suspended veil while the tactical Laser Picker floats above
    ctx.fillStyle = `rgba(7, 10, 20, 0.84)`
    ctx.fillRect(0, 0, w, h)
    draw_rift_stars(ctx, s.stars, w / RIFT_W, h / RIFT_H, 0.7)
    ctx.restore()
    return
  }

  // Fit the 800x450 neon frame cleanly between the top and bottom HUD bars at any aspect ratio
  ctx.fillStyle = `#060912`
  ctx.fillRect(0, 0, w, h)
  let {scale, ox, oy} = get_rift_frame(w, h)
  let sx = s.shake > 0 ? (-0.5 + Math.random()) * s.shake * 2 : 0
  let sy = s.shake > 0 ? (-0.5 + Math.random()) * s.shake * 2 : 0

  ctx.save()
  ctx.translate(ox + sx, oy + sy)
  ctx.scale(scale, scale)
  ctx.beginPath()
  ctx.rect(0, 0, RIFT_W, RIFT_H)
  ctx.clip()

  render_neon_backdrop(ctx, s, ts)

  // Expanding shockwaves behind active elements
  for (let p of s.pulses) {
    ctx.save()
    ctx.strokeStyle = hex_rgba(p.color, Math.max(0, p.alpha))
    ctx.lineWidth = 2.2
    ctx.beginPath()
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  render_echo(ctx, s.sim)

  // Bright neon sparks on top
  for (let sp of s.sparks) {
    let a = Math.max(0, sp.life / sp.max_life)
    ctx.fillStyle = hex_rgba(sp.color, a)
    ctx.beginPath()
    ctx.arc(sp.x, sp.y, sp.r, 0, Math.PI * 2)
    ctx.fill()
  }

  if (s.win_flash > 0) {
    ctx.fillStyle = hex_rgba(s.accent, s.win_flash * 0.34)
    ctx.fillRect(0, 0, RIFT_W, RIFT_H)
  }

  ctx.restore()
  ctx.restore()
}

// Render the cinematic re-materialization transition onto the live arena exit point
function render_rift_exit(ctx, w, h, exit, ts) {
  let raw = Math.max(0, (ts - exit.started_at) / exit.duration)
  let t = Math.min(1, raw)
  let ease = 1 - Math.pow(1 - t, 3)
  let cx = w / 2
  let cy = h / 2

  // Project world exit coordinates into screen pixels so edge/corner exits still converge dead-on
  if (App.stage && App.view && Number.isFinite(exit.x) && Number.isFinite(exit.y) &&
    (App.view.width > 0) && (App.view.height > 0)) {
    let sx = ((exit.x - App.stage.pivot.x) / App.view.width) * w
    let sy = ((exit.y - App.stage.pivot.y) / App.view.height) * h
    cx = Math.max(40, Math.min(w - 40, sx))
    cy = Math.max(40, Math.min(h - 40, sy))
  }

  let max_r = Math.max(
    Math.hypot(cx, cy),
    Math.hypot(w - cx, cy),
    Math.hypot(cx, h - cy),
    Math.hypot(w - cx, h - cy),
  ) + 24

  // Dark veil with a widening central iris revealing the live arena behind it
  let veil_alpha = Math.max(0, 0.88 * (1 - (ease * 0.92)))
  ctx.fillStyle = `rgba(7, 10, 20, ${veil_alpha.toFixed(3)})`
  ctx.fillRect(0, 0, w, h)

  if (t > 0.14) {
    let iris_t = Math.min(1, (t - 0.14) / 0.86)
    let iris_r = Math.pow(iris_t, 1.55) * max_r
    ctx.save()
    ctx.globalCompositeOperation = `destination-out`
    let hole = ctx.createRadialGradient(cx, cy, Math.max(1, iris_r * 0.55), cx, cy, Math.max(2, iris_r))
    hole.addColorStop(0, `rgba(0, 0, 0, 1)`)
    hole.addColorStop(1, `rgba(0, 0, 0, 0)`)
    ctx.fillStyle = hole
    ctx.beginPath()
    ctx.arc(cx, cy, iris_r, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  // Contracting neon rings focusing onto the exact point where the ship appears
  let ring_alpha = Math.sin(t * Math.PI)

  for (let i = 0; i < 3; i++) {
    let delay = i * 0.12
    let rt = Math.max(0, Math.min(1, (t - delay) / (1 - delay)))
    let r = (1 - Math.pow(rt, 0.72)) * (135 + (i * 42))

    if (r <= 2) {
      continue
    }

    ctx.save()
    ctx.strokeStyle = exit.accent
    ctx.shadowColor = exit.accent
    ctx.shadowBlur = 14
    ctx.globalAlpha = Math.max(0, (1 - rt) * 0.88)
    ctx.lineWidth = 2.6 - (i * 0.5)

    if (exit.confused) {
      let jitter = Math.sin((t * 44) + (i * 2)) * 5
      ctx.setLineDash([12, 8])
      ctx.beginPath()
      ctx.arc(cx + jitter, cy, r, 0, Math.PI * 2)
      ctx.stroke()
    }
    else {
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, Math.PI * 2)
      ctx.stroke()
    }

    ctx.restore()
  }

  // Confused neon fracture lines on failed trials
  if (exit.confused && (t < 0.75)) {
    let glitch_a = (1 - (t / 0.75)) * 0.4
    ctx.fillStyle = `rgba(240, 100, 255, ${glitch_a.toFixed(3)})`
    ctx.fillRect(0, cy - 34 + (Math.sin(t * 50) * 14), w, 2)
    ctx.fillStyle = `rgba(94, 225, 245, ${glitch_a.toFixed(3)})`
    ctx.fillRect(0, cy + 28 - (Math.cos(t * 46) * 14), w, 2)
  }

  // Crisp glowing label announcing the equipped weapon or rift verdict
  if (exit.label && (ring_alpha > 0.04)) {
    ctx.save()
    ctx.globalAlpha = Math.min(1, ring_alpha * 1.15)
    ctx.fillStyle = exit.confused ? `#f5d0fe` : `#f8fafc`
    ctx.shadowColor = exit.accent
    ctx.shadowBlur = 18
    ctx.font = `700 15px ui-monospace, SFMono-Regular, Menlo, monospace`
    ctx.textAlign = `center`
    ctx.textBaseline = `middle`
    ctx.fillText(exit.label.split(``).join(` `), cx, cy + 78)
    ctx.restore()
  }
}

// Spawn a world-space PixiJS portal ring on the live arena stage (for peers & arrival)
App.spawn_rift_ring = (x, y, {color = `#5ee1f5`, mode = `contract`, duration = 0.85, radius = 60} = {}) => {
  if (!App.explosion_layer || (typeof PIXI === `undefined`)) {
    return
  }

  if (!App.rift_ring_graphics) {
    App.rift_ring_graphics = new PIXI.Graphics()
    App.explosion_layer.addChild(App.rift_ring_graphics)
  }

  App.rift_rings.push({
    x,
    y,
    color,
    mode,
    duration: Math.max(0.1, duration),
    radius,
    elapsed: 0,
  })
}

// Advance and redraw world-space warp rift portal rings every frame
App.update_rift_rings = (delta) => {
  if (!App.rift_ring_graphics) {
    return
  }

  let g = App.rift_ring_graphics
  g.clear()

  if (!App.rift_rings.length) {
    return
  }

  App.rift_rings = App.rift_rings.filter(ring => {
    ring.elapsed += delta

    if (ring.elapsed >= ring.duration) {
      return false
    }

    let t = ring.elapsed / ring.duration
    let r = ring.mode === `contract`
      ? ring.radius * (1 - Math.pow(t, 0.75))
      : 8 + (ring.radius * Math.pow(t, 0.7))

    let alpha = Math.sin(t * Math.PI) * 0.9

    if (r > 1) {
      g.circle(ring.x, ring.y, r).stroke({width: 2.2, color: ring.color, alpha})
      g.circle(ring.x, ring.y, r * 0.62).stroke({width: 1.2, color: `#ffffff`, alpha: alpha * 0.65})
    }

    return true
  })
}
