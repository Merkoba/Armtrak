// What melee lasers (flame, blade) do to what they touch: ships, warps and the safe zone.
// They stay in contact for many ticks, so every effect has to be paced, not per tick
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const {create_game} = require(`./helpers/game`)

test(`a flame burns every ship it passes through, the burn event is sent once`, (t) => {
  let game = create_game(t)
  let [x, y] = game.outside_zone(400)
  let pyro = game.add_ship(`pyro`, x, y)
  let near = game.add_ship(`near`, x, y - 40)
  let far = game.add_ship(`far`, x, y - 90)
  pyro.laser_type = `flame`
  pyro.fire_press = true
  game.run(1000)

  assert.equal(near.burning, true)
  assert.equal(far.burning, true)

  // Burns hurt at a steady pace (7 damage every 200ms), both ships alike
  assert.ok(near.health < 100)
  assert.equal(near.health, far.health)

  // The event plays the burning sound, sending it every tick restarted the sound
  assert.equal(game.count_events(`burning`, `near`), 1)
  assert.equal(game.count_events(`burning`, `far`), 1)
})

test(`a ship inside the safe zone isn't burned by a flame poking in`, (t) => {
  let game = create_game(t)
  let [x, y] = game.outside_zone(30)
  let pyro = game.add_ship(`pyro`, x, y)
  let safe = game.add_ship(`safe`, ...game.outside_zone(-15))

  assert.equal(safe.in_safe_zone, true)
  assert.equal(pyro.in_safe_zone, false)

  // Facing up points the flame into the zone
  pyro.laser_type = `flame`
  pyro.fire_press = true
  game.run(1000)

  assert.equal(safe.health, 100)
  assert.equal(game.count_events(`burning`, `safe`), 0)
})

test(`a flame hurts a warp at the burn pace, not every tick`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(400)
  let pyro = game.add_ship(`pyro`, x, y)
  let warp = new App.Warp(1)
  warp.x = x
  warp.y = y - 70
  App.warps = [warp]
  pyro.laser_type = `flame`
  pyro.fire_press = true
  game.run(1000)

  // About 5 hits of 7 in a second. Every tick took ~420 HP a second
  assert.ok((warp.health >= 255) && (warp.health < 300), `warp at ${warp.health}`)
})

test(`a blade set flips the safe zone lock once, not once per blade`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(20)
  let slicer = game.add_ship(`slicer`, x, y)
  slicer.laser_type = `blade`
  slicer.fire_press = true

  // Clear the zone's own short lock every tick, so only the per-set rule can hold it
  for (let i = 0; i < 90; i++) {
    App.safe_zone.hit_date = 0
    game.tick()
  }

  assert.equal(game.count_events(`laser_hit_safe_zone`), 1)
})
