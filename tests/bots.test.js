// Bots: lifecycle, fill-to-target, idle freeze, admin command, eviction, brain and soak
const path = require(`node:path`)
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const {create_game, root} = require(`./helpers/game`)

// Load extra server modules (commands, players) into a test game without touching disk
function load_module(game, rel_path) {
  require(path.join(root, rel_path))({}, game.App)
}

// Intercept setTimeout for tests that verify respawn timers without waiting 5 real seconds
function fake_timers(t) {
  let real_set_timeout = globalThis.setTimeout
  let pending = []

  globalThis.setTimeout = (fn, delay) => {
    let entry = {fn, delay, ran: false}
    pending.push(entry)
    return entry
  }

  t.after(() => {
    globalThis.setTimeout = real_set_timeout
  })

  return {
    pending,
    flush() {
      let list = pending.splice(0)

      for (let item of list) {
        item.ran = true
        item.fn()
      }
    },
  }
}

// A minimal fake socket for testing App.on_add_user without Socket.IO
function make_socket(name) {
  let socket = {
    name,
    connected: true,
    disconnected: false,
    request: {
      session: {
        reload(cb) {
          cb(null)
        },
        save() {},
      },
    },
    broadcast: {
      emit() {},
    },
    disconnect() {
      socket.disconnected = true
      socket.connected = false
    },
  }

  return socket
}

test(`bots spawn up to target in auto mode and freeze when idle`, (t) => {
  let game = create_game(t)
  let {App} = game
  App.start_bots()

  assert.equal(App.get_bots().length, App.vars.bot_target_ships)
  assert.equal(App.bots_idle, true)

  for (let bot of App.get_bots()) {
    assert.equal(bot.is_bot, true)
    assert.equal(bot.to_obj().is_bot, true)
    assert.ok(App.vars.bot_names.includes(bot.username))
    assert.ok(Number.isInteger(bot.model) && (bot.model >= 1))
  }

  // Place two bots close together; while idle they stay frozen and fire nothing
  let [a, b] = App.get_bots()
  let [x, y] = game.outside_zone(300)
  game.place(a, x, y)
  game.place(b, x + 100, y)
  a.spawn_time = 0
  b.spawn_time = 0
  game.run(2000)

  for (let bot of App.get_bots()) {
    assert.equal(bot.up_arrow, false)
    assert.equal(bot.down_arrow, false)
    assert.equal(bot.left_arrow, false)
    assert.equal(bot.right_arrow, false)
    assert.equal(bot.fire_press, false)
    assert.equal(bot.shift_press, false)
    assert.equal(bot.charge_press, false)
  }

  assert.equal(App.lasers.length, 0, `frozen bots should not fire lasers`)
})

test(`leaving idle resets brains so returning humans aren't shot immediately`, (t) => {
  fake_timers(t)
  let game = create_game(t)
  let {App} = game
  App.vars.bot_target_ships = 1
  App.vars.bot_aim_jitter = 0

  // A charged shot started right after the reaction delay takes ~0.8 s to land, which
  // would make "fires within a second" random. This test is about the delay itself
  App.vars.bot_charge_rate = 0

  App.start_bots()
  let bot = App.get_bots()[0]
  let [x, y] = game.outside_zone(350)
  game.place(bot, x, y)
  bot.rotation = 90
  bot.spawn_time = 0
  let old_brain = bot.brain

  // A human wakes up directly in front of the bot's nose
  let human = game.add_ship(`alice`, x + 150, y, 270)
  human.last_input_date = game.clock.now

  // Advance just under reaction time: brain must have reset and bot must not have fired yet
  game.run(App.vars.bot_reaction_ms - 50)

  assert.equal(App.bots_idle, false)
  assert.notEqual(bot.brain, old_brain, `brain should reset on leaving idle`)
  assert.equal(bot.lasers_fired, 0, `no instant shot before reaction delay`)

  // After reaction time + think intervals pass, the bot engages and fires
  game.run(1000)

  assert.ok(bot.lasers_fired > 0, `bot should fire after reaction delay`)
})

