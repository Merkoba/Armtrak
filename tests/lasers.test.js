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

test(`laser upgrades follow single -> double -> repeating settled random order`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(120)
  let ship = game.add_ship(`pilot`, x, y)
  let excluded = new Set([`single`, `double`, `charge`, `skull`])
  let expected = Object.keys(App.Laser.types).filter(k => !excluded.has(k)).sort()
  assert.deepEqual(ship.laser_order.slice().sort(), expected)
  let settled = ship.laser_order.slice()
  ship.change_laser_type(false)
  assert.equal(ship.laser_type, `double`)

  // Each cycle follows the exact same settled order so no recent laser repeats early
  for (let cycle = 0; cycle < 5; cycle++) {
    let seen = []

    for (let i = 0; i < expected.length; i++) {
      let prev = ship.laser_type
      ship.change_laser_type(false)
      assert.notEqual(ship.laser_type, prev)
      assert.equal(excluded.has(ship.laser_type), false)
      seen.push(ship.laser_type)
    }

    assert.deepEqual(seen, settled)
  }

  // Reset starts a fresh single -> double -> settled cycle with a reshuffled order
  let orders = new Set([settled.join(`,`)])

  for (let i = 0; i < 10; i++) {
    ship.change_laser_type(false)
    ship.reset()
    assert.equal(ship.laser_type, `single`)
    orders.add(ship.laser_order.join(`,`))
  }

  assert.ok(orders.size > 1, `reset should generate new shuffled orders`)
  let after_reset_order = ship.laser_order.slice()
  ship.change_laser_type(false)
  assert.equal(ship.laser_type, `double`)
  let after_reset = []

  for (let i = 0; i < expected.length; i++) {
    ship.change_laser_type(false)
    after_reset.push(ship.laser_type)
  }

  assert.deepEqual(after_reset, after_reset_order)

  // Explicit picker selections move to the just-used slot so they wait a full cycle to repeat
  let picker = game.add_ship(`picker`, x, y)
  picker.socket.ak_ship = picker
  picker.laser_picker_date = game.clock.now
  App.pick_laser(picker.socket, {laser: `quad`})
  assert.equal(picker.laser_type, `quad`)
  let rest = [`quad`]

  for (let i = 0; i < expected.length - 1; i++) {
    let prev = picker.laser_type
    picker.change_laser_type(false)
    assert.notEqual(picker.laser_type, prev)
    assert.equal(rest.includes(picker.laser_type), false)
    rest.push(picker.laser_type)
  }

  assert.deepEqual(rest.slice().sort(), expected)

  // Next upgrade loops back to quad at the end of the cycle
  picker.change_laser_type(false)
  assert.equal(picker.laser_type, `quad`)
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

test(`admin upgrade command upgrades self, named player, prev, and handles caps or console usage`, async (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(200)
  let admin = game.add_ship(`admin`, x, y)
  let buddy = game.add_ship(`buddy`, x + 60, y)
  admin.socket.ak_ship = admin
  admin.socket.ak_admin = true
  buddy.socket.ak_ship = buddy
  let sockets = new Map([[`admin`, admin.socket], [`buddy`, buddy.socket]])
  let io = {sockets: {sockets}}

  // Avoid leaking sockets/admin.js's background lockout timer after the test ends
  let real_set_interval = globalThis.setInterval
  let intervals = []

  globalThis.setInterval = (fn, ms) => {
    let id = real_set_interval(fn, ms)
    intervals.push(id)
    return id
  }

  t.after(() => {
    globalThis.setInterval = real_set_interval

    for (let id of intervals) {
      clearInterval(id)
    }
  })

  require(path.join(root, `sockets/commands.js`))(io, App)
  require(path.join(root, `sockets/admin.js`))(io, App)
  let saved_cmd = ``

  App.write_file = (what, val) => {
    if (what === `command`) {
      saved_cmd = val
    }
  }

  App.read_file = (what) => {
    if (what === `command`) {
      App.command = saved_cmd
    }
  }

  App.get_socket_by_username = (name) => Array.from(sockets.values()).find(s => s.ak_ship.username === name) || null
  let replies = []
  let out = (msg) => replies.push(msg)

  // /a upgrade upgrades the calling admin directly (single -> double)
  assert.equal(App.check_admin_chat(admin.socket, `/a upgrade`), true)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(admin.laser_type, `double`)
  assert.equal(admin.upgrades, 1)

  // /a prev repeats upgrade on the calling admin (double -> health)
  assert.equal(App.check_admin_chat(admin.socket, `/a prev`), true)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(admin.max_health, 110)
  assert.equal(admin.upgrades, 2)

  // /a upgrade <username> upgrades another player
  assert.equal(App.check_admin_chat(admin.socket, `/a upgrade buddy`), true)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(buddy.laser_type, `double`)
  assert.equal(buddy.upgrades, 1)

  // Console/terminal call without a caller requires a username
  replies.length = 0
  await App.run_command(`upgrade`, out)
  assert.equal(replies[0], `Usage: upgrade <user>`)

  // Unknown username reports not found
  replies.length = 0
  await App.run_command(`upgrade ghost`, out, admin.socket)
  assert.equal(replies[0], `User not found: ghost`)

  // Maxed skull can't be upgraded further
  buddy.skull = true
  buddy.max_health = 200
  buddy.max_speed = 2.2
  replies.length = 0
  await App.run_command(`upgrade buddy`, out, admin.socket)
  assert.equal(replies[0], `buddy can't be upgraded further`)

  // Non-admins are rejected
  let before = buddy.upgrades
  assert.equal(App.check_admin_chat(buddy.socket, `/a upgrade`), true)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(buddy.upgrades, before)
})

test(`triple fires a well-spaced 3-round staggered burst and cancels on interruption`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(400)
  let ship = game.add_ship(`burst`, x, y, 0)
  ship.laser_type = `triple`

  App.fire_laser(ship)
  let first_lock = ship.laser_lock
  assert.equal(game.live(`triple`).length, 1)
  assert.equal(first_lock, game.clock.now + 500)

  // Still 1 bolt until the 8th tick spawns round 2 with clear separation (> sprite size)
  game.tick(7)
  assert.equal(game.live(`triple`).length, 1)
  game.tick(1)
  let bolts = game.live(`triple`)
  assert.equal(bolts.length, 2)
  assert.equal(ship.laser_lock, first_lock)
  let gap = Math.hypot(bolts[0].x - bolts[1].x, bolts[0].y - bolts[1].y)
  assert.ok(gap >= 40, `expected clear spacing between triple bolts, got ${gap}`)

  // Rotating the ship mid-burst must NOT bend the already-fired triple volley
  ship.rotation = 90
  game.tick(8)
  bolts = game.live(`triple`)
  assert.equal(bolts.length, 3)
  assert.equal(bolts[2].rotation, 0)
  assert.equal(bolts[2].x, bolts[0].x)
  assert.equal(ship.laser_burst, null)

  // Switching lasers mid-burst cancels remaining rounds
  game.run(600)
  let fired_before_switch = ship.lasers_fired
  App.fire_laser(ship)
  assert.equal(ship.lasers_fired, fired_before_switch + 1)
  game.tick(2)
  ship.laser_type = `double`
  game.tick(20)
  assert.equal(ship.laser_burst, null)
  assert.equal(ship.lasers_fired, fired_before_switch + 1)

  // Destruction mid-burst also cancels remaining rounds
  ship.laser_type = `triple`
  ship.laser_lock = 0
  let fired_before_death = ship.lasers_fired
  App.fire_laser(ship)
  assert.equal(ship.lasers_fired, fired_before_death + 1)
  game.tick(2)
  ship.on_destroyed()
  assert.equal(ship.laser_burst, null)
  game.tick(20)
  assert.equal(ship.lasers_fired, fired_before_death + 1)
})

