// Spectator mode on load, anonymous board access before launching, and leaving back to spectator mode
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const fs = require(`fs`)
const path = require(`path`)
const vm = require(`vm`)
const {create_game, root} = require(`./helpers/game`)

function make_session(initial = {}) {
  let store = {...initial}

  let session = {
    ...store,
    reload(cb) {
      Object.assign(this, store)
      cb(null)
    },
    save() {
      let copy = {}

      for (let [k, v] of Object.entries(this)) {
        if (typeof v !== `function`) {
          copy[k] = v
        }
      }

      store = copy
    },
  }

  return session
}

function make_socket(name, session_data = {}) {
  let broadcasts = []
  let handlers = {}
  let session = make_session(session_data)

  let socket = {
    id: `sock_${name}`,
    name,
    connected: true,
    ak_ip: `203.0.113.50`,
    request: {session, sessionID: `sid_${name}`},
    broadcasts,
    broadcast: {
      emit(event, data) {
        broadcasts.push({event, data})
      },
    },
    use(fn) {
      this.middleware = fn
    },
    on(event, fn) {
      handlers[event] = fn
    },
    trigger(event, data) {
      if (handlers[event]) {
        handlers[event](data)
      }
    },
    disconnect() {
      this.connected = false
    },
  }

  return socket
}

test(`on_observe sends initial snapshot, records session ak_first_seen, and sends images only once`, (t) => {
  let game = create_game(t)
  let {App, events, clock} = game
  App.images = [{name: `pic1.jpg`, url: `/images/render/pic1.jpg`, x: 100, y: 200}]
  App.youtube = {id: `abc123`, title: `Synthwave`, username: `DJ`, date: clock.now - 1000}
  App.board_latest_id = () => 14
  App.board_thread_count = () => 4
  App.media_grace_left = () => 0
  App.warps = []
  App.warp_objs = () => []
  game.add_ship(`Vex`, 400, 400)

  let sock = make_socket(`viewer`)
  App.on_observe(sock)

  let obs = events.find(e => (e.to === `viewer`) && (e.type === `on_observe`))
  assert.ok(obs)
  assert.equal(obs.data.ships.length, 1)
  assert.equal(obs.data.ships[0].username, `Vex`)
  assert.equal(obs.data.board_latest_id, 14)
  assert.equal(obs.data.board_thread_count, 4)
  assert.equal(obs.data.youtube_recent, true)
  assert.equal(sock.ak_first_seen, clock.now)
  assert.equal(sock.request.session.ak_first_seen, clock.now)

  // Existing images are sent once on observe
  let image_events = events.filter(e => (e.to === `viewer`) && (e.data.name === `pic1.jpg`))
  assert.equal(image_events.length, 1)
  assert.equal(image_events[0].data.silent, true)

  // Launching afterward must not re-send existing images or reset ak_first_seen
  clock.now += 15000
  App.on_add_user(sock, {username: `Pilot`, model: 1, rejoin: false})
  assert.equal(sock.ak_first_seen, clock.now - 15000)

  let image_events_after = events.filter(e => (e.to === `viewer`) && (e.data.name === `pic1.jpg`))
  assert.equal(image_events_after.length, 1)
})

