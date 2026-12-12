// Default laser, upgrade path, picker rules, and safe zone entry checks
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const fs = require(`fs`)
const path = require(`path`)
const vm = require(`vm`)
const {create_game, root} = require(`./helpers/game`)

test(`new and reset ships default to single laser`, (t) => {
  let game = create_game(t)
  let [x, y] = game.outside_zone(120)
  let ship = game.add_ship(`pilot`, x, y)
  assert.equal(ship.laser_type, `single`)
  ship.laser_type = `quad`
  ship.reset()
  assert.equal(ship.laser_type, `single`)
})

test(`first upgrade from single is always double unless lasers are excluded`, (t) => {
  let game = create_game(t)
  let [x, y] = game.outside_zone(120)

  for (let i = 0; i < 30; i++) {
    let ship = game.add_ship(`pilot_${i}`, x, y)
    assert.equal(ship.upgrade(), true)
    assert.equal(ship.laser_type, `double`)
    assert.equal(ship.upgrades, 1)
  }

  // Multi-upgrade rewards (include_laser = false) and skulls skip the laser step
  let stat_only = game.add_ship(`stat_only`, x, y)
  assert.equal(stat_only.upgrade(false), true)
  assert.equal(stat_only.laser_type, `single`)
  assert.equal(stat_only.upgrades, 1)
  let skull = game.add_ship(`skull`, x, y)
  skull.skull = true
  assert.equal(skull.upgrade(), true)
  assert.equal(skull.laser_type, `single`)
})

test(`laser upgrades follow single -> double -> any other laser`, (t) => {
  let game = create_game(t)
  let [x, y] = game.outside_zone(120)
  let ship = game.add_ship(`pilot`, x, y)
  ship.change_laser_type(false)
  assert.equal(ship.laser_type, `double`)
  let seen = new Set()

  for (let i = 0; i < 200; i++) {
    let prev = ship.laser_type
    ship.change_laser_type(false)
    assert.notEqual(ship.laser_type, prev)
    seen.add(ship.laser_type)
  }

  assert.equal(seen.has(`single`), false)
  assert.equal(seen.has(`double`), false)
  assert.equal(seen.has(`charge`), false)
  assert.equal(seen.has(`skull`), false)
  assert.ok(seen.size > 1)
})

test(`pick_laser rejects single, charge, and skull while allowing upgrades`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(120)
  let ship = game.add_ship(`pilot`, x, y)
  ship.socket.ak_ship = ship

  for (let disallowed of [`single`, `charge`, `skull`]) {
    ship.laser_type = `quad`
    ship.laser_picker_date = game.clock.now
    App.pick_laser(ship.socket, {laser: disallowed})
    assert.equal(ship.laser_type, `quad`, `${disallowed} must not be pickable`)
  }

  ship.laser_type = `single`
  ship.laser_picker_date = game.clock.now
  App.pick_laser(ship.socket, {laser: `double`})
  assert.equal(ship.laser_type, `double`)
})

test(`client pickable_lasers matches server pick_laser allowed types`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(120)
  let ship = game.add_ship(`pilot`, x, y)
  ship.socket.ak_ship = ship
  let client = {}
  let source = fs.readFileSync(path.join(root, `public/js/main/lasers.js`), `utf8`)
  vm.runInNewContext(source, {App: client, DOM: {}, PIXI: {}, Math, Date, clearTimeout, setTimeout})
  let server_allowed = []

  for (let type of Object.keys(App.Laser.types)) {
    ship.laser_type = `none`
    ship.laser_picker_date = game.clock.now
    App.pick_laser(ship.socket, {laser: type})

    if (ship.laser_type === type) {
      server_allowed.push(type)
    }
  }

  assert.deepEqual(Array.from(client.pickable_lasers).sort(), server_allowed.sort())
})

test(`combat kill upgrades a fresh single-laser ship to double and resets the victim to single`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(150)
  let attacker = game.add_ship(`attacker`, x, y, 0)
  let victim = game.add_ship(`victim`, x, y - 60, 180)
  victim.laser_type = `quad`
  victim.health = 10
  victim.respawn = () => {}

  App.fire_laser(attacker)
  game.run(500)
  assert.equal(attacker.kills, 1)
  assert.equal(attacker.laser_type, `double`)
  assert.equal(attacker.upgrades, 1)
  assert.equal(victim.destroyed, true)
  assert.equal(victim.laser_type, `single`)
})

test(`flying into the safe zone at low health keeps the ship's laser, while locked zones and skulls bounce`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(15)
  let ship = game.add_ship(`pilot`, x, y, 0)
  ship.laser_type = `quad`
  ship.health = 10
  ship.up_arrow = true
  game.run(600)
  assert.equal(ship.in_safe_zone, true)
  assert.equal(ship.laser_type, `quad`)
  assert.equal(ship.upgrades, 0)
  assert.equal(game.count_events(`upgrade`, `pilot`), 0)

  // Locked safe zone still bounces ships back out
  let blocked = game.add_ship(`blocked`, x, y, 0)
  App.safe_zone.locked = true
  blocked.up_arrow = true
  game.run(600)
  assert.equal(blocked.in_safe_zone, false)

  // Unlocked safe zone still bounces skulls out
  App.safe_zone.locked = false
  let skull = game.add_ship(`skull`, x, y, 0)
  skull.skull = true
  skull.up_arrow = true
  game.run(600)
  assert.equal(skull.in_safe_zone, false)
})
