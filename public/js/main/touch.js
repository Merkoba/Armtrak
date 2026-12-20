// Touch controls for phones and tablets: a floating joystick on the left half of the arena
// and Fire / Boost / Reverse / Self-Destruct buttons on the right. Everything here only
// drives the same input flags the keyboard sets (App.left_arrow, App.fire_press...), so the
// server can't tell both apart and no rule changes. While spectating, the same touches pan
// (one finger), zoom (pinch) and reset (double tap) the camera instead.

// How far the knob travels from the center of the stick, in CSS pixels
const TOUCH_STICK_RADIUS = 52

// Stick travel (0 to 1) below which it does nothing, so a resting thumb doesn't steer
const TOUCH_STICK_DEADZONE = 0.2

// Stick travel (0 to 1) from which the ship also thrusts. Below it the ship only turns
const TOUCH_STICK_THRUST = 0.6

// Degrees off the stick's direction at which the ship starts turning, and at which it stops.
// Starting takes a bit more than one turn step (about 3 degrees) so the smallest correction
// can't overshoot into another one, and the gap between both keeps it from flickering
const TOUCH_TURN_START = 4
const TOUCH_TURN_STOP = 1.5

// Steering lag: seconds between sending a turn and the server having applied it in what
// it sends back. The heading is predicted that far ahead, or the ship would overshoot and
// wobble on slow connections. This is the first guess, the real value is measured while
// playing (within these limits), moving up faster than down since too low is what wobbles
const TOUCH_STEER_LAG = 0.12
const TOUCH_MIN_STEER_LAG = 0.02
const TOUCH_MAX_STEER_LAG = 0.5
const TOUCH_LAG_BLEND_UP = 0.5
const TOUCH_LAG_BLEND_DOWN = 0.25

// Seconds of our own turning that are remembered to predict the heading and measure the lag
const TOUCH_TURN_MEMORY = 0.8

// The ship counts as still turning if its rotation changed in the last
// two network updates or so. This is also the most a rotation can be out of date
const TOUCH_SETTLE_TIME = 0.11

// Stick directions closer than this many degrees are the same aim (a correction, not a new order)
const TOUCH_SAME_AIM = 20

// A touch that moved less than this many pixels is a tap, not a drag
const TOUCH_TAP_SLOP = 10

// Two taps within this many milliseconds reset the camera
const TOUCH_DOUBLE_TAP_DELAY = 300

// The finger holding the stick: {id, origin_x, origin_y, x, y} in client coordinates
let touch_stick = null

// Current turn direction given by the stick: -1 left, 0 none, 1 right
let touch_turn = 0

// The last direction it turned, and where the stick pointed when that turn started
let touch_last_turn = 0
let touch_turn_angle = 0

// Our recent turning as it reaches the server: [{start, end, rate}] in seconds and
// degrees per second (negative is left). The last one has no end while it is going
let touch_turns = []

// The last change seen in the ship's rotation: {rotation, time, dir}
let touch_seen = null

// Measured steering lag in seconds
let touch_lag = TOUCH_STEER_LAG

// A turn waiting to show up in the ship's rotation, to measure the lag: {time, dir}
let touch_lag_probe = null

// Input flags kept on by a held button (Boost, Reverse)
let touch_held = {}

// Buttons, to release them all when the controls get blocked
let touch_buttons = []

// Fingers on the arena while spectating: pointer id -> {x, y}
let touch_camera = new Map()

// The spectator camera gesture in progress
let touch_gesture = null

let touch_last_tap = 0

// Current steering lag estimate in seconds
App.get_touch_lag = () => {
  return touch_lag
}

// Whether the touch interface is showing (a finger was the last thing used)
App.touch_active = () => {
  return DOM.el(`#main`).classList.contains(`touch`)
}

// Compass angle of a stick offset in screen pixels, in the ship's convention (0 up, 90 right)
App.touch_stick_angle = (dx, dy) => {
  return App.normalize_angle(Math.atan2(dx, -dy) * 180 / Math.PI)
}

// Read the stick: whether it is pushed enough to steer, to thrust, and where it points
App.touch_stick_state = (dx, dy) => {
  let force = Math.min(1, Math.hypot(dx, dy) / TOUCH_STICK_RADIUS)

  return {
    active: force >= TOUCH_STICK_DEADZONE,
    thrust: force >= TOUCH_STICK_THRUST,
    angle: App.touch_stick_angle(dx, dy),
  }
}

