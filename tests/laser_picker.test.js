// Tactical grid laser picker rendering, selection, countdown, keyboard, and layout tests
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const fs = require(`fs`)
const path = require(`path`)
const vm = require(`vm`)
const {create_game, root} = require(`./helpers/game`)

// Minimal fake DOM element tree for testing laser_picker.js without a browser
function make_element(tag, cls = ``, id = ``) {
  let classes = new Set(cls ? cls.split(/\s+/).filter(Boolean) : [])
  let listeners = {}

  let el = {
    tagName: tag.toUpperCase(),
    id,
    dataset: {},
    style: {
      vars: {},
      setProperty(k, v) { this.vars[k] = v },
      removeProperty(k) { delete this.vars[k] },
    },
    children: [],
    textContent: ``,
    innerHTML: ``,
    title: ``,
    type: ``,
    parent: null,
    setAttribute() {},
    classList: {
      add(...names) { names.forEach(n => classes.add(n)) },
      remove(...names) { names.forEach(n => classes.delete(n)) },
      contains(n) { return classes.has(n) },
      toggle(n, force) {
        if (force === undefined) {
          if (classes.has(n)) {
            classes.delete(n)
          }
          else {
            classes.add(n)
          }
        }
        else if (force) {
          classes.add(n)
        }
        else {
          classes.delete(n)
        }
      },
    },
    append(...nodes) {
      for (let node of nodes) {
        if (node && (typeof node === `object`)) {
          node.parent = this
        }

        this.children.push(node)
      }
    },
    replaceChildren(...nodes) {
      this.children = []
      this.append(...nodes)
    },
    closest(selector) {
      let cur = this

      while (cur) {
        if (selector.startsWith(`.`) && cur.classList.contains(selector.slice(1))) {
          return cur
        }

        if (selector.startsWith(`#`) && (cur.id === selector.slice(1))) {
          return cur
        }

        cur = cur.parent
      }

      return null
    },
    addEventListener(type, fn) {
      if (!listeners[type]) {
        listeners[type] = []
      }

      listeners[type].push(fn)
    },
    dispatch(type, event = {}) {
      event.target = event.target || this

      for (let fn of listeners[type] || []) {
        fn(event)
      }
    },
  }

  return el
}

// Find elements by #id or .class inside a fake DOM subtree
function find_all(root_el, selector, out = []) {
  if (!root_el || (typeof root_el !== `object`)) {
    return out
  }

  let match = (selector.startsWith(`#`) && (root_el.id === selector.slice(1))) ||
    (selector.startsWith(`.`) && root_el.classList.contains(selector.slice(1)))

  if (match) {
    out.push(root_el)
  }

  for (let child of root_el.children || []) {
    find_all(child, selector, out)
  }

  return out
}

