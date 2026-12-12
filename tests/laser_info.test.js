// Laser info modal metadata, cycling, and keyboard browsing checks
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const fs = require(`fs`)
const path = require(`path`)
const vm = require(`vm`)
const {create_game, root} = require(`./helpers/game`)

// Load laser_info.js in a minimal browser-like sandbox
function load_laser_info() {
  let App = {
    ship: {laser_type: `double`, model: 5},
    laser_name: (type) => type.charAt(0).toUpperCase() + type.slice(1),
  }

  let context = vm.createContext({
    App,
    DOM: {el: () => null, els: () => [], ev: () => {}},
    Math,
    Map,
    Array,
    Number,
    parseInt,
    performance: {now: () => 0},
    window: {},
  })

  let source = fs.readFileSync(path.join(root, `public/js/main/laser_info.js`), `utf8`)
  vm.runInContext(source, context)
  return App
}

test(`every server laser type has complete modal metadata and order entry`, () => {
  let {App: server} = create_game()
  let client = load_laser_info()
  let server_types = Object.keys(server.Laser.types).sort()
  let info_types = Object.keys(client.laser_info).sort()
  let order_types = Array.from(client.laser_info_order).sort()

  assert.deepEqual(info_types, server_types)
  assert.deepEqual(order_types, server_types)

  for (let type of server_types) {
    let info = client.laser_info[type]
    assert.match(info.color, /^#[0-9a-f]{6}$/i, `${type} color should be hex`)
    assert.ok(info.category && info.tagline && info.description && info.tip, `${type} missing text`)
    assert.equal(info.stats.length, 4, `${type} should have 4 stat tiles`)
    assert.equal(typeof info.still_time, `number`, `${type} missing still_time`)
  }
})

test(`step_laser_info wraps cleanly around both ends of the arsenal`, () => {
  let App = load_laser_info()
  let selected = []

  App.set_laser_info = (type) => {
    App.laser_info_current = type
    selected.push(type)
  }

  App.laser_info_current = App.laser_info_order[0]
  App.step_laser_info(-1)
  assert.equal(App.laser_info_current, App.laser_info_order[App.laser_info_order.length - 1])

  App.step_laser_info(1)
  assert.equal(App.laser_info_current, App.laser_info_order[0])
  assert.equal(selected.length, 2)
})

test(`check_laser_info_keys navigates only when the modal is open and highest`, () => {
  let App = load_laser_info()
  let steps = []
  App.step_laser_info = (delta) => steps.push(delta)

  let make_event = (key, extra = {}) => ({
    key,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    prevented: false,
    preventDefault() { this.prevented = true },
    ...extra,
  })

  // Closed modal ignores arrows
  App.msg_laser_info = {is_open: () => false, is_highest: () => true}
  assert.equal(App.check_laser_info_keys(make_event(`ArrowRight`)), false)

  // Open but behind another modal ignores arrows
  App.msg_laser_info = {is_open: () => true, is_highest: () => false}
  assert.equal(App.check_laser_info_keys(make_event(`ArrowRight`)), false)

  // Open and highest handles Left / Right and ignores modifiers or other keys
  App.msg_laser_info = {is_open: () => true, is_highest: () => true}
  let right = make_event(`ArrowRight`)
  let left = make_event(`ArrowLeft`)
  assert.equal(App.check_laser_info_keys(right), true)
  assert.equal(right.prevented, true)
  assert.equal(App.check_laser_info_keys(left), true)
  assert.equal(left.prevented, true)
  assert.equal(App.check_laser_info_keys(make_event(`ArrowRight`, {ctrlKey: true})), false)
  assert.equal(App.check_laser_info_keys(make_event(`Space`)), false)
  assert.deepEqual(steps, [1, -1])
})

test(`preview_ship_model falls back to model 1 when unset or random`, () => {
  let App = load_laser_info()
  assert.equal(App.preview_ship_model(), 5)
  App.ship.model = `random`
  assert.equal(App.preview_ship_model(), 1)
  App.ship = null
  assert.equal(App.preview_ship_model(), 1)
})

test(`every laser preview scene renders across animation phases without errors or NaN`, () => {
  let bad_numbers = []

  let check_nums = (name, args) => {
    for (let arg of args) {
      if ((typeof arg === `number`) && !Number.isFinite(arg)) {
        bad_numbers.push(`${name}:${arg}`)
      }
    }
  }

  let grad = {addColorStop: () => {}}

  let ctx = {
    save() {},
    restore() {},
    setTransform(...a) { check_nums(`setTransform`, a) },
    clearRect(...a) { check_nums(`clearRect`, a) },
    fillRect(...a) { check_nums(`fillRect`, a) },
    beginPath() {},
    closePath() {},
    moveTo(...a) { check_nums(`moveTo`, a) },
    lineTo(...a) { check_nums(`lineTo`, a) },
    arc(...a) { check_nums(`arc`, a) },
    ellipse(...a) { check_nums(`ellipse`, a) },
    fill() {},
    stroke() {},
    translate(...a) { check_nums(`translate`, a) },
    rotate(...a) { check_nums(`rotate`, a) },
    drawImage(...a) { check_nums(`drawImage`, a) },
    setLineDash() {},
    createRadialGradient(...a) { check_nums(`createRadialGradient`, a); return grad },
    createLinearGradient(...a) { check_nums(`createLinearGradient`, a); return grad },
  }

  let fake_canvas = {width: 0, height: 0, getContext: () => ctx}
  let now = 0

  let App = {
    ship: {laser_type: `double`, model: 3},
    laser_name: (type) => type,
    colors: {red: [1, 0.3, 0.3], green: [0.3, 1, 0.3], blue: [0.4, 0.4, 1]},
  }

  let context = vm.createContext({
    App,
    DOM: {
      el: (sel) => sel === `#laser_info_canvas` ? fake_canvas : null,
      els: () => [],
      ev: () => {},
    },
    Math,
    Map,
    Array,
    Number,
    parseInt,
    performance: {now: () => now},
    window: {devicePixelRatio: 2},
  })

  let source = fs.readFileSync(path.join(root, `public/js/main/laser_info.js`), `utf8`)
  vm.runInContext(source, context)
  App.laser_info_el = {}

  for (let type of App.laser_info_order) {
    App.laser_info_current = type

    // Sample early, mid, and late animation timestamps (covers charge & bomb phases)
    for (let ms of [0, 350, 900, 1500]) {
      now = ms
      App.render_laser_preview_frame()
    }
  }

  assert.deepEqual(bad_numbers, [])
  assert.equal(fake_canvas.width, 960)
  assert.equal(fake_canvas.height, 448)
})