// Which way to turn (-1 left, 0 none, 1 right) to bring a heading to the desired angle.
// 'current' is the direction already being turned: a turn in progress keeps going
// until it is nearly aligned, while a new one only starts when clearly off
App.touch_turn_dir = (heading, desired, current = 0) => {
  let diff = App.angle_diff(heading, desired)
  let dir = diff > 0 ? 1 : -1
  let threshold = dir === current ? TOUCH_TURN_STOP : TOUCH_TURN_START

  if (Math.abs(diff) <= threshold) {
    return 0
  }

  return dir
}

// Degrees turned by our own input between two moments (seconds). Asked for the time the
// server hasn't shown yet, this is how far the ship's real heading is from the reported one
App.touch_turned = (turns, since, now) => {
  let total = 0

  for (let turn of turns) {
    let start = Math.max(turn.start, since)
    let end = Math.min(turn.end ?? now, now)

    if (end > start) {
      total += turn.rate * (end - start)
    }
  }

  return total
}

// Blend a new lag measurement (seconds) into the current estimate, within sane limits
App.touch_blend_lag = (lag, sample) => {
  let weight = sample > lag ? TOUCH_LAG_BLEND_UP : TOUCH_LAG_BLEND_DOWN
  let blended = lag + ((sample - lag) * weight)
  return Math.max(TOUCH_MIN_STEER_LAG, Math.min(blended, TOUCH_MAX_STEER_LAG))
}

// Keep track of the rotation the server reports: when it last changed and which way.
// A turn of ours finally showing up there tells how long the steering lag is
App.watch_touch_rotation = (now) => {
  let rotation = App.ship.rotation

  if (!touch_seen) {
    touch_seen = {rotation, time: 0, dir: 0}
    return
  }

  if (rotation === touch_seen.rotation) {
    return
  }

  let dir = App.angle_diff(touch_seen.rotation, rotation) > 0 ? 1 : -1
  touch_seen = {rotation, time: now, dir}

  // Updates come in network frames, so on average the turn was applied half a frame earlier
  if (touch_lag_probe && (dir === touch_lag_probe.dir)) {
    let sample = now - touch_lag_probe.time - (0.5 / App.vars.network_fps)
    touch_lag = App.touch_blend_lag(touch_lag, sample)
    touch_lag_probe = null
  }
}

// Which way the stick wants to turn right now, from the heading the ship
// will have once everything already sent has been applied by the server
App.get_touch_turn = (angle, now) => {
  // What the server last reported includes our turning up to one lag before that report
  let age = Math.min(now - touch_seen.time, TOUCH_SETTLE_TIME)
  let unseen = App.touch_turned(touch_turns, now - age - touch_lag, now)
  let turn = App.touch_turn_dir(App.ship.rotation + unseen, angle, touch_turn)

  if (!turn || (turn === touch_turn)) {
    return turn
  }

  let same_aim = Math.abs(App.angle_diff(touch_turn_angle, angle)) < TOUCH_SAME_AIM
  let settling = (now - touch_seen.time) < TOUCH_SETTLE_TIME

  // Correcting an overshoot waits until the ship is seen to stop turning. The prediction
  // may be off (lag still being measured) and chasing it both ways is what makes a ship wobble
  if ((turn === -touch_last_turn) && same_aim && settling) {
    return 0
  }

  touch_last_turn = turn
  touch_turn_angle = angle
  return turn
}

// Remember this frame's turning, in the direction the ship really turns
App.record_touch_turn = (real_turn, now) => {
  let step = App.ship.speed ? App.vars.rotation_step_moving : App.vars.rotation_step
  let rate = real_turn * step * App.vars.simulation_fps
  let last = touch_turns.at(-1)
  let current = last && (last.end === undefined) ? last : null

  if (touch_lag_probe && ((now - touch_lag_probe.time) > 1)) {
    // It never turned (destroyed, frozen...), not a measurement
    touch_lag_probe = null
  }

  if (!current || (current.rate !== rate)) {
    if (current) {
      current.end = now
    }

    if (rate) {
      // Only a turn with nothing else going the same way can be timed: the ship
      // starting to rotate that way can then only be this turn arriving
      let dir = Math.sign(rate)
      let clean = !touch_turns.some(turn => Math.sign(turn.rate) === dir)

      if (clean && !touch_lag_probe) {
        touch_lag_probe = {time: now, dir}
      }

      touch_turns.push({start: now, rate})
    }
  }

  touch_turns = touch_turns.filter(turn => (turn.end === undefined) || (turn.end > (now - TOUCH_TURN_MEMORY)))
}

