// Touch controls: stick reading, the turn decision, and the steering loop on slow connections
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const fs = require(`fs`)
const path = require(`path`)
const vm = require(`vm`)
const root = path.join(__dirname, `..`)

const TICK = 1 / 60
const TURN_STEP = 3.3
const NETWORK_TICKS = 3

// Load touch.js (and the shared angle helpers) without a browser, with a clock the test controls
function load_touch() {
  let clock = {now: 0}
  let element = {blur() {}, classList: {add() {}, remove() {}}, style: {}}

  let App = {
    vars: {rotation_step: 2.8, rotation_step_moving: TURN_STEP, simulation_fps: 60, network_fps: 20},
    ship: {rotation: 0, speed: 1, visible: true, confused: false},
    ship_ready: () => true,
    left_arrow: false,
    right_arrow: false,
    up_arrow: false,
  }

  let context = vm.createContext({
    App,
    Math,
    Map,
    Object,
    DOM: {el: () => element},
    performance: {now: () => clock.now * 1000},
  })

  for (let file of [`public/js/shared/shared.js`, `public/js/main/touch.js`]) {
    vm.runInContext(fs.readFileSync(path.join(root, file), `utf8`), context)
  }

  // Only the steering is under test, not the windows that block it or the stick's drawing
  App.touch_blocked = () => false
  App.touch_els = {root: {getBoundingClientRect: () => ({left: 0, top: 0})}, stick: element, knob: element}
  return {App, clock}
}

// Signed difference between two angles, in [-180, 180)
function angle_error(from, to) {
  return ((to - from + 540) % 360) - 180
}

// Fly a ship with the stick through a fake server that is 'lag' seconds away (round trip):
// inputs take half of it to arrive, and the rotation is reported back every network tick
// and takes the other half. Returns how it went once the stick was held for 'seconds'
function fly(lag, stick, seconds, setup) {
  let {App, clock} = load_touch()
  let server = {rotation: 0, left: false, right: false}
  let to_server = []
  let to_client = []
  let sent = {left: false, right: false}
  let turns = []
  let last_dir = 0
  let reversals = 0

  if (setup) {
    setup(App)
  }

  App.start_touch_stick({pointerId: 1, clientX: 100, clientY: 100})
  App.move_touch_stick({pointerId: 1, clientX: 100 + stick.dx, clientY: 100 + stick.dy})
  let ticks = Math.round(seconds / TICK)

  for (let tick = 0; tick < ticks; tick++) {
    clock.now = tick * TICK

    while (to_server.length && (to_server[0].at <= clock.now)) {
      Object.assign(server, to_server.shift().flags)
    }

    let turn = (server.right ? 1 : 0) - (server.left ? 1 : 0)
    server.rotation = (server.rotation + ((App.ship.confused ? -turn : turn) * TURN_STEP) + 360) % 360

    if ((tick % NETWORK_TICKS) === 0) {
      to_client.push({at: clock.now + (lag / 2), rotation: server.rotation})
    }

    while (to_client.length && (to_client[0].at <= clock.now)) {
      App.ship.rotation = to_client.shift().rotation
    }

    App.update_touch()

    if ((App.left_arrow !== sent.left) || (App.right_arrow !== sent.right)) {
      sent = {left: App.left_arrow, right: App.right_arrow}
      to_server.push({at: clock.now + (lag / 2), flags: sent})
    }

    let dir = (App.right_arrow ? 1 : 0) - (App.left_arrow ? 1 : 0)
    turns.push(dir)

    if (dir && last_dir && (dir !== last_dir)) {
      reversals += 1
    }

    last_dir = dir || last_dir
  }

  let last_second = turns.slice(-60)

  return {
    App,
    rotation: server.rotation,
    reversals,
    settled: last_second.every(dir => dir === 0),
    lag: App.get_touch_lag(),
  }
}

test(`the stick points like the ship's rotation: up is 0, right is 90`, () => {
  let {App} = load_touch()
  assert.equal(App.touch_stick_angle(0, -10), 0)
  assert.equal(App.touch_stick_angle(10, 0), 90)
  assert.equal(App.touch_stick_angle(0, 10), 180)
  assert.equal(App.touch_stick_angle(-10, 0), 270)
  assert.equal(App.touch_stick_angle(10, -10), 45)
})