test(`on_leave_game removes ship, notifies caller and peers, idles bots, and allows re-launching`, (t) => {
  let game = create_game(t)
  let {App, events} = game
  App.images = []
  App.warps = []
  App.warp_objs = () => []
  App.media_grace_left = () => 0
  let media_broadcasts = 0

  App.broadcast_media_state = () => {
    media_broadcasts += 1
  }

  let sock = make_socket(`p1`)
  App.on_observe(sock)
  App.on_add_user(sock, {username: `Nova`, model: 2, rejoin: false})
  assert.ok(sock.ak_ship)
  assert.equal(App.ships.length, 1)
  assert.equal(App.are_bots_idle(), false)

  let first_id = sock.ak_ship.id
  assert.ok(sock.request.session.ak_ids.includes(first_id))

  // Return to spectator mode
  App.on_leave_game(sock)
  assert.equal(sock.ak_ship, null)
  assert.equal(App.ships.length, 0)
  assert.equal(App.are_bots_idle(), true)
  assert.equal(sock.request.session.ak_ids.includes(first_id), false)
  assert.ok(media_broadcasts >= 2)

  let leave_ev = events.find(e => (e.to === `p1`) && (e.type === `on_leave`))
  assert.ok(leave_ev)
  assert.equal(leave_ev.data.username, `Nova`)
  assert.equal(leave_ev.data.id, first_id)

  let peer_disc = sock.broadcasts.find(b => b.data.type === `disconnection`)
  assert.ok(peer_disc)
  assert.equal(peer_disc.data.username, `Nova`)
  assert.equal(peer_disc.data.id, first_id, `clients remove the ship by id`)

  // Leaving again while already spectating is a safe no-op
  let before_count = events.length
  App.on_leave_game(sock)
  assert.equal(events.length, before_count)

  // Re-launching on the same socket creates a fresh ship with the chosen callsign
  App.on_add_user(sock, {username: `Nova`, model: 3, rejoin: false})
  assert.ok(sock.ak_ship)
  assert.equal(sock.ak_ship.username, `Nova`)
  assert.notEqual(sock.ak_ship.id, first_id)
  assert.equal(App.ships.length, 1)
})

test(`spectators can read and post on the board while ship/chat/media events stay gated`, (t) => {
  let called = []
  let connection_cb = null

  let io = {
    sockets: {sockets: new Map()},
    on(event, fn) {
      if (event === `connection`) {
        connection_cb = fn
      }
    },
  }

  let App = {
    vars: {max_connections_per_ip: 8},
    get_socket_ip: () => `203.0.113.10`,
    is_ip_banned: () => false,
    is_loopback_ip: () => false,
    rate_limit: () => true,
    emit() {},
    emit_all() {},
    on_observe: () => called.push(`on_observe`),
    on_board_list: () => called.push(`board_list`),
    on_board_thread: () => called.push(`board_thread`),
    on_board_create_thread: () => called.push(`board_create_thread`),
    on_board_reply: () => called.push(`board_reply`),
    on_chat_message: () => called.push(`sendchat`),
    ship_update: () => called.push(`ship_update`),
    fire_laser: () => called.push(`fire_laser`),
    do_youtube_search: () => called.push(`youtube_search`),
    on_leave_game: () => called.push(`leave_game`),
    go_afk: () => called.push(`afk`),
  }

  require(path.join(root, `sockets`, `sockets.js`))(io, App)
  let sock = make_socket(`spec`)
  connection_cb(sock)

  // On connect, observer snapshot fires immediately
  assert.deepEqual(called, [`on_observe`])

  // Board actions work while spectating (no ak_ship)
  sock.trigger(`board_list`)
  sock.trigger(`board_thread`, {id: 1})
  sock.trigger(`board_create_thread`, {body: `hello`})
  sock.trigger(`board_reply`, {thread_id: 1, body: `reply`})

  // Gameplay, chat, and media actions remain ignored without a ship
  sock.trigger(`sendchat`, {msg: `hi`})
  sock.trigger(`ship_update`, {up_arrow: true})
  sock.trigger(`fire_laser`)
  sock.trigger(`youtube_search`, {query: `song`})

  assert.deepEqual(called, [
    `on_observe`,
    `board_list`,
    `board_thread`,
    `board_create_thread`,
    `board_reply`,
  ])

  // Deliberate pilot actions reset the idle timer (idle eviction, bot freezing),
  // passive ones like reading the board or tab presence don't
  let pilot = {last_input_date: 0}
  sock.ak_ship = pilot
  sock.trigger(`board_list`)
  sock.trigger(`board_thread`, {id: 1})
  sock.trigger(`presence`, {hidden: true})

  assert.equal(pilot.last_input_date, 0)

  for (let [event, data] of [
    [`sendchat`, {msg: `anyone here?`}],
    [`board_reply`, {thread_id: 1, body: `still here`}],
    [`afk`, {}],
  ]) {
    pilot.last_input_date = 0
    sock.trigger(event, data)

    assert.ok(pilot.last_input_date > 0, `${event} should count as activity`)
  }
})

