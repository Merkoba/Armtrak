// Media search popup loading state, button locking, timeouts, and server error replies
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const fs = require(`fs`)
const path = require(`path`)
const vm = require(`vm`)
const {root} = require(`./helpers/game`)

// Minimal fake DOM element for testing media.js without a browser
function make_element(tag, cls = ``, doc = null) {
  let classes = new Set(cls ? cls.split(/\s+/).filter(Boolean) : [])
  let listeners = {}
  let attrs = {}

  let el = {
    tagName: tag.toUpperCase(),
    children: [],
    dataset: {},
    textContent: ``,
    value: ``,
    title: ``,
    disabled: false,
    focused: false,
    selected_text: false,
    scrolled: 0,
    parentElement: null,
    get firstElementChild() { return this.children[0] || null },

    setAttribute(name, val) {
      attrs[name] = val
    },

    getAttribute(name) {
      return attrs[name]
    },

    focus() {
      this.focused = true

      if (doc) {
        doc.activeElement = this
      }
    },

    select() {
      this.selected_text = true
    },

    scrollIntoView() {
      this.scrolled += 1
    },

    closest(selector) {
      let cur = this

      while (cur) {
        if (selector.startsWith(`.`) && cur.classList.contains(selector.slice(1))) {
          return cur
        }

        cur = cur.parentElement
      }

      return null
    },

    remove() {
      if (!this.parentElement) {
        return
      }

      if (doc && (doc.activeElement === this)) {
        doc.activeElement = null
      }

      this.parentElement.children = this.parentElement.children.filter(c => c !== this)
      this.parentElement = null
    },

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
          node.parentElement = this
        }

        this.children.push(node)
      }
    },

    replaceChildren(...nodes) {
      for (let child of this.children) {
        if (child && (typeof child === `object`)) {
          child.parentElement = null
        }
      }

      this.children = []
      this.append(...nodes)
    },

    addEventListener(type, fn) {
      if (!listeners[type]) {
        listeners[type] = []
      }

      listeners[type].push(fn)
    },

    dispatch(type, event = {}) {
      event.stopPropagation = event.stopPropagation || (() => {})
      event.preventDefault = event.preventDefault || (() => {})

      for (let fn of listeners[type] || []) {
        fn(event)
      }
    },
  }

  return el
}

// Load public/js/main/media.js in a controlled sandbox with fake timers and Msg modal
function load_media_client() {
  let emitted = []
  let timers = new Map()
  let next_timer = 1
  let file_picker_opened = 0
  let canvas_focused = 0
  let doc = {activeElement: null}
  let grid_columns = `150px 150px 150px 150px`

  let App = {
    SECOND: 1000,
    config: {music: true},
    socket: {connected: true},
    clean_string: (s) => (s ? String(s).trim().replace(/\s+/g, ` `) : ``),
    emit: (socket, event, data) => emitted.push({socket, event, data}),
    chat_msg: () => {},
    get_ship_coords: () => [0, 0],
    img_search: () => {},
    yt_search: () => {},
    open_file_picker: () => { file_picker_opened += 1 },
    focus_canvas: () => { canvas_focused += 1 },
  }

  let DOM = {
    create: (tag, cls) => make_element(tag, cls, doc),
    ev: (el, type, fn) => el.addEventListener(type, fn),
    el: () => make_element(`div`, ``, doc),
  }

  let Msg = {
    factory: (opts) => {
      let open = false
      let content = null

      return {
        is_open: () => open,
        is_highest: () => open,
        set: (el) => { content = el },
        get_content: () => content,
        show: () => {
          open = true

          if (opts.after_show) {
            opts.after_show()
          }
        },
        close: () => {
          if (!open) {
            return
          }

          open = false

          if (opts.after_close) {
            opts.after_close()
          }
        },
      }
    },
  }

  let fake_set_timeout = (fn, delay) => {
    let id = next_timer
    next_timer += 1
    timers.set(id, {fn, delay})
    return id
  }

  let fake_clear_timeout = (id) => {
    timers.delete(id)
  }

  let context = vm.createContext({
    App,
    DOM,
    Msg,
    Array,
    Boolean,
    Date,
    Math,
    Number,
    String,
    parseInt,
    document: doc,
    window: {
      getComputedStyle: (el) => {
        if (el && el.classList.contains(`media_grid`)) {
          return {gridTemplateColumns: grid_columns}
        }

        return {gridTemplateColumns: `none`}
      },
    },
    setTimeout: fake_set_timeout,
    clearTimeout: fake_clear_timeout,
    setInterval: () => 1,
    clearInterval: () => {},
  })

  let source = fs.readFileSync(path.join(root, `public/js/main/media.js`), `utf8`)
  vm.runInContext(source, context)

  return {
    App,
    emitted,
    timers,
    doc,
    set_columns: (val) => {
      grid_columns = typeof val === `number` ? Array(val).fill(`150px`).join(` `) : val
    },
    get_file_picker_opened: () => file_picker_opened,
    get_canvas_focused: () => canvas_focused,
    run_timers(min_delay = 0) {
      for (let [id, entry] of [...timers.entries()]) {
        if (entry.delay >= min_delay) {
          timers.delete(id)
          entry.fn()
        }
      }
    },
  }
}

// Wire sockets/media.js, sockets/limits.js, and sockets/sockets.js with a fake io + socket
function create_server_harness() {
  let sent = []
  let connection_handler
  let middlewares = []
  let handlers = {}

  let io = {
    on(event, fn) {
      if (event === `connection`) {
        connection_handler = fn
      }
    },
    sockets: {sockets: new Map()},
  }

  let App = {
    vars: {max_connections_per_ip: 8},
    emit: (socket, what, obj) => sent.push({socket, what, obj}),
    emit_all: () => {},
    get_socket_ip: () => `127.0.0.1`,
    is_ip_banned: () => false,
    is_loopback_ip: () => true,
    check_media_grace: () => true,
    search_images: async () => [{url: `https://example.com/a.jpg`, thumb: `https://example.com/t.jpg`, title: `Cat`}],
    youtube_search_list: async () => [{id: `abc12345678`, title: `Song`, channel: `Band`, thumb: ``}],
  }

  // Avoid real background interval from sockets/media.js keeping Node alive
  let real_set_interval = globalThis.setInterval
  globalThis.setInterval = () => ({unref() {}})

  try {
    require(path.join(root, `sockets/limits.js`))(io, App)
    require(path.join(root, `sockets/media.js`))(io, App)
    require(path.join(root, `sockets/sockets.js`))(io, App)
  }
  finally {
    globalThis.setInterval = real_set_interval
  }

  let socket = {
    ak_ship: {id: 1, username: `pilot`, x: 0, y: 0},
    use: (fn) => middlewares.push(fn),
    on: (event, fn) => { handlers[event] = fn },
    disconnect: () => {},
  }

  connection_handler(socket)

  // Deliver an event through registered socket.use middleware before the event handler
  let trigger = (event, data) => {
    let idx = 0

    let next = () => {
      if (idx < middlewares.length) {
        let mw = middlewares[idx]
        idx += 1
        mw([event, data], next)
        return
      }

      if (handlers[event]) {
        handlers[event](data)
      }
    }

    next()
  }

  return {App, socket, sent, trigger}
}