test(`ripple weaves in smooth blooming opposing sine waves with banked tangents and trailing pair`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(500)
  let ship = game.add_ship(`waver`, x, y, 0)
  ship.laser_type = `ripple`

  // First opposing pair launches immediately with mirrored banked tangents
  App.fire_laser(ship)
  let pair1 = game.live(`ripple`)
  assert.equal(pair1.length, 2)
  let center_x = pair1[0].x
  let obj1 = pair1[0].to_obj()
  let obj2 = pair1[1].to_obj()
  assert.ok(obj1.vx > 0, `mode 1 should initially curve right, got vx=${obj1.vx}`)
  assert.ok(obj2.vx < 0, `mode 2 should initially curve left, got vx=${obj2.vx}`)
  assert.ok(Math.abs(obj1.vx + obj2.vx) < 0.05)
  assert.ok((obj1.rotation > 15) && (obj1.rotation < 60), `expected banked right angle, got ${obj1.rotation}`)
  assert.ok((obj2.rotation > 300) && (obj2.rotation < 345), `expected banked left angle, got ${obj2.rotation}`)

  // Server base rotation stays straight so warps/reflections preserve base heading,
  // and to_obj() exports base_vx/base_vy/mode/ripple_step for smooth client curves
  assert.equal(pair1[0].rotation, 0)
  assert.equal(pair1[1].rotation, 0)
  assert.equal(obj1.base_vx, 0)
  assert.equal(obj1.base_vy, -3.2)
  assert.equal(obj1.mode, 1)
  assert.equal(obj1.ripple_step, 0)
  assert.equal(obj1.max_distance, 155)

  // Steady ripple flight does not spam 20Hz sync packets; course changes sync immediately
  game.tick(3)
  assert.equal(App.laser_needs_sync(pair1[0], pair1[0].to_obj(), game.clock.now), false)
  let bounced = {...pair1[0].to_obj(), base_vy: 3.2}
  assert.equal(App.laser_needs_sync(pair1[0], bounced, game.clock.now), true)

  // Rotating the ship right after firing must NOT bend the trailing ripple pair
  ship.rotation = 120

  // Second pair launches 11 ticks behind along the original wave axis
  let max_early = 0
  let max_late = 0
  let crossings = 0
  let prev_side = 0

  for (let step = 4; step <= 130; step++) {
    game.tick(1)

    if (step === 11) {
      let all = game.live(`ripple`)
      assert.equal(all.length, 4)
      assert.equal(all[2].rotation, 0)
      assert.equal(all[3].rotation, 0)

      // Trailing pair starts on the original centerline while leading pair is near its crest
      assert.ok(Math.abs(all[0].x - center_x) > 5)
      assert.ok(Math.abs(all[2].x - center_x) < 1)
    }

    let dx1 = pair1[0].x - center_x
    let dx2 = pair1[1].x - center_x

    // Opposing bolts remain symmetric around the centerline with zero linear drift
    assert.ok(Math.abs(dx1 + dx2) < 0.01, `expected symmetric weave at step ${step}, got ${dx1} vs ${dx2}`)

    if (step <= 20) {
      max_early = Math.max(max_early, Math.abs(dx1))
    }
    else if (step >= 85) {
      max_late = Math.max(max_late, Math.abs(dx1))
    }

    let side = Math.sign(dx1)

    if ((prev_side !== 0) && (side !== 0) && (side !== prev_side)) {
      crossings += 1
    }

    if (side !== 0) {
      prev_side = side
    }
  }

  assert.ok(crossings >= 5, `expected smooth multi-cycle crossings, got ${crossings}`)
  assert.ok((max_late > (max_early + 4)) && (max_late <= 14), `expected gentle blooming wave (${max_early} -> ${max_late})`)
})