test(`my_thing returns false when spectating with an empty App.ship placeholder`, (t) => {
  let game = create_game(t)
  let {App} = game
  App.ship = {}
  assert.equal(App.my_thing({username: undefined}), false)
  assert.equal(App.my_thing({username: `Vex`}), false)
  assert.equal(App.my_thing(null), false)

  App.ship = {username: `Nova`}
  assert.equal(App.my_thing({username: `Nova`}), true)
  assert.equal(App.my_thing({username: `Vex`}), false)
})

test(`sound_on allows spectator arena audio once started, but stays quiet when browsing the board`, () => {
  let App = {
    joined: false,
    started: true,
    fx_volume: 1,
    config: {sound_volume: 100},
    vars: {sounds: [], boom_charge: 3},
    board_open: () => false,
    save_config() {},
    update_sound_value() {},
  }

  let context = vm.createContext({
    App,
    Float32Array,
    Math,
    window: {
      AudioContext: class {
        constructor() {
          this.state = `running`
          this.destination = {}
        }

        createGain() {
          return {gain: {value: 1, setTargetAtTime() {}}, connect() {}}
        }

        createDynamicsCompressor() {
          return {
            threshold: {value: 0},
            knee: {value: 0},
            ratio: {value: 0},
            attack: {value: 0},
            release: {value: 0},
            connect() {},
          }
        }
      },
    },
    document: {},
    DOM: {ev() {}},
    console,
  })

  let source = fs.readFileSync(path.join(root, `public/js/main/sound.js`), `utf8`)
  vm.runInContext(source, context)
  App.setup_sound()

  assert.equal(App.sound_on(), true)

  // Quiet while spectating with the board open
  App.board_open = () => true
  assert.equal(App.sound_on(), false)

  // Playing while opening the board still follows normal active-play audio rules
  App.joined = true
  assert.equal(App.sound_on(), true)
})

test(`on_observe skips snapshot when socket already joined before session reload finishes`, (t) => {
  let game = create_game(t)
  let {App, events} = game
  App.images = []
  App.warps = []
  App.warp_objs = () => []
  App.media_grace_left = () => 0

  let delayed_cb = null
  let sock = make_socket(`rejoiner`)

  // Delay the first session reload (from on_observe) until after on_add_user completes
  let real_reload = sock.request.session.reload.bind(sock.request.session)
  let first = true

  sock.request.session.reload = (cb) => {
    if (first) {
      first = false
      delayed_cb = () => real_reload(cb)
      return
    }

    real_reload(cb)
  }

  App.on_observe(sock)
  App.on_add_user(sock, {username: `FastPilot`, model: 1, rejoin: true})
  assert.ok(sock.ak_ship)

  // Now complete the delayed on_observe reload: it must not emit a stale on_observe
  delayed_cb()
  let obs = events.filter(e => (e.to === `rejoiner`) && (e.type === `on_observe`))
  assert.equal(obs.length, 0)
})

test(`client on_join closes an open board and ignores late on_observe snapshots`, () => {
  let board_closed = false
  let settings_closed = false
  let intro_count = 0
  let spectator_intro_count = 0

  let App = {
    SECOND: 1000,
    joined: false,
    started: false,
    world_ready: true,
    ship: {},
    ships: [],
    config: {username: ``},
    vars: {game_fps: 60},
    msg_settings: {close() { settings_closed = true }},
    msg_username: {close() {}},
    board_open: () => !board_closed,
    close_board() { board_closed = true },
    update_player() {},
    set_media_grace() {},
    set_media_state() {},
    update_safe_zone_color() {},
    get_or_create_ship: (s) => ({...s}),
    copy_ship() {},
    update_warps() {},
    update_minimap() {},
    init_board_state() {},
    chat_msg() {},
    save_config() {},
    show_intro() { intro_count += 1 },
    show_spectator_intro() { spectator_intro_count += 1 },
    update_name() {},
    update_hud() {},
    sync_spectator_ui() {},
    update_stats() {},
    refresh_stage() {},
    refresh_camera() {},
    focus_canvas() {},
    center_camera_on_safe_zone() {},
    update_ships() {},
    update_lasers() {},
  }

  let context = vm.createContext({
    App,
    DOM: {el: () => ({classList: {remove() {}}})},
    setTimeout: () => 1,
    console,
  })

  let source = fs.readFileSync(path.join(root, `public/js/main/game.js`), `utf8`)
  vm.runInContext(source, context)

  App.on_join({
    username: `Ace`,
    warps: [],
    safe_zone_locked: false,
    ship: {id: 1, username: `Ace`, x: 100, y: 100},
    media_grace_left: 0,
  })

  assert.equal(App.joined, true)
  assert.equal(board_closed, true)
  assert.equal(settings_closed, true)
  assert.equal(intro_count, 1)

  // A late on_observe arriving after join must be ignored completely
  App.on_observe({warps: [], ships: [], lasers: []})
  assert.equal(spectator_intro_count, 0)
})