test(`an error thrown by a socket event handler is logged instead of crashing the server`, (t) => {
  let {App, trigger} = create_server_harness()
  let logged = []
  let real_error = console.error
  console.error = (...args) => logged.push(args)

  t.after(() => {
    console.error = real_error
  })

  App.on_board_list = () => {
    throw new Error(`boom`)
  }

  assert.doesNotThrow(() => trigger(`board_list`))
  assert.equal(logged.length, 1)
  assert.match(String(logged[0][0]), /board_list/)
})

test(`media search shows loading indicator, disables action buttons, and keeps cancel active`, () => {
  let env = load_media_client()
  let {App, emitted} = env
  App.show_image_prompt()
  let ui = App.media_ui

  // Initial state: status and loading are both hidden
  assert.equal(ui.status.classList.contains(`hidden`), true)
  assert.equal(ui.loading.classList.contains(`hidden`), true)
  assert.equal(ui.submit.classList.contains(`disabled`), false)
  assert.equal(ui.extra.classList.contains(`disabled`), false)

  // Trigger a search
  ui.input.value = `nebula`
  ui.submit.dispatch(`click`)
  assert.equal(emitted.length, 1)
  assert.equal(emitted[0].event, `media_results`)
  assert.equal(emitted[0].data.kind, `image`)
  assert.equal(emitted[0].data.query, `nebula`)
  assert.equal(typeof emitted[0].data.id, `number`)

  // Loading indicator replaces cramped status text and controls are locked
  assert.equal(ui.searching, true)
  assert.equal(ui.loading.classList.contains(`hidden`), false)
  assert.equal(ui.loading_text.textContent, `Searching images`)
  assert.equal(ui.status.classList.contains(`hidden`), true)
  assert.equal(ui.input.disabled, true)
  assert.equal(ui.submit.classList.contains(`disabled`), true)
  assert.equal(ui.submit.getAttribute(`aria-disabled`), `true`)
  assert.equal(ui.extra.classList.contains(`disabled`), true)
  assert.equal(ui.extra.getAttribute(`aria-disabled`), `true`)

  // Clicking Search, hitting Enter, or clicking Upload File while searching does nothing
  ui.submit.dispatch(`click`)
  ui.input.dispatch(`keydown`, {key: `Enter`})
  ui.extra.dispatch(`click`)
  assert.equal(emitted.length, 1)
  assert.equal(env.get_file_picker_opened(), 0)

  // Results unlock everything and hide the loading box
  App.on_media_results({
    kind: `image`,
    query: `nebula`,
    id: emitted[0].data.id,
    results: [{url: `https://example.com/1.jpg`, thumb: `https://example.com/1t.jpg`, title: `Nebula`}],
  })

  assert.equal(ui.searching, false)
  assert.equal(ui.loading.classList.contains(`hidden`), true)
  assert.equal(ui.input.disabled, false)
  assert.equal(ui.submit.classList.contains(`disabled`), false)
  assert.equal(ui.extra.classList.contains(`disabled`), false)
  assert.equal(ui.status.classList.contains(`hidden`), false)
  assert.equal(ui.results.classList.contains(`hidden`), false)
  assert.equal(ui.results.children.length, 1)

  // Upload File works again once searching ends
  ui.extra.dispatch(`click`)
  assert.equal(env.get_file_picker_opened(), 1)
})

test(`stalled, timed-out, disconnected, or stale searches never leave the popup locked`, () => {
  let env = load_media_client()
  let {App, emitted} = env
  App.show_song_prompt()
  let ui = App.media_ui

  // Start a YouTube search and let the timeout fire
  ui.input.value = `synthwave`
  ui.submit.dispatch(`click`)
  let first_id = emitted[0].data.id
  assert.equal(ui.loading_text.textContent, `Searching YouTube`)
  assert.equal(ui.searching, true)

  env.run_timers(1000)
  assert.equal(ui.searching, false)
  assert.equal(ui.loading.classList.contains(`hidden`), true)
  assert.equal(ui.input.disabled, false)
  assert.equal(ui.submit.classList.contains(`disabled`), false)
  assert.equal(ui.status.classList.contains(`media_status_error`), true)

  // A late reply for the timed-out search is ignored
  App.on_media_results({
    kind: `youtube`,
    query: `synthwave`,
    id: first_id,
    results: [{id: `abc12345678`, title: `Late Song`, channel: `Band`, thumb: ``}],
  })

  assert.equal(ui.results.classList.contains(`hidden`), true)

  // Starting another search and losing connection unlocks immediately
  ui.submit.dispatch(`click`)
  assert.equal(ui.searching, true)
  App.fail_media_search(`Connection lost`)
  assert.equal(ui.searching, false)
  assert.equal(ui.submit.classList.contains(`disabled`), false)
  assert.equal(ui.status.textContent, `Connection lost`)

  // Trying to search while disconnected fails immediately without locking controls
  App.socket.connected = false
  ui.submit.dispatch(`click`)
  assert.equal(ui.searching, false)
  assert.equal(ui.submit.classList.contains(`disabled`), false)
  assert.equal(ui.status.textContent, `Not connected to the server`)
})

