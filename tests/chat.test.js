// Chat sanitization and XSS safety: preserving "<" via safe DOM text nodes while stripping abusive control/BiDi chars
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const fs = require(`fs`)
const path = require(`path`)
const vm = require(`vm`)
const {root} = require(`./helpers/game`)

// Build a fake DOM element whose HTML-parsing sinks throw so tests prove chat never uses innerHTML
function make_element(tag, cls = ``, id = ``) {
  let classes = new Set(cls ? cls.split(/\s+/).filter(Boolean) : [])
  let listeners = {}

  let el = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    id,
    children: [],
    childNodes: [],
    style: {},
    title: ``,
    href: ``,
    target: ``,
    rel: ``,
    value: ``,
    selectionStart: 0,
    selectionEnd: 0,
    focused: false,
    attributes: {},
    scrollTop: 0,
    scrollHeight: 0,
    parentElement: null,
    focus() {
      this.focused = true
    },
    blur() {
      this.focused = false
    },
    setSelectionRange(start, end) {
      this.selectionStart = start
      this.selectionEnd = end
    },
    setAttribute(name, val) {
      this.attributes[name] = String(val)
    },
    scrollIntoView() {},
    emit_event(type, event = {}) {
      for (let fn of listeners[type] || []) {
        fn(event)
      }
    },
    get firstElementChild() { return this.children[0] || null },
    get innerHTML() {
      throw new Error(`chat must not read innerHTML`)
    },
    set innerHTML(val) {
      throw new Error(`chat must not assign innerHTML: ${val}`)
    },
    get outerHTML() {
      throw new Error(`chat must not read outerHTML`)
    },
    set outerHTML(val) {
      throw new Error(`chat must not assign outerHTML: ${val}`)
    },
    get textContent() {
      return this.childNodes.map(node => node.nodeType === 3 ? node.nodeValue : node.textContent).join(``)
    },
    set textContent(val) {
      this.children = []
      this.childNodes = val === `` ? [] : [{nodeType: 3, nodeValue: String(val)}]
    },
    insertAdjacentHTML() {
      throw new Error(`chat must not call insertAdjacentHTML`)
    },
    append(...nodes) {
      for (let node of nodes) {
        if (typeof node === `string`) {
          this.childNodes.push({nodeType: 3, nodeValue: node})
          continue
        }

        if (node && (node.nodeType === 1)) {
          node.parentElement = this
          this.children.push(node)
        }

        this.childNodes.push(node)
      }
    },
    remove() {
      if (!this.parentElement) {
        return
      }

      this.parentElement.children = this.parentElement.children.filter(c => c !== this)
      this.parentElement.childNodes = this.parentElement.childNodes.filter(c => c !== this)
      this.parentElement = null
    },
    classList: {
      add(...names) { names.forEach(n => classes.add(n)) },
      remove(...names) { names.forEach(n => classes.delete(n)) },
      toggle(name, force) {
        let on = force === undefined ? !classes.has(name) : Boolean(force)

        if (on) {
          classes.add(name)
        }
        else {
          classes.delete(name)
        }

        return on
      },
      contains(name) { return classes.has(name) },
    },
    addEventListener(type, fn) {
      if (!listeners[type]) {
        listeners[type] = []
      }

      listeners[type].push(fn)
    },
    querySelector(selector) {
      let match = (node) => {
        if (selector.startsWith(`#`)) {
          return node.id === selector.slice(1)
        }

        if (selector.startsWith(`.`)) {
          return node.classList.contains(selector.slice(1))
        }

        return node.tagName === selector.toUpperCase()
      }

      for (let child of this.children) {
        if (match(child)) {
          return child
        }

        let found = child.querySelector(selector)

        if (found) {
          return found
        }
      }

      return null
    },
  }

  return el
}