test(`sync_spectator_ui updates and restores Global and Local chat tab tooltips`, () => {
  function make_tab(initial_title) {
    let classes = new Set()

    return {
      title: initial_title,
      dataset: {},
      classList: {
        toggle(name, force) {
          if (force) {
            classes.add(name)
          }
          else {
            classes.delete(name)
          }
        },
        contains: (name) => classes.has(name),
      },
    }
  }

  let global_base = `Talk to everyone in the arena (Tab to switch)`
  let local_base = `Whisper to nearby ships only (Tab to switch)`
  let main_el = make_tab(``)
  let global_tab = make_tab(global_base)
  let local_tab = make_tab(local_base)
  let input = {readOnly: false, tabIndex: 0, value: `draft`}

  let elements = {
    "#main": main_el,
    "#chat_input": input,
    "#chat_tab_global": global_tab,
    "#chat_tab_local": local_tab,
  }

  let App = {
    joined: false,
    ship: {},
    set_placeholder() {},
    default_placeholder() {},
  }

  let context = vm.createContext({
    App,
    DOM: {el: (sel) => elements[sel] || null},
    console,
  })

  let source = fs.readFileSync(path.join(root, `public/js/main/player.js`), `utf8`)
  vm.runInContext(source, context)

  // While spectating, both tabs get spectator tooltips and Local is disabled
  App.sync_spectator_ui()
  assert.equal(global_tab.title, `Read everyone's chat (Launch to chat)`)
  assert.equal(local_tab.title, `Whisper to nearby ships only (Launch to use)`)
  assert.equal(local_tab.classList.contains(`disabled`), true)

  // After launching, both tabs restore their playing tooltips (never an empty title="")
  App.joined = true
  App.sync_spectator_ui()
  assert.equal(global_tab.title, global_base)
  assert.equal(local_tab.title, local_base)
  assert.equal(local_tab.classList.contains(`disabled`), false)

  // Returning to spectator mode swaps them back cleanly
  App.joined = false
  App.sync_spectator_ui()
  assert.equal(global_tab.title, `Read everyone's chat (Launch to chat)`)
  assert.equal(local_tab.title, `Whisper to nearby ships only (Launch to use)`)
  assert.equal(local_tab.classList.contains(`disabled`), true)
})

// Load the spectator camera with a fake stage and a few ships to watch
function load_spectate_camera(ships) {
  let moves = []

  let App = {
    SECOND: 1000,
    vars: {bg_width: 3000, bg_height: 3000, simulation_fps: 60},
    ships,
    joined: false,
    camera_dragging: false,
    minimap_dragging: false,
    last_drag_time: 0,
    view: {width: 500, height: 400},
    stage: {pivot: {x: 1250, y: 1300}},
    get_ship_by_id: (id) => ships.find(ship => ship.id === id),
    wrap_delta: (delta, size) => {
      if (delta > (size / 2)) {
        return delta - size
      }

      if (delta < -(size / 2)) {
        return delta + size
      }

      return delta
    },
  }

  App.move_stage = (x, y) => {
    App.stage.pivot.x = x
    App.stage.pivot.y = y
    moves.push([x, y])
  }

  let source = fs.readFileSync(path.join(root, `public/js/main/spectate.js`), `utf8`)
  vm.runInNewContext(source, {App, Math, Date, Boolean, Infinity})
  return {App, moves}
}