test(`image and YouTube result pickers support WASD, arrows, Space/Enter, and dead-tile recovery`, () => {
  let env = load_media_client()
  let {App, emitted} = env

  let make_key = (key, extra = {}) => ({
    key,
    repeat: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    prevented: false,
    preventDefault() { this.prevented = true },
    stopPropagation() {},
    ...extra,
  })

  // Image search with 6 results in a 4-column grid (row 0: 0..3, row 1: 4..5)
  App.show_image_prompt(`space`)
  let ui = App.media_ui
  let search_id = emitted[0].data.id

  App.on_media_results({
    kind: `image`,
    query: `space`,
    id: search_id,
    results: Array.from({length: 6}, (_, i) => ({
      url: `https://example.com/${i}.jpg`,
      thumb: `https://example.com/${i}t.jpg`,
      title: `Pic ${i}`,
    })),
  })

  // Results auto-select and focus the first tile so WASD / Space work immediately
  assert.equal(ui.selected_index, 0)
  assert.equal(env.doc.activeElement, ui.results.children[0])
  assert.equal(ui.results.children[0].classList.contains(`selected`), true)
  assert.equal(ui.results.children[0].getAttribute(`aria-selected`), `true`)

  // Stale key-repeat before a fresh press is ignored without drifting selection
  let stale = make_key(`d`, {repeat: true})
  assert.equal(App.check_media_keys(stale), true)
  assert.equal(stale.prevented, true)
  assert.equal(ui.selected_index, 0)

  // WASD moves cleanly across the 4-col grid (0 -> 1 -> 5 -> 1 -> 5 -> 4)
  assert.equal(App.check_media_keys(make_key(`d`)), true)
  assert.equal(ui.selected_index, 1)
  assert.equal(App.check_media_keys(make_key(`s`)), true)
  assert.equal(ui.selected_index, 5)
  assert.equal(App.check_media_keys(make_key(`s`)), true)
  assert.equal(ui.selected_index, 1)

  // W on row 0 wraps cleanly to the bottom of that column instead of jumping into the text input
  assert.equal(App.check_media_keys(make_key(`w`)), true)
  assert.equal(ui.selected_index, 5)
  assert.equal(env.doc.activeElement, ui.results.children[5])
  assert.equal(App.check_media_keys(make_key(`a`)), true)
  assert.equal(ui.selected_index, 4)

  // ArrowUp from row 0 focuses the search input; typing WASD there stays in the input; ArrowDown returns
  assert.equal(App.check_media_keys(make_key(`w`)), true)
  assert.equal(ui.selected_index, 0)
  assert.equal(App.check_media_keys(make_key(`ArrowUp`)), true)
  assert.equal(env.doc.activeElement, ui.input)
  assert.equal(App.check_media_keys(make_key(`w`)), false)
  assert.equal(App.check_media_keys(make_key(` `)), false)
  ui.input.dispatch(`keydown`, make_key(`ArrowDown`))
  assert.equal(env.doc.activeElement, ui.results.children[0])

  // Slash jumps to search input and selects its text
  assert.equal(App.check_media_keys(make_key(`/`)), true)
  assert.equal(env.doc.activeElement, ui.input)
  assert.equal(ui.input.selected_text, true)
  ui.input.dispatch(`keydown`, make_key(`ArrowDown`))

  // Dead selected thumbnail removes itself and hands selection + focus to the next tile
  let first_img = ui.results.children[0].children[0]
  first_img.dispatch(`error`)
  assert.equal(ui.results.children.length, 5)
  assert.equal(ui.selected_index, 0)
  assert.equal(ui.results.children[0].title, `Pic 1`)
  assert.equal(env.doc.activeElement, ui.results.children[0])

  // Repeated Space is ignored; fresh Space picks the selected image and closes the modal
  let held_space = make_key(` `, {repeat: true})
  assert.equal(App.check_media_keys(held_space), true)
  assert.equal(emitted.length, 1)
  let pick_space = make_key(` `)
  assert.equal(App.check_media_keys(pick_space), true)
  assert.equal(pick_space.prevented, true)
  assert.equal(emitted.length, 2)
  assert.equal(emitted[1].event, `image_url`)
  assert.equal(emitted[1].data.url, `https://example.com/1.jpg`)
  assert.equal(App.msg_media, undefined)

  // YouTube vertical list: WASD + Arrows wrap cleanly and Enter picks the selected song
  App.show_song_prompt(`synth`)
  let yt_ui = App.media_ui
  let yt_id = emitted[2].data.id

  App.on_media_results({
    kind: `youtube`,
    query: `synth`,
    id: yt_id,
    results: [
      {id: `vid00000001`, title: `Track 1`, channel: `Ch 1`, thumb: ``},
      {id: `vid00000002`, title: `Track 2`, channel: `Ch 2`, thumb: ``},
      {id: `vid00000003`, title: `Track 3`, channel: `Ch 3`, thumb: ``},
    ],
  })

  assert.equal(yt_ui.selected_index, 0)
  assert.equal(App.check_media_keys(make_key(`w`)), true)
  assert.equal(yt_ui.selected_index, 2)
  assert.equal(App.check_media_keys(make_key(`s`)), true)
  assert.equal(yt_ui.selected_index, 0)
  assert.equal(App.check_media_keys(make_key(`s`)), true)
  assert.equal(yt_ui.selected_index, 1)

  // Stationary mousemove with identical coordinates doesn't override keyboard selection; moving mouse does
  yt_ui.results.dispatch(`mousemove`, {target: yt_ui.results.children[2], clientX: 100, clientY: 200})
  assert.equal(yt_ui.selected_index, 2)
  assert.equal(App.check_media_keys(make_key(`w`)), true)
  assert.equal(yt_ui.selected_index, 1)
  yt_ui.results.dispatch(`mousemove`, {target: yt_ui.results.children[2], clientX: 100, clientY: 200})
  assert.equal(yt_ui.selected_index, 1)

  let pick_enter = make_key(`Enter`)
  assert.equal(App.check_media_keys(pick_enter), true)
  assert.equal(pick_enter.prevented, true)
  assert.equal(emitted.at(-1).event, `youtube_search`)
  assert.equal(emitted.at(-1).data.video_id, `vid00000002`)
  assert.equal(App.msg_media, undefined)
})

test(`server always replies with a media_results error on empty query, grace lock, rate limit, or crash`, async () => {
  let {App, sent, trigger} = create_server_harness()

  // Empty / whitespace query replies immediately instead of hanging
  trigger(`media_results`, {kind: `image`, query: `   `, id: 1})
  assert.equal(sent.at(-1).obj.type, `media_results`)
  assert.equal(sent.at(-1).obj.id, 1)
  assert.ok(sent.at(-1).obj.error)

  // Media grace period replies immediately instead of hanging
  App.check_media_grace = () => false
  trigger(`media_results`, {kind: `youtube`, query: `rock`, id: 2})
  assert.equal(sent.at(-1).obj.type, `media_results`)
  assert.equal(sent.at(-1).obj.id, 2)
  assert.ok(sent.at(-1).obj.error)
  App.check_media_grace = () => true

  // Unexpected rejection inside do_media_results still replies with an error
  let orig_search = App.search_images

  App.search_images = async () => {
    throw new Error(`boom`)
  }

  let orig_error = console.error
  console.error = () => {}

  try {
    trigger(`media_results`, {kind: `image`, query: `planets`, id: 3})
    await new Promise(resolve => setImmediate(resolve))
  }
  finally {
    console.error = orig_error
    App.search_images = orig_search
  }

  assert.equal(sent.at(-1).obj.type, `media_results`)
  assert.equal(sent.at(-1).obj.id, 3)
  assert.ok(sent.at(-1).obj.error)

  // Exhausting the media_search rate limit returns an immediate media_results error
  for (let i = 0; i < 12; i++) {
    trigger(`media_results`, {kind: `image`, query: `star ${i}`, id: 100 + i})
  }

  let rate_limited = sent.find(m => (m.obj.type === `media_results`) && (m.obj.error === `Too many searches, wait a bit`))
  assert.ok(rate_limited, `expected immediate rate-limit media_results error`)
})

test(`image search caps total timeout across multiple dead instances`, async (t) => {
  let now = 1000
  let real_now = Date.now
  Date.now = () => now

  t.after(() => {
    Date.now = real_now
  })

  let App = {
    read_file: () => { App.image_scraper = `ddg` },
    write_file: () => {},
  }

  require(path.join(root, `sockets/image_search.js`))({}, App)

  App.load_image_instances = () => {
    App.image_instances = [
      `https://one.invalid`,
      `https://two.invalid`,
      `https://three.invalid`,
      `https://four.invalid`,
    ]

    return App.image_instances
  }

  let timeouts_used = []
  let orig_error = console.error
  console.error = () => {}

  t.after(() => {
    console.error = orig_error
  })

  App.query_image_instance = async (instance, query, scraper, timeout) => {
    timeouts_used.push(timeout)
    now += timeout
    return {ok: false, error: `timed out`, ms: timeout}
  }

  let res = await App.search_images(`cat`)
  assert.equal(res, undefined)

  // 8s on instance 1, 6s remaining on instance 2, stops before instances 3 and 4
  assert.deepEqual(timeouts_used, [8000, 6000])
})