test(`bots admin command handles status, off, fixed count, auto, on and invalid input`, async (t) => {
  let game = create_game(t)
  let {App} = game
  load_module(game, `sockets/commands.js`)

  App.write_file = () => {}

  App.start_bots()
  let replies = []
  let out = (msg) => replies.push(msg)

  await App.run_command(`bots`, out)

  assert.ok(replies.at(-1).includes(`Bots: on`))
  assert.ok(replies.at(-1).includes(`mode: auto`))

  await App.run_command(`bots off`, out)

  assert.equal(App.bots_enabled, false)
  assert.equal(App.get_bots().length, 0)

  await App.run_command(`bots 3`, out)

  assert.equal(App.bots_enabled, true)
  assert.equal(App.bot_fixed_count, 3)
  assert.equal(App.get_bots().length, 3)

  await App.run_command(`bots auto`, out)

  assert.equal(App.bot_fixed_count, null)
  assert.equal(App.get_bots().length, App.vars.bot_target_ships)

  await App.run_command(`bots off`, out)
  await App.run_command(`bots on`, out)

  assert.equal(App.bots_enabled, true)
  assert.equal(App.get_bots().length, App.vars.bot_target_ships)

  // Invalid values are rejected without changing state
  let before = App.get_bots().length

  for (let bad of [`bots -1`, `bots 3.5`, `bots nope`, `bots ${App.vars.max_players + 1}`, `bots 2 extra`]) {
    replies = []
    await App.run_command(bad, out)

    assert.ok(replies[0].startsWith(`Usage:`), `${bad} should print usage`)
  }

  assert.equal(App.get_bots().length, before)
  assert.equal(App.bot_fixed_count, null)
})

test(`bot creation emits no joined event and bot removal emits silent disconnection`, (t) => {
  let game = create_game(t)
  let {App, events} = game
  let bot = App.create_bot()

  assert.equal(game.count_events(`joined`), 0, `no join chat event for bots`)

  App.remove_bot(bot)
  let disc = events.filter(e => e.type === `disconnection`)

  assert.equal(disc.length, 1)
  assert.equal(disc[0].data.username, bot.username)
  assert.equal(disc[0].data.silent, true)
})

test(`bot count drops as humans join and a full server evicts a bot for a human`, (t) => {
  fake_timers(t)
  let game = create_game(t)
  let {App} = game

  App.finish_join = () => {}

  App.vars.max_players = 4
  App.vars.bot_target_ships = 3
  App.vars.bot_max = 3
  App.start_bots()

  assert.equal(App.get_bots().length, 3)

  // Adding humans reduces wanted count gradually during auto sync
  let h1 = game.add_ship(`h1`, ...game.outside_zone(200))
  h1.last_input_date = game.clock.now
  game.run(3500)

  assert.equal(App.get_bots().length, 2, `dropped one bot after human joined`)

  // Fill the server to max_players with a fixed bot count, then join a human
  App.bot_fixed_count = 3
  App.sync_bots(true)

  assert.equal(App.ships.length, 4)
  assert.equal(App.get_bots().length, 3)

  // Mark one bot with kills and another dead; eviction should pick the dead one first
  let bots = App.get_bots()
  bots[0].kills = 5
  bots[1].kills = 2
  bots[2].destroyed = true
  let dead_name = bots[2].username
  let sock = make_socket(`newcomer`)
  App.on_add_user(sock, {username: `newcomer`, model: 1})

  assert.ok(sock.ak_ship, `human should be allowed in by evicting a bot`)
  assert.equal(App.ships.length, 4)
  assert.equal(App.ships.some(s => s.username === dead_name), false, `dead bot should be evicted first`)

  // When humans alone fill max_players, another human is refused
  App.bot_fixed_count = 0
  App.sync_bots(true)
  game.add_ship(`h3`, ...game.outside_zone(250))
  game.add_ship(`h4`, ...game.outside_zone(300))

  assert.equal(App.ships.filter(s => !s.is_bot).length, 4)

  let blocked = make_socket(`blocked`)
  App.on_add_user(blocked, {username: `blocked`, model: 1})

  assert.equal(blocked.ak_ship, undefined)
  assert.equal(game.count_events(`error`, `blocked`), 1)
})