// Load public/js/shared/shared.js and public/js/main/chat.js into a sandboxed fake DOM
function load_chat_client(overrides = {}) {
  let chat_area = make_element(`div`, `chat_area`, `chat_area`)
  let local_chat_area = make_element(`div`, `chat_area`, `local_chat_area`)
  let chat_input = make_element(`input`, ``, `chat_input`)
  let mention_menu = make_element(`div`, `hidden`, `chat_mention_menu`)
  let tab_global = make_element(`div`, `chat_tab`, `chat_tab_global`)
  let tab_local = make_element(`div`, `chat_tab`, `chat_tab_local`)

  let by_id = {
    "#chat_area": chat_area,
    "#local_chat_area": local_chat_area,
    "#chat_input": chat_input,
    "#chat_mention_menu": mention_menu,
    "#chat_tab_global": tab_global,
    "#chat_tab_local": tab_local,
  }

  let DOM = {
    el(sel, root_el) {
      if (root_el) {
        return root_el.querySelector(sel)
      }

      return by_id[sel] || null
    },
    create(tag, cls, id) {
      return make_element(tag, cls, id)
    },
    ev(el, event, fn) {
      let target = typeof el === `string` ? by_id[el] : el

      if (target) {
        target.addEventListener(event, fn)
      }
    },
    show() {},
    hide() {},
  }

  let document = {
    createTextNode(text) {
      return {nodeType: 3, nodeValue: String(text)}
    },
    createElement(tag) {
      return make_element(tag)
    },
  }

  let App = {
    vars: {max_chat_message_length: 250, max_username_length: 30},
    images: [],
    ships: [],
    ship: {},
    joined: true,
    chat_mode: `global`,
    get_player_color: () => `#5ee1f5`,
    get_time: () => `12:00:00`,
    show_ship_stats: () => {},
    show_image_viewer: () => {},
    reset_arrows: () => {},
    ...overrides,
  }

  let sandbox = {
    App,
    DOM,
    document,
    URL,
    console,
    setTimeout,
    clearTimeout,
  }

  vm.createContext(sandbox)
  vm.runInContext(fs.readFileSync(path.join(root, `public/js/shared/shared.js`), `utf8`), sandbox)
  vm.runInContext(fs.readFileSync(path.join(root, `public/js/main/chat.js`), `utf8`), sandbox)
  return {App, chat_area, local_chat_area, chat_input, mention_menu, tab_global, tab_local}
}

// Build a minimal server harness for sockets/chat.js and sockets/admin.js
function create_chat_server(t) {
  let vars = JSON.parse(fs.readFileSync(path.join(root, `vars.json`), `utf8`))
  let App = {vars, admin_hash: ``}
  let sockets = new Map()
  let io = {sockets: {sockets}}
  let events = []

  // Avoid leaking sockets/admin.js's background lockout timer after the test ends
  let real_set_interval = globalThis.setInterval
  let intervals = []

  globalThis.setInterval = (fn, ms) => {
    let id = real_set_interval(fn, ms)
    intervals.push(id)
    return id
  }

  t.after(() => {
    globalThis.setInterval = real_set_interval

    for (let id of intervals) {
      clearInterval(id)
    }
  })

  require(path.join(root, `sockets/utils.js`))(io, App)
  require(path.join(root, `public/js/shared/shared.js`))(io, App)
  require(path.join(root, `sockets/admin.js`))(io, App)
  require(path.join(root, `sockets/chat.js`))(io, App)

  // Keep admin_hash in memory instead of touching data/admin_hash.txt
  App.read_file = () => {}

  App.write_file = (what, val) => {
    App[what] = val
  }

  App.media_grace_left = () => 0

  App.emit_all = (what, obj) => {
    events.push({to: `all`, what, data: obj})
  }

  App.emit = (socket, what, obj) => {
    events.push({to: socket.id, what, data: obj})
  }

  function add_socket(id, username, x = 0, y = 0) {
    let socket = {
      id,
      ak_ship: {username, x, y},
      handshake: {address: `198.51.100.10`, headers: {}},
    }

    sockets.set(id, socket)
    return socket
  }

  return {App, events, add_socket}
}