test(`spores skip 20Hz resends during flight, damp drift after berserk, and sync on warps or bounces`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(500)
  let ship = game.add_ship(`sporer`, x, y, 0)
  ship.laser_type = `spores`

  App.fire_laser(ship)
  let spores = game.live(`spores`)
  assert.equal(spores.length, 3)
  let s = spores[0]
  let initial = s.to_obj()
  assert.equal(typeof initial.rng_state, `number`)
  assert.equal(initial.spore_step, 0)
  assert.equal(initial.course_seq, 0)

  // Steady flight skips 20Hz resends even while drift and rotation change every tick
  game.tick(5)
  assert.equal(s.spore_step, 5)
  assert.equal(App.laser_needs_sync(s, s.to_obj(), game.clock.now), false)

  // Warping increments course_seq, refreshes launch surge/range (up to twice), and triggers sync
  s.distance = 90
  let warp = {active: true, rx: 1200, ry: 1200, warps: 0}
  App.warp_laser(s, warp)
  assert.equal(s.course_seq, 1)
  assert.equal(s.spore_step, 0)
  assert.ok(s.distance < 40, `expected warp exit to refresh spore range, got ${s.distance}`)
  assert.equal(App.laser_needs_sync(s, s.to_obj(), game.clock.now), true)

  // After berserk_ticks (70 ticks), lateral drift damps cleanly down near zero
  game.tick(100)
  assert.ok(Math.hypot(s.drift_vx, s.drift_vy) < 0.25, `expected damped drift, got ${s.drift_vx},${s.drift_vy}`)
})