test(`all humans AFK or inactive freezes bots`, (t) => {
  let game = create_game(t)
  let {App} = game
  App.vars.bot_target_ships = 2
  App.vars.bot_idle_minutes = 1
  App.start_bots()
  let human = game.add_ship(`alice`, ...game.outside_zone(300))
  human.last_input_date = game.clock.now
  game.run(300)

  assert.equal(App.bots_idle, false)

  // Manual AFK freezes bots
  human.go_afk()
  game.tick()

  assert.equal(App.bots_idle, true)

  for (let bot of App.get_bots()) {
    assert.equal(bot.up_arrow, false)
    assert.equal(bot.fire_press, false)
  }

  // Returning from AFK unfreezes bots
  human.come_back()
  game.tick()

  assert.equal(App.bots_idle, false)

  // Going past bot_idle_minutes without input freezes bots again
  game.clock.now += (App.vars.bot_idle_minutes * 60 * 1000) + 1000
  game.tick()

  assert.equal(App.bots_idle, true)

  // Receiving ship_update input wakes bots back up
  App.ship_update({ak_ship: human}, {up_arrow: true})
  game.tick()

  assert.equal(App.bots_idle, false)
})

test(`a bot turns toward and fires at a stationary target respecting laser_lock`, (t) => {
  fake_timers(t)
  let game = create_game(t)
  let {App} = game
  App.vars.bot_aim_jitter = 0
  App.vars.bot_reaction_ms = 200
  let [x, y] = game.outside_zone(400)
  let human = game.add_ship(`target`, x + 220, y, 0)
  human.max_health = 500
  human.health = 500
  human.last_input_date = game.clock.now
  let bot = App.create_bot()
  game.place(bot, x, y)
  bot.rotation = 0
  bot.spawn_time = 0
  bot.laser_type = `single`

  let fire_times = []
  let orig_fire = App.fire_laser

  App.fire_laser = (ship, type) => {
    let before = ship.lasers_fired
    let res = orig_fire(ship, type)

    if ((ship === bot) && (ship.lasers_fired > before)) {
      fire_times.push(game.clock.now)
    }

    return res
  }

  game.run(3000)

  assert.ok(fire_times.length >= 2, `expected multiple shots, got ${fire_times.length}`)

  // Every pair of consecutive shots must respect laser_lock plus the configured bot_fire_delay_ms pacing
  let lock = App.Laser.types.single.lock
  let min_gap = lock + (App.vars.bot_fire_delay_ms * 0.75)

  for (let i = 1; i < fire_times.length; i++) {
    assert.ok((fire_times[i] - fire_times[i - 1]) >= min_gap, `shots respected laser_lock and fire delay`)
  }
})

test(`a bot with flame or blade holds fire_press in range and stops when fuel_locked`, (t) => {
  fake_timers(t)

  for (let weapon of [`flame`, `blade`]) {
    let game = create_game(t)
    let {App} = game
    App.vars.bot_aim_jitter = 0
    App.vars.bot_reaction_ms = 100
    let [x, y] = game.outside_zone(400)
    let human = game.add_ship(`target`, x + 80, y, 0)
    human.last_input_date = game.clock.now
    let bot = App.create_bot()
    game.place(bot, x, y)
    bot.rotation = 90
    bot.spawn_time = 0
    bot.laser_type = weapon

    // Advance enough to pass reaction time, close into hit range and burn the target
    game.run(900)

    assert.equal(bot.fire_press, true, `${weapon}: bot should hold fire_press in range`)
    assert.ok(game.live(weapon).length > 0, `${weapon}: melee laser should be active`)
    assert.ok(human.health < 100, `${weapon}: bot should actually close in and damage target`)

    // Drain fuel until locked: bot must release fire_press and let the laser go out
    bot.set_fuel_tank(0)
    bot.fuel_locked = true
    game.run(300)

    assert.equal(bot.fire_press, false, `${weapon}: bot should release fire_press while fuel_locked`)
    assert.equal(game.live(weapon).length, 0, `${weapon}: melee laser should be off when locked`)
  }
})