// Multi-player server harness with fake clock for testing YouTube locks, image buckets, and eviction
function create_media_server(t, var_overrides = {}) {
  let now = 1e12
  let real_now = Date.now
  Date.now = () => now

  t.after(() => {
    Date.now = real_now
  })

  let sent = []
  let broadcasts = []
  let worker_jobs = []
  let connection_handler
  let sockets_map = new Map()

  let io = {
    on(event, fn) {
      if (event === `connection`) {
        connection_handler = fn
      }
    },
    sockets: {sockets: sockets_map},
  }

  let App = {
    vars: {
      max_connections_per_ip: 8,
      max_images: 30,
      youtube_lock_seconds: 60,
      youtube_cooldown_seconds: 120,
      image_burst: 3,
      image_refill_seconds: 30,
      max_images_per_player: 8,
      ...var_overrides,
    },
    ships: [],
    images: [],
    emit: (socket, what, obj) => sent.push({socket, what, obj}),
    emit_all: (what, obj) => broadcasts.push({what, obj}),
    write_file: () => {},
    get_socket_ip: (s) => s.ip || `127.0.0.1`,
    is_ip_banned: () => false,
    is_loopback_ip: (ip) => ip === `127.0.0.1`,
    check_media_grace: () => true,
    image_worker: {
      postMessage: (job) => worker_jobs.push(job),
    },
  }

  let real_set_interval = globalThis.setInterval
  globalThis.setInterval = () => ({unref() {}})

  try {
    require(path.join(root, `sockets/limits.js`))(io, App)
    require(path.join(root, `sockets/media.js`))(io, App)
    require(path.join(root, `sockets/sockets.js`))(io, App)
  }
  finally {
    globalThis.setInterval = real_set_interval
  }

  // Avoid filesystem access in tests
  App.clean_unused_images = () => {}

  let next_id = 1

  let add_player = (username, opts = {}) => {
    let id = next_id
    next_id += 1
    let middlewares = []
    let handlers = {}

    let ship = {
      id,
      username,
      x: 100,
      y: 100,
      is_bot: Boolean(opts.is_bot),
      get_socket: () => (opts.is_bot ? null : socket),
    }

    let socket = {
      id: `sock_${id}`,
      ip: opts.ip || `10.0.0.${id}`,
      ak_ship: ship,
      ak_admin: Boolean(opts.admin),
      request: opts.sessionID ? {sessionID: opts.sessionID} : undefined,
      use: (fn) => middlewares.push(fn),
      on: (event, fn) => { handlers[event] = fn },
      disconnect: () => {},
    }

    App.ships.push(ship)

    if (!opts.is_bot) {
      sockets_map.set(socket.id, socket)
      connection_handler(socket)
    }

    let trigger = (event, data) => {
      let idx = 0

      let next = () => {
        if (idx < middlewares.length) {
          let mw = middlewares[idx]
          idx += 1
          mw([event, data], next)
          return
        }

        if (handlers[event]) {
          handlers[event](data)
        }
      }

      next()
    }

    return {ship, socket, trigger}
  }

  return {
    App,
    sent,
    broadcasts,
    worker_jobs,
    add_player,
    advance: (ms) => { now += ms },
  }
}

test(`YouTube song lock, duration-aware unlock, self-override, and DJ cooldown`, (t) => {
  let env = create_media_server(t)
  let {App, sent, broadcasts, add_player, advance} = env

  // Mock YouTube video lookup with configurable duration
  let video_meta = {
    song1111111: {title: `Long Track`, duration: 200},
    song2222222: {title: `Fixed Track`, duration: 180},
    song3333333: {title: `Third Track`, duration: 180},
    short444444: {title: `Short Clip`, duration: 20},
    bob55555555: {title: `Bob Track`, duration: 180},
  }

  App.perform_youtube_search = (opts, cb) => {
    let meta = video_meta[opts.id]
    cb(meta ? {success: true, id: opts.id, ...meta} : {success: false})
  }

  let alice = add_player(`Alice`, {sessionID: `sess-alice`})
  let bob = add_player(`Bob`, {sessionID: `sess-bob`})

  // Alice plays a track; public broadcast must not expose server-only owner
  alice.trigger(`youtube_search`, {video_id: `song1111111`})
  assert.equal(App.youtube.id, `song1111111`)
  let yt_broadcast = broadcasts.find(b => b.obj.type === `youtube_result`)
  assert.ok(yt_broadcast)
  assert.equal(yt_broadcast.obj.owner, undefined)
  assert.equal(yt_broadcast.obj.self_overrides, undefined)

  // Bob is blocked during the 60s song lock
  advance(10000)
  bob.trigger(`youtube_search`, {video_id: `bob55555555`})
  assert.equal(App.youtube.id, `song1111111`)
  let bob_err = sent.filter(m => (m.socket === bob.socket) && (m.obj.type === `error`)).at(-1)
  assert.match(bob_err.obj.message, /locked for 50s \(picked by Alice\)/)

  // Alice gets 1 free self-override to fix a mistake
  alice.trigger(`youtube_search`, {video_id: `song2222222`})
  assert.equal(App.youtube.id, `song2222222`)

  // A second immediate self-override hits Alice's per-player DJ cooldown
  alice.trigger(`youtube_search`, {video_id: `song3333333`})
  assert.equal(App.youtube.id, `song2222222`)
  let alice_err = sent.filter(m => (m.socket === alice.socket) && (m.obj.type === `error`)).at(-1)
  assert.match(alice_err.obj.message, /pick another song in/)

  // Once the 60s lock passes, Bob can play a short 20s clip
  advance(61000)
  bob.trigger(`youtube_search`, {video_id: `short444444`})
  assert.equal(App.youtube.id, `short444444`)

  // Alice's 120s cooldown still has 49s left while Bob's 20s clip only locks for 10s;
  // check_youtube_allowed must report the longer wait (cooldown) so the UI doesn't unlock early
  advance(10000)
  let cd_check = App.check_youtube_allowed(alice.socket)
  assert.equal(cd_check.ok, false)
  assert.equal(cd_check.reason, `cooldown`)
  assert.equal(cd_check.wait_ms, 49000)

  // Once the 20s clip finishes (well before 60s), the song lock unlocks automatically
  advance(11000)
  assert.equal(App.youtube_lock_left(App.youtube, App.get_media_limits()), 0)

  // Admin bypasses both song lock and cooldown
  let admin = add_player(`Admin`, {sessionID: `sess-admin`, admin: true})
  bob.trigger(`youtube_search`, {video_id: `bob55555555`})
  advance(5000)
  admin.trigger(`youtube_search`, {video_id: `song1111111`})
  assert.equal(App.youtube.id, `song1111111`)
})

test(`overlapping youtube_search from the same socket does not burn self-override`, (t) => {
  let env = create_media_server(t)
  let {App, add_player} = env
  let pending = []

  App.perform_youtube_search = (opts, cb) => {
    pending.push({opts, cb})
  }

  let alice = add_player(`Alice`, {sessionID: `sess-alice`})
  add_player(`Bob`, {sessionID: `sess-bob`})

  // Two rapid requests before the first resolves: second must be ignored while first is in flight
  alice.trigger(`youtube_search`, {video_id: `song1111111`})
  alice.trigger(`youtube_search`, {video_id: `song2222222`})
  assert.equal(pending.length, 1)

  // Resolving the first commits Song 1 with 0 self-overrides used
  pending[0].cb({success: true, id: `song1111111`, title: `First`, duration: 180})
  assert.equal(App.youtube.id, `song1111111`)
  assert.equal(App.youtube.self_overrides, 0)
  assert.equal(alice.socket.ak_yt_pending, false)

  // Alice still has her free self-override available afterwards
  alice.trigger(`youtube_search`, {video_id: `song2222222`})
  assert.equal(pending.length, 2)
  pending[1].cb({success: true, id: `song2222222`, title: `Fixed`, duration: 180})
  assert.equal(App.youtube.id, `song2222222`)
  assert.equal(App.youtube.self_overrides, 1)
})

