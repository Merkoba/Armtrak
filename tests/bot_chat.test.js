// Bot chat: sentiment message banks, PvB-only triggers, typing delay, chance, cooldowns, and cleanup
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const {create_game} = require(`./helpers/game`)

// Intercept setTimeout so respawn timers don't keep Node alive after a test ends
function stub_timers(t) {
  let real_set_timeout = globalThis.setTimeout
  globalThis.setTimeout = () => ({})

  t.after(() => {
    globalThis.setTimeout = real_set_timeout
  })
}

// Replace Math.random for deterministic rolls, restoring it after the test
function stub_random(t, fn) {
  let real_random = Math.random
  Math.random = fn

  t.after(() => {
    Math.random = real_random
  })
}

// Return every global chat_msg event recorded so far
function chat_events(game) {
  return game.events.filter(e => e.type === `chat_msg`)
}

test(`bot chat message banks are organized by sentiment and stay clean and link-free`, (t) => {
  let game = create_game(t)
  let {App} = game
  let banks = App.bot_chat_messages
  let domain_like = /(?:^|\s)[a-zA-Z0-9-]+\.[a-zA-Z]{2,}/

  assert.deepEqual(Object.keys(banks).sort(), [`death`, `kill`])

  for (let outcome of [`kill`, `death`]) {
    let sentiments = Object.keys(banks[outcome])

    assert.ok(sentiments.length >= 4, `${outcome} should have multiple sentiments`)

    for (let sentiment of sentiments) {
      let list = banks[outcome][sentiment]

      assert.ok(Array.isArray(list) && (list.length >= 10), `${outcome}.${sentiment} should have plenty of lines`)
      assert.equal(new Set(list).size, list.length, `${outcome}.${sentiment} should not contain duplicates`)

      for (let line of list) {
        assert.equal(typeof line, `string`)
        assert.equal(line, line.trim(), `${outcome}.${sentiment} line should be trimmed`)
        assert.ok((line.length > 0) && (line.length <= App.vars.max_chat_message_length))
        assert.equal(domain_like.test(line), false, `line should not look like a URL domain: ${line}`)
      }
    }
  }
})

test(`bot chat only triggers on bot-vs-human kills and arrives after a typing delay`, (t) => {
  stub_timers(t)
  let game = create_game(t)
  let {App} = game
  App.vars.bot_chat_chance = 100
  let [x, y] = game.outside_zone(350)
  let h1 = game.add_ship(`alice`, x, y)
  let h2 = game.add_ship(`bob`, x + 80, y)
  h1.last_input_date = game.clock.now
  h2.last_input_date = game.clock.now
  let b1 = App.create_bot()
  let b2 = App.create_bot()
  game.place(b1, x + 160, y)
  game.place(b2, x + 240, y)
  b1.spawn_time = 0
  b2.spawn_time = 0

  // Bot vs bot, human vs human, and self-destruct must never trigger bot chat
  App.destroyed(b1, b2, `laser`)
  App.destroyed(h1, h2, `laser`)
  b2.destroyed = false
  App.destroyed(b2, b2, `laser`)
  game.run(4000)

  assert.equal(chat_events(game).length, 0, `non-PvB deaths should never emit bot chat`)

  // Reset states and let a bot kill a human
  b1.destroyed = false
  b1.visible = true
  h1.destroyed = false
  h1.visible = true
  App.destroyed(h1, b1, `laser`)

  assert.equal(chat_events(game).length, 0, `chat should wait for typing delay instead of firing instantly`)

  game.run(4000)
  let sent = chat_events(game)
  assert.equal(sent.length, 1, `bot should send one chat message after killing a human`)
  assert.equal(sent[0].data.username, b1.username)
  assert.equal(sent[0].data.msg.includes(`{name}`), false)

  // Advance past cooldown and let a human destroy a bot (bot chats while still waiting to respawn)
  game.clock.now += 25000
  h2.last_input_date = game.clock.now
  b2.destroyed = false
  b2.visible = true
  App.destroyed(b2, h2, `laser`)

  assert.equal(b2.destroyed, true)
  assert.equal(chat_events(game).length, 1, `death reaction should also wait for typing delay`)

  game.run(4000)
  sent = chat_events(game)
  assert.equal(sent.length, 2, `destroyed bot should send its reaction while waiting to respawn`)
  assert.equal(sent[1].data.username, b2.username)
  assert.equal(sent[1].data.msg.includes(`{name}`), false)
})

test(`bot_chat_chance rolls the configured percentage and 0 disables bot chat`, (t) => {
  stub_timers(t)
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(350)
  let human = game.add_ship(`alice`, x, y)
  human.last_input_date = game.clock.now
  let bot = App.create_bot()
  game.place(bot, x + 100, y)

  // 0% disables chat completely even when random returns 0
  App.vars.bot_chat_chance = 0
  stub_random(t, () => 0)
  App.destroyed(bot, human, `laser`)
  game.run(4000)

  assert.equal(chat_events(game).length, 0, `chance 0 should never emit bot chat`)

  // 25% rejects rolls >= 0.25 and accepts rolls < 0.25
  App.vars.bot_chat_chance = 25
  let roll = 0.25
  Math.random = () => roll
  bot.destroyed = false
  bot.visible = true
  App.destroyed(bot, human, `laser`)
  game.run(4000)

  assert.equal(chat_events(game).length, 0, `roll at or above chance threshold should not chat`)
  roll = 0.24
  bot.destroyed = false
  bot.visible = true
  human.last_input_date = game.clock.now
  App.destroyed(bot, human, `laser`)
  game.run(4000)
  assert.equal(chat_events(game).length, 1, `roll below chance threshold should emit chat`)
})

