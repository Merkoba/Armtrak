// Neon warp-rift unlock minigames triggered randomly when flying through active warps.
// Renders three rotating keyboard-only pattern games (Signal Echo, Warp Cipher, Phase Lock)
// on a 2D canvas over #center, keeps the sleek dark backdrop suspended behind the Laser Picker
// on victory, and plays a luminous re-materialization transition onto the saved warp exit.

const RIFT_W = 800
const RIFT_H = 450
const RIFT_DEFAULT_DURATION = 14000
const RIFT_DEFAULT_EXIT_MS = 850
const RIFT_WIN_PAUSE_MS = 380

const RIFT_DIRS = [`up`, `right`, `down`, `left`]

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
  echo: {
    title: `SIGNAL ECHO`,
    accent: `#5ee1f5`,
    hint: `Watch the neon pattern · Repeat with Arrow Keys · Space replays`,
    fail: `SIGNAL LOST`,
  },
  cipher: {
    title: `WARP CIPHER`,
    accent: `#a68bfa`,
    hint: `Match the Arrow Key sequence · Hit Space to shatter each seal`,
    fail: `CIPHER LOCKED`,
  },
  align: {
    title: `PHASE LOCK`,
    accent: `#4ade80`,
    hint: `Steer with ← / → into the top beam · Press Space to lock all 3 rings`,
    fail: `PHASE DESYNCED`,
  },
}

let rift_state = null
let rift_raf = null
let rift_last_ts = 0
let rift_win_timer = null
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

  clearTimeout(rift_win_timer)
  rift_win_timer = null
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

  let game = RIFT_META[data.game] ? data.game : `echo`
  let meta = RIFT_META[game]
  let duration = Number(data.duration) || Number(App.vars?.warp_rift_time) || RIFT_DEFAULT_DURATION
  let now = Date.now()

  rift_state = {
    id: data.id,
    game,
    accent: meta.accent,
    phase: `trial`,
    duration,
    started_at: now,
    deadline: now + duration,
    exit_x: data.exit_x,
    exit_y: data.exit_y,
    sim: create_rift_sim(game),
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
  els.hint.textContent = meta.hint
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

  clearTimeout(rift_win_timer)
  rift_win_timer = null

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
    let game_meta = rift_state ? RIFT_META[rift_state.game] : null

    if (data.reason === `timeout`) {
      label = `TIME EXPIRED`
    }
    else if (data.reason === `woke`) {
      label = `ABORTED`
    }
    else {
      label = game_meta ? game_meta.fail : `DISORIENTED`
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
      game: `echo`,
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
  clearTimeout(rift_win_timer)
  rift_win_timer = null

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

// Report a minigame trial outcome to the server once
App.finish_rift_trial = (outcome, reason = ``) => {
  if (!rift_state || (rift_state.phase !== `trial`) || rift_state.reported) {
    return
  }

  rift_state.reported = true
  let id = rift_state.id

  if (outcome === `win`) {
    rift_state.win_flash = 1
    spawn_rift_sparks(RIFT_W / 2, RIFT_H / 2, rift_state.accent, 34, 240)
    spawn_rift_pulse(RIFT_W / 2, RIFT_H / 2, rift_state.accent, 220)

    if (App.rift_tone) {
      App.rift_tone(`win`)
    }

    // Brief neon unlock burst before lifting the Laser Picker over the suspended scene
    rift_win_timer = setTimeout(() => {
      rift_win_timer = null

      if (!rift_state || (rift_state.id !== id)) {
        return
      }

      App.set_rift_picker_mode()
      App.emit(App.socket, `rift_result`, {id, outcome: `win`})
    }, RIFT_WIN_PAUSE_MS)

    return
  }

  rift_state.returning = true
  rift_keys = {}
  App.emit(App.socket, `rift_result`, {id, outcome: `fail`, reason})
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
      handle_rift_press(rift_state, key)
    }
  }

  return true
}

