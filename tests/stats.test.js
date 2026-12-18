// Fleet Roster / Pilot Stats modal sorting, badges, and rendering tests
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const fs = require(`fs`)
const path = require(`path`)
const vm = require(`vm`)
const {root} = require(`./helpers/game`)

// Minimal fake DOM element tree for testing stats.js without a browser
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
    },
    children: [],
    textContent: ``,
    value: ``,
    title: ``,
    src: ``,
    parent: null,
    setAttribute() {},
    focus() {},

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

// Load stats.js inside an isolated sandbox with mock DOM and Msg
function load_stats(ships = []) {
  let opened_lasers = []
  let chat_msgs = []
  let modal_open = false
  let scroller = {scrollTop: 0}

  let App = {
    vars: {low_health: 30},
    ships,
    ship: ships[0] || null,
    padnum: (n, len) => String(n).padStart(len, `0`),
    laser_name: (type) => type.charAt(0).toUpperCase() + type.slice(1),
    ship_model_name: (n) => `Model ${n}`,
    get_player_color: () => `#5ee1f5`,
    get_ship_by_username: (u) => App.ships.find(s => s.username === u),
    laser_info: {flame: {color: `#fb923c`}, double: {color: `#ff6b6b`}},
    show_laser_info: (type) => opened_lasers.push(type),
    chat_msg: (msg) => chat_msgs.push(msg),
    msg_ship_stats: {
      content_container: scroller,
      is_open: () => modal_open,
      show: () => { modal_open = true },
      close: () => { modal_open = false },
    },
  }

  let DOM = {
    create: (tag, cls, id) => make_element(tag, cls, id),
    el: (sel, root_el) => find_all(root_el || App.ship_stats_el, sel)[0] || null,
    els: (sel, root_el) => find_all(root_el || App.ship_stats_el, sel),
    ev: (el, type, fn) => el && el.addEventListener(type, fn),
  }

  let context = vm.createContext({
    App,
    DOM,
    Math,
    Number,
    String,
    Boolean,
    parseInt,
    setInterval: () => {},
  })

  let source = fs.readFileSync(path.join(root, `public/js/main/stats.js`), `utf8`)
  vm.runInContext(source, context)
  App.make_ship_stats()
  return {App, opened_lasers, chat_msgs, scroller, is_open: () => modal_open}
}

function fake_ship(overrides = {}) {
  return {
    username: `Pilot`,
    model: 2,
    health: 100,
    max_health: 100,
    max_speed: 1.5,
    laser_type: `double`,
    kills: 0,
    deaths: 0,
    lasers_fired: 10,
    lasers_hit: 5,
    self_destructs: 0,
    crashes: 0,
    skull: false,
    is_bot: false,
    afk: false,
    destroyed: false,
    in_safe_zone: false,
    slowdown: 0,
    burning: false,
    confused: false,
    ...overrides,
  }
}

test(`get_hit_rate handles zero shots and padded vs unpadded output`, () => {
  let {App} = load_stats()
  assert.equal(App.get_hit_rate({lasers_fired: 0, lasers_hit: 0}, false), 0)
  assert.equal(App.get_hit_rate({lasers_fired: 0, lasers_hit: 0}, true), `000`)
  assert.equal(App.get_hit_rate({lasers_fired: 4, lasers_hit: 3}, false), 75)
  assert.equal(App.get_hit_rate({lasers_fired: 4, lasers_hit: 3}, true), `075`)
})

