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
    attributes: {},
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
    scrolled: 0,
    setAttribute(k, v) { this.attributes[k] = v },
    scrollIntoView() { this.scrolled += 1 },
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
  let charge_cancelled = 0
  let grid_columns = `100px 100px 100px 100px 100px`
  let doc = {activeElement: null}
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
    cancel_laser_charge: () => { charge_cancelled += 1 },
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
    document: doc,
    window: {
      getComputedStyle: (el) => {
        if (el && (el.id === `laser_picker_grid`)) {
          return {gridTemplateColumns: grid_columns}
        }

        return {gridTemplateColumns: `none`}
      },
    },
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
    get_charge_cancelled: () => charge_cancelled,
    set_columns: (val) => {
      grid_columns = typeof val === `number` ? Array(val).fill(`100px`).join(` `) : val
    },
    doc,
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

test(`keyboard arrows navigate across columns/rows and Space or Enter equips without a mouse`, () => {
  let env = load_laser_picker()

  let make_event = (key, extra = {}) => ({
    key,
    repeat: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    prevented: false,
    preventDefault() { this.prevented = true },
    ...extra,
  })

  // Closed picker ignores navigation, confirm, and dismiss keys
  assert.equal(env.App.check_laser_picker_keys(make_event(`ArrowRight`)), false)
  assert.equal(env.App.check_laser_picker_keys(make_event(` `)), false)
  assert.equal(env.App.check_laser_picker_keys(make_event(`Enter`)), false)
  assert.equal(env.App.check_laser_picker_keys(make_event(`Escape`)), false)

  // Opening with an equipped pickable weapon starts selection on that weapon, scrolls it into view, and cancels charge
  env.App.ship.laser_type = `bomb`
  env.App.pick_laser()
  assert.equal(env.get_charge_cancelled(), 1)
  assert.equal(env.App.get_laser_picker_selected(), `bomb`)
  let bomb_card = env.DOM.els(`.laser_picker_card`).find(c => c.dataset.laser === `bomb`)
  assert.equal(bomb_card.classList.contains(`selected`), true)
  assert.equal(bomb_card.attributes[`aria-selected`], `true`)
  assert.equal(bomb_card.scrolled, 1)
  assert.equal(env.App.laser_picker_panel.style.vars[`--picker_accent`], env.App.laser_info.bomb.color)

  // Stale key-repeat from a key already held before open is swallowed without drifting selection
  let stale_repeat = make_event(`ArrowRight`, {repeat: true})
  assert.equal(env.App.check_laser_picker_keys(stale_repeat), true)
  assert.equal(stale_repeat.prevented, true)
  assert.equal(env.App.get_laser_picker_selected(), `bomb`)

  // Fresh ArrowRight moves to mines, and intentional hold-to-repeat after a fresh press advances
  let right = make_event(`ArrowRight`)
  assert.equal(env.App.check_laser_picker_keys(right), true)
  assert.equal(right.prevented, true)
  assert.equal(env.App.get_laser_picker_selected(), `mines`)
  let mines_card = env.DOM.els(`.laser_picker_card`).find(c => c.dataset.laser === `mines`)
  assert.equal(mines_card.classList.contains(`selected`), true)
  assert.equal(bomb_card.classList.contains(`selected`), false)
  assert.equal(mines_card.scrolled, 1)
  assert.equal(env.App.check_laser_picker_keys(make_event(`ArrowRight`, {repeat: true})), true)
  assert.equal(env.App.get_laser_picker_selected(), `freeze`)
  assert.equal(env.App.check_laser_picker_keys(make_event(`ArrowLeft`)), true)
  assert.equal(env.App.get_laser_picker_selected(), `mines`)

  // ArrowDown moves down one row (mines -> spores) and wraps back to row 0 (spores -> quad)
  assert.equal(env.App.check_laser_picker_keys(make_event(`ArrowDown`)), true)
  assert.equal(env.App.get_laser_picker_selected(), `spores`)
  assert.equal(env.App.check_laser_picker_keys(make_event(`ArrowDown`)), true)
  assert.equal(env.App.get_laser_picker_selected(), `quad`)

  // ArrowUp wraps from row 0 back to bottom row of the same column (quad -> spores)
  assert.equal(env.App.check_laser_picker_keys(make_event(`ArrowUp`)), true)
  assert.equal(env.App.get_laser_picker_selected(), `spores`)

  // Repeated Space/Enter is swallowed without accidentally picking
  let held_space = make_event(` `, {repeat: true})
  assert.equal(env.App.check_laser_picker_keys(held_space), true)
  assert.equal(held_space.prevented, true)
  assert.equal(env.App.laser_picker_open(), true)
  assert.equal(env.emitted.length, 0)

  // Tapping Space picks the selected weapon, closes picker, and refocuses canvas
  let tap_space = make_event(` `)
  assert.equal(env.App.check_laser_picker_keys(tap_space), true)
  assert.equal(tap_space.prevented, true)
  assert.equal(env.App.laser_picker_open(), false)
  assert.equal(env.emitted.length, 1)
  assert.equal(env.emitted[0].ev, `pick_laser`)
  assert.equal(env.emitted[0].data.laser, `spores`)
  assert.equal(env.get_canvas_focused(), 1)

  // Opening with non-pickable single defaults selection to first card (double); Left wraps to Keep
  env.App.ship.laser_type = `single`
  env.App.pick_laser()
  assert.equal(env.App.get_laser_picker_selected(), `double`)
  assert.equal(env.App.check_laser_picker_keys(make_event(`ArrowLeft`)), true)
  assert.equal(env.App.get_laser_picker_selected(), `keep`)

  // Enter on Keep dismisses cleanly without emitting pick_laser
  let tap_enter = make_event(`Enter`)
  assert.equal(env.App.check_laser_picker_keys(tap_enter), true)
  assert.equal(tap_enter.prevented, true)
  assert.equal(env.App.laser_picker_open(), false)
  assert.equal(env.emitted.length, 1)

  // Non-picker keys and modifier combos remain unblocked; Escape still dismisses
  env.App.pick_laser()
  assert.equal(env.App.check_laser_picker_keys(make_event(`Shift`)), false)
  assert.equal(env.App.check_laser_picker_keys(make_event(`Tab`)), false)
  assert.equal(env.App.check_laser_picker_keys(make_event(`a`)), false)
  assert.equal(env.App.check_laser_picker_keys(make_event(`Escape`, {ctrlKey: true})), false)
  assert.equal(env.App.check_laser_picker_keys(make_event(`ArrowRight`, {altKey: true})), false)
  assert.equal(env.App.laser_picker_open(), true)
  let esc = make_event(`Escape`)
  assert.equal(env.App.check_laser_picker_keys(esc), true)
  assert.equal(esc.prevented, true)
  assert.equal(env.App.laser_picker_open(), false)
})