test(`global and per-bot cooldowns prevent rapid bot chat spam`, (t) => {
  stub_timers(t)
  let game = create_game(t)
  let {App} = game
  App.vars.bot_chat_chance = 100
  let [x, y] = game.outside_zone(350)
  let human = game.add_ship(`alice`, x, y)
  human.last_input_date = game.clock.now
  let b1 = App.create_bot()
  let b2 = App.create_bot()
  game.place(b1, x + 100, y)
  game.place(b2, x + 200, y)

  // Two bots killed on the same tick: global cooldown lets only the first queue a chat
  App.destroyed(b1, human, `laser`)
  App.destroyed(b2, human, `laser`)
  game.run(4000)

  assert.equal(chat_events(game).length, 1)
  assert.equal(chat_events(game)[0].data.username, b1.username)

  // After 9s (> 8s global cooldown, < 20s per-bot cooldown): b1 is still muted, b2 can talk
  game.clock.now += 9000
  human.last_input_date = game.clock.now
  b1.destroyed = false
  b1.visible = true
  App.destroyed(b1, human, `laser`)
  game.run(4000)

  assert.equal(chat_events(game).length, 1, `same bot should respect per-bot cooldown`)
  b2.destroyed = false
  b2.visible = true
  human.last_input_date = game.clock.now
  App.destroyed(b2, human, `laser`)
  game.run(4000)
  assert.equal(chat_events(game).length, 2, `different bot should chat once global cooldown expires`)
  assert.equal(chat_events(game)[1].data.username, b2.username)
})

test(`removing a bot or going idle cancels queued bot chat messages`, (t) => {
  stub_timers(t)
  let game = create_game(t)
  let {App} = game
  App.vars.bot_chat_chance = 100
  let [x, y] = game.outside_zone(350)
  let human = game.add_ship(`alice`, x, y)
  human.last_input_date = game.clock.now
  let b1 = App.create_bot()
  game.place(b1, x + 100, y)

  // Evicting a bot before its typing delay finishes cancels its message
  App.destroyed(b1, human, `laser`)
  App.remove_bot(b1)
  game.run(4000)

  assert.equal(chat_events(game).length, 0, `removed bot must not chat after eviction`)

  // Going idle (human goes AFK) clears any queued bot chat
  game.clock.now += 25000
  human.last_input_date = game.clock.now
  let b2 = App.create_bot()
  game.place(b2, x + 120, y)
  App.destroyed(b2, human, `laser`)
  human.go_afk()
  game.run(4000)

  assert.equal(chat_events(game).length, 0, `queued chat should be cancelled when bots go idle`)

  // Returning from AFK later must not flush the cancelled stale message
  human.come_back()
  game.run(4000)

  assert.equal(chat_events(game).length, 0, `cancelled chat must stay cleared after returning from idle`)

  // A kill that happens while bots are already idle (inactive human) must not queue a stale message
  game.clock.now += (App.vars.bot_idle_minutes * 60 * 1000) + 1000
  game.tick()

  assert.equal(App.bots_idle, true)
  b2.destroyed = false
  b2.visible = true
  App.destroyed(human, b2, `laser`)
  game.run(4000)
  human.last_input_date = game.clock.now
  game.run(4000)

  assert.equal(chat_events(game).length, 0, `kills during idle must not fire stale chat when a human returns`)
})

test(`an evicted bot's lingering kill neither chats nor blocks other bots' global cooldown`, (t) => {
  stub_timers(t)
  let game = create_game(t)
  let {App} = game
  App.vars.bot_chat_chance = 100
  let [x, y] = game.outside_zone(350)
  let human = game.add_ship(`alice`, x, y)
  human.last_input_date = game.clock.now
  let evicted = App.create_bot()
  let active = App.create_bot()
  game.place(evicted, x + 100, y)
  game.place(active, x + 200, y)
  App.remove_bot(evicted)

  // Evicted bot's leftover mine/warp kills human; active bot then dies on the same tick
  App.destroyed(human, evicted, `warp`)
  App.destroyed(active, human, `laser`)
  game.run(4000)
  let sent = chat_events(game)

  assert.equal(sent.length, 1, `only the active bot should chat`)
  assert.equal(sent[0].data.username, active.username)
})

test(`long player names are skipped for inline name templates and short names interpolate cleanly`, (t) => {
  stub_timers(t)
  let game = create_game(t)
  let {App} = game
  App.vars.bot_chat_chance = 100
  let [x, y] = game.outside_zone(350)
  let long_name = `super_extremely_long_pilot_name`
  let human = game.add_ship(long_name, x, y)
  human.last_input_date = game.clock.now
  let bot = App.create_bot()
  game.place(bot, x + 100, y)

  // Run many kills with a long name: it should never be interpolated into chat
  for (let i = 0; i < 40; i++) {
    game.clock.now += 30000
    human.last_input_date = game.clock.now
    bot.destroyed = false
    bot.visible = true
    App.destroyed(bot, human, `laser`)
    game.run(4000)
  }

  let msgs = chat_events(game).map(e => e.data.msg)
  assert.equal(msgs.length, 40)

  for (let msg of msgs) {
    assert.equal(msg.includes(long_name), false, `overlong name should not be interpolated`)
    assert.equal(msg.includes(`{name}`), false, `raw {name} placeholder must never leak`)
  }
})
