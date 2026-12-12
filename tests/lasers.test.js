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

test(`upgrades follow double -> health -> speed -> laser cycle and skip capped or disallowed steps`, (t) => {
  let game = create_game(t)
  let [x, y] = game.outside_zone(120)
  let ship = game.add_ship(`pilot`, x, y)
  let kinds = []

  // Capture each upgrade event kind in order
  let record_upgrade = (include_laser = true) => {
    let before = game.events.length
    let ok = ship.upgrade(include_laser)

    if (ok) {
      let ev = game.events.slice(before).find(e => e.type === `upgrade`)
      kinds.push(ev.data.what)
    }

    return ok
  }

  for (let i = 0; i < 7; i++) {
    assert.equal(record_upgrade(), true)
  }

  assert.deepEqual(kinds, [`laser`, `health`, `speed`, `laser`, `health`, `speed`, `laser`])
  assert.equal(ship.max_health, 120)
  assert.equal(ship.max_speed, 1.78)
  assert.notEqual(ship.laser_type, `single`)
  assert.notEqual(ship.laser_type, `double`)

  // Reset restores both default single laser and the start of the upgrade cycle
  ship.reset()
  kinds.length = 0
  assert.equal(ship.laser_type, `single`)
  assert.equal(record_upgrade(), true)
  assert.equal(ship.laser_type, `double`)
  assert.equal(record_upgrade(), true)
  assert.deepEqual(kinds, [`laser`, `health`])

  // Once speed is capped, the cycle skips speed and alternates health -> laser
  ship.max_speed = 2.2
  kinds.length = 0

  for (let i = 0; i < 4; i++) {
    assert.equal(record_upgrade(), true)
  }

  assert.deepEqual(kinds, [`laser`, `health`, `laser`, `health`])

  // Once health is also capped, upgrades keep granting lasers; skull/stat-only returns false
  ship.max_health = 200
  kinds.length = 0
  assert.equal(record_upgrade(), true)
  assert.deepEqual(kinds, [`laser`])
  assert.equal(record_upgrade(false), false)
  ship.skull = true
  assert.equal(record_upgrade(), false)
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

test(`close-range charge and regular shots hit enemy ships instead of passing through`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(400)

  // Head-on charge shot at close range (35px apart, enemy closing in)
  let shooter = game.add_ship(`shooter`, x, y, 0)
  let victim = game.add_ship(`nightbat`, x, y - 35, 180)
  victim.model = 11
  victim.up_arrow = true
  victim.speed = 1.5
  victim.calc_velocities()
  victim.respawn = () => {}

  App.fire_laser(shooter, `charge`)
  game.tick(20)
  assert.equal(victim.destroyed, true)
  assert.equal(victim.health, 0)
  assert.equal(game.live(`charge`).length, 0)

  // Point-blank regular shot (24px apart)
  let target = game.add_ship(`target`, x, y - 24, 180)
  shooter.laser_lock = 0
  App.fire_laser(shooter, `single`)
  game.tick(10)
  assert.equal(target.health, 88)
  assert.equal(game.live(`single`).length, 0)
  assert.equal(shooter.health, shooter.max_health)
})

test(`wrapping across the map edge keeps the ship hitbox synced`, (t) => {
  let game = create_game(t)
  let {App} = game
  let ship = game.add_ship(`wrapper`, App.vars.bg_width - 1, 500, 90)
  ship.speed = 2
  ship.calc_velocities()
  game.tick(1)
  assert.ok(ship.x < 10, `expected wrapped x near left edge, got ${ship.x}`)
  assert.ok((ship.box.x1 < ship.x) && (ship.box.x2 > ship.x), `hitbox must follow wrapped x`)
})

test(`laser_charging syncs start, steady ticks, release, cancel, and blocked states`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(200)
  let ship = game.add_ship(`charger`, x, y, 0)
  let ticks = App.vars.laser_charge_ticks
  assert.equal(ship.laser_charging, false)
  assert.equal(ship.to_obj().laser_charging, false)

  // Starting a charge flips laser_charging on and marks the ship changed once
  ship.charge_unloaded = false
  ship.charge_press = true
  ship.changed = false
  game.tick(1)
  assert.equal(ship.laser_charging, true)
  assert.equal(ship.changed, true)
  assert.equal(ship.to_obj().laser_charging, true)

  // Steady charging ticks keep laser_charging true without dirtying the ship again
  ship.changed = false
  game.tick(5)
  assert.equal(ship.laser_charging, true)
  assert.equal(ship.changed, false)

  // Boosting cancels partial charge so resuming takes a full charge cycle
  ship.boost = 1
  game.tick(1)
  assert.equal(ship.laser_charging, false)
  assert.equal(ship.laser_charge, 0)
  ship.boost = 0
  game.tick(ticks - 1)
  assert.equal(ship.laser_charging, true)
  assert.equal(game.live(`charge`).length, 0)

  // The final tick fires the charge shot and clears laser_charging
  game.tick(1)
  assert.equal(ship.laser_charging, false)
  assert.equal(ship.charge_unloaded, true)
  assert.equal(game.live(`charge`).length, 1)

  // Releasing early clears laser_charging without firing a charge shot
  ship.charge_unloaded = false
  ship.charge_press = true
  game.tick(5)
  assert.equal(ship.laser_charging, true)
  ship.charge_press = false
  game.tick(1)
  assert.equal(ship.laser_charging, false)
  assert.equal(game.live(`charge`).length, 1)

  // Melee lasers (unless carrying skull) never set laser_charging
  ship.laser_type = `flame`
  ship.charge_press = true
  game.tick(5)
  assert.equal(ship.laser_charging, false)
  ship.skull = true
  game.tick(1)
  assert.equal(ship.laser_charging, true)

  // Going AFK immediately clears laser_charging
  ship.go_afk()
  assert.equal(ship.laser_charging, false)
  assert.equal(ship.laser_charge, 0)
  ship.come_back()
  game.tick(1)
  assert.equal(ship.laser_charging, true)

  // Destruction immediately clears laser_charging
  ship.on_destroyed()
  assert.equal(ship.laser_charging, false)
  assert.equal(ship.laser_charge, 0)
})