// Load laser_info.js, pickable_lasers, and laser_picker.js in a sandboxed fake DOM
function load_laser_picker() {
  let now = 10000
  let timers = []
  let next_timer_id = 1
  let emitted = []
  let hidden_calls = []
  let shown_calls = []
  let cursor_shown = 0
  let cursor_debounced = 0
  let canvas_focused = 0
  let arrows_reset = 0
  let picker_root = make_element(`div`, `hidden`, `laser_picker`)

  let App = {
    socket: {id: `sock_1`},
    ship: {laser_type: `double`, model: 2, skull: false},
    vars: {laser_picker_time: 12000},
    pickable_lasers: [
      `double`, `triple`, `quad`, `ripple`, `mirror`,
      `big`, `bomb`, `mines`, `freeze`, `confusion`,
      `flame`, `blade`, `spores`,
    ],
    laser_name: (type) => type ? type.charAt(0).toUpperCase() + type.slice(1) : ``,
    emit: (socket, ev, data) => { emitted.push({socket, ev, data}) },
    reset_arrows: () => { arrows_reset += 1 },
    show_canvas_cursor: () => { cursor_shown += 1 },
    cursor_debouncer: {call: () => { cursor_debounced += 1 }},
    focus_canvas: () => { canvas_focused += 1 },
    board_open: () => false,
  }

  let DOM = {
    create: (tag, cls = ``, id = ``) => make_element(tag, cls, id),
    el: (sel, scope) => {
      if (!scope && (sel === `#laser_picker`)) {
        return picker_root
      }

      return find_all(scope || picker_root, sel)[0] || null
    },
    els: (sel, scope) => find_all(scope || picker_root, sel),
    ev: (target, type, fn) => {
      if (target && target.addEventListener) {
        target.addEventListener(type, fn)
      }
    },
    show: (sel) => {
      shown_calls.push(sel)

      if (sel === `#laser_picker`) {
        picker_root.classList.remove(`hidden`)
      }
    },
    hide: (sel) => {
      hidden_calls.push(sel)

      if ((sel === `#laser_picker`) || (sel === picker_root)) {
        picker_root.classList.add(`hidden`)
      }
    },
  }

  let FakeDate = {now: () => now}

  let context = vm.createContext({
    App,
    DOM,
    Date: FakeDate,
    Math,
    Map,
    Array,
    Number,
    parseInt,
    performance: {now: () => now},
    window: {},
    setTimeout: (fn, delay) => {
      let id = next_timer_id++
      timers.push({id, fn, at: now + delay, cancelled: false})
      return id
    },
    clearTimeout: (id) => {
      for (let t of timers) {
        if (t.id === id) {
          t.cancelled = true
        }
      }
    },
  })

  let info_src = fs.readFileSync(path.join(root, `public/js/main/laser_info.js`), `utf8`)
  let picker_src = fs.readFileSync(path.join(root, `public/js/main/laser_picker.js`), `utf8`)
  vm.runInContext(info_src, context)
  vm.runInContext(picker_src, context)

  return {
    App,
    DOM,
    picker_root,
    emitted,
    shown_calls,
    hidden_calls,
    get_cursor_shown: () => cursor_shown,
    get_cursor_debounced: () => cursor_debounced,
    get_canvas_focused: () => canvas_focused,
    get_arrows_reset: () => arrows_reset,
    advance: (ms) => {
      now += ms

      for (let t of timers) {
        if (!t.cancelled && (t.at <= now)) {
          t.cancelled = true
          t.fn()
        }
      }
    },
  }
}

test(`every server-pickable laser is rendered with an emblem and trait`, () => {
  let {App: server} = create_game()
  let env = load_laser_picker()
  let disallowed = [`charge`, `skull`, `single`]
  let server_pickable = Object.keys(server.Laser.types).filter(k => !disallowed.includes(k)).sort()
  let client_pickable = env.App.pickable_lasers.slice().sort()
  assert.deepEqual(client_pickable, server_pickable)
  env.App.pick_laser()
  let cards = env.DOM.els(`.laser_picker_card`)
  assert.equal(cards.length, server_pickable.length + 2)

  for (let type of server_pickable) {
    let card = cards.find(c => c.dataset.laser === type)
    assert.ok(card, `missing card for ${type}`)
    let emblem = env.DOM.el(`.laser_picker_emblem`, card)
    let trait = env.DOM.el(`.laser_picker_trait`, card)
    assert.match(emblem.innerHTML, /<svg/, `${type} should render an SVG emblem`)
    assert.ok(trait.textContent.length > 0, `${type} should have a short trait tag`)
  }
})

test(`opening the picker shows cursor, marks equipped weapon, and leaves chat untouched`, () => {
  let env = load_laser_picker()
  env.App.ship.laser_type = `bomb`
  env.App.pick_laser()
  assert.equal(env.App.laser_picker_open(), true)
  assert.equal(env.picker_root.classList.contains(`hidden`), false)
  assert.equal(env.get_cursor_shown(), 1)
  assert.equal(env.get_arrows_reset(), 1)

  // Chat tabs and chat area are never hidden by the floating overlay
  assert.deepEqual(env.hidden_calls, [])
  assert.deepEqual(env.shown_calls, [`#laser_picker`])

  let current_name = env.DOM.el(`#laser_picker_current_name`)
  assert.equal(current_name.textContent, `Current: Bomb`)
  let cards = env.DOM.els(`.laser_picker_card`)
  let bomb_card = cards.find(c => c.dataset.laser === `bomb`)
  let double_card = cards.find(c => c.dataset.laser === `double`)
  let keep_card = cards.find(c => c.dataset.laser === `keep`)
  assert.equal(bomb_card.classList.contains(`equipped`), true)
  assert.equal(double_card.classList.contains(`equipped`), false)
  assert.equal(env.DOM.el(`.laser_picker_trait`, keep_card).textContent, `Bomb`)
})

