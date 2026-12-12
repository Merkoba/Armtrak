// Flame: its rotated hit area, and the laser fuel that keeps it burning while fire is held
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const {create_game} = require(`./helpers/game`)

// A ship with the flame equipped, well outside the safe zone
function flame_game(t, rotation = 0) {
  let game = create_game(t)
  let [x, y] = game.outside_zone(400)
  let ship = game.add_ship(`pyro`, x, y, rotation)
  ship.laser_type = `flame`
  return {game, ship}
}

// A small box this far ahead of the ship's center, and this far to its right
function box_ahead(ship, ahead, side = 0, half = 8) {
  let rad = ship.rotation * Math.PI / 180
  let x = ship.x + (Math.sin(rad) * ahead) + (Math.cos(rad) * side)
  let y = ship.y - (Math.cos(rad) * ahead) + (Math.sin(rad) * side)
  return {x1: x - half, x2: x + half, y1: y - half, y2: y + half}
}

for (let rotation of [0, 45, 90, 135, 200]) {
  test(`flame hit area follows the ship's heading at ${rotation}°`, (t) => {
    let {game, ship} = flame_game(t, rotation)
    let {App} = game
    ship.fire_press = true
    game.tick()
    let flame = game.live(`flame`)[0]

    assert.ok(flame, `the flame should be lit`)

    // The hit area runs from the nose over most of the flame's length (the faded tip doesn't count)
    let nose = ship.height / 2
    let reach = nose + (flame.height * 0.85)
    let middle = (nose + reach) / 2
    let hits = (ahead, side) => App.thing_overlaps_box(flame, box_ahead(ship, ahead, side))

    assert.ok(hits(nose + 10), `near the nose`)
    assert.ok(hits(middle), `middle`)
    assert.ok(hits(reach - 10), `near the end of the hit area`)
    assert.ok(!hits(reach + 30), `past the tip`)
    assert.ok(!hits(middle, 30), `off to the side`)
  })
}

test(`a full tank burns for about 3 seconds, then locks`, (t) => {
  let {game, ship} = flame_game(t)
  ship.fire_press = true
  game.tick()
  let ticks = 1

  while (game.live(`flame`).length && (ticks < 400)) {
    game.tick()
    ticks += 1
  }

  let seconds = ticks / game.App.vars.simulation_fps

  assert.ok((seconds > 2.9) && (seconds < 3.1), `burned ${seconds}s`)
  assert.equal(ship.fuel_locked, true)

  // Running dry also lets go of fire, like boost: it has to be pressed again
  assert.equal(ship.fire_press, false)
})

test(`an emptied tank can't relight until it's back to 25%`, (t) => {
  let {game, ship} = flame_game(t)
  ship.set_fuel_tank(0)
  ship.fuel_locked = true
  ship.fire_press = true
  game.run(500)

  assert.equal(game.live(`flame`).length, 0, `still locked at ~10%`)

  game.run(1000)

  assert.equal(ship.fuel_locked, false, `unlocked past 25%`)
  assert.equal(game.live(`flame`).length, 1, `relit while fire is held`)
})

test(`the tank refills while the flame is out`, (t) => {
  let {game, ship} = flame_game(t)
  ship.set_fuel_tank(50)
  game.run(1000)

  assert.ok(Math.abs(ship.fuel_tank - 70) < 1, `refilled to ${ship.fuel_tank}`)

  // Clients get the level in steps of 5
  assert.equal(ship.laser_fuel % 5, 0)
})

test(`a tap still gives a short burst`, (t) => {
  let {game, ship} = flame_game(t)
  game.App.fire_laser(ship)
  game.run(100)

  assert.equal(game.live(`flame`).length, 1, `still burning at 100ms`)

  game.run(300)

  assert.equal(game.live(`flame`).length, 0, `out after the minimum burn`)
})

test(`releasing fire puts the flame out`, (t) => {
  let {game, ship} = flame_game(t)
  ship.fire_press = true
  game.run(1000)
  ship.fire_press = false
  game.tick()

  assert.equal(game.live(`flame`).length, 0)
})

test(`switching lasers or getting the skull puts the flame out`, (t) => {
  let {game, ship} = flame_game(t)
  ship.fire_press = true
  game.tick()
  ship.laser_type = `double`
  game.tick()

  assert.equal(game.live(`flame`).length, 0, `switched away`)

  ship.laser_type = `flame`
  ship.skull = true
  game.run(500)

  assert.equal(game.live(`flame`).length, 0, `skull`)
  assert.equal(game.live(`skull`).length, 0, `holding fire must not stream skull shots`)
})

test(`entering the safe zone puts the flame out, leaving relights it`, (t) => {
  let {game, ship} = flame_game(t)
  ship.set_fuel_tank(50)
  ship.fire_press = true
  game.tick()
  game.place(ship, game.zone.centerX, game.zone.centerY)
  game.tick()

  assert.equal(game.live(`flame`).length, 0, `out inside the zone`)

  let tank = ship.fuel_tank
  game.run(500)

  assert.ok(ship.fuel_tank > tank, `refills inside the zone`)

  game.place(ship, ...game.outside_zone(400))
  game.run(400)

  assert.equal(game.live(`flame`).length, 1, `relit outside while still holding`)
})

test(`holding fire with the flame never charges a shot`, (t) => {
  let {game, ship} = flame_game(t)
  ship.charge_press = true
  game.run(1500)

  assert.equal(game.live(`charge`).length, 0)
})

test(`active flame skips 20Hz position resends while moving and still resyncs after 1s`, (t) => {
  let {game, ship} = flame_game(t)
  let {App} = game
  ship.fire_press = true
  ship.up_arrow = true
  ship.right_arrow = true
  game.tick(1)
  let flame = game.live(`flame`)[0]

  // Moving and turning changes x, y, rotation every tick, but clients attach to the ship
  game.tick(5)
  assert.equal(App.laser_needs_sync(flame, flame.to_obj(), game.clock.now), false)

  // Keepalive resync still fires after 1 second
  game.run(1000)
  assert.equal(App.laser_needs_sync(flame, flame.to_obj(), game.clock.now), true)
})