// Dispatch single-press keyboard events to the active pattern minigame
function handle_rift_press(state, key) {
  if (state.game === `echo`) {
    echo_press(state.sim, key)
  }
  else if (state.game === `cipher`) {
    cipher_press(state.sim, key)
  }
  else if (state.game === `align`) {
    align_press(state.sim, key)
  }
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
      if (left <= 0) {
        App.finish_rift_trial(`fail`, `timeout`)
        return
      }

      if (s.game === `echo`) {
        tick_echo(s.sim, dt)
      }
      else if (s.game === `cipher`) {
        tick_cipher(s.sim, dt)
      }
      else if (s.game === `align`) {
        tick_align(s.sim, dt)
      }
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

// Build initial state for the chosen neon pattern minigame
function create_rift_sim(game) {
  if (game === `echo`) {
    return create_echo_sim()
  }

  if (game === `cipher`) {
    return create_cipher_sim()
  }

  return create_align_sim()
}

// Pick a random sequence of directions, avoiding 3 identical directions in a row
function random_dir_sequence(length) {
  let seq = []

  for (let i = 0; i < length; i++) {
    let pool = RIFT_DIRS

    if ((i >= 2) && (seq[i - 1] === seq[i - 2])) {
      pool = RIFT_DIRS.filter(d => d !== seq[i - 1])
    }

    seq.push(pool[Math.floor(Math.random() * pool.length)])
  }

  return seq
}

// --- MINIGAME 1: SIGNAL ECHO (Neon Simon Memory Pattern) ---

// Build a 2-round directional pattern memory lock (3 steps, then 4 steps)
function create_echo_sim() {
  return {
    t: 0,
    round: 0,
    rounds: [random_dir_sequence(3), random_dir_sequence(4)],
    mode: `show`,
    pause_reason: `next`,
    show_idx: -1,
    show_timer: 0.35,
    lit_dir: ``,
    lit_timer: 0,
    input_idx: 0,
    lives: 2,
    error_flash: 0,
    won: false,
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

  if (sim.mode === `show`) {
    sim.show_timer -= dt

    if (sim.show_timer <= 0) {
      let seq = sim.rounds[sim.round]

      if (sim.lit_dir) {
        sim.lit_dir = ``
        sim.show_timer = 0.12
      }
      else {
        sim.show_idx += 1

        if (sim.show_idx >= seq.length) {
          sim.mode = `input`
          sim.input_idx = 0
          return
        }

        let dir = seq[sim.show_idx]
        sim.lit_dir = dir
        sim.pad_glow[dir] = 1
        sim.show_timer = 0.34
        let style = RIFT_DIR_STYLE[dir]
        spawn_rift_pulse((RIFT_W / 2) + (style.dx * 102), (RIFT_H / 2) + 8 + (style.dy * 88), style.color, 54)

        if (App.rift_tone) {
          App.rift_tone(style.tone)
        }
      }
    }
  }
  else if (sim.mode === `pause`) {
    sim.show_timer -= dt

    if (sim.show_timer <= 0) {
      sim.mode = `show`
      sim.show_idx = -1
      sim.lit_dir = ``
      sim.show_timer = 0.24
    }
  }
}

// Handle arrow/space presses in Signal Echo
function echo_press(sim, key) {
  if (sim.mode !== `input`) {
    return
  }

  // Space replays the current round's pattern once if the player wants another look
  if (key === `space`) {
    sim.mode = `show`
    sim.show_idx = -1
    sim.lit_dir = ``
    sim.input_idx = 0
    sim.show_timer = 0.2
    return
  }

  if (!RIFT_DIRS.includes(key)) {
    return
  }

  let seq = sim.rounds[sim.round]
  let expected = seq[sim.input_idx]
  let style = RIFT_DIR_STYLE[key]
  let px = (RIFT_W / 2) + (style.dx * 102)
  let py = (RIFT_H / 2) + 8 + (style.dy * 88)
  sim.pad_glow[key] = 1

  if (key === expected) {
    sim.input_idx += 1
    spawn_rift_sparks(px, py, style.color, 12, 155)
    spawn_rift_pulse(px, py, style.color, 60)

    if (App.rift_tone) {
      App.rift_tone(style.tone)
    }

    if (sim.input_idx >= seq.length) {
      sim.round += 1

      if (sim.round >= sim.rounds.length) {
        sim.won = true
        App.finish_rift_trial(`win`)
        return
      }

      if (App.rift_tone) {
        App.rift_tone(`lock`)
      }

      spawn_rift_pulse(RIFT_W / 2, RIFT_H / 2, `#4ade80`, 150)
      sim.pause_reason = `next`
      sim.mode = `pause`
      sim.show_timer = 0.45
    }
  }
  else {
    sim.lives -= 1
    sim.error_flash = 1
    trigger_rift_shake(9)
    spawn_rift_sparks(px, py, `#ff5c6c`, 16, 175)

    if (App.rift_tone) {
      App.rift_tone(`miss`)
    }

    if (sim.lives <= 0) {
      App.finish_rift_trial(`fail`, `echo`)
      return
    }

    // One recovery chance: replay the current round cleanly
    sim.input_idx = 0
    sim.pause_reason = `retry`
    sim.mode = `pause`
    sim.show_timer = 0.48
  }
}

// Render the neon diamond compass and sequence progress pips for Signal Echo
function render_echo(ctx, sim) {
  let cx = RIFT_W / 2
  let cy = (RIFT_H / 2) + 8
  let seq = sim.rounds[Math.min(sim.round, sim.rounds.length - 1)]

  // Status badge & round header
  let status_text
  let status_color

  if (sim.won) {
    status_text = `SIGNAL MATCHED  ·  UNLOCKED!`
    status_color = `#4ade80`
  }
  else if (sim.mode === `show`) {
    status_text = `ROUND ${sim.round + 1} / ${sim.rounds.length}  ·  WATCH PATTERN`
    status_color = `#5ee1f5`
  }
  else if (sim.mode === `pause`) {
    if (sim.pause_reason === `retry`) {
      status_text = `WRONG KEY  ·  REPLAYING`
      status_color = `#ff5c6c`
    }
    else {
      status_text = `ROUND CLEAR  ·  NEXT SIGNAL`
      status_color = `#4ade80`
    }
  }
  else {
    status_text = `ROUND ${sim.round + 1} / ${sim.rounds.length}  ·  REPEAT PATTERN`
    status_color = sim.error_flash > 0.2 ? `#ff5c6c` : `#4ade80`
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

  // Bottom step progress pips + shields remaining
  let pip_gap = 22
  let start_x = cx - (((seq.length - 1) * pip_gap) / 2)

  for (let i = 0; i < seq.length; i++) {
    let done = (sim.mode === `input`) && (i < sim.input_idx)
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

  draw_lives_pips(ctx, cx, cy + 174, sim.lives, 2, `#5ee1f5`)
}

// --- MINIGAME 2: WARP CIPHER (Rapid Arrow Combo + Spacebar Unlocker) ---

// Build a 2-stage neon arrow combo unlocker (4 arrows + Space, then 5 arrows + Space)
function create_cipher_sim() {
  return {
    t: 0,
    stage: 0,
    stages: [random_dir_sequence(4), random_dir_sequence(5)],
    index: 0,
    error_flash: 0,
    stage_flash: 0,
    ring_angle: 0,
    won: false,
  }
}

// Advance decorative hex rings and flash decay in Warp Cipher
function tick_cipher(sim, dt) {
  sim.t += dt
  sim.error_flash = Math.max(0, sim.error_flash - (dt * 3.2))
  sim.stage_flash = Math.max(0, sim.stage_flash - (dt * 2.5))
  sim.ring_angle += dt * (0.45 + (sim.index * 0.28))
}

// Handle arrow combo inputs and final Space seal burst in Warp Cipher
function cipher_press(sim, key) {
  let seq = sim.stages[sim.stage]
  let need_space = sim.index >= seq.length

  if (need_space) {
    if (key === `space`) {
      sim.stage += 1

      if (sim.stage >= sim.stages.length) {
        sim.won = true
        App.finish_rift_trial(`win`)
        return
      }

      sim.index = 0
      sim.stage_flash = 1
      spawn_rift_sparks(RIFT_W / 2, RIFT_H / 2, `#a68bfa`, 24, 210)
      spawn_rift_pulse(RIFT_W / 2, RIFT_H / 2, `#a68bfa`, 175)

      if (App.rift_tone) {
        App.rift_tone(`lock`)
      }
    }
    else {
      // Gently buzz if an arrow is tapped when Space is waiting
      sim.error_flash = 0.7
      trigger_rift_shake(6)

      if (App.rift_tone) {
        App.rift_tone(`miss`)
      }
    }

    return
  }

  if (!RIFT_DIRS.includes(key)) {
    return
  }

  let expected = seq[sim.index]

  if (key === expected) {
    let style = RIFT_DIR_STYLE[key]
    let pos = cipher_tile_pos(seq.length, sim.index)
    sim.index += 1
    spawn_rift_sparks(pos.x, pos.y, style.color, 12, 160)
    spawn_rift_pulse(pos.x, pos.y, style.color, 44)

    if (App.rift_tone) {
      App.rift_tone(style.tone)
    }
  }
  else {
    // Classic stratagem feel: wrong key bounces the current seal back to index 0
    sim.index = 0
    sim.error_flash = 1
    trigger_rift_shake(9)
    spawn_rift_sparks(RIFT_W / 2, RIFT_H / 2, `#ff5c6c`, 16, 170)

    if (App.rift_tone) {
      App.rift_tone(`miss`)
    }
  }
}

// Compute symmetric screen position of a tile in Warp Cipher (60px arrows + 92px Space, 14px gap)
function cipher_tile_pos(seq_len, idx) {
  let tile = 60
  let gap = 14
  let space_w = 92
  let total_w = (seq_len * (tile + gap)) + space_w
  let start_x = (RIFT_W - total_w) / 2
  let y = (RIFT_H / 2) + 8

  if (idx < seq_len) {
    return {x: start_x + (idx * (tile + gap)) + (tile / 2), y, total_w}
  }

  return {x: start_x + (seq_len * (tile + gap)) + (space_w / 2), y, total_w}
}

// Render the neon holographic cipher bar and spinning geometric seal
function render_cipher(ctx, sim) {
  let cx = RIFT_W / 2
  let cy = (RIFT_H / 2) + 8
  let seq = sim.stages[Math.min(sim.stage, sim.stages.length - 1)]
  let need_space = sim.index >= seq.length

  // Rotating neon hex frames behind the code rail
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(sim.ring_angle)
  draw_neon_polygon(ctx, 0, 0, 148, 6, `rgba(166, 139, 250, 0.22)`, 1.5)
  ctx.rotate(-sim.ring_angle * 1.8)
  draw_neon_polygon(ctx, 0, 0, 114, 6, `rgba(94, 225, 245, 0.16)`, 1.2)
  ctx.restore()

  let shown_stage = Math.min(sim.stage + 1, sim.stages.length)
  let badge_color = sim.won
    ? `#4ade80`
    : sim.error_flash > 0.2
      ? `#ff5c6c`
      : need_space ? `#4ade80` : `#a68bfa`

  let badge_text = sim.won
    ? `SEALS SHATTERED  ·  UNLOCKED!`
    : need_space
      ? `SEAL ${shown_stage} / ${sim.stages.length}  ·  PRESS SPACE TO SHATTER`
      : `SEAL ${shown_stage} / ${sim.stages.length}  ·  INPUT DIRECTIONAL CODE`

  draw_neon_badge(ctx, cx, 82, badge_text, badge_color)

  // Holographic backing bar
  let total_w = cipher_tile_pos(seq.length, 0).total_w
  let rail_x = ((RIFT_W - total_w) / 2) - 20
  ctx.save()
  ctx.fillStyle = sim.stage_flash > 0.05
    ? hex_rgba(`#4ade80`, 0.08 + (sim.stage_flash * 0.22))
    : `rgba(11, 16, 30, 0.86)`

  ctx.strokeStyle = sim.error_flash > 0.2
    ? `rgba(255, 92, 108, 0.8)`
    : sim.stage_flash > 0.05
      ? hex_rgba(`#4ade80`, 0.45 + (sim.stage_flash * 0.5))
      : `rgba(166, 139, 250, 0.36)`

  ctx.lineWidth = 1.6
  draw_rounded_rect(ctx, rail_x, cy - 50, total_w + 40, 100, 16)
  ctx.fill()
  ctx.stroke()
  ctx.restore()

  // Directional arrow tiles
  for (let i = 0; i < seq.length; i++) {
    let dir = seq[i]
    let st = RIFT_DIR_STYLE[dir]
    let pos = cipher_tile_pos(seq.length, i)
    let done = i < sim.index
    let active = i === sim.index
    let pulse = active ? Math.sin(sim.t * 9) * 2.5 : 0
    let size = 60

    ctx.save()

    if (done || active) {
      ctx.shadowColor = done ? `#4ade80` : st.color
      ctx.shadowBlur = done ? 14 : 20
    }

    ctx.fillStyle = done
      ? `rgba(74, 222, 128, 0.24)`
      : active ? hex_rgba(st.color, 0.22) : `rgba(18, 25, 45, 0.92)`

    ctx.strokeStyle = done
      ? `#4ade80`
      : active ? `#ffffff` : hex_rgba(st.color, 0.55)

    ctx.lineWidth = active ? 2.6 : 1.6
    draw_rounded_rect(ctx, pos.x - (size / 2), pos.y - (size / 2) + pulse, size, size, 12)
    ctx.fill()
    ctx.stroke()

    ctx.fillStyle = done ? `#86efac` : active ? `#ffffff` : st.color
    ctx.font = `700 28px system-ui, sans-serif`
    ctx.textAlign = `center`
    ctx.textBaseline = `middle`
    ctx.fillText(st.label, pos.x, pos.y + 1 + pulse)
    ctx.restore()
  }

  // Final SPACE burst keycap
  let sp = cipher_tile_pos(seq.length, seq.length)
  let sp_pulse = need_space ? Math.sin(sim.t * 11) * 3 : 0
  ctx.save()

  if (need_space) {
    ctx.shadowColor = `#4ade80`
    ctx.shadowBlur = 24
  }

  ctx.fillStyle = need_space ? `rgba(74, 222, 128, 0.3)` : `rgba(18, 25, 45, 0.82)`
  ctx.strokeStyle = need_space ? `#ffffff` : `rgba(148, 163, 184, 0.35)`
  ctx.lineWidth = need_space ? 2.6 : 1.5
  draw_rounded_rect(ctx, sp.x - 46, sp.y - 30 + sp_pulse, 92, 60, 12)
  ctx.fill()
  ctx.stroke()

  ctx.fillStyle = need_space ? `#ffffff` : `rgba(148, 163, 184, 0.65)`
  ctx.font = `700 13px ui-monospace, SFMono-Regular, Menlo, monospace`
  ctx.textAlign = `center`
  ctx.textBaseline = `middle`
  ctx.fillText(`SPACE`, sp.x, sp.y + sp_pulse)
  ctx.restore()

  // Stage completion pips
  for (let i = 0; i < sim.stages.length; i++) {
    let px = cx + ((i - 0.5) * 36)
    let locked = i < sim.stage
    let cur = i === sim.stage
    ctx.save()
    ctx.fillStyle = locked ? `#4ade80` : cur ? `#a68bfa` : `rgba(148, 163, 184, 0.28)`

    if (locked || cur) {
      ctx.shadowColor = ctx.fillStyle
      ctx.shadowBlur = 10
    }

    draw_rounded_rect(ctx, px - 12, cy + 128, 24, 6, 3)
    ctx.fill()
    ctx.restore()
  }
}

// --- MINIGAME 3: PHASE LOCK (Neon Concentric Ring Locker) ---

// Build 3 glowing concentric neon rings with orbiting nodes to steer & lock into the top beam
function create_align_sim() {
  let specs = [
    {r: 122, color: `#5ee1f5`, base_speed: 1.55, dir: 1},
    {r: 86, color: `#a68bfa`, base_speed: 1.95, dir: -1},
    {r: 50, color: `#4ade80`, base_speed: 2.35, dir: 1},
  ]

  let rings = specs.map(spec => ({
    r: spec.r,
    color: spec.color,
    base_speed: spec.base_speed * spec.dir,
    // Start well clear of 12 o'clock (-PI/2) so the first frame isn't already aligned
    angle: (Math.PI / 2) + (-1.1 + (Math.random() * 2.2)),
    locked: false,
    flash: 0,
  }))

  return {
    t: 0,
    active: 0,
    rings,
    lives: 3,
    tolerance: 0.42,
    error_flash: 0,
    won: false,
  }
}

// Shortest signed angular distance between two radian angles
function angle_diff(a, b) {
  let d = (a - b) % (Math.PI * 2)

  if (d > Math.PI) {
    d -= Math.PI * 2
  }
  else if (d < -Math.PI) {
    d += Math.PI * 2
  }

  return d
}

// Advance concentric ring spins and player ← / → steering in Phase Lock
function tick_align(sim, dt) {
  sim.t += dt
  sim.error_flash = Math.max(0, sim.error_flash - (dt * 3))
  let steer = (rift_keys.right ? 1 : 0) - (rift_keys.left ? 1 : 0)

  for (let i = 0; i < sim.rings.length; i++) {
    let ring = sim.rings[i]
    ring.flash = Math.max(0, ring.flash - (dt * 2.6))

    if (ring.locked) {
      continue
    }

    if (i === sim.active) {
      // Holding ← / → smoothly overrides the spin so the player can line up the node with precision
      let vel = steer !== 0 ? steer * 3.15 : ring.base_speed
      ring.angle += vel * dt
    }
    else {
      ring.angle += ring.base_speed * 0.45 * dt
    }
  }
}

// Lock the active ring when Space is pressed inside the 12 o'clock alignment beam
function align_press(sim, key) {
  if (key !== `space`) {
    return
  }

  let ring = sim.rings[sim.active]

  if (!ring) {
    return
  }

  let cx = RIFT_W / 2
  let cy = (RIFT_H / 2) + 16
  let target = -Math.PI / 2
  let dist = Math.abs(angle_diff(ring.angle, target))

  if (dist <= sim.tolerance) {
    ring.angle = target
    ring.locked = true
    ring.flash = 1
    sim.active += 1
    spawn_rift_sparks(cx, cy - ring.r, ring.color, 18, 180)
    spawn_rift_pulse(cx, cy - ring.r, ring.color, 64)

    if (sim.active >= sim.rings.length) {
      sim.won = true
      App.finish_rift_trial(`win`)
      return
    }

    if (App.rift_tone) {
      App.rift_tone(`lock`)
    }
  }
  else {
    sim.lives -= 1
    sim.error_flash = 1
    trigger_rift_shake(9)
    let nx = cx + (Math.cos(ring.angle) * ring.r)
    let ny = cy + (Math.sin(ring.angle) * ring.r)
    spawn_rift_sparks(nx, ny, `#ff5c6c`, 16, 170)

    if (App.rift_tone) {
      App.rift_tone(`miss`)
    }

    if (sim.lives <= 0) {
      App.finish_rift_trial(`fail`, `align`)
    }
  }
}

// Render the 3 glowing concentric neon rings, top alignment beam, and reactor core
function render_align(ctx, sim) {
  let cx = RIFT_W / 2
  let cy = (RIFT_H / 2) + 16
  let target = -Math.PI / 2
  let active_ring = sim.rings[sim.active]
  let aligned_now = Boolean(active_ring && (Math.abs(angle_diff(active_ring.angle, target)) <= sim.tolerance))

  let badge_color = sim.won
    ? `#4ade80`
    : sim.error_flash > 0.2
      ? `#ff5c6c`
      : aligned_now ? `#fde047` : active_ring?.color || `#4ade80`

  let badge_text = sim.won
    ? `ALL RINGS LOCKED  ·  UNLOCKED!`
    : aligned_now
      ? `RING ${sim.active + 1} / 3 ALIGNED  ·  PRESS SPACE!`
      : `RING ${Math.min(sim.active + 1, 3)} / 3  ·  ALIGN NODE INTO TOP BEAM`

  draw_neon_badge(ctx, cx, 72, badge_text, badge_color)

  // Glowing 12 o'clock alignment beam zone
  ctx.save()
  let beam_color = aligned_now ? `#fde047` : `#5ee1f5`
  ctx.fillStyle = hex_rgba(beam_color, aligned_now ? 0.2 : 0.08)
  ctx.beginPath()
  ctx.moveTo(cx, cy)
  ctx.arc(cx, cy, 148, target - sim.tolerance, target + sim.tolerance)
  ctx.closePath()
  ctx.fill()

  ctx.strokeStyle = hex_rgba(beam_color, aligned_now ? 0.9 : 0.45)
  ctx.lineWidth = aligned_now ? 2.4 : 1.4
  ctx.beginPath()
  ctx.moveTo(cx, cy - 22)
  ctx.lineTo(cx, cy - 150)
  ctx.stroke()

  // Crisp top target marker chevron
  ctx.fillStyle = beam_color
  ctx.shadowColor = beam_color
  ctx.shadowBlur = aligned_now ? 16 : 8
  ctx.beginPath()
  ctx.moveTo(cx, cy - 144)
  ctx.lineTo(cx - 7, cy - 156)
  ctx.lineTo(cx + 7, cy - 156)
  ctx.closePath()
  ctx.fill()
  ctx.restore()

  // Concentric neon rings + glowing orbiting energy nodes
  for (let i = 0; i < sim.rings.length; i++) {
    let ring = sim.rings[i]
    let is_active = i === sim.active
    let ring_color = ring.locked ? `#4ade80` : ring.color

    ctx.save()
    ctx.strokeStyle = ring.locked
      ? `rgba(74, 222, 128, 0.72)`
      : is_active ? hex_rgba(ring_color, 0.55) : hex_rgba(ring_color, 0.2)

    ctx.lineWidth = is_active ? 3 : 2
    ctx.beginPath()
    ctx.arc(cx, cy, ring.r, 0, Math.PI * 2)
    ctx.stroke()

    // Glowing arc around the orbiting node
    let arc_span = is_active ? 0.34 : 0.24
    ctx.shadowColor = ring_color
    ctx.shadowBlur = is_active ? 20 : 10
    ctx.strokeStyle = is_active && aligned_now ? `#fde047` : ring_color
    ctx.lineWidth = is_active ? 6 : 4
    ctx.lineCap = `round`
    ctx.beginPath()
    ctx.arc(cx, cy, ring.r, ring.angle - arc_span, ring.angle + arc_span)
    ctx.stroke()

    // Bright node head
    let nx = cx + (Math.cos(ring.angle) * ring.r)
    let ny = cy + (Math.sin(ring.angle) * ring.r)
    ctx.fillStyle = `#ffffff`
    ctx.beginPath()
    ctx.arc(nx, ny, is_active ? 5.5 : 4, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  // Center lock core
  ctx.save()
  ctx.shadowColor = badge_color
  ctx.shadowBlur = 18
  ctx.fillStyle = `rgba(10, 15, 28, 0.95)`
  ctx.strokeStyle = badge_color
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(cx, cy, 18, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()

  ctx.fillStyle = badge_color
  ctx.font = `700 12px ui-monospace, SFMono-Regular, Menlo, monospace`
  ctx.textAlign = `center`
  ctx.textBaseline = `middle`
  ctx.fillText(`${sim.active}/3`, cx, cy + 1)
  ctx.restore()

  draw_lives_pips(ctx, cx, cy + 158, sim.lives, 3, `#4ade80`)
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

// Draw a neon polygon outline (used for decorative holographic hex rings)
function draw_neon_polygon(ctx, cx, cy, r, sides, color, width) {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.beginPath()

  for (let i = 0; i <= sides; i++) {
    let a = (i / sides) * Math.PI * 2
    let x = cx + (Math.cos(a) * r)
    let y = cy + (Math.sin(a) * r)

    if (i === 0) {
      ctx.moveTo(x, y)
    }
    else {
      ctx.lineTo(x, y)
    }
  }

  ctx.stroke()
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

// Draw remaining attempts/shields pips along the bottom of a minigame
function draw_lives_pips(ctx, cx, y, lives, max_lives, color) {
  let gap = 26
  let start_x = cx - (((max_lives - 1) * gap) / 2)

  for (let i = 0; i < max_lives; i++) {
    let alive = i < lives
    let x = start_x + (i * gap)
    ctx.save()

    if (alive) {
      ctx.shadowColor = color
      ctx.shadowBlur = 10
      ctx.fillStyle = color
    }
    else {
      ctx.fillStyle = `rgba(255, 92, 108, 0.25)`
    }

    draw_rounded_rect(ctx, x - 8, y - 3, 16, 6, 3)
    ctx.fill()
    ctx.restore()
  }
}

// Render the dark-space neon grid + starfield background shared by all 3 minigames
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
  let pad_top = els.top?.offsetHeight || 0
  let pad_bottom = els.bottom?.offsetHeight || 0
  let avail_h = Math.max(120, h - pad_top - pad_bottom)
  let scale = Math.min(w / RIFT_W, avail_h / RIFT_H)
  let ox = (w - (RIFT_W * scale)) / 2
  let oy = pad_top + ((avail_h - (RIFT_H * scale)) / 2)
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

  if (s.game === `echo`) {
    render_echo(ctx, s.sim)
  }
  else if (s.game === `cipher`) {
    render_cipher(ctx, s.sim)
  }
  else {
    render_align(ctx, s.sim)
  }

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