test(`sort_stats_ships orders pilots cleanly across all sort keys including live HP`, () => {
  let alpha = fake_ship({
    username: `alpha`, kills: 2, deaths: 1, max_speed: 1.8,
    health: 100, max_health: 100, lasers_fired: 10, lasers_hit: 2,
  })

  let bravo = fake_ship({
    username: `Bravo`, kills: 5, deaths: 3, max_speed: 1.5,
    health: 0, max_health: 150, destroyed: true, lasers_fired: 10, lasers_hit: 8,
  })

  let charlie = fake_ship({
    username: `charlie`, kills: 2, deaths: 0, max_speed: 2.1,
    health: 40, max_health: 160, lasers_fired: 10, lasers_hit: 5,
  })

  let delta = fake_ship({
    username: `Delta`, kills: 1, deaths: 0, max_speed: 1.6,
    health: 130, max_health: 130, lasers_fired: 10, lasers_hit: 3,
  })

  let {App} = load_stats([alpha, bravo, charlie, delta])

  assert.deepEqual(App.sort_stats_ships(App.ships, `kills`).map(s => s.username), [`Bravo`, `charlie`, `alpha`, `Delta`])
  assert.deepEqual(App.sort_stats_ships(App.ships, `hit_rate`).map(s => s.username), [`Bravo`, `charlie`, `Delta`, `alpha`])
  assert.deepEqual(App.sort_stats_ships(App.ships, `speed`).map(s => s.username), [`charlie`, `alpha`, `Delta`, `Bravo`])
  assert.deepEqual(App.sort_stats_ships(App.ships, `health`).map(s => s.username), [`Delta`, `alpha`, `charlie`, `Bravo`])
  assert.deepEqual(App.sort_stats_ships(App.ships, `name`).map(s => s.username), [`alpha`, `Bravo`, `charlie`, `Delta`])
})

test(`ship_status_badges keeps only stable identity pills while transient states live on the emblem`, () => {
  let me = fake_ship({username: `Ace`, skull: true, in_safe_zone: true, slowdown: 0.6, burning: true, confused: true})
  let dead_bot = fake_ship({username: `Vex`, is_bot: true, destroyed: true})
  let afk_pilot = fake_ship({username: `Nyx`, afk: true})
  let {App} = load_stats([me, dead_bot, afk_pilot])

  assert.deepEqual(Array.from(App.ship_status_badges(me), b => b.text), [`You`, `💀 Skull`])
  assert.deepEqual(Array.from(App.ship_status_badges(dead_bot), b => b.text), [`🤖 Bot`])
  assert.deepEqual(Array.from(App.ship_status_badges(afk_pilot), b => b.text), [])

  let me_emblem = find_all(App.make_ship_card(me, 1, true), `.ship_card_emblem`)[0]
  assert.equal(me_emblem.classList.contains(`safe`), true)

  let dead_emblem = find_all(App.make_ship_card(dead_bot, 2, true), `.ship_card_emblem`)[0]
  assert.equal(dead_emblem.classList.contains(`respawning`), true)

  let afk_card = App.make_ship_card(afk_pilot, 3, true)
  assert.equal(find_all(afk_card, `.ship_emblem_tag`)[0].textContent, `AFK`)
})