test(`spores never stall backward, launch fast, and gently seek nearby exposed enemies`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(600)
  let shooter = game.add_ship(`sporer`, x, y, 0)
  shooter.laser_type = `spores`
  App.fire_laser(shooter)

  // Verify step_spore maintains forward speed >= base speed and surges early
  let s = game.live(`spores`)[1]
  let base_speed = Math.hypot(s.vx, s.vy)
  let fx = s.vx / base_speed
  let fy = s.vy / base_speed
  let first_step = App.step_spore(s.vx, s.vy, s.drift_vx, s.drift_vy, s.rng.state, 0)
  let first_fwd = (first_step.vx * fx) + (first_step.vy * fy)
  assert.ok(first_fwd > (base_speed * 1.3), `expected launch surge, got ${first_fwd} vs ${base_speed}`)

  let cur_dvx = first_step.drift_vx
  let cur_dvy = first_step.drift_vy
  let cur_rng = first_step.rng_state

  for (let step = 1; step < 80; step++) {
    let next = App.step_spore(s.vx, s.vy, cur_dvx, cur_dvy, cur_rng, step)
    let fwd = (next.vx * fx) + (next.vy * fy)
    assert.ok(fwd >= (base_speed - 0.01), `spore stalled backward at step ${step}: ${fwd}`)
    cur_dvx = next.drift_vx
    cur_dvy = next.drift_vy
    cur_rng = next.rng_state
  }

  // Place an exposed enemy slightly ahead and to the right of the volley; spores should lock and curve right
  let target = game.add_ship(`prey`, x + 75, y - 110, 180)
  target.invulnerable_date = 0
  let start_vx = s.vx
  game.tick(12)
  assert.equal(s.seeking, true, `expected spore to seek nearby enemy`)
  assert.ok(s.vx > start_vx, `expected spore to curve right toward enemy: ${s.vx} vs ${start_vx}`)
  assert.ok((s.seek_turn === 0.042) || (s.seek_turn === 0), `expected discrete seek_turn, got ${s.seek_turn}`)

  // While curving at constant seek_turn, laser_needs_sync skips 20Hz resends
  if (s.seek_turn !== 0) {
    let locked_turn = s.seek_turn
    s.net_sent = {obj: s.to_obj(), date: game.clock.now}
    game.tick(3)

    if (s.seek_turn === locked_turn) {
      assert.equal(App.laser_needs_sync(s, s.to_obj(), game.clock.now), false)
    }
  }

  // Reflecting a spore clears seeking state and prevents it from re-seeking the reflecting ship
  target.reflect_laser(s)
  assert.equal(s.seeking, false)
  assert.equal(s.seek_turn, 0)
  s.seek_spore_target()
  assert.equal(s.seeking, false)
})

test(`all ship models share the exact same hitbox dimensions`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(300)
  let baseline = null

  for (let model = 1; model <= App.vars.num_models; model++) {
    let ship = game.add_ship(`ship_${model}`, x, y, 0)
    ship.set_model_mode(model)
    ship.update_model()
    ship.update_box()
    let dims = {
      width: ship.width,
      height: ship.height,
      box_w: ship.box.x2 - ship.box.x1,
      box_h: ship.box.y2 - ship.box.y1,
    }

    if (!baseline) {
      baseline = dims
    }
    else {
      assert.deepEqual(dims, baseline, `model ${model} hitbox differed from model 1`)
    }
  }
})