test(`disconnected ship before image finishes processing refunds the reserved slot`, (t) => {
  let env = create_media_server(t)
  let {App, worker_jobs, add_player} = env
  let alice = add_player(`Alice`, {sessionID: `reload-session`})
  add_player(`Bob`, {sessionID: `bob-session`})

  // Spend all 3 burst charges
  for (let i = 0; i < 3; i++) {
    alice.trigger(`image_url`, {url: `https://example.com/${i}.png`, title: `Pic ${i}`})
  }

  assert.equal(worker_jobs.length, 3)

  // Alice disconnects/reloads before job 0 finishes processing
  App.ships = App.ships.filter(s => s !== alice.ship)
  App.on_image_processed({...worker_jobs[0].data, name: `orphan.png`})
  assert.equal(App.images.length, 0)

  // Reconnected tab sharing the session got the dropped charge refunded
  let alice_rejoined = add_player(`Alice`, {sessionID: `reload-session`})
  alice_rejoined.trigger(`image_url`, {url: `https://example.com/new.png`, title: `New`})
  assert.equal(worker_jobs.length, 4)
})

test(`image burst bucket is session-backed, refunds failures, and caps active images per player`, (t) => {
  let env = create_media_server(t)
  let {App, sent, broadcasts, worker_jobs, add_player, advance} = env
  let alice = add_player(`Alice`, {sessionID: `shared-session`})
  let bob = add_player(`Bob`, {sessionID: `bob-session`})

  // Alice can place a burst of 3 images
  for (let i = 0; i < 3; i++) {
    alice.trigger(`image_url`, {url: `https://example.com/${i}.png`, title: `Pic ${i}`})
  }

  assert.equal(worker_jobs.length, 3)

  // 4th immediate image is rejected with a clear wait notice (not silently dropped)
  alice.trigger(`image_url`, {url: `https://example.com/4.png`, title: `Pic 4`})
  assert.equal(worker_jobs.length, 3)
  let err = sent.filter(m => (m.socket === alice.socket) && (m.obj.type === `error`)).at(-1)
  assert.match(err.obj.message, /Wait 30s before placing another image/)

  // A second tab / reconnect sharing the same session cannot bypass the image bucket
  let alice_tab2 = add_player(`Alice2`, {sessionID: `shared-session`})
  alice_tab2.trigger(`image_url`, {url: `https://example.com/5.png`, title: `Pic 5`})
  assert.equal(worker_jobs.length, 3)

  // A failed download refunds the slot so dead links don't penalize the player
  App.on_image_error(worker_jobs[0].data)
  alice.trigger(`image_url`, {url: `https://example.com/retry.png`, title: `Retry`})
  assert.equal(worker_jobs.length, 4)

  // After 30s, 1 more charge refills
  advance(30000)
  alice.trigger(`image_url`, {url: `https://example.com/after.png`, title: `After`})
  assert.equal(worker_jobs.length, 5)

  // Per-player active map cap (8 in a 2-5 human room) evicts only that player's oldest image
  let alice_owner = App.media_owner_key(alice.socket)
  let bob_owner = App.media_owner_key(bob.socket)

  App.on_image_processed({
    name: `bob_1.png`,
    x: 50,
    y: 50,
    title: `Bob Art`,
    ship_id: bob.ship.id,
    owner: bob_owner,
  })

  // The board is told to drop the threads of images that left the map, with the image already gone
  let placed_at_sync = []
  App.board_sync_image_threads = () => placed_at_sync.push(App.images.map(img => img.name))

  for (let i = 1; i <= 9; i++) {
    App.on_image_processed({
      name: `alice_${i}.png`,
      x: i * 10,
      y: 20,
      title: `Alice ${i}`,
      ship_id: alice.ship.id,
      owner: alice_owner,
    })
  }

  let alice_images = App.images.filter(img => img.owner === alice_owner)
  let bob_images = App.images.filter(img => img.owner === bob_owner)
  assert.equal(alice_images.length, 8)
  assert.equal(alice_images[0].name, `alice_2.png`)
  assert.equal(bob_images.length, 1)
  assert.equal(bob_images[0].name, `bob_1.png`)

  // Eviction was broadcast to clients and public add_image never exposes owner
  let eviction = broadcasts.find(b => (b.obj.type === `remove_images`) && b.obj.names.includes(`alice_1.png`))
  assert.ok(eviction)
  let add_msg = broadcasts.find(b => (b.obj.type === `add_image`) && (b.obj.name === `alice_9.png`))
  assert.equal(add_msg.obj.owner, undefined)
  assert.equal(placed_at_sync.length, 9)
  assert.equal(placed_at_sync.at(-1).includes(`alice_1.png`), false)

  // A failing board never gets in the way of removing images
  App.board_sync_image_threads = () => {
    throw new Error(`board down`)
  }

  let silenced = console.error

  console.error = () => {}

  App.clear_images()
  console.error = silenced
  assert.equal(App.images.length, 0)
})

test(`media limits scale by active human count and ignore bots`, (t) => {
  let env = create_media_server(t)
  let {App, add_player} = env
  add_player(`Solo`, {sessionID: `s1`})
  add_player(`Bot1`, {is_bot: true})
  add_player(`Bot2`, {is_bot: true})

  // 1 human + 2 bots counts as solo
  let solo = App.get_media_limits()
  assert.equal(solo.humans, 1)
  assert.equal(solo.youtube_lock_ms, 0)
  assert.equal(solo.youtube_cooldown_ms, 0)
  assert.equal(solo.image_burst, 5)
  assert.equal(solo.max_images_per_player, 0)

  // 2 humans uses normal vars.json defaults
  add_player(`Two`, {sessionID: `s2`})
  let normal = App.get_media_limits()
  assert.equal(normal.humans, 2)
  assert.equal(normal.youtube_lock_ms, 60000)
  assert.equal(normal.youtube_cooldown_ms, 120000)
  assert.equal(normal.image_burst, 3)
  assert.equal(normal.image_refill_ms, 30000)
  assert.equal(normal.max_images_per_player, 8)

  // 6+ humans tightens limits automatically
  for (let i = 3; i <= 6; i++) {
    add_player(`P${i}`, {sessionID: `s${i}`})
  }

  let busy = App.get_media_limits()
  assert.equal(busy.humans, 6)
  assert.equal(busy.youtube_lock_ms, 90000)
  assert.equal(busy.youtube_cooldown_ms, 180000)
  assert.equal(busy.image_burst, 2)
  assert.equal(busy.image_refill_ms, 45000)
  assert.equal(busy.max_images_per_player, 6)
})