test(`a bot avoids a deadly warp directly in its path`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(450)
  let human = game.add_ship(`viewer`, x + 900, y, 0)
  human.last_input_date = game.clock.now

  let warp = new App.Warp(1)
  warp.x = x + 160
  warp.y = y
  warp.active = false
  warp.health = 0
  warp.deadly = true
  warp.destroyer = human
  App.warps.push(warp)

  let bot = App.create_bot()
  game.place(bot, x, y)
  bot.rotation = 90
  bot.speed = bot.max_speed
  bot.calc_velocities()
  bot.spawn_time = 0
  bot.brain.waypoint = {x: x + 600, y}
  bot.brain.waypoint_date = game.clock.now
  game.run(3000)

  assert.equal(bot.destroyed, false, `bot should steer around deadly warp instead of dying`)
  assert.equal(bot.deaths, 0)
})

test(`a killed bot respawns after RESPAWN_TIME and resets its brain`, (t) => {
  let timers = fake_timers(t)
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(400)
  let human = game.add_ship(`killer`, x + 100, y, 0)
  human.last_input_date = game.clock.now
  let bot = App.create_bot()
  game.place(bot, x, y)
  bot.spawn_time = 0
  let old_brain = bot.brain

  App.destroyed(bot, human, `laser`)
  game.tick()

  assert.equal(bot.destroyed, true)
  assert.equal(timers.pending.length, 1)
  assert.equal(timers.pending[0].delay, 5000)

  timers.flush()
  game.tick()

  assert.equal(bot.destroyed, false)
  assert.equal(bot.visible, true)
  assert.notEqual(bot.brain, old_brain, `brain should reset after respawn`)
})

test(`a removed dead bot does not respawn`, (t) => {
  let timers = fake_timers(t)
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(400)
  let human = game.add_ship(`killer`, x + 100, y, 0)
  let bot = App.create_bot()
  game.place(bot, x, y)
  bot.spawn_time = 0

  App.destroyed(bot, human, `laser`)
  App.remove_bot(bot)
  timers.flush()

  assert.equal(App.ships.includes(bot), false, `evicted bot must stay removed`)
  assert.equal(game.count_events(`respawn`), 0, `evicted bot must not emit respawn`)
})

test(`pick_laser on a socketless ship assigns a random laser instead of doing nothing`, (t) => {
  let game = create_game(t)
  let {App} = game
  let bot = App.create_bot()
  let before = bot.laser_type
  bot.pick_laser()

  assert.notEqual(bot.laser_type, before)
  assert.ok(Object.hasOwn(App.Laser.types, bot.laser_type))
  assert.equal(bot.upgrades, 1)
})

test(`wrapped_delta resolves targets across the map edge via the short path`, (t) => {
  let game = create_game(t)
  let {App} = game
  let w = App.vars.bg_width
  let h = App.vars.bg_height

  let east = App.wrapped_delta(w - 40, 500, 60, 500)

  assert.equal(east.dx, 100)
  assert.equal(east.dy, 0)
  assert.equal(east.dist, 100)

  let west = App.wrapped_delta(60, 500, w - 40, 500)

  assert.equal(west.dx, -100)
  assert.equal(west.dy, 0)

  let corner = App.wrapped_delta(w - 30, h - 40, 30, 40)

  assert.equal(corner.dx, 60)
  assert.equal(corner.dy, 80)
  assert.equal(corner.dist, 100)
})

test(`retreating bot stays inside the safe zone even if it locks, healthy bot exits to fight`, (t) => {
  fake_timers(t)
  let game = create_game(t)
  let {App} = game
  let [ox, oy] = game.outside_zone(120)
  let human = game.add_ship(`enemy`, ox, oy, 0)
  human.last_input_date = game.clock.now
  let bot = App.create_bot()
  game.place(bot, game.zone.centerX, game.zone.centerY)
  bot.spawn_time = 0
  bot.health = 20
  App.safe_zone.locked = true
  game.run(600)

  assert.equal(bot.in_safe_zone, true, `wounded bot should stay inside locked safe zone to heal`)
  assert.equal(bot.up_arrow, false)
  assert.equal(bot.down_arrow, false)

  // Once healthy, the bot should fly out to fight instead of reversing deeper into the zone
  bot.health = bot.max_health
  game.run(2500)

  assert.equal(bot.in_safe_zone, false, `healthy bot should leave the safe zone to engage`)
})

