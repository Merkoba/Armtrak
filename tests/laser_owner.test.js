// Lasers belong to the ship that fired them, by ship id. The name a laser carries is the
// one its owner had when firing, so finding the owner by name broke after a rename
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const fs = require(`fs`)
const path = require(`path`)
const vm = require(`vm`)
const {create_game, root} = require(`./helpers/game`)

// The client's laser and shared code with a ship list to look owners up in
function load_client(ships, own) {
  let App = {
    vars: {},
    ships,
    ship: own,
    get_ship_by_id: (id) => ships.find(ship => ship.id === id),
    get_ship_by_username: (name) => ships.find(ship => ship.username === name),
  }

  let context = vm.createContext({App, Date, Math, setTimeout, clearTimeout, console})

  for (let file of [`public/js/shared/shared.js`, `public/js/main/lasers.js`]) {
    vm.runInContext(fs.readFileSync(path.join(root, file), `utf8`), context)
  }

  return App
}

test(`the server sends the firing ship's id with every laser, and a rename doesn't change it`, (t) => {
  let game = create_game(t)
  let {App} = game
  let ship = game.add_ship(`bob`, 400, 400)
  ship.laser_type = `mines`
  App.fire_laser(ship)
  let fired = game.events.find(e => e.type === `lasers_fired`)
  assert.equal(fired.data.lasers[0].ship_id, ship.id)
  ship.username = `rob`
  let mine = game.live(`mines`)[0]
  assert.equal(mine.to_obj().ship_id, ship.id)
})

test(`a laser's owner is found by ship id after a rename, not by the old name`, () => {
  let me = {id: 7, username: `rob`}
  let other = {id: 9, username: `bob`}
  let App = load_client([me, other], me)

  // Fired while ship 7 was still bob, a name ship 9 has taken since
  let flame = {type: `flame`, ship_id: 7, username: `bob`}
  assert.equal(App.get_laser_owner(flame), me)
  assert.equal(App.my_thing(flame), true)

  // The other ship's laser isn't ours just because of a name
  let theirs = {type: `single`, ship_id: 9, username: `rob`}
  assert.equal(App.get_laser_owner(theirs), other)
  assert.equal(App.my_thing(theirs), false)

  // The owner left: nobody, even if someone has that name now
  assert.equal(App.get_laser_owner({type: `mines`, ship_id: 55, username: `bob`}), undefined)
})

test(`lasers without a ship id and ships themselves still go by name`, () => {
  let me = {id: 7, username: `rob`}
  let App = load_client([me], me)
  assert.equal(App.get_laser_owner({type: `single`, username: `rob`}), me)
  assert.equal(App.my_thing({type: `single`, username: `rob`}), true)
  assert.equal(App.my_thing({id: 7, username: `rob`}), true)
  assert.equal(App.my_thing({id: 8, username: `amy`}), false)
})