test(`client media_state locks image and song buttons independently and refills charges`, () => {
  let now = 1e12
  let img_btn = make_element(`div`)
  img_btn.dataset.title = `Place image`
  let yt_btn = make_element(`div`)
  yt_btn.dataset.title = `Play song`
  let chat_msgs = []
  let elements = {"#image_button": img_btn, "#play_song": yt_btn}

  let FakeDate = {now: () => now}

  let context = vm.createContext({
    App: {
      SECOND: 1000,
      config: {music: true},
      socket: {connected: true},
      clean_string: (s) => (s ? String(s).trim() : ``),
      emit: () => {},
      chat_msg: (m) => chat_msgs.push(m),
      get_ship_coords: () => [0, 0],
      focus_canvas: () => {},
    },
    DOM: {
      create: (tag, cls) => make_element(tag, cls),
      ev: (el, type, fn) => el.addEventListener(type, fn),
      el: (sel) => elements[sel] || make_element(`div`),
    },
    Msg: {
      factory: () => ({is_open: () => false, set: () => {}, show: () => {}, close: () => {}}),
    },
    Array,
    Boolean,
    Date: FakeDate,
    Math,
    Number,
    String,
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
  })

  vm.runInContext(fs.readFileSync(path.join(root, `public/js/main/media.js`), `utf8`), context)
  let client = context.App

  // Song locked, images still have 2/3 charges ready with 30s until full refill
  client.set_media_state({
    image_wait_ms: 0,
    image_next_ms: 30000,
    image_refill_ms: 30000,
    image_charges: 2,
    image_max: 3,
    youtube_wait_ms: 42000,
    youtube_reason: `lock`,
    youtube_picker: `Alice`,
  })

  assert.equal(img_btn.classList.contains(`media_locked`), false)
  assert.equal(img_btn.title, `Place image (2/3 ready)`)
  assert.equal(yt_btn.classList.contains(`media_locked`), true)
  assert.match(yt_btn.title, /Current song is locked for 42s \(picked by Alice\)/)

  // Trying to open song prompt explains the lock; image prompt is allowed
  assert.equal(client.check_youtube_lock(), true)
  assert.equal(client.check_image_lock(), false)
  assert.match(chat_msgs.at(-1).msg, /Current song is locked for 42s/)

  // After 30s, the 3rd image charge refills locally and restores the clean base tooltip
  now += 30000
  client.update_media_lock()
  assert.equal(client.image_charges, 3)
  assert.equal(img_btn.title, `Place image`)

  // Now images are on cooldown while YouTube is free
  client.set_media_state({
    image_wait_ms: 19000,
    image_next_ms: 19000,
    image_refill_ms: 30000,
    image_charges: 0,
    image_max: 3,
    youtube_wait_ms: 0,
    youtube_reason: ``,
    youtube_picker: ``,
  })

  assert.equal(img_btn.classList.contains(`media_locked`), true)
  assert.match(img_btn.title, /Wait 19s before placing another image/)
  assert.equal(yt_btn.classList.contains(`media_locked`), false)
  assert.equal(yt_btn.title, `Play song`)
  assert.equal(client.check_image_lock(), true)
  assert.equal(client.check_youtube_lock(), false)
})

test(`new uploads remove images covered at least 70% while keeping less-covered ones`, (t) => {
  let env = create_media_server(t, {bg_width: 3000, bg_height: 3000, image_cover_percent: 70})
  let {App, broadcasts, add_player} = env
  let alice = add_player(`Alice`, {sessionID: `cover-alice`})
  let bob = add_player(`Bob`, {sessionID: `cover-bob`})
  let alice_owner = App.media_owner_key(alice.socket)
  let bob_owner = App.media_owner_key(bob.socket)

  // Base 200x200 image at (1000, 1000) -> box [900..1100, 900..1100]
  App.on_image_processed({
    name: `base_keep.jpg`,
    x: 1000,
    y: 1000,
    width: 200,
    height: 200,
    title: `Base Keep`,
    ship_id: alice.ship.id,
    owner: alice_owner,
  })

  // Shifted 62px right -> 138/200 = 69% covered, must remain
  App.on_image_processed({
    name: `top_69.jpg`,
    x: 1062,
    y: 1000,
    width: 200,
    height: 200,
    title: `Top 69`,
    ship_id: bob.ship.id,
    owner: bob_owner,
  })

  assert.deepEqual(App.images.map(img => img.name), [`base_keep.jpg`, `top_69.jpg`])
  assert.equal(broadcasts.some(b => b.obj.type === `remove_images`), false)

  // Separate area: 200x200 at (2000, 1000), then shifted 60px right -> exact 70% covered
  App.on_image_processed({
    name: `base_drop.jpg`,
    x: 2000,
    y: 1000,
    width: 200,
    height: 200,
    title: `Base Drop`,
    ship_id: alice.ship.id,
    owner: alice_owner,
  })

  let before_broadcasts = broadcasts.length

  App.on_image_processed({
    name: `top_70.jpg`,
    x: 2060,
    y: 1000,
    width: 200,
    height: 200,
    title: `Top 70`,
    ship_id: bob.ship.id,
    owner: bob_owner,
  })

  assert.deepEqual(App.images.map(img => img.name), [`base_keep.jpg`, `top_69.jpg`, `top_70.jpg`])
  let recent = broadcasts.slice(before_broadcasts).map(b => b.obj)
  assert.equal(recent[0].type, `remove_images`)
  assert.deepEqual(recent[0].names, [`base_drop.jpg`])
  assert.equal(recent[1].type, `add_image`)
  assert.equal(recent[1].name, `top_70.jpg`)
  assert.equal(recent[1].width, 200)
  assert.equal(recent[1].height, 200)

  // Small image placed over a large image never deletes the large one,
  // while a large image placed over a small one deletes the buried small image
  App.on_image_processed({
    name: `large.jpg`,
    x: 1500,
    y: 2200,
    width: 400,
    height: 400,
    title: `Large`,
    ship_id: alice.ship.id,
    owner: alice_owner,
  })

  App.on_image_processed({
    name: `small.jpg`,
    x: 1500,
    y: 2200,
    width: 100,
    height: 100,
    title: `Small`,
    ship_id: bob.ship.id,
    owner: bob_owner,
  })

  assert.ok(App.images.some(img => img.name === `large.jpg`))
  assert.ok(App.images.some(img => img.name === `small.jpg`))

  App.on_image_processed({
    name: `medium_cover.jpg`,
    x: 1500,
    y: 2200,
    width: 120,
    height: 120,
    title: `Medium Cover`,
    ship_id: alice.ship.id,
    owner: alice_owner,
  })

  assert.ok(App.images.some(img => img.name === `large.jpg`))
  assert.equal(App.images.some(img => img.name === `small.jpg`), false)
  assert.ok(App.images.some(img => img.name === `medium_cover.jpg`))
})