test(`responsive column wrapping, chat focus passthrough, and pointer sync stay glitch-free`, () => {
  let env = load_laser_picker()

  let make_event = (key, extra = {}) => ({
    key,
    repeat: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    prevented: false,
    preventDefault() { this.prevented = true },
    ...extra,
  })

  // 3-column layout: double (0) -> ripple (3) -> bomb (6), and Up wraps to bottom of col 0
  env.set_columns(3)
  env.App.ship.laser_type = `single`
  env.App.pick_laser()
  assert.equal(env.App.get_laser_picker_selected(), `double`)
  env.App.check_laser_picker_keys(make_event(`ArrowDown`))
  assert.equal(env.App.get_laser_picker_selected(), `ripple`)
  env.App.check_laser_picker_keys(make_event(`ArrowUp`))
  env.App.check_laser_picker_keys(make_event(`ArrowUp`))
  assert.equal(env.App.get_laser_picker_selected(), `spores`)

  // Unresolved repeat() CSS syntax still resolves the exact column count
  env.set_columns(`repeat(3, minmax(0, 1fr))`)
  env.App.pick_laser()
  env.App.check_laser_picker_keys(make_event(`ArrowDown`))
  assert.equal(env.App.get_laser_picker_selected(), `ripple`)

  // Ragged 2-column layout (15 cards): col 1 bottom is index 13 (random), not out of bounds
  env.set_columns(2)
  env.App.pick_laser()
  env.App.check_laser_picker_keys(make_event(`ArrowRight`))
  assert.equal(env.App.get_laser_picker_selected(), `triple`)
  env.App.check_laser_picker_keys(make_event(`ArrowUp`))
  assert.equal(env.App.get_laser_picker_selected(), `random`)
  env.App.check_laser_picker_keys(make_event(`ArrowDown`))
  assert.equal(env.App.get_laser_picker_selected(), `triple`)

  // Non-text inputs like #volume_slider (type=range) do not block picker keyboard controls
  let slider = make_element(`input`, ``, `volume_slider`)
  slider.type = `range`
  env.doc.activeElement = slider
  assert.equal(env.App.check_laser_picker_keys(make_event(`ArrowRight`)), true)
  assert.equal(env.App.get_laser_picker_selected(), `quad`)
  assert.equal(env.App.check_laser_picker_keys(make_event(`ArrowLeft`)), true)
  assert.equal(env.App.get_laser_picker_selected(), `triple`)

  // Focused text input lets arrows/Space/Enter pass through; mousedown on panel blurs it cleanly
  let chat = make_element(`input`, ``, `chat_input`)
  chat.type = `text`
  chat.blurred = false

  chat.blur = () => {
    chat.blurred = true
    env.doc.activeElement = null
  }

  env.doc.activeElement = chat
  assert.equal(env.App.check_laser_picker_keys(make_event(`ArrowLeft`)), false)
  assert.equal(env.App.check_laser_picker_keys(make_event(` `)), false)
  assert.equal(env.App.check_laser_picker_keys(make_event(`Enter`)), false)
  assert.equal(env.App.get_laser_picker_selected(), `triple`)
  env.App.laser_picker_panel.dispatch(`mousedown`, {preventDefault() {}})
  assert.equal(chat.blurred, true)
  assert.equal(env.App.check_laser_picker_keys(make_event(`ArrowRight`)), true)
  assert.equal(env.App.get_laser_picker_selected(), `quad`)

  // Escape still dismisses even while chat input is focused
  env.doc.activeElement = chat
  assert.equal(env.App.check_laser_picker_keys(make_event(`Escape`)), true)
  assert.equal(env.App.laser_picker_open(), false)
  env.doc.activeElement = null

  // Stationary mouseover with coordinates does not hijack selection; genuine mousemove does
  env.set_columns(5)
  env.App.pick_laser()
  let grid = env.DOM.el(`#laser_picker_grid`)
  let flame_card = env.DOM.els(`.laser_picker_card`).find(c => c.dataset.laser === `flame`)
  let freeze_card = env.DOM.els(`.laser_picker_card`).find(c => c.dataset.laser === `freeze`)
  grid.dispatch(`mouseover`, {target: flame_card, clientX: 200, clientY: 200})
  assert.equal(env.App.get_laser_picker_selected(), `double`)
  grid.dispatch(`mousemove`, {target: flame_card, clientX: 205, clientY: 200})
  assert.equal(env.App.get_laser_picker_selected(), `flame`)

  // After moving with arrows, identical pointer coords on mousemove don't yank selection back
  env.App.check_laser_picker_keys(make_event(`ArrowRight`))
  assert.equal(env.App.get_laser_picker_selected(), `blade`)
  grid.dispatch(`mousemove`, {target: flame_card, clientX: 205, clientY: 200})
  assert.equal(env.App.get_laser_picker_selected(), `blade`)
  grid.dispatch(`mousemove`, {target: freeze_card, clientX: 220, clientY: 200})
  assert.equal(env.App.get_laser_picker_selected(), `freeze`)

  // Enter equips the pointer-selected weapon seamlessly
  assert.equal(env.App.check_laser_picker_keys(make_event(`Enter`)), true)
  assert.equal(env.emitted.at(-1).data.laser, `freeze`)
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
