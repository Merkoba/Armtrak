// Client image upload progress popup: XHR progress, processing, completion, errors, cancel, and stack cap
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const fs = require(`fs`)
const path = require(`path`)
const vm = require(`vm`)
const {root} = require(`./helpers/game`)

// Minimal fake DOM element for testing upload progress in images.js without a browser
function make_element(tag, cls = ``, id = ``) {
  let classes = new Set(cls ? cls.split(/\s+/).filter(Boolean) : [])
  let listeners = {}

  let el = {
    tagName: tag.toUpperCase(),
    id,
    children: [],
    style: {},
    textContent: ``,
    innerHTML: ``,
    title: ``,
    type: ``,
    blurred: false,
    parentElement: null,
    get firstElementChild() { return this.children[0] || null },

    blur() {
      this.blurred = true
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
    },

    append(...nodes) {
      for (let node of nodes) {
        if (node && (typeof node === `object`)) {
          node.parentElement = this
        }

        this.children.push(node)
      }
    },

    addEventListener(type, fn) {
      if (!listeners[type]) {
        listeners[type] = []
      }

      listeners[type].push(fn)
    },

    dispatch(type, event = {}) {
      event.stopPropagation = event.stopPropagation || (() => { })
      event.preventDefault = event.preventDefault || (() => { })

      for (let fn of listeners[type] || []) {
        fn(event)
      }
    },

    query(cls_name) {
      for (let child of this.children) {
        if (child.classList && child.classList.contains(cls_name)) {
          return child
        }

        if (child.query) {
          let found = child.query(cls_name)

          if (found) {
            return found
          }
        }
      }

      return null
    },
  }

  return el
}

// Fake XMLHttpRequest that lets tests drive upload progress, load, error, and abort events
function make_xhr_class(instances) {
  return class FakeXHR {
    constructor() {
      this.readyState = 0
      this.status = 0
      this.responseText = ``
      this.method = ``
      this.url = ``
      this.body = null
      this.aborted = false
      this.listeners = {}
      this.upload_listeners = {}

      this.upload = {
        addEventListener: (type, fn) => {
          if (!this.upload_listeners[type]) {
            this.upload_listeners[type] = []
          }

          this.upload_listeners[type].push(fn)
        },
      }

      instances.push(this)
    }

    addEventListener(type, fn) {
      if (!this.listeners[type]) {
        this.listeners[type] = []
      }

      this.listeners[type].push(fn)
    }

    open(method, url) {
      this.method = method
      this.url = url
      this.readyState = 1
    }

    send(body) {
      this.body = body
    }

    abort() {
      this.aborted = true
      this.emit(`abort`)
    }

    emit_upload(type, event = {}) {
      for (let fn of this.upload_listeners[type] || []) {
        fn(event)
      }
    }

    emit(type, event = {}) {
      for (let fn of this.listeners[type] || []) {
        fn(event)
      }
    }
  }
}

// Load public/js/main/images.js in a sandboxed VM with fake tray DOM, XHR, and timers
function load_upload_client(opts = {}) {
  let tray = make_element(`div`, ``, `upload_progress`)
  let chat_msgs = []
  let xhrs = []
  let timers = new Map()
  let next_timer = 1
  let canvas_focused = 0

  let App = {
    SECOND: 1000,
    joined: true,
    ship: {id: 7, x: 120, y: 340},
    vars: {max_image_size: 12},
    check_image_lock: () => false,
    chat_msg: (msg) => chat_msgs.push(msg),
    focus_canvas: () => { canvas_focused += 1 },
  }

  let DOM = {
    el: (sel) => (sel === `#upload_progress` ? tray : null),
    create: (tag, cls = ``, id = ``) => make_element(tag, cls, id),
    ev: (el, type, fn) => el.addEventListener(type, fn),
  }

  class FakeFormData {
    constructor() {
      this.entries = []
    }

    append(key, val) {
      this.entries.push([key, val])
    }
  }

  let context = vm.createContext({
    App,
    DOM,
    document: opts.document,
    FormData: FakeFormData,
    XMLHttpRequest: make_xhr_class(xhrs),
    console: {info: () => {}, error: () => {}, warn: () => {}},
    setTimeout: (fn, ms) => {
      let id = next_timer++
      timers.set(id, {fn, ms})
      return id
    },
    clearTimeout: (id) => {
      timers.delete(id)
    },
  })

  let src = fs.readFileSync(path.join(root, `public/js/main/images.js`), `utf8`)
  vm.runInContext(src, context)

  return {
    App: context.App,
    tray,
    chat_msgs,
    xhrs,
    timers,
    get_canvas_focused: () => canvas_focused,
    flush_timers: () => {
      let pending = Array.from(timers.entries())

      for (let [id, entry] of pending) {
        if (timers.delete(id)) {
          entry.fn()
        }
      }
    },
  }
}