test(`covered image math uses exact union area, surviving occluders, and clamped map edges`, (t) => {
  let env = create_media_server(t, {bg_width: 3000, bg_height: 3000, image_cover_percent: 70})
  let {App, add_player} = env
  let alice = add_player(`Alice`, {sessionID: `union-alice`})
  let owner = App.media_owner_key(alice.socket)

  // Target 200x200 at (1000, 1000) -> [900..1100, 900..1100]
  App.on_image_processed({
    name: `target.jpg`,
    x: 1000,
    y: 1000,
    width: 200,
    height: 200,
    title: `Target`,
    ship_id: alice.ship.id,
    owner,
  })

  // Cover 1: [900..1000, 900..1100] -> 50% of target
  App.on_image_processed({
    name: `cover_1.jpg`,
    x: 950,
    y: 1000,
    width: 100,
    height: 200,
    title: `Cover 1`,
    ship_id: alice.ship.id,
    owner,
  })

  // Cover 2: [920..1020, 900..1100] -> overlaps Cover 1 by 80% (so Cover 1 is removed!)
  // Wait: place Cover 2 slightly offset so Cover 1 is only 50% covered and stays:
  // Cover 2: [950..1030, 900..1100] -> 50% of Cover 1, union on Target is [900..1030] = 65% (< 70%)
  // Naive sum would be 50% + 40% = 90%, so keeping target proves we don't double-count overlaps
  App.on_image_processed({
    name: `cover_2.jpg`,
    x: 990,
    y: 1000,
    width: 80,
    height: 200,
    title: `Cover 2`,
    ship_id: alice.ship.id,
    owner,
  })

  assert.deepEqual(App.images.map(img => img.name), [`target.jpg`, `cover_1.jpg`, `cover_2.jpg`])

  // Cover 3: [1070..1110, 900..1100] -> adds 15% more on target (total union 80% >= 70%)
  App.on_image_processed({
    name: `cover_3.jpg`,
    x: 1090,
    y: 1000,
    width: 40,
    height: 200,
    title: `Cover 3`,
    ship_id: alice.ship.id,
    owner,
  })

  assert.deepEqual(App.images.map(img => img.name), [`cover_1.jpg`, `cover_2.jpg`, `cover_3.jpg`])

  // Clamped map corner: centers (10, 10) and (80, 80) with 200x200 both clamp to [0..200, 0..200]
  App.on_image_processed({
    name: `corner_old.jpg`,
    x: 10,
    y: 10,
    width: 200,
    height: 200,
    title: `Corner Old`,
    ship_id: alice.ship.id,
    owner,
  })

  App.on_image_processed({
    name: `corner_new.jpg`,
    x: 80,
    y: 80,
    width: 200,
    height: 200,
    title: `Corner New`,
    ship_id: alice.ship.id,
    owner,
  })

  assert.equal(App.images.some(img => img.name === `corner_old.jpg`), false)
  assert.ok(App.images.some(img => img.name === `corner_new.jpg`))

  // A removed image does not keep counting as occluder for older images beneath it
  App.images = [
    {name: `bottom.jpg`, x: 2000, y: 2000, width: 200, height: 200},
    {name: `middle.jpg`, x: 1900, y: 2000, width: 200, height: 200},
    {name: `top.jpg`, x: 1900, y: 2000, width: 200, height: 200},
  ]

  let dropped = App.find_covered_images(App.images, 70).map(img => img.name)
  assert.deepEqual(dropped, [`middle.jpg`])
})

test(`covered removal backfills legacy image dimensions from disk, deletes files immediately, and runs before per-player cap`, async (t) => {
  const os = require(`os`)
  const sharp = require(`sharp`)
  let tmp_dir = fs.mkdtempSync(path.join(os.tmpdir(), `armtrak-cover-`))

  t.after(() => {
    fs.rmSync(tmp_dir, {recursive: true, force: true})
  })

  let env = create_media_server(t, {bg_width: 3000, bg_height: 3000, image_cover_percent: 70})
  let {App, add_player} = env
  App.render_dir = tmp_dir
  let alice = add_player(`Alice`, {sessionID: `legacy-alice`})
  add_player(`Bob`, {sessionID: `legacy-bob`})
  let alice_owner = App.media_owner_key(alice.socket)

  // Write real rendered PNG and JPEG files without stored width/height in App.images (legacy format)
  let png_path = path.join(tmp_dir, `legacy.png`)
  let jpg_path = path.join(tmp_dir, `legacy.jpg`)

  await sharp({create: {width: 200, height: 200, channels: 4, background: {r: 255, g: 0, b: 0, alpha: 1}}})
    .png()
    .toFile(png_path)

  await sharp({create: {width: 240, height: 180, channels: 3, background: {r: 0, g: 128, b: 255}}})
    .jpeg()
    .toFile(jpg_path)

  App.images = [
    {name: `legacy.png`, url: `images/render/legacy.png`, x: 500, y: 500, username: `Alice`, owner: alice_owner},
    {name: `legacy.jpg`, url: `images/render/legacy.jpg`, x: 1500, y: 500, username: `Alice`, owner: alice_owner},
  ]

  // Fill Alice up to 8 active images total, spaced apart so none overlap
  for (let i = 1; i <= 6; i++) {
    App.images.push({
      name: `slot_${i}.jpg`,
      url: `images/render/slot_${i}.jpg`,
      x: 400 + (i * 350),
      y: 2500,
      width: 200,
      height: 200,
      username: `Alice`,
      owner: alice_owner,
    })
  }

  assert.equal(App.images.length, 8)

  // Upload a 9th image directly over legacy.jpg: legacy.jpg is removed as covered first,
  // so legacy.png (Alice's oldest still-visible image) is NOT evicted by max_images_per_player
  App.on_image_processed({
    name: `replacement.jpg`,
    x: 1500,
    y: 500,
    width: 240,
    height: 180,
    title: `Replacement`,
    ship_id: alice.ship.id,
    owner: alice_owner,
  })

  assert.equal(App.images.length, 8)
  assert.equal(App.images.some(img => img.name === `legacy.jpg`), false)
  let kept_png = App.images.find(img => img.name === `legacy.png`)
  assert.ok(kept_png)
  assert.equal(kept_png.width, 200)
  assert.equal(kept_png.height, 200)

  // Allow async fs.unlink to finish and verify the covered file was deleted from disk
  await new Promise(resolve => setTimeout(resolve, 50))
  assert.equal(fs.existsSync(jpg_path), false)
  assert.equal(fs.existsSync(png_path), true)
})

test(`image_cover_percent of 0 disables automatic covered-image removal`, (t) => {
  let env = create_media_server(t, {bg_width: 3000, bg_height: 3000, image_cover_percent: 0})
  let {App, add_player} = env
  let alice = add_player(`Alice`, {sessionID: `off-alice`})
  let owner = App.media_owner_key(alice.socket)

  App.on_image_processed({name: `one.jpg`, x: 1000, y: 1000, width: 200, height: 200, title: `One`, ship_id: alice.ship.id, owner})
  App.on_image_processed({name: `two.jpg`, x: 1000, y: 1000, width: 200, height: 200, title: `Two`, ship_id: alice.ship.id, owner})
  assert.deepEqual(App.images.map(img => img.name), [`one.jpg`, `two.jpg`])
})