// Ship controls stay off in the same situations the keyboard's are:
// spectating, or while a window, the board, the laser picker or a warp rift is open
App.touch_blocked = () => {
  return !App.started || !App.joined || NeedContext.open ||
    App.any_modal_open() || App.video_open() || App.laser_picker_open() ||
    App.rift_open() || App.board_open()
}

// Set one of the input flags, marking activity when it changes so it gets sent
App.set_touch_flag = (prop, value) => {
  if (App[prop] !== value) {
    App[prop] = value
    App.activity = true
  }
}

// Called every frame: turn the stick's direction into left / right / thrust flags
App.update_touch = () => {
  // Any button counts, not just the ones that keep a flag on: Fire held on its own
  // also has to be let go (without shooting) when a window opens
  let holding = touch_buttons.some(button => button.pressed())

  if (!touch_stick && !holding && !touch_turns.length) {
    return
  }

  if (App.touch_blocked()) {
    App.release_touch()
    return
  }

  let now = performance.now() / 1000
  let turn = 0
  let thrust = false

  // A destroyed or hidden ship can't be steered, and what it does isn't worth tracking
  let ready = App.ship_ready() && App.ship.visible

  if (ready) {
    App.watch_touch_rotation(now)
  }
  else {
    touch_turns = []
    touch_lag_probe = null
  }

  if (touch_stick && ready) {
    let stick = App.touch_stick_state(touch_stick.x - touch_stick.origin_x, touch_stick.y - touch_stick.origin_y)

    if (stick.active) {
      turn = App.get_touch_turn(stick.angle, now)
      thrust = stick.thrust
    }
  }

  // A confused ship turns the opposite way, so that's what gets remembered.
  // The stick isn't corrected for it: confusion sends you away from where you point
  if (ready) {
    App.record_touch_turn(App.ship.confused ? -turn : turn, now)
  }

  touch_turn = turn

  // Written every frame while held, so they come back after a respawn or a window clears them
  if (touch_stick) {
    App.set_touch_flag(`left_arrow`, turn < 0)
    App.set_touch_flag(`right_arrow`, turn > 0)
    App.set_touch_flag(`up_arrow`, thrust)
  }

  for (let prop in touch_held) {
    App.set_touch_flag(prop, true)
  }
}

// Let go of everything the touch controls are holding
App.release_touch = () => {
  App.end_touch_stick()

  for (let button of touch_buttons) {
    button.cancel()
  }

  touch_held = {}
  touch_turns = []
  touch_lag_probe = null
  touch_camera.clear()
  touch_gesture = null
}

// Put the stick under the finger, relative to the controls layer
App.render_touch_stick = () => {
  let els = App.touch_els
  let rect = els.root.getBoundingClientRect()
  let dx = touch_stick.x - touch_stick.origin_x
  let dy = touch_stick.y - touch_stick.origin_y
  els.stick.style.left = `${touch_stick.origin_x - rect.left}px`
  els.stick.style.top = `${touch_stick.origin_y - rect.top}px`
  els.knob.style.transform = `translate(${dx}px, ${dy}px)`
}

App.start_touch_stick = (e) => {
  if (touch_stick || App.touch_blocked()) {
    return
  }

  touch_stick = {
    id: e.pointerId,
    origin_x: e.clientX,
    origin_y: e.clientY,
    x: e.clientX,
    y: e.clientY,
  }

  // Steering means the player is done typing, this also closes the on-screen keyboard
  DOM.el(`#chat_input`).blur()
  App.touch_els.stick.classList.add(`active`)
  App.render_touch_stick()
}

App.move_touch_stick = (e) => {
  touch_stick.x = e.clientX
  touch_stick.y = e.clientY
  let dx = touch_stick.x - touch_stick.origin_x
  let dy = touch_stick.y - touch_stick.origin_y
  let distance = Math.hypot(dx, dy)

  // The stick follows a thumb that goes past its edge, so changing
  // direction never needs a long trip back across the whole stick
  if (distance > TOUCH_STICK_RADIUS) {
    let excess = (distance - TOUCH_STICK_RADIUS) / distance
    touch_stick.origin_x += dx * excess
    touch_stick.origin_y += dy * excess
  }

  App.render_touch_stick()
}