function watch_ship(id, x, y) {
  return {id, visible: true, container: {x, y, destroyed: false}}
}

// Fake clock for the spectator camera tests
function fake_clock(t) {
  let real_now = Date.now
  let clock = {now: 1e12}
  Date.now = () => clock.now

  t.after(() => {
    Date.now = real_now
  })

  return clock
}

// Run camera frames, advancing the clock one frame each time
function frames(App, clock, count) {
  for (let i = 0; i < count; i++) {
    clock.now += 16
    App.update_spectator_camera(1 / 60)
  }
}

// Camera pivot that centers a world point in the 500x400 test view
function centered(x, y) {
  return [x - 250, y - 200]
}

test(`the spectator camera cuts to a far fight, glides for nearby moves, and leaves the camera alone once it's dragged`, (t) => {
  let clock = fake_clock(t)
  let loner = watch_ship(1, 300, 300)
  let fighter = watch_ship(2, 2000, 2000)
  let rival = watch_ship(3, 2100, 2000)
  let {App, moves} = load_spectate_camera([loner, fighter, rival])

  // Two ships close together beat one alone, and a fight across the map is a cut, not a long pan
  App.update_spectator_camera(1 / 60)
  assert.ok([2, 3].includes(App.spectate_target))
  let followed = App.spectate_target
  let ship = App.get_ship_by_id(followed)
  assert.equal(moves.length, 1)
  assert.deepEqual(moves[0], centered(ship.container.x, ship.container.y))

  // A short move glides instead of jumping
  ship.container.y += 150
  App.update_spectator_camera(1 / 60)
  let [, gy] = moves.at(-1)
  assert.ok((gy > (ship.container.y - 350)) && (gy < (ship.container.y - 200)), `should glide part of the way`)
  frames(App, clock, 300)
  assert.ok(Math.abs((App.stage.pivot.y + 200) - ship.container.y) < 2)

  // A followed ship that vanishes without a kill is held for a moment, then dropped
  ship.visible = false
  App.update_spectator_camera(1 / 60)
  assert.equal(App.spectate_target, followed)
  clock.now += 700
  App.update_spectator_camera(1 / 60)
  assert.notEqual(App.spectate_target, followed)
  assert.notEqual(App.spectate_target, null)

  // Dragging takes the camera over, a reset (which clears the drag) hands it back
  let before = moves.length
  App.last_drag_time = clock.now
  App.update_spectator_camera(1 / 60)
  assert.equal(App.spectate_target, null)
  assert.equal(moves.length, before)
  App.last_drag_time = 0
  clock.now += 1500
  App.update_spectator_camera(1 / 60)
  assert.notEqual(App.spectate_target, null)

  // Pilots keep their own camera
  before = moves.length
  App.joined = true
  App.update_spectator_camera(1 / 60)
  assert.equal(moves.length, before)
})

test(`the spectator camera takes turns in a quiet arena and rests on the Safe Zone when it's empty`, (t) => {
  let clock = fake_clock(t)
  let a = watch_ship(1, 300, 300)
  let b = watch_ship(2, 2500, 2500)
  let {App} = load_spectate_camera([a, b])
  App.update_spectator_camera(1 / 60)
  let first = App.spectate_target
  assert.notEqual(first, null)

  // Kept for a while, so the camera doesn't jump around
  clock.now += 3000
  App.update_spectator_camera(1 / 60)
  assert.equal(App.spectate_target, first)

  // After a long turn the other ship gets the camera
  clock.now += 30000
  App.update_spectator_camera(1 / 60)
  assert.notEqual(App.spectate_target, first)

  // Nobody left: back to the middle of the map
  a.visible = false
  b.visible = false
  clock.now += 1500
  frames(App, clock, 400)
  assert.equal(App.spectate_target, null)
  assert.ok(Math.abs((App.stage.pivot.x + 250) - 1500) < 2)
  assert.ok(Math.abs((App.stage.pivot.y + 200) - 1500) < 2)
})