test(`format_upload_bytes formats bytes, kilobytes, and megabytes cleanly`, () => {
  let {App} = load_upload_client()
  assert.equal(App.format_upload_bytes(512), `512 B`)
  assert.equal(App.format_upload_bytes(4096), `4 KB`)
  assert.equal(App.format_upload_bytes(2.5 * 1024 * 1024), `2.5 MB`)
})

test(`upload_image drives live XHR progress through processing to done without posting Uploading to chat`, () => {
  let {App, tray, chat_msgs, xhrs, flush_timers} = load_upload_client()
  let file = {name: `nebula.png`, size: 2 * 1024 * 1024, type: `image/png`}
  App.upload_image([file])

  // No chat spam ("Uploading...") when uploading
  assert.equal(chat_msgs.length, 0)
  assert.equal(xhrs.length, 1)
  assert.equal(xhrs[0].method, `POST`)
  assert.equal(xhrs[0].url, `/upload?ship_id=7`)
  assert.equal(tray.children.length, 1)

  let card = tray.children[0]
  assert.equal(card.query(`upload_name`).textContent, `nebula.png`)
  assert.equal(card.query(`upload_percent`).textContent, `0%`)
  assert.equal(card.query(`upload_bar_fill`).style.width, `0%`)

  // Progress update at 50%
  xhrs[0].emit_upload(`progress`, {
    lengthComputable: true,
    loaded: 1024 * 1024,
    total: 2 * 1024 * 1024,
  })

  assert.equal(card.query(`upload_percent`).textContent, `50%`)
  assert.equal(card.query(`upload_bar_fill`).style.width, `50%`)
  assert.equal(card.query(`upload_status`).textContent, `Uploading · 1.0 MB / 2.0 MB`)

  // Upload bytes finished; server is still processing before HTTP 200
  xhrs[0].emit_upload(`load`)
  assert.equal(card.classList.contains(`processing`), true)
  assert.equal(card.query(`upload_status`).textContent, `Processing…`)
  assert.equal(card.query(`upload_percent`).textContent, `100%`)

  // Server responds 200 OK
  xhrs[0].readyState = 4
  xhrs[0].status = 200
  xhrs[0].emit(`load`)
  assert.equal(card.classList.contains(`done`), true)
  assert.equal(card.classList.contains(`processing`), false)
  assert.equal(card.query(`upload_status`).textContent, `Uploaded`)
  assert.equal(chat_msgs.length, 0)

  // First timer marks leaving, second removes the card
  flush_timers()
  assert.equal(card.classList.contains(`leaving`), true)
  flush_timers()
  assert.equal(tray.children.length, 0)
})

test(`clicking cancel aborts an in-flight upload, dismisses the card, and refocuses the canvas`, () => {
  let {App, tray, xhrs, get_canvas_focused, flush_timers} = load_upload_client()
  let file = {name: `big.png`, size: 4 * 1024 * 1024, type: `image/png`}
  App.upload_image([file])

  let card = tray.children[0]
  let close_btn = card.query(`upload_close`)
  assert.equal(close_btn.title, `Cancel upload`)
  close_btn.dispatch(`click`)

  assert.equal(xhrs[0].aborted, true)
  assert.equal(close_btn.blurred, true)
  assert.equal(get_canvas_focused(), 1)
  assert.equal(card.classList.contains(`leaving`), true)

  flush_timers()
  assert.equal(tray.children.length, 0)
})