test(`client remove_images unstages covered images, frees textures, and updates viewer state`, () => {
  let refreshed = 0
  let closed_pixels = 0
  let destroyed_textures = 0
  let viewer_open = true
  let viewer_img = make_element(`img`)
  viewer_img.src = `https://example.com/images/render/kept.jpg`
  let viewer_text = make_element(`div`)

  let elements = {
    "#image_viewer_image": viewer_img,
    "#image_viewer_text": viewer_text,
  }

  let make_fake_image = (name, date) => {
    let texture = {
      source: {resource: {close: () => { closed_pixels += 1 }}},
      destroy: () => { destroyed_textures += 1 },
    }

    let bitmap = {
      destroyed: false,
      texture,
      destroy() { this.destroyed = true },
    }

    return {name, date, bitmap, url: `images/render/${name}`}
  }

  let kept = make_fake_image(`kept.jpg`, 2000)
  let covered = make_fake_image(`covered.jpg`, 1000)
  let loading = make_fake_image(`loading_covered.jpg`, 1500)

  let App = {
    SECOND: 1000,
    images: [covered, kept],
    loading_images: new Set([loading]),
    last_image: covered,
    image_viewer_image: 1,
    image_viewer_current: kept,
    refresh_stage: () => { refreshed += 1 },
    msg_image_viewer: {
      is_open: () => viewer_open,
      close: () => { viewer_open = false },
    },
    image_loader: {cancel: () => {}},
  }

  let context = vm.createContext({
    App,
    DOM: {
      el: (sel) => elements[sel] || make_element(`div`),
      create: (tag, cls) => make_element(tag, cls),
      ev: (el, type, fn) => el.addEventListener(type, fn),
    },
    PIXI: {Texture: {EMPTY: {}}},
    Array,
    Set,
  })

  vm.runInContext(fs.readFileSync(path.join(root, `public/js/main/images.js`), `utf8`), context)
  context.App.remove_images([`covered.jpg`, `loading_covered.jpg`])

  assert.deepEqual(context.App.images.map(img => img.name), [`kept.jpg`])
  assert.equal(context.App.loading_images.size, 0)
  assert.equal(context.App.last_image, null)
  assert.equal(covered.bitmap.destroyed, true)
  assert.equal(loading.bitmap.destroyed, true)
  assert.equal(kept.bitmap.destroyed, false)
  assert.equal(destroyed_textures, 2)
  assert.equal(closed_pixels, 2)
  assert.equal(refreshed, 1)
  assert.equal(context.App.image_viewer_image, 0)
  assert.equal(viewer_text.textContent, `Images (1/1)`)

  // Removing the currently shown image closes the viewer when no images remain, even without a loaded src
  viewer_img.src = ``
  context.App.remove_images([`kept.jpg`])
  assert.equal(context.App.images.length, 0)
  assert.equal(viewer_open, false)
  assert.equal(context.App.image_viewer_current, null)
})

test(`client image brightness defaults to 50%, dims via layer tint so stars stay hidden, and migrates legacy opacity`, () => {
  let vars = JSON.parse(fs.readFileSync(path.join(root, `vars.json`), `utf8`))
  assert.equal(vars.images_brightness, 50)
  let saves = 0
  let culled = 0
  let image_layer = {visible: true, alpha: 1, tint: 0xffffff, filters: null}

  let App = {
    SECOND: 1000,
    vars,
    config: {},
    images: [],
    image_layer,
    badge_layer: {visible: true},
    camera_box: {x: 0, y: 0, width: 500, height: 500},
    save_config: () => { saves += 1 },
  }

  let context = vm.createContext({
    App,
    DOM: {
      el: () => make_element(`div`),
      create: (tag, cls) => make_element(tag, cls),
      ev: (el, type, fn) => el.addEventListener(type, fn),
    },
    PIXI: {Texture: {EMPTY: {}}},
  })

  vm.runInContext(fs.readFileSync(path.join(root, `public/js/main/images.js`), `utf8`), context)
  let orig_cull = context.App.cull_images

  context.App.cull_images = () => {
    culled += 1
    orig_cull()
  }

  // Startup applies default 50% via layer tint without persisting to config
  assert.equal(context.App.get_brightness(), 50)
  context.App.apply_images_brightness(context.App.get_brightness())
  assert.equal(saves, 0)
  assert.equal(context.App.config.brightness, undefined)
  assert.equal(image_layer.visible, true)
  assert.equal(image_layer.alpha, 1)
  assert.equal(image_layer.tint, 0x808080)
  assert.equal(image_layer.filters, null)
  assert.equal(culled, 1)

  // Legacy saved opacity config is respected until the user changes brightness
  context.App.config.opacity = 35
  assert.equal(context.App.get_brightness(), 35)

  // User slider change updates tint, migrates legacy config key, and saves config
  context.App.change_images_brightness(75)
  assert.equal(saves, 1)
  assert.equal(context.App.config.brightness, 75)
  assert.equal(context.App.config.opacity, undefined)
  assert.equal(image_layer.alpha, 1)
  assert.equal(image_layer.tint, 0xbfbfbf)
  assert.equal(image_layer.filters, null)

  // 100% restores full white tint
  context.App.change_images_brightness(100)
  assert.equal(image_layer.visible, true)
  assert.equal(image_layer.alpha, 1)
  assert.equal(image_layer.tint, 0xffffff)
  assert.equal(image_layer.filters, null)

  // 0% hides the layer and skips culling
  let culled_before_zero = culled
  context.App.change_images_brightness(0)
  assert.equal(image_layer.visible, false)
  assert.equal(culled, culled_before_zero)
})

test(`image titles and positions from clients and search results are sanitized, and bad video ids never reach YouTube`, (t) => {
  let env = create_media_server(t)
  let {App, sent, add_player} = env
  let alice = add_player(`Alice`, {sessionID: `sess-alice`})
  let owner = App.media_owner_key(alice.socket)
  let job = {ship_id: alice.ship.id, owner}

  // The real server loads the shared helpers, this test server only has the media module
  let shared = {}
  require(path.join(root, `public/js/shared/shared.js`))(null, shared)
  App.clean_string = shared.clean_string

  // A search result's title can be any type or length (it comes from a third-party instance)
  App.on_image_processed({...job, name: `a.png`, x: 100, y: 200, title: {evil: true}})
  App.on_image_processed({...job, name: `b.png`, x: 900, y: 900, title: `x`.repeat(5000)})
  App.on_image_processed({...job, name: `c.png`, x: 1e21, y: -500, title: `  Nice‮ cat  `})
  let [a, b, c] = App.images
  assert.equal(a.title, `Image`)
  assert.equal(b.title.length, 100)
  assert.equal(c.title, `Nice cat`)

  // Positions stay whole and inside the arena
  assert.deepEqual([a.x, a.y], [100, 200])
  assert.deepEqual([c.x, c.y], [3000, 0])

  let lookups = 0

  App.perform_youtube_search = (opts, cb) => {
    lookups += 1
    cb({success: true, id: opts.id, title: `Song`, duration: 100})
  }

  for (let video_id of [`short`, `x`.repeat(5000), `abc1234567&key=1`]) {
    alice.trigger(`youtube_search`, {video_id})
  }

  assert.equal(lookups, 0)
  assert.equal(App.youtube, undefined)
  assert.equal(sent.filter(m => (m.socket === alice.socket) && (m.obj.type === `search_error`)).length, 3)

  // A real id still plays, the rejected ones didn't leave the socket stuck as pending
  alice.trigger(`youtube_search`, {video_id: `abc12345678`})
  assert.equal(lookups, 1)
  assert.equal(App.youtube.id, `abc12345678`)
})