test(`the spectator camera stays on a hot duel past its normal turn and frames both fighters`, (t) => {
  let clock = fake_clock(t)
  let d1 = watch_ship(1, 1000, 1000)
  let d2 = watch_ship(2, 1300, 1000)

  // A crowd that is only close together, nobody fighting
  let crowd = [watch_ship(3, 2400, 2400), watch_ship(4, 2450, 2400), watch_ship(5, 2400, 2450)]
  let {App} = load_spectate_camera([d1, d2, ...crowd])
  App.spectate_on_hit(1, 2)
  App.spectate_on_hit(2, 1)
  App.update_spectator_camera(1 / 60)
  let followed = App.spectate_target
  assert.ok([1, 2].includes(followed))

  // The duel keeps going for well past the 25 s turn limit
  for (let i = 0; i < 20; i++) {
    clock.now += 2000
    App.spectate_on_hit(1, 2)
    App.spectate_on_fire(2)
    App.update_spectator_camera(1 / 60)
    assert.equal(App.spectate_target, followed, `cut away from a hot duel at ${i * 2}s`)
  }

  // Framed between the two while they're still trading shots: 40% of the way toward
  // the opponent (300 px apart)
  frames(App, clock, 200)
  let focus_x = followed === 1 ? 1000 + 120 : 1300 - 120
  assert.ok(Math.abs((App.stage.pivot.x + 250) - focus_x) < 2)

  // Once the duel cools off, the crowd gets its turn
  clock.now += 60000
  App.update_spectator_camera(1 / 60)
  assert.ok([3, 4, 5].includes(App.spectate_target))
})

test(`the spectator camera holds on a kill, then follows the killer`, (t) => {
  let clock = fake_clock(t)
  let victim = watch_ship(1, 1000, 1000)
  let killer = watch_ship(2, 1250, 1000)
  let bystander = watch_ship(3, 2500, 500)
  let {App} = load_spectate_camera([victim, killer, bystander])
  App.spectate_on_hit(2, 1)
  App.set_spectate_target(1, clock.now)
  frames(App, clock, 10)

  // The victim goes invisible in a game update before the kill event arrives
  victim.visible = false
  frames(App, clock, 5)
  App.spectate_on_kill(2, 1, 1000, 1000)
  assert.ok(App.spectate_linger, `a late kill event still lingers on the followed ship`)

  // It stays on the explosion instead of cutting away
  frames(App, clock, 120)
  assert.equal(App.spectate_target, 1)
  let [lx, ly] = centered(1000, 1000)
  assert.ok(Math.abs(App.stage.pivot.x - lx) < 20)
  assert.ok(Math.abs(App.stage.pivot.y - ly) < 20)

  // Then hands the camera to the killer
  clock.now += 2500
  App.update_spectator_camera(1 / 60)
  assert.equal(App.spectate_target, 2)
  assert.equal(App.spectate_linger, null)
})

test(`the spectator camera follows a ship across the map edge once, and switches scenes if it dips straight back`, (t) => {
  let clock = fake_clock(t)
  let ship = watch_ship(1, 2950, 1500)
  let other = watch_ship(2, 1500, 600)
  let {App} = load_spectate_camera([ship, other])
  App.set_spectate_target(1, clock.now)
  frames(App, clock, 300)
  assert.equal(App.spectate_target, 1)
  assert.ok(Math.abs(App.stage.pivot.x - 2500) < 2, `camera rests against the right edge`)

  // First crossing: the camera follows right away
  ship.container.x = 30
  frames(App, clock, 1)
  assert.equal(App.spectate_target, 1)
  assert.equal(App.stage.pivot.x, 0)

  // Straight back across: another scene instead of flipping back
  frames(App, clock, 60)
  ship.container.x = 2960
  frames(App, clock, 1)
  assert.equal(App.spectate_target, 2)

  // And the bouncing ship is left alone for a while, even once the new scene's turn is up
  clock.now += 7000
  frames(App, clock, 1)
  assert.equal(App.spectate_target, 2)

  // A crossing long after the last one is just followed
  App.set_spectate_target(1, clock.now)
  frames(App, clock, 300)
  ship.container.x = 30
  frames(App, clock, 1)
  clock.now += 4000
  ship.container.x = 2960
  frames(App, clock, 1)
  assert.equal(App.spectate_target, 1)
})
