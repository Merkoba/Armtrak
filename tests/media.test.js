// Media search popup loading state, button locking, timeouts, and server error replies
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const fs = require(`fs`)
const path = require(`path`)
const vm = require(`vm`)
const {root} = require(`./helpers/game`)

// Minimal fake DOM element for testing media.js without a browser
function make_element(tag, cls = ``) {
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
    },

    remove() {
      if (!this.parentElement) {
        return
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
    create: (tag, cls) => make_element(tag, cls),
    ev: (el, type, fn) => el.addEventListener(type, fn),
    el: () => make_element(`div`),
  }

  let Msg = {
    factory: (opts) => {
      let open = false
      let content = null

      return {
        is_open: () => open,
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