test(`sort buttons reorder rendered cards and unchanged movement ticks skip DOM rebuilds`, () => {
  let low_hp = fake_ship({id: 1, username: `Zed`, kills: 4, health: 25, max_health: 120, max_speed: 2.0})
  let full_hp = fake_ship({id: 2, username: `Ace`, kills: 1, health: 100, max_health: 100, max_speed: 1.5})
  let {App} = load_stats([low_hp, full_hp])

  // Defaults to Name sort, which is also the first button in the sort bar
  App.show_ship_stats()
  let sort_bar = find_all(App.ship_stats_el, `#ship_stats_sort`)[0]
  let buttons = find_all(sort_bar, `.stats_sort_btn`)
  assert.equal(buttons[0].dataset.sort, `name`)
  assert.equal(buttons[0].classList.contains(`selected`), true)
  let grid = find_all(App.ship_stats_el, `#ship_stats_grid`)[0]
  let names = () => find_all(grid, `.ship_card_name`).map(el => el.textContent)
  assert.deepEqual(names(), [`Ace`, `Zed`])

  // Unchanged stats on a live 500ms tick reuse the exact existing card elements
  let first_card_before = grid.children[0]
  App.show_ship_stats(undefined, true)
  assert.equal(grid.children[0], first_card_before)

  // Clicking Kills sort puts Zed (4 kills) ahead of Ace (1 kill)
  let kills_btn = buttons.find(b => b.dataset.sort === `kills`)
  sort_bar.dispatch(`click`, {target: kills_btn})
  assert.equal(App.ship_stats_sort, `kills`)
  assert.equal(kills_btn.classList.contains(`selected`), true)
  assert.deepEqual(names(), [`Zed`, `Ace`])

  // Clicking HP sort reorders by current HP (100 before 25)
  let hp_btn = buttons.find(b => b.dataset.sort === `health`)
  sort_bar.dispatch(`click`, {target: hp_btn})
  assert.equal(App.ship_stats_sort, `health`)
  assert.equal(hp_btn.classList.contains(`selected`), true)
  assert.deepEqual(names(), [`Ace`, `Zed`])

  // Clicking Speed sort reorders by max_speed (2.0 before 1.5)
  let speed_btn = buttons.find(b => b.dataset.sort === `speed`)
  sort_bar.dispatch(`click`, {target: speed_btn})
  assert.deepEqual(names(), [`Zed`, `Ace`])
})

test(`show_ship_stats renders fleet grid, single dossier, laser click, and scroll preservation`, () => {
  let me = fake_ship({username: `Ace`, kills: 3, laser_type: `flame`})
  let bot = fake_ship({username: `Vex`, kills: 1, is_bot: true, laser_type: `double`})
  let {App, opened_lasers, chat_msgs, scroller, is_open} = load_stats([me, bot])

  // Open fleet roster
  App.show_ship_stats()
  assert.equal(is_open(), true)
  assert.equal(App.ship_stats_el.classList.contains(`single`), false)
  let cards = find_all(App.ship_stats_el, `.ship_card`)
  assert.equal(cards.length, 2)

  // Clicking a card's laser pill opens the Laser Details modal for that weapon
  let grid = find_all(App.ship_stats_el, `#ship_stats_grid`)[0]
  let first_laser_btn = find_all(cards[0], `.ship_card_laser`)[0]
  grid.dispatch(`click`, {target: first_laser_btn})
  assert.deepEqual(opened_lasers, [`flame`])

  // Live refresh preserves scroll position in the same view
  scroller.scrollTop = 140
  App.show_ship_stats(undefined, true)
  assert.equal(scroller.scrollTop, 140)

  // Single pilot dossier mode shows 1 card and resets scroll
  App.show_ship_stats(`Vex`)
  assert.equal(App.ship_stats_el.classList.contains(`single`), true)
  assert.equal(find_all(App.ship_stats_el, `.ship_card`).length, 1)
  assert.equal(scroller.scrollTop, 0)

  // Clicking "All Ships" returns to the full roster
  find_all(App.ship_stats_el, `#ship_stats_back`)[0].dispatch(`click`)
  assert.equal(App.ship_stats_el.classList.contains(`single`), false)
  assert.equal(find_all(App.ship_stats_el, `.ship_card`).length, 2)

  // Missing pilot notifies chat instead of rendering an empty modal
  App.show_ship_stats(`Ghost`)
  assert.equal(chat_msgs.length, 1)
})