test(`shared clean_string preserves angle brackets while stripping control, BiDi, invisible, and Zalgo abuse`, () => {
  let App = {}
  require(path.join(root, `public/js/shared/shared.js`))({}, App)
  assert.equal(App.clean_string(`<3`), `<3`)
  assert.equal(App.clean_string(`a < b && c > d`), `a < b && c > d`)
  assert.equal(App.clean_string(`<script>alert("xss")</script>`), `<script>alert("xss")</script>`)
  assert.equal(App.clean_string(`  hello\t\nworld  `), `hello world`)
  assert.equal(App.clean_string(`esc\x1b[31mred\x00`), `esc [31mred`)
  assert.equal(App.clean_string(`flip\u202Etext\u200B\uFEFF`), `fliptext`)
  assert.equal(App.clean_string(`a${`\u0301`.repeat(20)}b`), `a\u0301\u0301b`)
  assert.equal(App.clean_string(`space 👨🏻‍🚀 ⛓️‍💥`), `space 👨🏻‍🚀 ⛓️‍💥`)
  assert.equal(App.clean_string(`\u200B\u202E\uFEFF   `), ``)
  assert.equal(App.clean_string(`\u200D\u200D`), ``)
  assert.equal(App.clean_string(null), ``)
  assert.equal(App.clean_string(undefined), ``)
})

test(`server chat preserves "<" and HTML-like strings in global and local chat while dropping invisible-only messages`, (t) => {
  let {App, events, add_socket} = create_chat_server(t)
  let alice = add_socket(`s1`, `Alice`, 100, 100)
  let bob = add_socket(`s2`, `Bob`, 120, 120)
  add_socket(`s3`, `Far`, 2000, 2000)
  App.on_chat_message(alice, {msg: `<script>alert(1)</script>`, mode: `global`})
  assert.equal(events.length, 1)
  assert.equal(events[0].to, `all`)
  assert.equal(events[0].data.type, `chat_msg`)
  assert.equal(events[0].data.msg, `<script>alert(1)</script>`)
  events.length = 0
  App.on_chat_message(alice, {msg: `1 < 2 <3`, mode: `local`})
  assert.deepEqual(events.map(e => e.to).sort(), [`s1`, `s2`])
  assert.equal(events[0].data.type, `local_chat_msg`)
  assert.equal(events[0].data.msg, `1 < 2 <3`)

  // Messages with only "<" are kept; messages with only invisible/BiDi/ZWJ chars are dropped
  events.length = 0
  App.on_chat_message(bob, {msg: `<`, mode: `global`})
  assert.equal(events.length, 1)
  assert.equal(events[0].data.msg, `<`)
  events.length = 0
  App.on_chat_message(bob, {msg: `\u200B\u202E\u200D`, mode: `global`})
  assert.equal(events.length, 0)
})

test(`admin password allows "<" and works through /login while still rejecting spaces and control chars`, async (t) => {
  let {App, events, add_socket} = create_chat_server(t)
  let alice = add_socket(`s1`, `Alice`)
  let output = []
  await App.set_admin_password(`bad pass12`, line => output.push(line))
  assert.match(output.at(-1), /spaces/)
  await App.set_admin_password(`bad\u202Epass12`, line => output.push(line))
  assert.match(output.at(-1), /unsupported/)
  await App.set_admin_password(`sec<ret>123`, line => output.push(line))
  assert.match(output.at(-1), /updated/)

  // Missing leading slash still catches the password as secret-looking and does not broadcast it
  events.length = 0
  App.on_chat_message(alice, {msg: `login sec<ret>123`, mode: `global`})
  assert.equal(events.some(e => e.to === `all`), false)
  assert.match(events.at(-1).data.message, /Not sent/)

  // Logging in through chat with a password containing "<" succeeds privately without broadcasting
  events.length = 0
  let orig_login = App.admin_login
  let login_promise = null

  App.admin_login = (socket, password) => {
    login_promise = orig_login(socket, password)
    return login_promise
  }

  App.on_chat_message(alice, {msg: `/login sec<ret>123`, mode: `global`})
  assert.ok(login_promise)
  await login_promise
  assert.equal(alice.ak_admin, true)
  assert.equal(events.some(e => e.to === `all`), false)
  assert.ok(events.some(e => (e.to === `s1`) && (e.data.type === `success`) && /Logged in/.test(e.data.message)))
})

