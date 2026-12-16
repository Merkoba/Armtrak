// Rules that keep fights fair: protection for ships that just reappeared, what counts
// toward the hit rate, what a leaving player takes with them, and bots staying
// awake for spectators
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const {create_game} = require(`./helpers/game`)

// Warps parked in a corner, out of the way of the ships under test
function park_warps(App) {
  App.start_warps()

  for (let warp of App.warps) {
    warp.x = 100
    warp.y = 100
    warp.rx = 2500
    warp.ry = 2500
  }
}

test(`a ship back from AFK is shielded for a moment, until it fires`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(400)
  let ship = game.add_ship(`ship`, x, y)
  let shooter = game.add_ship(`shooter`, x - 60, y, 90)
  ship.go_afk()
  ship.come_back()
  assert.equal(ship.is_invulnerable(), true)
  App.fire_laser(shooter)
  game.tick(40)
  assert.equal(ship.health, 100)

  // Shooting gives the shield up
  ship.protect()
  App.fire_laser(ship)
  assert.equal(ship.is_invulnerable(), false)

  // And it runs out by itself
  ship.protect()
  game.run(1600)
  assert.equal(ship.is_invulnerable(), false)
})

test(`a ship leaving a warp rift is shielded, and its exit avoids warps that moved there`, (t) => {
  let game = create_game(t)
  let {App} = game
  park_warps(App)
  let ship = game.add_ship(`ship`, 1000, 1000)
  App.enter_rift(ship, null, {exit_x: 2000, exit_y: 2000, force: true})

  // A warp relocates onto the saved exit while the ship is inside
  App.warps[0].x = 2000
  App.warps[0].y = 2000
  App.warps[0].deadly = true
  App.begin_rift_exit(ship, {won: false, confused: true})
  assert.equal(App.near_other_warp(ship.x, ship.y), false)
  assert.equal(App.near_safe_zone(ship.x, ship.y), false)
  game.run(1000)
  assert.equal(ship.visible, true)
  assert.equal(ship.destroyed, false)
  assert.equal(ship.is_invulnerable(), true)
})

test(`a ship that can't be hurt can't ram others`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(400)
  let fresh = game.add_ship(`fresh`, x, y)
  let other = game.add_ship(`other`, x, y - 4)
  fresh.up_arrow = true

  // Kept protected for the whole pass, a crash is a 1 in 5 roll per tick of contact
  for (let i = 0; i < 30; i++) {
    fresh.spawn_time = Date.now()
    game.tick()
  }

  assert.equal(other.health, 100)
  assert.equal(game.count_events(`crash`), 0)
  assert.equal(game.count_events(`bounce`), 0)
})

test(`a mine touching a warp hits it once, and warp hits count toward the hit rate`, (t) => {
  let game = create_game(t)
  let {App} = game
  park_warps(App)
  let warp = App.warps[0]
  warp.x = 1000
  warp.y = 1000

  // Close enough for the mine on the nose to touch the warp, the ship itself doesn't
  let miner = game.add_ship(`miner`, 1000, 1051)
  miner.laser_type = `mines`
  App.fire_laser(miner)
  game.tick(10)
  assert.equal(warp.health, warp.max_health - 100)
  assert.equal(game.live(`mines`).length, 0)
  assert.equal(miner.lasers_fired, 1)
  assert.equal(miner.lasers_hit, 1)

  let gunner = game.add_ship(`gunner`, 1000, 1200)
  App.fire_laser(gunner)
  game.tick(60)
  assert.equal(gunner.lasers_fired, 1)
  assert.equal(gunner.lasers_hit, 1)
})

test(`a blade set is one shot fired and one hit, however long it burns`, (t) => {
  let game = create_game(t)
  let [x, y] = game.outside_zone(400)
  let knight = game.add_ship(`knight`, x, y)
  let target = game.add_ship(`target`, x, y - 40)
  target.max_health = 200
  target.health = 200
  knight.laser_type = `blade`
  knight.fire_press = true
  game.run(1000)
  assert.ok(target.health < 200)
  assert.equal(knight.lasers_fired, 1)
  assert.equal(knight.lasers_hit, 1)
})

test(`a leaving ship takes its mines, shots and burns with it`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(400)
  let leaver = game.add_ship(`leaver`, x, y)
  let other = game.add_ship(`other`, x + 300, y)
  let burned = game.add_ship(`burned`, x, y - 40)

  // The mine is laid away from the fight, the flame would set it off
  game.place(leaver, x - 300, y)
  leaver.laser_type = `mines`
  App.fire_laser(leaver)
  game.place(leaver, x, y)
  leaver.laser_type = `flame`
  leaver.fire_press = true
  game.run(1000)
  assert.equal(burned.burning, true)
  other.laser_type = `mines`
  App.fire_laser(other)
  App.remove_ship(leaver)
  game.tick()
  assert.equal(App.lasers.filter(laser => laser.ship === leaver).length, 0)
  assert.equal(game.live(`mines`).length, 1)
  assert.equal(burned.burning, false)
  let health = burned.health
  game.run(1000)
  assert.equal(burned.health, health)
})

test(`bots stay awake for a spectator whose tab is showing`, (t) => {
  let game = create_game(t)
  let {App, io} = game
  assert.equal(App.are_bots_idle(), true)
  let watcher = {}
  io.sockets = {sockets: new Map([[`a`, watcher]])}
  assert.equal(App.are_bots_idle(), false)

  // A hidden tab doesn't count
  watcher.ak_hidden = true
  assert.equal(App.are_bots_idle(), true)

  // A socket that is flying is judged by its ship's activity, like before
  watcher.ak_hidden = false
  let ship = game.add_ship(`pilot`, 500, 500)
  watcher.ak_ship = ship
  ship.afk = true
  assert.equal(App.are_bots_idle(), true)
})

test(`an arena with nobody flying gets the bigger spectator crowd, which thins out as pilots launch`, (t) => {
  let game = create_game(t)
  let {App} = game
  App.vars.bot_spectator_ships = 8
  App.start_bots()
  assert.equal(App.get_bots().length, 8)

  // One pilot in, back to the normal fill rule (target minus humans)
  game.add_ship(`pilot`, 500, 500)
  assert.equal(App.wanted_bot_count(), App.vars.bot_target_ships - 1)

  // A fixed count set by an admin always wins
  App.ships = App.ships.filter(ship => ship.is_bot)
  App.bot_fixed_count = 2
  assert.equal(App.wanted_bot_count(), 2)

  // And 0 turns the bigger crowd off
  App.bot_fixed_count = null
  App.vars.bot_spectator_ships = 0
  assert.equal(App.wanted_bot_count(), App.vars.bot_target_ships)
})
