// Idle eviction: a full server frees a slot by removing its longest idle human, chat counts as activity
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const {create_game} = require(`./helpers/game`)

const MINUTE = 60 * 1000

// A minimal fake socket for App.on_add_user and eviction, records whether it was disconnected
function make_socket(name) {
  let socket = {
    name,
    connected: true,
    disconnected: false,
    request: {
      session: {
        reload(cb) {
          cb(null)
        },
        save() {},
      },
    },
    broadcast: {
      emit() {},
    },
    disconnect() {
      socket.disconnected = true
      socket.connected = false
    },
  }

  return socket
}

// A game with no bots and a small cap, filled with humans that each have a real fake socket
function full_game(t, count = 3) {
  let game = create_game(t)
  let {App} = game
  App.finish_join = () => {}

  App.vars.bots_enabled = false
  App.vars.max_players = count
  App.vars.idle_evict_minutes = 10
  let humans = []

  for (let i = 0; i < count; i++) {
    let ship = game.add_ship(`h${i}`, ...game.outside_zone(200 + (i * 50)))
    ship.socket = make_socket(`h${i}`)
    ship.socket.ak_ship = ship
    ship.last_input_date = game.clock.now
    humans.push(ship)
  }

  return {game, App, humans}
}

// Try to join as a new pilot, returns the joining socket
function join(App, name) {
  let socket = make_socket(name)
  App.on_add_user(socket, {username: name, model: 1})
  return socket
}

test(`a full server evicts the longest idle human for a joining pilot`, (t) => {
  let {game, App, humans} = full_game(t)
  let [active, idle, idler] = humans
  idle.last_input_date = game.clock.now - (15 * MINUTE)
  idler.last_input_date = game.clock.now - (40 * MINUTE)
  let idler_socket = idler.socket
  let sock = join(App, `newcomer`)

  assert.ok(sock.ak_ship, `newcomer should get the freed slot`)
  assert.equal(App.ships.includes(idler), false, `longest idle pilot is removed`)
  assert.equal(App.ships.includes(idle), true)
  assert.equal(App.ships.includes(active), true)
  assert.equal(idler_socket.disconnected, true)
  assert.equal(idler_socket.ak_ship, null, `the disconnect handler must not remove it again`)
  assert.equal(game.count_events(`evicted`, `h2`), 1)
  assert.equal(game.count_events(`disconnection`), 1)
  assert.equal(App.ships.filter(s => !s.is_bot).length, 3)
})

test(`nobody idle long enough means the server stays full`, (t) => {
  let {game, App, humans} = full_game(t)

  // Idle, but not past idle_evict_minutes
  humans[0].last_input_date = game.clock.now - (9 * MINUTE)

  let sock = join(App, `blocked`)

  assert.equal(sock.ak_ship, undefined)
  assert.equal(game.count_events(`error`, `blocked`), 1)
  assert.equal(game.count_events(`evicted`), 0)
  assert.equal(App.ships.length, 3)
})

test(`AFK and Safe Zone parking count as idle, eviction only happens when the server is full`, (t) => {
  let {game, App, humans} = full_game(t)
  let [afk_pilot, parked] = humans
  afk_pilot.go_afk()
  afk_pilot.last_input_date = game.clock.now - (20 * MINUTE)
  game.place(parked, game.zone.centerX, game.zone.centerY)
  parked.last_input_date = game.clock.now - (30 * MINUTE)

  // Nobody is removed while there's still room
  App.vars.max_players = 4
  let first = join(App, `first`)

  assert.ok(first.ak_ship)
  assert.equal(game.count_events(`evicted`), 0)

  // Now full: the parked pilot has been idle longer than the AFK one
  let second = join(App, `second`)

  assert.ok(second.ak_ship)
  assert.equal(App.ships.includes(parked), false)
  assert.equal(App.ships.includes(afk_pilot), true)

  // Full again, the AFK pilot goes next
  let third = join(App, `third`)

  assert.ok(third.ak_ship)
  assert.equal(App.ships.includes(afk_pilot), false)
})

test(`an AFK pilot who was recently active (chatting in a hidden room) isn't evicted`, (t) => {
  let {game, App, humans} = full_game(t)
  let [talker] = humans
  talker.go_afk()

  // Chat stamps last_input_date in the socket layer (see spectator.test.js)
  talker.last_input_date = game.clock.now - (2 * MINUTE)

  let sock = join(App, `blocked`)

  assert.equal(sock.ak_ship, undefined)
  assert.equal(App.ships.includes(talker), true)
})

test(`an evicted pilot's media state is rebroadcast like a normal disconnect`, (t) => {
  let {game, App, humans} = full_game(t)
  let broadcasts = 0
  App.broadcast_media_state = () => broadcasts++
  humans[1].last_input_date = game.clock.now - (20 * MINUTE)
  join(App, `newcomer`)

  assert.ok(broadcasts >= 1)
})

test(`idle_evict_minutes 0 turns eviction off`, (t) => {
  let {game, App, humans} = full_game(t)
  App.vars.idle_evict_minutes = 0
  humans[0].last_input_date = game.clock.now - (600 * MINUTE)
  let sock = join(App, `blocked`)

  assert.equal(sock.ak_ship, undefined)
  assert.equal(App.ships.includes(humans[0]), true)
})