test(`client chat renders HTML/script payloads purely as text nodes without ever touching innerHTML`, () => {
  let {App, chat_area} = load_chat_client()

  let payloads = [
    `<script>alert(1)</script>`,
    `<img src=x onerror=alert(1)>`,
    `<svg/onload=alert(1)>`,
    `<b>bold</b> & <i>italic</i>`,
    `a < b && c > d <3`,
    `javascript:alert(1)`,
    `data:text/html,<script>alert(1)</script>`,
    `vbscript:msgbox(1)`,
  ]

  for (let payload of payloads) {
    App.on_player_chat_msg({username: `Alice`, msg: payload}, `global`)
    let row = chat_area.children.at(-1)
    let msg_el = row.querySelector(`.chat_message`)
    assert.equal(msg_el.children.length, 0, `payload should create zero child elements: ${payload}`)
    assert.equal(msg_el.textContent, payload)
  }
})

test(`client chat urlizes safe http(s) URLs next to angle brackets while keeping tags as plain text`, () => {
  let {App, chat_area} = load_chat_client()

  App.on_player_chat_msg({
    username: `Alice`,
    msg: `<https://example.com/a?x=1> and https://example.com/b<script>alert(1)</script>`,
  }, `global`)

  let msg_el = chat_area.children.at(-1).querySelector(`.chat_message`)
  let links = msg_el.children
  assert.equal(links.length, 2)
  assert.equal(links[0].tagName, `A`)
  assert.equal(links[0].href, `https://example.com/a?x=1`)
  assert.equal(links[0].textContent, `https://example.com/a?x=1`)
  assert.equal(links[0].target, `_blank`)
  assert.equal(links[0].rel, `noopener noreferrer`)
  assert.equal(links[1].tagName, `A`)
  assert.equal(links[1].href, `https://example.com/b`)
  assert.equal(links[1].textContent, `https://example.com/b`)
  assert.equal(msg_el.textContent, `<https://example.com/a?x=1> and https://example.com/b<script>alert(1)</script>`)

  // System message parts with HTML-like titles also stay pure text nodes
  App.chat_msg({icon: `🔊`, msg: [`<script>song</script> (`, {uname: `Alice`}, `)`]})
  let sys_el = chat_area.children.at(-1).querySelector(`.chat_message`)
  assert.equal(sys_el.children.length, 1)
  assert.equal(sys_el.children[0].tagName, `SPAN`)
  assert.equal(sys_el.textContent, `<script>song</script> (Alice)`)
})