test(`server and network upload errors display in the popup card instead of chat`, () => {
  let {App, tray, chat_msgs, xhrs, flush_timers} = load_upload_client()
  App.upload_image([{name: `a.png`, size: 1024, type: `image/png`}])

  let card_a = tray.children[0]
  xhrs[0].readyState = 4
  xhrs[0].status = 429
  xhrs[0].responseText = JSON.stringify({error: `Too many image requests, wait a bit`})
  xhrs[0].emit(`load`)

  assert.equal(card_a.classList.contains(`error`), true)
  assert.equal(card_a.query(`upload_status`).textContent, `Too many image requests, wait a bit`)
  assert.equal(chat_msgs.length, 0)

  // Network failure on a second upload
  App.upload_image([{name: `b.png`, size: 1024, type: `image/png`}])
  let card_b = tray.children[1]
  xhrs[1].emit(`error`)
  assert.equal(card_b.classList.contains(`error`), true)
  assert.equal(card_b.query(`upload_status`).textContent, `Upload failed`)
  assert.equal(chat_msgs.length, 0)

  flush_timers()
  flush_timers()
  assert.equal(tray.children.length, 0)
})

test(`oversized or non-image files show an error card without starting an upload`, () => {
  let {App, tray, chat_msgs, xhrs} = load_upload_client()
  App.upload_image([{name: `huge.png`, size: 15 * 1024 * 1024, type: `image/png`}])
  App.upload_image([{name: `notes.txt`, size: 200, type: `text/plain`}])

  assert.equal(xhrs.length, 0)
  assert.equal(chat_msgs.length, 0)
  assert.equal(tray.children.length, 2)
  assert.equal(tray.children[0].classList.contains(`error`), true)
  assert.match(tray.children[0].query(`upload_status`).textContent, /too big/i)
  assert.equal(tray.children[1].classList.contains(`error`), true)
  assert.match(tray.children[1].query(`upload_status`).textContent, /not an image/i)
})

test(`upload stack caps visible cards and evicts leaving or finished cards cleanly without leaking timers`, () => {
  let {App, tray, xhrs, timers} = load_upload_client()

  for (let i = 1; i <= 4; i++) {
    App.upload_image([{name: `img_${i}.png`, size: 1024, type: `image/png`}])
  }

  // Mark the 2nd upload finished (schedules auto-dismiss timer), then add a 5th upload
  xhrs[1].readyState = 4
  xhrs[1].status = 200
  xhrs[1].emit(`load`)
  assert.equal(timers.size, 1)
  App.upload_image([{name: `img_5.png`, size: 1024, type: `image/png`}])

  assert.equal(tray.children.length, 4)
  assert.equal(timers.size, 0)
  let names = tray.children.map(el => el.query(`upload_name`).textContent)
  assert.deepEqual(names, [`img_1.png`, `img_3.png`, `img_4.png`, `img_5.png`])

  // A leaving (cancelled) card is evicted before a finished card
  xhrs[0].readyState = 4
  xhrs[0].status = 200
  xhrs[0].emit(`load`)
  tray.children[1].query(`upload_close`).dispatch(`click`)
  App.upload_image([{name: `img_6.png`, size: 1024, type: `image/png`}])

  let after_names = tray.children.map(el => el.query(`upload_name`).textContent)
  assert.deepEqual(after_names, [`img_1.png`, `img_4.png`, `img_5.png`, `img_6.png`])
})

test(`dismissing an upload while typing in chat does not steal focus and guards non-numeric progress`, () => {
  let {App, tray, xhrs, get_canvas_focused} = load_upload_client({
    document: {activeElement: {id: `chat_input`}},
  })

  App.upload_image([{name: `safe.png`, size: 2048, type: `image/png`}])
  let card = tray.children[0]

  // Malformed NaN progress values stay numeric instead of rendering NaN%
  xhrs[0].emit_upload(`progress`, {lengthComputable: true, loaded: NaN, total: 2048})
  assert.equal(card.query(`upload_percent`).textContent, `0%`)

  let close_btn = card.query(`upload_close`)
  let mousedown_prevented = false
  close_btn.dispatch(`mousedown`, {preventDefault: () => { mousedown_prevented = true }})
  assert.equal(mousedown_prevented, true)

  close_btn.dispatch(`click`)
  assert.equal(get_canvas_focused(), 0)
})