test(`ship filter matches name, laser, hull, tags, handles empty state and Escape`, () => {
  let ace = fake_ship({id: 1, username: `Ace`, model: 5, laser_type: `flame`, skull: true})
  let vex = fake_ship({id: 2, username: `Vex`, model: 2, laser_type: `blade`, is_bot: true})
  let nyx = fake_ship({id: 3, username: `Nyx`, model: 9, laser_type: `double`, afk: true})
  let {App, is_open} = load_stats([ace, vex, nyx])

  App.show_ship_stats()
  let input = find_all(App.ship_stats_el, `#ship_stats_filter`)[0]
  let grid = find_all(App.ship_stats_el, `#ship_stats_grid`)[0]
  let names = () => find_all(grid, `.ship_card_name`).map(el => el.textContent)
  assert.deepEqual(names(), [`Ace`, `Nyx`, `Vex`])

  // Filter by partial username
  input.value = `ve`
  input.dispatch(`input`)
  assert.deepEqual(names(), [`Vex`])

  // Filter by laser + tag combined
  input.value = `flame skull`
  input.dispatch(`input`)
  assert.deepEqual(names(), [`Ace`])

  // Filter by hull model name
  input.value = `Model 9`
  input.dispatch(`input`)
  assert.deepEqual(names(), [`Nyx`])

  // Non-matching query renders empty state with clear button
  input.value = `zzzz`
  input.dispatch(`input`)
  assert.equal(find_all(grid, `.ship_card`).length, 0)
  let empty_clear = find_all(grid, `.ship_stats_empty_clear`)[0]
  assert.ok(empty_clear)
  grid.dispatch(`click`, {target: empty_clear})
  assert.equal(input.value, ``)
  assert.deepEqual(names(), [`Ace`, `Nyx`, `Vex`])

  // Header count still refreshes when a non-matching ship joins while a filter is active
  input.value = `ve`
  input.dispatch(`input`)
  let summary = find_all(App.ship_stats_el, `#ship_stats_summary`)[0]
  let summary_text = () => summary.children.map(p => p.children.map(ch => typeof ch === `string` ? ch : ch.textContent).join(``) || p.textContent).join(` `)
  assert.match(summary_text(), /1 \/ 3 Shown/)
  App.ships.push(fake_ship({id: 4, username: `Zed`, skull: true}))
  App.show_ship_stats(undefined, true)
  assert.match(summary_text(), /1 \/ 4 Shown/)
  assert.match(summary_text(), /2 Skulls/)

  // First Escape clears a non-empty filter; second Escape closes the modal
  input.value = `bot`
  input.dispatch(`input`)
  assert.deepEqual(names(), [`Vex`])
  input.dispatch(`keydown`, {key: `Escape`, stopPropagation() {}, preventDefault() {}})
  assert.equal(input.value, ``)
  assert.equal(is_open(), true)
  input.dispatch(`keydown`, {key: `Escape`, stopPropagation() {}, preventDefault() {}})
  assert.equal(is_open(), false)
})

test(`an open dossier follows its pilot through a rename, and falls back to everyone when the pilot leaves`, () => {
  let ace = fake_ship({id: 1, username: `Ace`})
  let vex = fake_ship({id: 2, username: `Vex`})
  let {App, chat_msgs} = load_stats([ace, vex])
  let names = () => find_all(App.ship_stats_el, `.ship_card_name`).map(el => el.textContent)
  App.show_ship_stats(`Vex`)
  assert.deepEqual(names(), [`Vex`])

  // The pilot renames, the periodic refresh still asks for the name it remembers
  vex.username = `Rex`
  App.show_ship_stats(App.ship_stats_uname, true)
  assert.equal(App.ship_stats_el.classList.contains(`single`), true)
  assert.deepEqual(names(), [`Rex`])
  assert.equal(App.ship_stats_uname, `Rex`)

  // Someone else taking the old name doesn't take over the window
  let other = fake_ship({id: 3, username: `Vex`})
  App.ships.push(other)
  App.show_ship_stats(App.ship_stats_uname, true)
  assert.deepEqual(names(), [`Rex`])

  // The pilot leaves: back to the whole fleet, without a chat notice
  App.ships.splice(App.ships.indexOf(vex), 1)
  App.show_ship_stats(App.ship_stats_uname, true)
  assert.equal(App.ship_stats_el.classList.contains(`single`), false)
  assert.equal(names().length, 2)
  assert.equal(chat_msgs.length, 0)
})