// Release the stick and the movement flags it was holding
App.end_touch_stick = () => {
  if (!touch_stick) {
    return
  }

  touch_stick = null
  touch_turn = 0
  App.set_touch_flag(`left_arrow`, false)
  App.set_touch_flag(`right_arrow`, false)
  App.set_touch_flag(`up_arrow`, false)
  let els = App.touch_els
  els.stick.classList.remove(`active`)
  els.stick.style.left = ``
  els.stick.style.top = ``
  els.knob.style.transform = ``
}

// Distance between the two fingers of a pinch
App.touch_pinch_distance = () => {
  let [a, b] = [...touch_camera.values()]
  return Math.hypot(a.x - b.x, a.y - b.y)
}

// A finger landed on the arena while spectating: one drags the camera, two pinch to zoom
App.start_touch_camera = (e) => {
  touch_camera.set(e.pointerId, {x: e.clientX, y: e.clientY})

  if (touch_camera.size === 1) {
    touch_gesture = {start_x: e.clientX, start_y: e.clientY, moved: false, panned: false}
  }
  else if ((touch_camera.size === 2) && touch_gesture) {
    touch_gesture.moved = true
    touch_gesture.pinch_distance = App.touch_pinch_distance()
    touch_gesture.pinch_width = App.view.width
  }
}

App.move_touch_camera = (e) => {
  let point = touch_camera.get(e.pointerId)

  if (!point || !touch_gesture) {
    return
  }

  let dx = e.clientX - point.x
  let dy = e.clientY - point.y

  if (touch_camera.size === 1) {
    let travel = Math.hypot(e.clientX - touch_gesture.start_x, e.clientY - touch_gesture.start_y)

    // Don't take the camera away from the spectator follow over a simple tap
    if (!touch_gesture.moved && (travel < TOUCH_TAP_SLOP)) {
      return
    }

    touch_gesture.moved = true
    touch_gesture.panned = true
    App.camera_dragging = true
    App.pan_stage(dx, dy)
  }

  point.x = e.clientX
  point.y = e.clientY

  if ((touch_camera.size === 2) && touch_gesture.pinch_distance) {
    let distance = Math.max(1, App.touch_pinch_distance())
    let width = Math.round(touch_gesture.pinch_width * touch_gesture.pinch_distance / distance)
    App.zoom_stage(Math.max(App.min_view_width, Math.min(width, App.max_view_width)))
  }
}

App.end_touch_camera = (e) => {
  if (!touch_camera.delete(e.pointerId) || !touch_gesture) {
    return
  }

  if (touch_camera.size > 0) {
    return
  }

  let gesture = touch_gesture
  touch_gesture = null

  // Same as the end of a mouse drag: the camera stays where the spectator left it
  if (gesture.panned) {
    App.camera_dragging = false
    App.last_drag_time = Date.now()
  }

  if (gesture.moved) {
    return
  }

  // A tap on an image's thread badge opens the thread
  if (App.click_image_badge(gesture.start_x, gesture.start_y)) {
    touch_last_tap = 0
    return
  }

  let now = Date.now()

  // Double tap, the touch version of the middle click
  if ((now - touch_last_tap) < TOUCH_DOUBLE_TAP_DELAY) {
    touch_last_tap = 0
    App.reset_stage()
    return
  }

  touch_last_tap = now
}

// Create a hold button. on_down returns false if the press was refused,
// on_cancel is used instead of on_up when the controls get blocked mid-press
App.make_touch_button = (args) => {
  let el = DOM.create(`div`, `touch_btn`, args.id)
  el.textContent = args.text
  let pointer = null

  let release = (action) => {
    pointer = null
    el.classList.remove(`active`)
    action()
  }

  DOM.ev(el, `pointerdown`, (e) => {
    e.preventDefault()

    if ((pointer !== null) || App.touch_blocked() || (args.on_down() === false)) {
      return
    }

    pointer = e.pointerId
    el.setPointerCapture(pointer)
    el.classList.add(`active`)
  })

  let on_pointer_end = (e) => {
    if (e.pointerId === pointer) {
      release(args.on_up)
    }
  }

  DOM.ev(el, `pointerup`, on_pointer_end)
  DOM.ev(el, `pointercancel`, on_pointer_end)

  // A long press must not open the browser's menu
  DOM.ev(el, `contextmenu`, (e) => {
    e.preventDefault()
  })

  touch_buttons.push({
    pressed: () => pointer !== null,
    cancel: () => {
      if (pointer !== null) {
        release(args.on_cancel || args.on_up)
      }
    },
  })

  return el
}