test(`selecting a weapon, random, keep, or invalid laser behaves cleanly`, () => {
  let env = load_laser_picker()
  env.App.ship.laser_type = `double`

  // Closed picker ignores selections
  assert.equal(env.App.select_picked_laser(`bomb`), false)
  assert.equal(env.emitted.length, 0)

  // Clicking a valid weapon emits pick_laser, closes picker, and refocuses canvas
  env.App.pick_laser()
  let grid = env.DOM.el(`#laser_picker_grid`)
  let spores_card = env.DOM.els(`.laser_picker_card`).find(c => c.dataset.laser === `spores`)
  grid.dispatch(`click`, {target: spores_card})
  assert.equal(env.App.laser_picker_open(), false)
  assert.equal(env.emitted.length, 1)
  assert.equal(env.emitted[0].ev, `pick_laser`)
  assert.equal(env.emitted[0].data.laser, `spores`)
  assert.equal(env.get_canvas_focused(), 1)

  // Random avoids the currently equipped laser and emits a valid pickable type
  env.App.ship.laser_type = `spores`
  env.App.pick_laser()
  assert.equal(env.App.select_picked_laser(`random`), true)
  assert.equal(env.emitted.length, 2)
  assert.ok(env.App.pickable_lasers.includes(env.emitted[1].data.laser))
  assert.notEqual(env.emitted[1].data.laser, `spores`)

  // Keep closes without emitting pick_laser
  env.App.pick_laser()
  assert.equal(env.App.select_picked_laser(`keep`), true)
  assert.equal(env.App.laser_picker_open(), false)
  assert.equal(env.emitted.length, 2)

  // Non-pickable weapons are rejected cleanly
  env.App.pick_laser()
  assert.equal(env.App.select_picked_laser(`skull`), false)
  assert.equal(env.App.select_picked_laser(`single`), false)
  assert.equal(env.App.laser_picker_open(), true)
  assert.equal(env.emitted.length, 2)
})

test(`hover preview tints the panel and updates the tactical footer`, () => {
  let env = load_laser_picker()
  env.App.pick_laser()
  let panel = env.App.laser_picker_panel
  let footer = env.DOM.el(`#laser_picker_footer`)
  env.App.set_laser_picker_preview(`freeze`)
  assert.equal(panel.style.vars[`--picker_accent`], env.App.laser_info.freeze.color)
  assert.equal(env.DOM.el(`.laser_picker_footer_badge`, footer).textContent, `Control`)
  assert.equal(env.DOM.el(`.laser_picker_footer_text`, footer).textContent, env.App.laser_info.freeze.tagline)
  env.App.set_laser_picker_preview(`random`)
  assert.equal(env.DOM.el(`.laser_picker_footer_badge`, footer).textContent, `Random`)
  env.App.set_laser_picker_preview(`keep`)
  assert.equal(env.DOM.el(`.laser_picker_footer_badge`, footer).textContent, `Keep`)
  env.App.set_laser_picker_preview(null)
  assert.equal(panel.style.vars[`--picker_accent`], undefined)
  assert.ok(env.DOM.el(`#laser_picker_footer_hint`, footer))
})

