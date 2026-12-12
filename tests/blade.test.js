// Blade: a triangle of blades spinning around a ship that keeps full control,
// lasting while fire is held on the same laser fuel as the flame
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const {create_game} = require(`./helpers/game`)

// A ship with the blade equipped, well outside the safe zone
function blade_game(t, rotation = 90) {
  let game = create_game(t)
  let [x, y] = game.outside_zone(400)
  let ship = game.add_ship(`slicer`, x, y, rotation)
  ship.laser_type = `blade`
  return {game, ship}
}

test(`blades start on the triangle around the ship, pointing where it faces`, (t) => {
  let {game, ship} = blade_game(t)
  let {App} = game
  ship.fire_press = true
  game.tick()
  let blades = game.live(`blade`)

  assert.equal(blades.length, 3)

  // Each edge's midpoint is the triangle's inradius away from its center
  let side = ship.width * App.blade_side_scale
  let inradius = side * Math.sqrt(3) / 6

  for (let blade of blades) {
    let distance = Math.hypot(blade.x - ship.x, blade.y - ship.y)

    assert.ok(Math.abs(distance - inradius) < 0.5, `blade ${blade.blade_index} at ${distance}`)
    assert.equal(blade.to_obj().blade_index, blade.blade_index)
  }
})

test(`clients can read the server's spin back from each blade's rotation`, (t) => {
  let {game, ship} = blade_game(t)
  let {App} = game
  ship.fire_press = true
  game.run(300)

  // The client subtracts the edge's own angle (its rotation at spin 0)
  for (let blade of game.live(`blade`)) {
    let edge_angle = App.blade_layout(0, 0, 1, 0, blade.blade_index).rotation
    let spin = App.normalize_angle(blade.rotation - edge_angle)
    let diff = Math.abs(App.angle_diff(spin, ship.blade_spin))

    assert.ok(diff < 0.01, `blade ${blade.blade_index} off by ${diff}°`)
  }
})

test(`the blades spin at the configured speed`, (t) => {
  let {game, ship} = blade_game(t)
  let {App} = game
  ship.fire_press = true
  game.tick()
  let before = ship.blade_spin
  game.tick(2)
  let turned = App.normalize_angle(ship.blade_spin - before)
  let expected = (App.vars.blade_spin_speed * 2) / App.vars.simulation_fps

  assert.ok(Math.abs(turned - expected) < 0.5, `turned ${turned}° in 2 ticks`)
})

test(`the ship keeps its heading and controls while the blades spin`, (t) => {
  let {game, ship} = blade_game(t)
  let start = [ship.x, ship.y]
  ship.fire_press = true
  ship.up_arrow = true
  ship.right_arrow = true
  game.run(1000)

  assert.equal(game.live(`blade`).length, 3)
  assert.notEqual(ship.rotation, 90, `turned`)
  assert.ok(Math.hypot(ship.x - start[0], ship.y - start[1]) > 10, `moved`)
})

test(`a full tank spins the blades for about 2 seconds`, (t) => {
  let {game, ship} = blade_game(t)
  ship.fire_press = true
  game.run(1900)

  assert.equal(game.live(`blade`).length, 3, `still spinning at 1.9s`)

  game.run(200)

  assert.equal(game.live(`blade`).length, 0, `out at 2.1s`)
  assert.equal(ship.fuel_locked, true)
})

test(`a mine on a blade explodes without breaking the set`, (t) => {
  let {game, ship} = blade_game(t)
  let {App} = game
  ship.fire_press = true
  game.tick()

  // Another ship's mine, armed, right on blade 1
  let [x, y] = game.outside_zone(900)
  let miner = game.add_ship(`miner`, x, y)
  App.fire_laser(miner, `mines`)
  let mine = game.live(`mines`)[0]
  let blade = game.live(`blade`).find(b => b.blade_index === 1)
  mine.date = 0
  mine.coords([blade.x, blade.y])
  game.tick()

  assert.equal(game.live(`mines`).length, 0, `the mine went off`)
  assert.equal(game.live(`blade`).length, 3, `all blades remain`)
})

test(`the remaining blades keep spinning if the first one is gone`, (t) => {
  let {game, ship} = blade_game(t)
  ship.fire_press = true
  game.tick()
  game.live(`blade`).find(b => b.blade_index === 1).remove()
  game.App.compact_lasers()
  let before = ship.blade_spin
  game.tick(2)

  assert.equal(game.live(`blade`).length, 2)
  assert.notEqual(ship.blade_spin, before)
})

test(`the shield only works while the blades spin, old mines don't count`, (t) => {
  let {game, ship} = blade_game(t)
  ship.fire_press = true
  game.tick()

  assert.equal(ship.shielded(), true, `spinning`)

  ship.fire_press = false
  game.run(500)
  ship.laser_type = `mines`
  game.App.fire_laser(ship, `mines`)
  ship.laser_type = `blade`

  assert.equal(game.live(`mines`).length, 1)
  assert.equal(ship.shielded(), false, `not spinning, with a mine on the map`)
})

test(`entering the safe zone stops the blades`, (t) => {
  let {game, ship} = blade_game(t)
  ship.fire_press = true
  game.tick()
  game.place(ship, game.zone.centerX, game.zone.centerY)
  game.tick()

  assert.equal(game.live(`blade`).length, 0)
  assert.equal(ship.shielded(), false)
})

test(`holding fire with the blade never charges a shot`, (t) => {
  let {game, ship} = blade_game(t)
  ship.charge_press = true
  game.run(1500)

  assert.equal(game.live(`charge`).length, 0)
})

test(`spinning blades skip 20Hz resends while moving and still resync after 1s`, (t) => {
  let {game, ship} = blade_game(t)
  let {App} = game
  ship.fire_press = true
  ship.up_arrow = true
  game.tick(1)
  let blades = game.live(`blade`)

  game.tick(5)

  for (let blade of blades) {
    assert.equal(App.laser_needs_sync(blade, blade.to_obj(), game.clock.now), false)
  }

  game.run(1000)

  for (let blade of blades) {
    assert.equal(App.laser_needs_sync(blade, blade.to_obj(), game.clock.now), true)
  }
})