test(`@mentions highlight messages for the targeted player including own name, multi-word names, and case-insensitive matches`, () => {
  let stats_clicks = []

  let {App, chat_area, tab_local} = load_chat_client({
    ship: {username: `Alice`},
    ships: [
      {username: `Alice`, is_bot: false},
      {username: `Bob`, is_bot: false},
      {username: `Star Pilot`, is_bot: false},
      {username: `Vex`, is_bot: true},
    ],
    show_ship_stats: (name) => {
      stats_clicks.push(name)
    },
  })

  // Mentioning us highlights the whole message row and styles the inline pill
  App.on_player_chat_msg({username: `Bob`, msg: `hey @alice, watch out!`}, `global`)
  let row_for_me = chat_area.children.at(-1)
  assert.equal(row_for_me.classList.contains(`chat_mentioned`), true)
  let self_chip = row_for_me.querySelector(`.chat_mention_self`)
  assert.ok(self_chip)
  assert.equal(self_chip.textContent, `@alice`)
  self_chip.emit_event(`click`, {stopPropagation() {}})
  assert.deepEqual(stats_clicks, [`Alice`])

  // Mentioning our own name highlights our own message too
  App.on_player_chat_msg({username: `Alice`, msg: `pinging @Alice myself`}, `global`)
  let own_row = chat_area.children.at(-1)
  assert.equal(own_row.classList.contains(`chat_mentioned`), true)
  assert.ok(own_row.querySelector(`.chat_mention_self`))

  // Mentioning another player (including multi-word names) renders a mention chip without highlighting the row for us
  App.on_player_chat_msg({username: `Bob`, msg: `nice shot @Star Pilot and @Vex!`}, `global`)
  let other_row = chat_area.children.at(-1)
  assert.equal(other_row.classList.contains(`chat_mentioned`), false)
  let other_msg = other_row.querySelector(`.chat_message`)
  assert.equal(other_msg.children.length, 2)
  assert.equal(other_msg.children[0].textContent, `@Star Pilot`)
  assert.equal(other_msg.children[0].classList.contains(`chat_mention`), true)
  assert.equal(other_msg.children[0].classList.contains(`chat_mention_self`), false)
  assert.equal(other_msg.children[1].textContent, `@Vex`)

  // Emails and URLs containing @Alice must not falsely highlight or break links
  App.on_player_chat_msg({username: `Bob`, msg: `mail foo@Alice or see https://example.com/@Alice`}, `global`)
  let safe_row = chat_area.children.at(-1)
  assert.equal(safe_row.classList.contains(`chat_mentioned`), false)
  assert.equal(safe_row.querySelector(`.chat_mention`), null)
  let link = safe_row.querySelector(`a`)
  assert.ok(link)
  assert.equal(link.href, `https://example.com/@Alice`)

  // Mention arriving in the inactive chat tab marks the tab as both unread and mentioned, then clears on open
  App.on_player_chat_msg({username: `Bob`, msg: `@Alice come to local`}, `local`)
  assert.equal(tab_local.classList.contains(`unread`), true)
  assert.equal(tab_local.classList.contains(`mentioned`), true)
  App.show_local_chat()
  assert.equal(tab_local.classList.contains(`unread`), false)
  assert.equal(tab_local.classList.contains(`mentioned`), false)
})