// Create a button that keeps an input flag on while held
App.make_touch_hold_button = (id, text, prop) => {
  let release = () => {
    delete touch_held[prop]
    App.set_touch_flag(prop, false)
  }

  return App.make_touch_button({
    id,
    text,
    on_down: () => {
      touch_held[prop] = true
      App.set_touch_flag(prop, true)
    },
    on_up: release,
  })
}

// Build the controls layer over the arena
App.make_touch_controls = () => {
  let root = DOM.create(`div`, ``, `touch_controls`)
  let stick = DOM.create(`div`, ``, `touch_stick`)
  let knob = DOM.create(`div`, ``, `touch_knob`)
  stick.append(knob)
  let buttons = DOM.create(`div`, ``, `touch_buttons`)

  let fire = App.make_touch_button({
    id: `touch_fire`,
    text: `Fire`,
    on_down: () => {
      App.press_fire()
      App.activity = true
    },
    on_up: () => {
      App.release_fire()
      App.activity = true
    },
    // Blocked mid-press (a window opened): drop the charge without shooting
    on_cancel: () => {
      App.fire_press = false
      App.cancel_laser_charge()
      App.activity = true
    },
  })

  let destruct = App.make_touch_button({
    id: `touch_destruct`,
    text: `Destruct`,
    on_down: () => {
      App.hold_self_destruct()
    },
    on_up: () => {
      App.release_self_destruct()
    },
  })

  let boost = App.make_touch_hold_button(`touch_boost`, `Boost`, `shift_press`)
  let reverse = App.make_touch_hold_button(`touch_reverse`, `Rev`, `down_arrow`)
  buttons.append(destruct, boost, reverse, fire)
  root.append(stick, buttons)
  App.touch_els = {root, stick, knob}
  return root
}

App.setup_touch = () => {
  let main = DOM.el(`#main`)
  let container = DOM.el(`#canvas_container`)
  container.append(App.make_touch_controls())

  if (window.matchMedia(`(pointer: coarse)`).matches) {
    main.classList.add(`touch`)
  }

  // Show the controls for whoever uses a finger and hide them for a mouse,
  // so a laptop with a touch screen gets the right interface either way
  DOM.ev(document, `pointerdown`, (e) => {
    if (e.pointerType === `touch`) {
      main.classList.add(`touch`)
    }
    else if (e.pointerType === `mouse`) {
      main.classList.remove(`touch`)
    }
  }, true)

  DOM.ev(container, `pointerdown`, (e) => {
    if (e.pointerType !== `touch`) {
      return
    }

    // The chat drawer of small screens closes when going back to the arena
    main.classList.remove(`sidebar_open`)

    // Buttons take care of their own presses, and the overlays keep their clicks
    if (e.target.closest(`.touch_btn, #leaderboard, #kill_feed`)) {
      return
    }

    if (!App.joined) {
      // Prevented so the browser doesn't also send mouse events to the mouse drag code
      e.preventDefault()
      App.start_touch_camera(e)
      return
    }

    let rect = container.getBoundingClientRect()

    // The left half belongs to the stick, the right half to the buttons
    if (e.clientX < (rect.left + (rect.width / 2))) {
      e.preventDefault()
      App.start_touch_stick(e)
    }
  })

  DOM.ev(container, `pointermove`, (e) => {
    if (touch_stick && (e.pointerId === touch_stick.id)) {
      App.move_touch_stick(e)
    }
    else {
      App.move_touch_camera(e)
    }
  })

  let on_pointer_end = (e) => {
    if (touch_stick && (e.pointerId === touch_stick.id)) {
      App.end_touch_stick()
    }
    else {
      App.end_touch_camera(e)
    }
  }

  DOM.ev(container, `pointerup`, on_pointer_end)
  DOM.ev(container, `pointercancel`, on_pointer_end)

  // Like keys held while switching windows, held touches never get their release
  DOM.ev(window, `blur`, () => {
    App.release_touch()
  })

  DOM.ev(`#chat_button`, `click`, () => {
    main.classList.toggle(`sidebar_open`)
  })
}
