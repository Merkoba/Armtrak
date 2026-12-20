// All-time and daily records: what counts, who holds them, and when they're announced
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const fs = require(`fs`)
const os = require(`os`)
const path = require(`path`)
const process = require(`process`)
const {create_game, root} = require(`./helpers/game`)
const DAY = 24 * 60 * 60 * 1000

// A game with the records module on an in-memory database
function create_records_game(t) {
  let game = create_game(t)
  let {App, io} = game
  let emit_all = App.emit_all
  require(path.join(root, `sockets/records.js`))(io, App)
  App.emit_all = emit_all
  App.init_records(`:memory:`)

  t.after(() => {
    App.close_records()
  })

  game.record = (scope, key) => {
    return App.public_records().find(item => (item.scope === scope) && (item.key === key))
  }

  // What was announced for one kind of record (kills also bring upgrades, which have their own)
  game.announcements = (key = `streak`) => {
    let list = game.events.filter(e => (e.type === `records`) && e.data.announce).map(e => e.data.announce)
    return list.filter(item => item.key === key)
  }

  // `count` kills in a row by `ship`, each on a new victim placed far away
  game.kills = (ship, count) => {
    for (let i = 0; i < count; i++) {
      let victim = game.add_ship(`Victim${App.ships.length}`, 100, 100)
      App.destroyed(victim, ship, `laser`)
    }
  }

  return game
}

test(`a kill streak becomes the all-time and daily record once it's long enough, announced once per life`, (t) => {
  let game = create_records_game(t)
  let alice = game.add_ship(`Alice`, 500, 500)

  // The first couple of kills are too few to be a record
  game.kills(alice, 2)
  assert.equal(game.record(`all`, `streak`), undefined)

  game.kills(alice, 1)
  assert.equal(game.record(`all`, `streak`).value, 3)
  assert.equal(game.record(`day`, `streak`).username, `Alice`)

  // Extending her own record keeps it current without announcing every kill
  game.kills(alice, 4)
  assert.equal(game.record(`all`, `streak`).value, 7)
  assert.deepEqual(game.announcements(), [{scope: `all`, key: `streak`, value: 3, username: `Alice`}])

  // Matching a record isn't beating it
  let bob = game.add_ship(`Bob`, 900, 900)
  game.kills(bob, 7)
  assert.equal(game.record(`all`, `streak`).username, `Alice`)

  game.kills(bob, 1)
  assert.equal(game.record(`all`, `streak`).username, `Bob`)
  assert.equal(game.announcements().length, 2)
})

test(`bots and ships that left can't hold records`, (t) => {
  let game = create_records_game(t)
  let {App} = game
  let bot = game.add_ship(`Robo`, 500, 500)
  bot.is_bot = true
  game.kills(bot, 6)
  assert.equal(App.public_records().length, 0)

  let gone = game.add_ship(`Gone`, 800, 800)
  gone.kills = 5
  App.remove_ship(gone)
  App.destroyed(game.add_ship(`Late`, 100, 100), gone, `warp`)
  assert.equal(App.public_records().length, 0)
})

test(`daily records start over on a new day, all-time ones stay and can announce a daily win on their own`, (t) => {
  let game = create_records_game(t)
  let alice = game.add_ship(`Alice`, 500, 500)
  game.kills(alice, 5)
  game.clock.now += DAY
  assert.equal(game.record(`day`, `streak`), undefined)
  assert.equal(game.record(`all`, `streak`).value, 5)

  let bob = game.add_ship(`Bob`, 900, 900)
  game.kills(bob, 3)
  assert.equal(game.record(`day`, `streak`).username, `Bob`)
  assert.equal(game.record(`all`, `streak`).username, `Alice`)
  assert.deepEqual(game.announcements().at(-1), {scope: `day`, key: `streak`, value: 3, username: `Bob`})

  // Going on to beat the all-time record in the same life is announced too
  game.kills(bob, 3)
  assert.deepEqual(game.announcements().at(-1), {scope: `all`, key: `streak`, value: 6, username: `Bob`})
})

test(`warps, upgrades and kamikaze blasts are tracked per life`, (t) => {
  let game = create_records_game(t)
  let {App} = game
  App.start_warps()
  let alice = game.add_ship(`Alice`, 500, 500)

  for (let warp of App.warps.slice(0, 2)) {
    warp.on_destroy(alice)
  }

  assert.equal(game.record(`all`, `warps`).value, 2)

  // Dying starts the count again
  App.destroyed(alice, game.add_ship(`Killer`, 100, 100), `laser`)
  assert.equal(alice.warps_broken, 0)
  alice.destroyed = false
  alice.visible = true
  App.warps[2].on_destroy(alice)
  assert.equal(game.record(`all`, `warps`).value, 2)

  let carol = game.add_ship(`Carol`, 1500, 2500)

  for (let i = 0; i < 5; i++) {
    carol.on_upgrade(`health`)
  }

  assert.equal(game.record(`all`, `upgrades`).value, 5)

  // Two ships next to a self-destructing one go with it
  let dave = game.add_ship(`Dave`, 2000, 2500)
  game.add_ship(`Near1`, 2030, 2500)
  game.add_ship(`Near2`, 1970, 2500)
  dave.health = 10
  dave.start_self_destruct()
  dave.self_destruct()
  assert.equal(game.record(`all`, `kamikaze`).value, 2)
  assert.equal(game.record(`all`, `kamikaze`).username, `Dave`)
})

test(`records survive a restart and can be cleared`, (t) => {
  let game = create_records_game(t)
  let {App} = game
  let alice = game.add_ship(`Alice`, 500, 500)
  game.kills(alice, 4)
  let file = path.join(os.tmpdir(), `armtrak_records_${process.pid}.db`)

  t.after(() => {
    for (let suffix of [``, `-wal`, `-shm`]) {
      fs.rmSync(`${file}${suffix}`, {force: true})
    }
  })

  // Same thing on a real file, closed and opened again
  App.close_records()
  App.init_records(file)
  game.kills(alice, 1)
  App.close_records()
  App.init_records(file)
  assert.equal(game.record(`all`, `streak`).value, 5)
  assert.equal(game.record(`day`, `streak`).username, `Alice`)

  App.clear_records()
  assert.equal(App.public_records().length, 0)
  App.close_records()
  App.init_records(file)
  assert.equal(App.public_records().length, 0)
})

test(`names that differ only in case count as taken`, (t) => {
  let game = create_game(t)
  let {App} = game
  let bob = game.add_ship(`Bob`, 500, 500)
  assert.equal(App.add_username(`bob`), `bob2`)
  assert.equal(App.add_username(`BOB`), `BOB2`)
  assert.equal(App.add_username(`Bobby`), `Bobby`)

  // A pilot can still change the case of their own name
  assert.equal(App.add_username(`BOB`, bob), `BOB`)

  // Admin commands find a pilot however the name is typed
  let socket = {ak_ship: bob}
  game.io.sockets = {sockets: new Map([[`a`, socket]])}
  assert.equal(App.get_socket_by_username(`bob`), socket)
  assert.equal(App.get_socket_by_username(`BOB`), socket)
  assert.equal(App.get_socket_by_username(`Bobby`), null)
})