test(`spores and mines bots do not get stuck trying to shoot active warps`, (t) => {
  fake_timers(t)

  for (let weapon of [`spores`, `mines`]) {
    let game = create_game(t)
    let {App} = game
    let [x, y] = game.outside_zone(450)
    let viewer = game.add_ship(`viewer`, x + 1000, y, 0)
    viewer.last_input_date = game.clock.now
    let warp = new App.Warp(1)
    warp.x = x + 180
    warp.y = y
    App.warps.push(warp)
    let bot = App.create_bot()
    game.place(bot, x, y)
    bot.spawn_time = 0
    bot.laser_type = weapon
    bot.brain.target = warp
    bot.brain.target_kind = `warp`
    game.run(600)

    assert.notEqual(bot.brain.state, `engage_warp`, `${weapon} bot should not engage warps`)
    assert.equal(bot.lasers_fired, 0, `${weapon} bot should not waste shots on warps`)
  }
})

test(`soak: 5 bots fighting for 10000 ticks without exceptions`, (t) => {
  let timers = fake_timers(t)
  let game = create_game(t)
  let {App} = game
  App.start_warps()

  // Make one warp deadly so avoidance gets exercised throughout the soak
  App.warps[0].active = false
  App.warps[0].health = 0
  App.warps[0].deadly = true

  // Keep an AFK-free human active inside the safe zone so bots never freeze
  let observer = game.add_ship(`observer`, game.zone.centerX, game.zone.centerY, 0)
  App.bot_fixed_count = 5
  App.start_bots()
  App.bot_fixed_count = 5
  App.sync_bots(true)

  for (let bot of App.get_bots()) {
    bot.spawn_time = 0
  }

  let errors = []
  let orig_error = console.error

  console.error = (...args) => {
    errors.push(args.join(` `))
  }

  t.after(() => {
    console.error = orig_error
  })

  for (let tick = 0; tick < 10000; tick++) {
    if ((tick % 300) === 0) {
      observer.last_input_date = game.clock.now
      timers.flush()
    }

    game.tick()
  }

  assert.equal(errors.length, 0, `unexpected errors during soak: ${errors.join(`; `)}`)
  assert.equal(App.get_bots().length, 5)
})

test(`a chasing bot boosts in committed bursts from a refilled tank instead of stuttering`, (t) => {
  let timers = fake_timers(t)
  let game = create_game(t)
  let {App} = game
  App.vars.bot_charge_rate = 0
  App.vars.bot_aim_jitter = 0
  let refill = App.vars.bot_boost_refill || 80
  let [x, y] = game.outside_zone(500)
  let human = game.add_ship(`target`, x + 600, y, 0)
  human.max_health = 5000
  human.health = 5000
  let bot = App.create_bot()
  game.place(bot, x, y)
  bot.rotation = 90
  bot.spawn_time = 0
  bot.laser_type = `single`
  App.start_boost_loop()

  let bursts = []
  let current = null
  let step_ms = 1000 / App.vars.simulation_fps

  // Keep the target out of reach ahead of the bot so it always wants to close in
  for (let tick = 0; tick < (10 * App.vars.simulation_fps); tick++) {
    human.last_input_date = game.clock.now
    game.place(human, (bot.x + 600) % App.vars.bg_width, bot.y)

    if ((tick % Math.round(250 / step_ms)) === 0) {
      timers.flush()
    }

    game.tick()

    if (bot.shift_press && !current) {
      current = {start: game.clock.now, booster: bot.booster}
    }
    else if (!bot.shift_press && current) {
      current.end = game.clock.now
      bursts.push(current)
      current = null
    }
  }

  assert.ok(bursts.length >= 2, `expected repeated chase bursts, got ${bursts.length}`)

  for (let burst of bursts) {
    assert.ok(burst.booster >= refill, `a chase burst started on a ${burst.booster} tank`)
    assert.ok((burst.end - burst.start) >= 700, `a burst lasted only ${burst.end - burst.start}ms`)
  }
})