test(`@mention dropdown autocompletes online players including self with keyboard and mouse`, () => {
  let {App, chat_input, mention_menu} = load_chat_client({
    ship: {username: `Alice`},
    ships: [
      {username: `Alice`, is_bot: false},
      {username: `Alex`, is_bot: false},
      {username: `Star Pilot`, is_bot: false},
      {username: `Vex`, is_bot: true},
    ],
  })

  App.setup_chat()

  // Typing "@" opens the dropdown with humans sorted before bots, including own name
  chat_input.value = `hi @`
  chat_input.setSelectionRange(4, 4)
  chat_input.emit_event(`input`)
  assert.equal(App.mention_menu.open, true)
  assert.equal(mention_menu.classList.contains(`hidden`), false)
  assert.deepEqual(Array.from(App.mention_menu.items, i => i.username), [`Alex`, `Alice`, `Star Pilot`, `Vex`])

  // Narrowing query filters and ranks prefix matches, ArrowDown cycles selection, Tab inserts
  chat_input.value = `hi @al`
  chat_input.setSelectionRange(6, 6)
  chat_input.emit_event(`input`)
  assert.deepEqual(Array.from(App.mention_menu.items, i => i.username), [`Alex`, `Alice`])

  let prevented = 0

  let make_key = (key) => ({
    key,
    preventDefault() {
      prevented += 1
    },
  })

  assert.equal(App.check_mention_keys(make_key(`ArrowDown`)), true)
  assert.equal(App.mention_menu.index, 1)
  assert.equal(App.check_mention_keys(make_key(`Tab`)), true)
  assert.equal(chat_input.value, `hi @Alice `)
  assert.equal(chat_input.selectionStart, 10)
  assert.equal(App.mention_menu.open, false)
  assert.equal(mention_menu.classList.contains(`hidden`), true)
  assert.equal(prevented, 2)

  // Multi-word name autocomplete works across spaces and Escape dismisses without clearing input
  chat_input.value = `yo @star p`
  chat_input.setSelectionRange(10, 10)
  chat_input.emit_event(`input`)
  assert.deepEqual(Array.from(App.mention_menu.items, i => i.username), [`Star Pilot`])
  assert.equal(App.check_mention_keys(make_key(`Escape`)), true)
  assert.equal(App.mention_menu.open, false)
  assert.equal(chat_input.value, `yo @star p`)

  // Email-like text before "@" does not trigger autocomplete
  chat_input.value = `user@al`
  chat_input.setSelectionRange(7, 7)
  chat_input.emit_event(`input`)
  assert.equal(App.mention_menu.open, false)

  // Clicking a dropdown item (mousedown) inserts the mention cleanly
  chat_input.value = `@st`
  chat_input.setSelectionRange(3, 3)
  chat_input.emit_event(`input`)
  let item_row = mention_menu.querySelector(`.chat_mention_item`)
  assert.ok(item_row)
  item_row.emit_event(`mousedown`, {preventDefault() {}})
  assert.equal(chat_input.value, `@Star Pilot `)
  assert.equal(App.mention_menu.open, false)

  // Clicking the menu header/scrollbar prevents blur so the dropdown stays open
  chat_input.value = `@al`
  chat_input.setSelectionRange(3, 3)
  chat_input.emit_event(`input`)
  assert.equal(App.mention_menu.open, true)
  let menu_prevented = false

  mention_menu.emit_event(`mousedown`, {
    preventDefault() {
      menu_prevented = true
    },
  })

  assert.equal(menu_prevented, true)
  assert.equal(App.mention_menu.open, true)

  // IME composition passes keys through; selecting a text range (e.g. Ctrl+A) closes the menu
  assert.equal(App.check_mention_keys({key: `Enter`, isComposing: true, preventDefault() {}}), false)
  assert.equal(App.mention_menu.open, true)
  chat_input.setSelectionRange(0, 3)
  assert.equal(App.check_mention_keys(make_key(`Enter`)), false)
  assert.equal(App.mention_menu.open, false)

  // Disconnecting/replacing closes an open dropdown
  chat_input.value = `@al`
  chat_input.setSelectionRange(3, 3)
  chat_input.emit_event(`input`)
  assert.equal(App.mention_menu.open, true)
  App.on_replaced()
  assert.equal(App.mention_menu.open, false)
})

test(`@mentions disambiguate exact-case names when two players differ only by capitalization`, () => {
  let {App, chat_area} = load_chat_client({
    ship: {username: `alice`},
    ships: [
      {username: `Alice`, is_bot: false},
      {username: `alice`, is_bot: false},
      {username: `Bob`, is_bot: false},
    ],
  })

  // Mentioning "@Alice" targets Alice, not lowercase alice
  App.on_player_chat_msg({username: `Bob`, msg: `hey @Alice`}, `global`)
  assert.equal(chat_area.children.at(-1).classList.contains(`chat_mentioned`), false)
  assert.equal(App.msg_mentions_self(`hey @Alice`), false)

  // Mentioning "@alice" targets lowercase alice
  App.on_player_chat_msg({username: `Bob`, msg: `hey @alice`}, `global`)
  assert.equal(chat_area.children.at(-1).classList.contains(`chat_mentioned`), true)
  assert.equal(App.msg_mentions_self(`hey @alice`), true)
})