test(`safe zone reflects charge shots and bounces blocked ships at the outer rim`, (t) => {
  let game = create_game(t)
  let {App, zone} = game
  let [x, y] = game.outside_zone(60)
  let shooter = game.add_ship(`charger`, x, y, 0)
  App.fire_laser(shooter, `charge`)
  let shot = game.live(`charge`)[0]
  assert.ok(shot)
  let margin = shot.safe_zone_margin()
  let min_dist = Infinity
  let reflected = false

  for (let i = 0; i < 40; i++) {
    game.tick(1)
    let dist = Math.hypot(shot.x - zone.centerX, shot.y - zone.centerY)
    min_dist = Math.min(min_dist, dist)

    if (shot.vy > 0) {
      reflected = true
      break
    }
  }

  assert.equal(reflected, true, `charge shot should reflect off the safe zone`)
  assert.ok(min_dist >= (zone.radius + margin - shot.speed), `charge shot penetrated past outer rim: min_dist=${min_dist}`)

  // Locked safe zone bounces incoming ships at the outer rim, not halfway inside
  App.safe_zone.locked = true
  let [bx, by] = game.outside_zone(30)
  let blocked = game.add_ship(`blocked`, bx, by, 0)
  blocked.up_arrow = true
  let ship_margin = blocked.safe_zone_margin()
  let ship_min_dist = Infinity

  for (let i = 0; i < 40; i++) {
    game.tick(1)
    let dist = Math.hypot(blocked.x - zone.centerX, blocked.y - zone.centerY)
    ship_min_dist = Math.min(ship_min_dist, dist)
  }

  assert.equal(blocked.in_safe_zone, false)
  assert.ok(ship_min_dist >= (zone.radius + ship_margin - blocked.max_speed - 1), `blocked ship penetrated past outer rim: ${ship_min_dist}`)

  // A ship already inside a safe zone when it locks can still leave smoothly without bouncing
  App.safe_zone.locked = false
  let [ix, iy] = game.outside_zone(-15)
  let leaver = game.add_ship(`leaver`, ix, iy, 180)
  assert.equal(leaver.in_safe_zone, true)
  App.safe_zone.locked = true
  leaver.up_arrow = true
  game.run(800)
  assert.equal(leaver.in_safe_zone, false)
  assert.ok(leaver.y > (zone.centerY + zone.radius + ship_margin), `leaving ship should exit cleanly`)
  assert.equal(game.count_events(`bounce`, `leaver`), 0)

  // A ship parked near the rim firing outward isn't absorbed by the safe zone behind it
  App.safe_zone.locked = false
  let [ox, oy] = game.outside_zone(4)
  let outward = game.add_ship(`outward`, ox, oy, 180)
  App.fire_laser(outward, `single`)
  game.tick(3)
  assert.equal(game.live(`single`).length, 1, `outward shot near rim should not be absorbed`)

  // Large-width shots like bomb and big use hitbox radius (width / 4), not half sprite width,
  // so they don't bounce or vanish far out in empty space outside the safe zone
  let [bx2, by2] = game.outside_zone(25)
  let bomber = game.add_ship(`bomber`, bx2, by2, 0)
  App.fire_laser(bomber, `bomb`)
  let bomb = game.live(`bomb`)[0]
  assert.ok(bomb)
  assert.equal(bomb.safe_zone_margin(), bomb.width / 4)
  game.tick(1)
  assert.ok(bomb.vy < 0, `bomb should travel toward the rim instead of bouncing 30px outside`)

  // An ultra-grazing charge shot that crosses the equator mid-tick still reflects on the server
  let graze = App.Laser.build(`charge`, `ship`, bomber, 0, zone.centerX + 87.95, zone.centerY + 3.5)
  App.lasers.push(graze)
  game.tick(1)
  assert.equal(graze.course_seq, 1, `grazing equatorial chord should reflect off the safe zone`)
  assert.ok(graze.vx > 0, `grazing chord on right rim should deflect outward (+x)`)
})

test(`bomb and mine hits are credited to the ship that fired them`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(400)
  let shooter = game.add_ship(`shooter`, x, y, 0)

  // Far enough that the blast doesn't reach the shooter too
  let victim = game.add_ship(`victim`, x, y - 200, 0)

  victim.max_health = 200
  victim.health = 200
  App.fire_laser(shooter, `bomb`)
  game.tick(60)
  assert.equal(game.live(`bomb`).length, 0, `the bomb should have gone off on the victim`)
  assert.ok(victim.health < 200)
  assert.equal(shooter.lasers_hit, 1)
  assert.equal(victim.lasers_hit, 0)
})

test(`a laser skimming the safe zone's rim doesn't hurt a ship parked just inside`, (t) => {
  let game = create_game(t)
  let {App, zone, zone_radius} = game
  let safe = game.add_ship(`safe`, zone.centerX, zone.centerY + zone_radius - 2)
  assert.equal(safe.in_safe_zone, true)

  // Fired sideways just below the rim, so the shots never head into the zone
  for (let offset of [8, 10]) {
    let shooter = game.add_ship(`shooter`, zone.centerX - 60, zone.centerY + zone_radius + offset, 90)
    App.fire_laser(shooter)
    game.tick(40)
    App.remove_ship(shooter)
  }

  assert.equal(safe.health, 100)
  assert.equal(game.count_events(`laser_hit`), 0)

  // Outside the zone the same shot still lands
  let target = game.add_ship(`target`, ...game.outside_zone(300))
  let shooter = game.add_ship(`shooter`, target.x - 60, target.y, 90)
  App.fire_laser(shooter)
  game.tick(40)
  assert.ok(target.health < 100)
})

test(`mines laid on the same spot don't set each other off`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(400)
  let miner = game.add_ship(`miner`, x, y)
  miner.laser_type = `mines`

  // Standing still, both mines land on the nose. Not long enough to arm them for their owner
  App.fire_laser(miner)
  game.run(700)
  App.fire_laser(miner)
  game.run(200)

  assert.equal(game.live(`mines`).length, 2)
  assert.equal(miner.health, 100)
  assert.equal(miner.destroyed, false)

  // A real shot still detonates a mine
  let shooter = game.add_ship(`shooter`, x, y + 300, 0)
  App.fire_laser(shooter)
  game.tick(80)
  assert.ok(game.live(`mines`).length < 2)
})