test(`a bot lands charged shots on a target moving at combat speed`, (t) => {
  let timers = fake_timers(t)
  let game = create_game(t)
  let {App} = game
  App.vars.bot_aim_jitter = 0
  let [x, y] = game.outside_zone(500)
  let human = game.add_ship(`target`, x + 300, y, 90)
  human.max_health = 5000
  human.health = 5000
  let bot = App.create_bot()
  game.place(bot, x, y)
  bot.rotation = 90
  bot.spawn_time = 0
  bot.laser_type = `single`
  bot.brain.skill = 1
  App.start_boost_loop()

  let charge_speeds = []
  let orig_fire = App.fire_laser

  App.fire_laser = (ship, type) => {
    let res = orig_fire(ship, type)

    if ((ship === bot) && (type === `charge`) && (res !== false)) {
      charge_speeds.push(Math.hypot(human.vx, human.vy))
    }

    return res
  }

  // The target flies straight away from the bot the whole time
  human.up_arrow = true

  let step_ms = 1000 / App.vars.simulation_fps

  for (let tick = 0; tick < (12 * App.vars.simulation_fps); tick++) {
    human.last_input_date = game.clock.now
    human.up_arrow = true

    if ((tick % Math.round(250 / step_ms)) === 0) {
      timers.flush()
    }

    game.tick()
  }

  assert.ok(charge_speeds.length >= 1, `expected charged shots, got ${charge_speeds.length}`)
  assert.ok(charge_speeds.some(speed => speed > 1.2), `charged shots should not need a near-still target`)
})

test(`a hurt bot keeps fighting when winning and only runs when it is losing and can get away`, (t) => {
  fake_timers(t)
  let game = create_game(t)
  let {App} = game
  App.vars.bot_bravery = 0.5

  // Far from the zone so running means breaking contact in the open
  let [x, y] = game.outside_zone(900)
  let enemy = game.add_ship(`enemy`, x + 250, y, 270)
  enemy.last_input_date = game.clock.now
  enemy.health = 15
  let bot = App.create_bot()
  game.place(bot, x, y)
  bot.rotation = 90
  bot.spawn_time = 0
  bot.laser_type = `single`
  bot.health = 25
  bot.brain.bravery = 0.5

  // 25 HP against a 15 HP enemy: low, but winning, so no retreat
  game.run(500)
  assert.equal(bot.brain.retreating, false, `a winning bot shouldn't run at low health`)

  // Same health against a fresh enemy: losing, open space, full booster -> break contact
  enemy.health = 100
  game.place(enemy, bot.x + 250, bot.y)
  bot.booster = App.vars.max_booster
  game.run(300)
  assert.equal(bot.brain.retreating, true)
  assert.equal(bot.brain.retreat_mode, `break`)

  // Cornered: enemy right on top of it and no booster left -> last stand, no retreat
  bot.health = 25
  bot.booster = 5
  game.place(enemy, bot.x + 120, bot.y)
  bot.brain = null
  game.run(300)
  assert.equal(bot.brain.retreating, false, `a cornered bot should fight instead of fleeing`)

  // Losing next to the zone -> run for it
  let [zx, zy] = game.outside_zone(200)
  game.place(bot, zx, zy)
  game.place(enemy, zx + 250, zy)
  bot.health = 25
  bot.booster = App.vars.max_booster
  bot.brain = null
  game.run(300)
  assert.equal(bot.brain.retreating, true)
  assert.equal(bot.brain.retreat_mode, `zone`)
})

test(`a bot healing in the zone leaves at 60% and won't retreat again right away`, (t) => {
  fake_timers(t)
  let game = create_game(t)
  let {App} = game
  let [ox, oy] = game.outside_zone(150)
  let enemy = game.add_ship(`enemy`, ox, oy, 0)
  enemy.last_input_date = game.clock.now
  let bot = App.create_bot()
  game.place(bot, game.zone.centerX, game.zone.centerY)
  bot.spawn_time = 0
  bot.health = 20
  game.run(300)
  assert.equal(bot.brain.retreating, true)

  bot.health = 50
  game.run(300)
  assert.equal(bot.brain.retreating, true, `still healing below 60%`)

  bot.health = 62
  game.run(300)
  assert.equal(bot.brain.retreating, false, `recovered enough to fight`)
  assert.ok(bot.brain.next_retreat_date > game.clock.now, `a retreat cooldown should be running`)
})
