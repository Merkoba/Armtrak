// Ships that leave are removed on clients by id, so a rename the client hasn't heard of can't leave a ghost
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const fs = require(`fs`)
const path = require(`path`)
const vm = require(`vm`)
const {create_game, root} = require(`./helpers/game`)

// The client's ship list code with just enough of the stage faked to remove ships
function load_client(ships) {
  let removed = []

  let App = {
    vars: {ship_width: 24, ship_height: 24},
    ships: ships.map(ship => ({...ship, container: {destroy() {}}})),
    remove_from_stage: (container, layer) => removed.push(layer),
    update_minimap: () => {},
  }

  let context = vm.createContext({App, console})
  let source = fs.readFileSync(path.join(root, `public/js/main/ships.js`), `utf8`)
  vm.runInContext(source, context)
  return {App, removed}
}

test(`a ship that renamed and left before the next game update is still removed`, () => {
  // This client still knows ship 7 as bob, the server already calls it rob
  let {App, removed} = load_client([{id: 7, username: `bob`}, {id: 8, username: `amy`}])
  App.remove_ship(`rob`, 7)
  assert.deepEqual(App.ships.map(ship => ship.id), [8])
  assert.equal(removed.length, 1)
  assert.equal(App.new_stats, true)
})

test(`the id decides which ship goes, even when another one holds that name by now`, () => {
  // Ship 7 left as bob while ship 9 already took the name on this client
  let {App} = load_client([{id: 9, username: `bob`}, {id: 7, username: `bob`}])
  App.remove_ship(`bob`, 7)
  assert.deepEqual(App.ships.map(ship => ship.id), [9])

  // An id nobody has removes nothing, the name is not a fallback for it
  App.remove_ship(`bob`, 55)
  assert.deepEqual(App.ships.map(ship => ship.id), [9])
})

test(`without an id the ship is found by name`, () => {
  let {App} = load_client([{id: 7, username: `bob`}, {id: 8, username: `amy`}])
  App.remove_ship(`amy`)
  assert.deepEqual(App.ships.map(ship => ship.id), [7])
})

test(`removed bots and replaced ships tell clients their id`, (t) => {
  let game = create_game(t)
  let {App, events} = game
  let bot = App.create_bot()
  App.remove_bot(bot)
  let gone = events.find(e => e.type === `disconnection`)
  assert.equal(gone.data.id, bot.id)
  assert.equal(gone.data.username, bot.username)

  // A reconnecting tab replaces its own stale ship
  let stale = game.add_ship(`Nova`, 400, 400)
  stale.socket.disconnect = () => {}

  let session = {ak_ids: [stale.id]}
  events.length = 0

  App.replace_stale_ship({request: {session}}, `Nova`)
  let replaced = events.find(e => e.type === `disconnection`)
  assert.equal(replaced.data.id, stale.id)
})