test(`countdown bar tracks remaining time, urgency classes, and auto-closes at timeout`, () => {
  let env = load_laser_picker()
  env.App.pick_laser()
  let pill = env.DOM.el(`#laser_picker_countdown`)
  let text = env.DOM.el(`#laser_picker_countdown_text`)
  let fill = env.DOM.el(`#laser_picker_timer_fill`)
  assert.equal(text.textContent, `12.0s`)
  assert.equal(fill.style.width, `100.00%`)
  assert.equal(pill.classList.contains(`warn`), false)
  assert.equal(pill.classList.contains(`danger`), false)

  // Under 4 seconds enters warn state
  env.advance(8500)
  env.App.update_laser_picker_timer()
  assert.equal(text.textContent, `3.5s`)
  assert.equal(pill.classList.contains(`warn`), true)
  assert.equal(pill.classList.contains(`danger`), false)

  // Under 2 seconds enters danger state
  env.advance(2000)
  env.App.update_laser_picker_timer()
  assert.equal(text.textContent, `1.5s`)
  assert.equal(pill.classList.contains(`warn`), false)
  assert.equal(pill.classList.contains(`danger`), true)

  // Full duration auto-closes the picker
  env.advance(1500)
  assert.equal(env.App.laser_picker_open(), false)
  assert.equal(env.picker_root.classList.contains(`hidden`), true)
})

test(`Escape dismisses the picker while leaving movement and combat keys unblocked`, () => {
  let env = load_laser_picker()

  let make_event = (key, extra = {}) => ({
    key,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    prevented: false,
    preventDefault() { this.prevented = true },
    ...extra,
  })

  // Closed picker ignores Escape
  assert.equal(env.App.check_laser_picker_keys(make_event(`Escape`)), false)

  env.App.pick_laser()
  assert.equal(env.App.check_laser_picker_keys(make_event(`ArrowUp`)), false)
  assert.equal(env.App.check_laser_picker_keys(make_event(` `)), false)
  assert.equal(env.App.check_laser_picker_keys(make_event(`Shift`)), false)
  assert.equal(env.App.check_laser_picker_keys(make_event(`Escape`, {ctrlKey: true})), false)
  assert.equal(env.App.laser_picker_open(), true)
  let esc = make_event(`Escape`)
  assert.equal(env.App.check_laser_picker_keys(esc), true)
  assert.equal(esc.prevented, true)
  assert.equal(env.App.laser_picker_open(), false)
})

test(`main.ejs mounts #laser_picker inside #center instead of #sidebar`, () => {
  let ejs = fs.readFileSync(path.join(root, `views/main.ejs`), `utf8`)
  let center_idx = ejs.indexOf(`id="center"`)
  let sidebar_idx = ejs.indexOf(`id="sidebar"`)
  let picker_idx = ejs.indexOf(`id="laser_picker"`)
  assert.ok((center_idx > 0) && (sidebar_idx > center_idx))
  assert.ok((picker_idx > center_idx) && (picker_idx < sidebar_idx))
})

test(`skull ships skip the picker, mousedown prevents button focus, and live laser changes stay in sync`, () => {
  let env = load_laser_picker()
  env.App.ship.skull = true
  env.App.pick_laser()
  assert.equal(env.App.laser_picker_open(), false)

  env.App.ship.skull = false
  env.App.ship.laser_type = `double`
  env.App.pick_laser()
  let panel = env.App.laser_picker_panel
  let prevented = false
  panel.dispatch(`mousedown`, {preventDefault: () => { prevented = true }})
  assert.equal(prevented, true)

  // Hovering a weapon survives an in-flight laser_type update without losing the preview
  env.App.set_laser_picker_preview(`flame`)
  env.App.ship.laser_type = `triple`
  env.App.refresh_laser_picker_state(false)
  assert.equal(env.DOM.el(`#laser_picker_current_name`).textContent, `Current: Triple`)
  let footer = env.DOM.el(`#laser_picker_footer`)
  assert.equal(env.DOM.el(`.laser_picker_footer_text`, footer).textContent, env.App.laser_info.flame.tagline)

  // Hovering Keep refreshes its footer text when equipped laser changes
  env.App.set_laser_picker_preview(`keep`)
  env.App.ship.laser_type = `quad`
  env.App.refresh_laser_picker_state(false)
  assert.match(env.DOM.el(`.laser_picker_footer_text`, footer).textContent, /Quad/)

  env.App.hide_laser_picker()
  assert.equal(env.get_cursor_debounced(), 1)
})