test(`a resting thumb does nothing, a small push only turns, a full push also thrusts`, () => {
  let {App} = load_touch()
  let rest = App.touch_stick_state(3, 3)
  let half = App.touch_stick_state(20, 0)
  let full = App.touch_stick_state(60, 0)
  assert.equal(rest.active, false)
  assert.equal(half.active, true)
  assert.equal(half.thrust, false)
  assert.equal(full.active, true)
  assert.equal(full.thrust, true)
})

test(`turning starts when clearly off, keeps going until nearly aligned, and takes the short way`, () => {
  let {App} = load_touch()
  assert.equal(App.touch_turn_dir(0, 90), 1)
  assert.equal(App.touch_turn_dir(0, 270), -1)

  // Across the 0 / 360 seam
  assert.equal(App.touch_turn_dir(350, 10), 1)
  assert.equal(App.touch_turn_dir(10, 350), -1)

  // 3 degrees off: not enough to start, but a turn already going that way continues
  assert.equal(App.touch_turn_dir(87, 90), 0)
  assert.equal(App.touch_turn_dir(87, 90, 1), 1)
  assert.equal(App.touch_turn_dir(89, 90, 1), 0)

  // Slightly past the target while turning right: stop, don't flip left
  assert.equal(App.touch_turn_dir(92, 90, 1), 0)
})

test(`turned degrees only count the part of each turn inside the time asked for`, () => {
  let {App} = load_touch()

  let turns = [
    {start: 0, end: 1, rate: 100},
    {start: 2, end: 3, rate: -100},
    {start: 4, rate: 100},
  ]

  assert.equal(App.touch_turned(turns, 0, 5), 100)
  assert.equal(App.touch_turned(turns, 0.5, 2.5), 0)
  assert.equal(App.touch_turned(turns, 2.5, 4.5), 0)
  assert.equal(App.touch_turned(turns, 4.25, 4.5), 25)
  assert.equal(App.touch_turned(turns, 10, 11), 100)
})

test(`the lag estimate moves up faster than down and stays within limits`, () => {
  let {App} = load_touch()
  let up = App.touch_blend_lag(0.1, 0.3) - 0.1
  let down = 0.3 - App.touch_blend_lag(0.3, 0.1)
  assert.ok(up > down)
  assert.ok(App.touch_blend_lag(0.4, 5) <= 0.5)
  assert.ok(App.touch_blend_lag(0.05, -1) >= 0.02)
})

for (let lag of [0, 0.15, 0.3]) {
  test(`holding the stick right settles the ship facing right with ${lag * 1000}ms of lag`, () => {
    let result = fly(lag, {dx: 50, dy: 0}, 4)
    let error = Math.abs(angle_error(result.rotation, 90))
    assert.ok(error <= 5, `ended ${error.toFixed(1)} degrees off`)
    assert.ok(result.settled, `still turning at the end`)

    // It may overshoot once while the lag is unknown, but it must not keep swinging
    assert.ok(result.reversals <= 2, `reversed ${result.reversals} times`)
  })
}

test(`the lag is measured from how long turns take to show up`, () => {
  let slow = fly(0.3, {dx: 50, dy: 0}, 4)
  let fast = fly(0, {dx: 50, dy: 0}, 4)
  assert.ok(Math.abs(slow.lag - 0.3) < 0.08, `measured ${slow.lag.toFixed(3)}`)
  assert.ok(fast.lag < 0.1, `measured ${fast.lag.toFixed(3)}`)
})

test(`a full push thrusts and releasing the stick lets go of every flag`, () => {
  let {App} = fly(0, {dx: 0, dy: -50}, 0.5)
  assert.equal(App.up_arrow, true)
  App.end_touch_stick()
  assert.equal(App.up_arrow, false)
  assert.equal(App.left_arrow, false)
  assert.equal(App.right_arrow, false)
})

test(`a confused ship is not corrected by the stick: it ends up facing away`, () => {
  let result = fly(0.1, {dx: 50, dy: 0}, 4, (App) => {
    App.ship.confused = true
  })

  let error = Math.abs(angle_error(result.rotation, 90))
  assert.ok(error > 90, `ended only ${error.toFixed(1)} degrees off`)
})
