// Warp rift pocket dimension tests: predictable warp-destroy upgrades, entry suspension,
// stored exit coordinates surviving warp relocation/destruction, server-judged Signal Echo
// (win -> picker -> exit, wrong/early presses -> confusion), cooldown/bot/skull guards,
// and client overlay flow
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const fs = require(`fs`)
const path = require(`path`)
const vm = require(`vm`)
const {create_game, root} = require(`./helpers/game`)

// Build an active warp at (x, y) with explicit destination (rx, ry)
function make_active_warp(App, x, y, rx, ry, n = 1) {
  let warp = new App.Warp(n)
  warp.x = x
  warp.y = y
  warp.rx = rx
  warp.ry = ry
  warp.active = true
  warp.health = 300
  return warp
}

// Wait out the current round's playback, then send presses for it (or `wrong_at` a bad one)
function play_echo_round(game, ship, wrong_at = -1) {
  let {App} = game
  let echo = ship.rift.echo
  let pattern = echo.rounds[echo.round]
  game.clock.now = Math.max(game.clock.now, echo.input_at)

  for (let i = 0; i < pattern.length; i++) {
    let dir = pattern[i]

    if (i === wrong_at) {
      dir = [`up`, `right`, `down`, `left`].find(d => d !== pattern[i])
    }

    App.on_rift_press(ship.socket, {id: ship.rift.id, dir})

    if (i === wrong_at) {
      return
    }
  }
}

// Clear every Signal Echo round and wait for the server to open the Laser Picker
function win_echo(game, ship) {
  let {App} = game

  while (ship.rift.phase === `trial`) {
    play_echo_round(game, ship)
  }

  game.run(App.RIFT_WIN_PAUSE_MS + 50)
}

test(`destroying warps always grants an upgrade and never triggers the laser picker directly`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(500)
  let ship = game.add_ship(`farmer`, x, y, 0)
  ship.socket.ak_ship = ship

  for (let i = 0; i < 20; i++) {
    let warp = make_active_warp(App, x + 200, y, x + 800, y, 1)
    App.warps = [warp]
    let before = ship.upgrades
    warp.on_destroy(ship)
    assert.equal(ship.upgrades, before + 1)
  }

  assert.equal(game.count_events(`pick_laser`), 0)
})

test(`flying into an active warp enters a rift, suspends the ship, and preserves exit coords if warp changes`, (t) => {
  let game = create_game(t)
  let {App} = game
  App.vars.warp_rift_chance = 100
  let [wx, wy] = game.outside_zone(450)
  let exit_x = 2400
  let exit_y = 2200
  let warp = make_active_warp(App, wx, wy, exit_x, exit_y)
  App.warps = [warp]

  let ship = game.add_ship(`stalker`, wx, wy, 0)
  ship.socket.ak_ship = ship
  ship.laser_type = `blade`
  App.fire_laser(ship, `blade`)
  assert.ok(game.live(`blade`).length > 0)

  // Contact with the active warp triggers the rift
  game.tick(1)
  assert.equal(ship.in_rift, true)
  assert.equal(ship.visible, false)
  assert.equal(game.live(`blade`).length, 0, `attached melee lasers must clear on rift entry`)
  assert.equal(game.count_events(`rift_enter`, `stalker`), 1)
  assert.equal(game.count_events(`rift_entered`), 1)

  // Only the first round's pattern goes out; later rounds stay on the server
  let enter_ev = game.events.find(e => e.type === `rift_enter`)
  assert.deepEqual(enter_ev.data.lengths, App.ECHO_LENGTHS)
  assert.deepEqual(enter_ev.data.pattern, ship.rift.echo.rounds[0])
  assert.equal(JSON.stringify(enter_ev.data).includes(JSON.stringify(ship.rift.echo.rounds[1])), false)
  assert.equal(enter_ev.data.exit_x, exit_x)
  assert.equal(enter_ev.data.exit_y, exit_y)

  // AFK toggle is ignored while suspended inside the rift
  App.go_afk(ship.socket)
  assert.equal(ship.afk, false)

  // Relocate and destroy the original warp while the player is inside the rift
  warp.x = 100
  warp.y = 100
  warp.rx = 300
  warp.ry = 300
  warp.active = false
  warp.health = 0

  // Clearing round one reveals round two, then clearing that opens the picker after the flash
  play_echo_round(game, ship)
  let round_ev = game.events.find(e => e.type === `rift_round`)
  assert.ok(round_ev)
  assert.equal(round_ev.data.round, 1)
  assert.deepEqual(round_ev.data.pattern, ship.rift.echo.rounds[1])
  play_echo_round(game, ship)
  assert.equal(ship.rift.phase, `unlocked`)
  assert.equal(game.count_events(`pick_laser`), 0)
  game.run(App.RIFT_WIN_PAUSE_MS + 50)
  assert.equal(ship.rift.phase, `picker`)
  assert.equal(ship.visible, false, `ship must stay suspended while picking a laser`)

  let pick_ev = game.events.find(e => e.type === `pick_laser`)
  assert.ok(pick_ev)
  assert.equal(pick_ev.data.from_rift, true)
  assert.equal(pick_ev.data.rift_id, enter_ev.data.id)

  App.pick_laser(ship.socket, {laser: `spores`})
  assert.equal(ship.laser_type, `spores`)
  assert.equal(ship.rift.phase, `exiting`)
  assert.equal(ship.visible, false, `ship stays untouchable during the exit materialization animation`)
  assert.equal(game.count_events(`rift_exiting`, `stalker`), 1)
  assert.equal(game.count_events(`rift_materialize`), 1)

  // After the transition duration elapses, the ship appears at the originally saved exit coords
  game.run(App.RIFT_EXIT_ANIM_MS + 50)
  assert.equal(ship.in_rift, false)
  assert.equal(ship.visible, true)
  assert.equal(ship.confused, false)
  assert.equal(ship.x, exit_x)
  assert.equal(ship.y, exit_y)

  let exit_ev = game.events.find(e => e.type === `rift_exit`)
  assert.ok(exit_ev)
  assert.equal(exit_ev.data.won, true)
  assert.equal(exit_ev.data.confused, false)
  assert.equal(exit_ev.data.laser, `spores`)
})

test(`failing or timing out a rift trial exits at saved coords and applies confusion`, (t) => {
  let game = create_game(t)
  let {App} = game
  App.vars.warp_rift_chance = 100
  let [wx, wy] = game.outside_zone(450)
  let warp = make_active_warp(App, wx, wy, 2100, 1900)
  App.warps = [warp]

  let ship = game.add_ship(`pilot_a`, wx, wy, 0)
  ship.socket.ak_ship = ship
  game.tick(1)
  let enter_ev = game.events.find(e => e.type === `rift_enter`)
  assert.ok(enter_ev)

  // A single wrong key fails the trial, even mid-way through a round
  play_echo_round(game, ship, 3)
  assert.equal(ship.rift.phase, `exiting`)
  assert.equal(ship.rift.reason, `echo`)
  assert.equal(ship.confused, false, `confusion applies once the ship materializes`)

  game.run(App.RIFT_EXIT_ANIM_MS + 50)
  assert.equal(ship.in_rift, false)
  assert.equal(ship.visible, true)
  assert.equal(ship.confused, true)
  assert.equal(ship.x, 2100)
  assert.equal(ship.y, 1900)

  // Timeout also forces exit with confusion
  let ship2 = game.add_ship(`solaris`, wx, wy, 0)
  ship2.socket.ak_ship = ship2
  game.tick(1)
  assert.equal(ship2.in_rift, true)
  game.run(App.vars.warp_rift_time + 2000)
  assert.equal(ship2.rift.phase, `exiting`)
  game.run(App.RIFT_EXIT_ANIM_MS + 50)
  assert.equal(ship2.in_rift, false)
  assert.equal(ship2.visible, true)
  assert.equal(ship2.confused, true)
})

test(`dismissing the post-rift picker or letting it expire exits cleanly without confusion`, (t) => {
  let game = create_game(t)
  let {App} = game
  App.vars.warp_rift_chance = 100
  let [wx, wy] = game.outside_zone(450)
  let warp = make_active_warp(App, wx, wy, 1800, 2300)
  App.warps = [warp]

  let ship = game.add_ship(`keeper`, wx, wy, 0)
  ship.socket.ak_ship = ship
  game.tick(1)
  let id = ship.rift.id
  win_echo(game, ship)
  assert.equal(ship.rift.phase, `picker`)

  App.on_rift_dismiss(ship.socket, {id})
  assert.equal(ship.rift.phase, `exiting`)
  game.run(App.RIFT_EXIT_ANIM_MS + 50)
  assert.equal(ship.in_rift, false)
  assert.equal(ship.visible, true)
  assert.equal(ship.confused, false)
  assert.equal(ship.x, 1800)
  assert.equal(ship.y, 2300)
})

test(`rift respects cooldown and skips bots and skulls`, (t) => {
  let game = create_game(t)
  let {App} = game
  App.vars.warp_rift_chance = 100
  App.vars.warp_rift_cooldown_seconds = 60
  let [wx, wy] = game.outside_zone(450)
  let warp = make_active_warp(App, wx, wy, 2000, 2000)
  App.warps = [warp]

  // Bots warp normally without entering rifts
  let bot = game.add_ship(`bot1`, wx, wy, 0)
  bot.is_bot = true
  game.tick(1)
  assert.equal(bot.in_rift, false)
  assert.equal(bot.x, 2000)

  // Skull players warp normally without entering rifts
  let skull = game.add_ship(`skull1`, wx, wy, 0)
  skull.skull = true
  skull.socket.ak_ship = skull
  game.tick(1)
  assert.equal(skull.in_rift, false)
  assert.equal(skull.x, 2000)

  // Cooldown prevents immediate re-entry for the same human pilot
  let pilot = game.add_ship(`pilot`, wx, wy, 0)
  pilot.socket.ak_ship = pilot
  game.tick(1)
  assert.equal(pilot.in_rift, true)
  App.on_rift_abort(pilot.socket, {id: pilot.rift.id})
  game.run(App.RIFT_EXIT_ANIM_MS + 50)
  assert.equal(pilot.in_rift, false)

  // Immediate re-warp uses normal teleport instead of triggering another rift
  game.place(pilot, wx, wy)
  game.tick(1)
  assert.equal(pilot.in_rift, false)
  assert.equal(pilot.x, 2000)

  // After the cooldown passes the pilot can slip into a rift again
  game.clock.now += 65 * 1000
  game.place(pilot, wx, wy)
  game.tick(1)
  assert.equal(pilot.in_rift, true)
})

test(`client warp_rift and laser_picker handle trial win, picker dismiss, and exit transition cleanly`, (t) => {
  // Minimal fake DOM element tree for testing warp_rift.js + laser_picker.js together
  function make_el(tag, cls = ``, id = ``) {
    let classes = new Set(cls ? cls.split(/\s+/).filter(Boolean) : [])
    let listeners = {}

    return {
      tagName: tag.toUpperCase(),
      id,
      dataset: {},
      style: {
        vars: {},
        setProperty(k, v) { this.vars[k] = v },
        removeProperty(k) { delete this.vars[k] },
      },
      children: [],
      textContent: ``,
      innerHTML: ``,
      title: ``,
      type: ``,
      parent: null,
      clientWidth: 800,
      clientHeight: 450,
      width: 0,
      height: 0,
      setAttribute() {},
      getContext() { return null },
      classList: {
        add(...names) { names.forEach(n => classes.add(n)) },
        remove(...names) { names.forEach(n => classes.delete(n)) },
        contains(n) { return classes.has(n) },
        toggle(n, force) {
          if (force === undefined) {
            if (classes.has(n)) {
              classes.delete(n)
            }
            else {
              classes.add(n)
            }
          }
          else if (force) {
            classes.add(n)
          }
          else {
            classes.delete(n)
          }
        },
      },
      append(...nodes) {
        for (let node of nodes) {
          if (node && (typeof node === `object`)) {
            node.parent = this
          }

          this.children.push(node)
        }
      },
      replaceChildren(...nodes) {
        this.children = []
        this.append(...nodes)
      },
      addEventListener(type, fn) {
        if (!listeners[type]) {
          listeners[type] = []
        }

        listeners[type].push(fn)
      },
      closest(sel) {
        let cur = this

        while (cur) {
          if (sel.startsWith(`.`) && cur.classList.contains(sel.slice(1))) {
            return cur
          }

          if (sel.startsWith(`#`) && (cur.id === sel.slice(1))) {
            return cur
          }

          cur = cur.parent
        }

        return null
      },
    }
  }

  let rift_el = make_el(`div`, `hidden`, `warp_rift`)
  let picker_el = make_el(`div`, `hidden`, `laser_picker`)
  let chat_input = make_el(`input`, ``, `chat_input`)
  let emitted = []
  let centered = null
  let focused = 0
  let chats = []
  let drone_running = false

  let by_id = {
    warp_rift: rift_el,
    laser_picker: picker_el,
    chat_input,
  }

  let DOM = {
    el(sel, scope) {
      if (sel.startsWith(`#`)) {
        let id = sel.slice(1)

        if (!scope && by_id[id]) {
          return by_id[id]
        }

        let walk = (node) => {
          if (!node || (typeof node !== `object`)) {
            return null
          }

          if (node.id === id) {
            return node
          }

          for (let child of node.children || []) {
            let found = walk(child)

            if (found) {
              return found
            }
          }

          return null
        }

        return walk(scope || rift_el)
      }

      return null
    },
    els() { return [] },
    create: make_el,
    ev(el, type, fn) { el?.addEventListener?.(type, fn) },
    show(el) {
      let node = typeof el === `string` ? DOM.el(el) : el
      node?.classList.remove(`hidden`)
    },
    hide(el) {
      let node = typeof el === `string` ? DOM.el(el) : el
      node?.classList.add(`hidden`)
    },
  }

  let timers = []
  let raf = null

  let App = {
    vars: {laser_picker_time: 12000, warp_rift_time: 14000},
    pickable_lasers: [`double`, `triple`, `spores`, `blade`],
    laser_info: {
      spores: {color: `#5eead4`, category: `Homing`, tagline: `Seeks targets`, stats: []},
      blade: {color: `#cbd5e1`, category: `Melee`, tagline: `Spins`, stats: []},
    },
    ship: {username: `pilot`, laser_type: `double`, skull: false},
    joined: true,
    socket: {},
    laser_name(type) { return type[0].toUpperCase() + type.slice(1) },
    emit(sock, ev, data) { emitted.push({ev, data}) },
    center_camera_on(x, y) { centered = [x, y] },
    focus_canvas() { focused += 1 },
    chat_msg(msg) { chats.push(msg) },
    start_rift_drone() { drone_running = true },
    stop_rift_drone() { drone_running = false },
    rift_tone() {},
    reset_arrows() {},
  }

  let sandbox = {
    App,
    DOM,
    document: {activeElement: null},
    window: {devicePixelRatio: 1},
    performance: {now: () => 1000},
    Date,
    Math,
    Number,
    Boolean,
    String,
    Array,
    Object,
    setTimeout(fn) {
      let id = timers.length + 1
      timers.push({id, fn, active: true})
      return id
    },
    clearTimeout(id) {
      let entry = timers.find(item => item.id === id)

      if (entry) {
        entry.active = false
      }
    },
    requestAnimationFrame(fn) {
      raf = fn
      return 1
    },
    cancelAnimationFrame() {
      raf = null
    },
  }

  let rift_src = fs.readFileSync(path.join(root, `public`, `js`, `main`, `warp_rift.js`), `utf8`)
  let picker_src = fs.readFileSync(path.join(root, `public`, `js`, `main`, `laser_picker.js`), `utf8`)
  vm.runInNewContext(`${rift_src}\n${picker_src}`, sandbox)

  // Step the overlay's animation loop forward (each frame is capped at 50ms)
  let frame_ts = 1000

  let step_frames = (count) => {
    for (let i = 0; i < count; i++) {
      frame_ts += 50
      raf?.(frame_ts)
    }
  }

  let press = (key) => App.check_rift_keys({key, repeat: false, preventDefault() {}}, false)
  let release = (key) => App.check_rift_keys({key, repeat: false, preventDefault() {}}, true)

  let tap = (key) => {
    press(key)
    release(key)
  }

  // JSON round-trip because objects built inside the vm sandbox come from another realm
  let presses = () => emitted.filter(e => e.ev === `rift_press`).map(e => JSON.parse(JSON.stringify(e.data)))

  let timing = {lead_ms: 0, next_lead_ms: 0, lit_ms: 50, gap_ms: 50}

  // 1. Enter a warp rift trial with the server's first pattern
  App.on_rift_enter({id: 7, duration: 18000, exit_x: 1500, exit_y: 1600, pattern: [`up`, `right`], lengths: [2, 3], timing})
  assert.equal(App.rift_open(), true)
  assert.equal(App.rift_trial_open(), true)
  assert.equal(drone_running, true)
  assert.equal(rift_el.classList.contains(`hidden`), false)

  // 2. Presses during playback are ignored; once input opens each press goes to the server
  tap(`ArrowUp`)
  assert.equal(presses().length, 0)
  step_frames(10)
  tap(`ArrowUp`)
  tap(`ArrowRight`)
  assert.deepEqual(presses(), [{id: 7, dir: `up`}, {id: 7, dir: `right`}])

  // Round cleared locally: wait for the server's next pattern, ignoring keys meanwhile
  tap(`ArrowDown`)
  assert.equal(presses().length, 2)
  App.on_rift_round({id: 7, round: 1, pattern: [`down`, `left`, `up`]})
  step_frames(10)
  tap(`ArrowDown`)
  tap(`ArrowLeft`)
  tap(`ArrowUp`)
  assert.equal(presses().length, 5)

  // 3. Winning never reports an outcome; the server opens the picker on its own verdict
  assert.equal(emitted.some(e => [`rift_result`, `rift_abort`].includes(e.ev)), false)
  App.pick_laser({from_rift: true, rift_id: 7})
  assert.equal(rift_el.classList.contains(`picker_mode`), true)
  assert.equal(App.laser_picker_open(), true)

  // 3. Pressing Escape dismisses picker and sends rift_dismiss to server
  let handled = App.check_laser_picker_keys({key: `Escape`, preventDefault() {}})
  assert.equal(handled, true)
  assert.equal(App.laser_picker_open(), false)
  let dismiss_emit = emitted.at(-1)
  assert.equal(dismiss_emit.ev, `rift_dismiss`)
  assert.equal(dismiss_emit.data.id, 7)

  // 4. Server sends rift_exiting -> camera centers on exit, drone stops, overlay switches to exiting_mode
  App.on_rift_exiting({id: 7, x: 1500, y: 1600, won: true, confused: false, kept: true, duration: 850})
  assert.deepEqual(centered, [1500, 1600])
  assert.equal(drone_running, false)
  assert.equal(rift_el.classList.contains(`exiting_mode`), true)

  // 5. Server sends rift_exit -> overlay closes, chat logs arrival, canvas refocuses
  App.on_rift_exit({x: 1500, y: 1600, won: true, confused: false, kept: true})
  assert.equal(App.rift_open(), false)
  assert.equal(rift_el.classList.contains(`hidden`), true)
  assert.ok(chats.length >= 1)
  assert.ok(focused >= 1)

  // 6. Entering a trial blurs focused chat input, ignores OS key-repeat, and swallows stray letters
  chat_input.blurred = false
  chat_input.blur = () => {
    chat_input.blurred = true
  }

  sandbox.document.activeElement = chat_input
  App.on_rift_enter({id: 8, duration: 18000, exit_x: 1500, exit_y: 1600, pattern: [`left`], lengths: [1], timing})
  assert.equal(chat_input.blurred, true)
  sandbox.document.activeElement = null

  let repeated = App.check_rift_keys({key: `ArrowUp`, repeat: true, preventDefault() {}}, false)
  assert.equal(repeated, true)
  let stray = App.check_rift_keys({key: `q`, repeat: false, preventDefault() {}}, false)
  assert.equal(stray, true, `stray letters must not auto-focus chat during an active trial`)
  let tab = App.check_rift_keys({key: `Tab`, repeat: false, preventDefault() {}}, false)
  assert.equal(tab, false, `Tab should still be free to switch chat tabs`)

  // 7. One wrong key ends the trial locally (no retries) and later keys aren't sent
  step_frames(10)
  emitted.length = 0
  tap(`ArrowUp`)
  tap(`ArrowLeft`)
  assert.deepEqual(presses(), [{id: 8, dir: `up`}])
  assert.equal(emitted.some(e => e.ev === `rift_abort`), false, `the server judges the miss itself`)

  // 8. Esc aborts a fresh trial and tells the server
  App.on_rift_enter({id: 9, duration: 18000, exit_x: 1500, exit_y: 1600, pattern: [`left`], lengths: [1], timing})
  emitted.length = 0
  press(`Escape`)
  assert.deepEqual(JSON.parse(JSON.stringify(emitted.map(e => [e.ev, e.data.id]))), [[`rift_abort`, 9]])
})

test(`rift_press is judged by the server: early, wrong, stale, or forged input never wins`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [wx, wy] = game.outside_zone(450)
  let warp = make_active_warp(App, wx, wy, 2000, 2000)
  App.warps = [warp]

  // The old trust-the-client result message no longer exists
  assert.equal(App.on_rift_result, undefined)

  // Correct keys sent before the pattern finished playing fail the trial
  let rusher = game.add_ship(`rusher`, wx, wy, 0)
  rusher.socket.ak_ship = rusher
  App.enter_rift(rusher, warp, {force: true})
  let first = rusher.rift.echo.rounds[0][0]
  App.on_rift_press(rusher.socket, {id: rusher.rift.id, dir: first})
  assert.equal(rusher.rift.phase, `exiting`)
  assert.equal(rusher.rift.reason, `echo`)

  // Presses for another rift id or with junk directions are ignored or fail; nothing skips a round
  let pilot = game.add_ship(`pilot`, wx, wy, 0)
  pilot.socket.ak_ship = pilot
  App.enter_rift(pilot, warp, {force: true})
  let id = pilot.rift.id
  game.clock.now = pilot.rift.echo.input_at
  App.on_rift_press(pilot.socket, {id: id + 999, dir: pilot.rift.echo.rounds[0][0]})
  assert.equal(pilot.rift.echo.index, 0)
  assert.equal(pilot.rift.phase, `trial`)
  App.on_rift_press(pilot.socket, {id, dir: `space`})
  assert.equal(pilot.rift.phase, `exiting`, `anything but the expected arrow is a miss`)

  // Round two can't be answered early either: its playback window starts when it's revealed
  let ace = game.add_ship(`ace`, wx, wy, 0)
  ace.socket.ak_ship = ace
  App.enter_rift(ace, warp, {force: true})
  play_echo_round(game, ace)
  assert.equal(ace.rift.echo.round, 1)
  App.on_rift_press(ace.socket, {id: ace.rift.id, dir: ace.rift.echo.rounds[1][0]})
  assert.equal(ace.rift.phase, `exiting`)

  // Patterns use the configured lengths and never repeat one direction 3 times in a row
  let racer = game.add_ship(`racer`, wx, wy, 0)
  racer.socket.ak_ship = racer
  App.enter_rift(racer, warp, {force: true})
  assert.deepEqual(racer.rift.echo.rounds.map(r => r.length), App.ECHO_LENGTHS)

  for (let round of racer.rift.echo.rounds) {
    for (let i = 2; i < round.length; i++) {
      assert.equal((round[i] === round[i - 1]) && (round[i] === round[i - 2]), false)
    }
  }

  // Presses after winning (or after the trial ends) change nothing
  win_echo(game, racer)
  assert.equal(racer.rift.phase, `picker`)
  App.on_rift_press(racer.socket, {id: racer.rift.id, dir: `up`})
  App.on_rift_abort(racer.socket, {id: racer.rift.id})
  assert.equal(racer.rift.phase, `picker`)
})

test(`rift edge cases: AFK clearing on forced entry, picker grace window, skull exit, and exit snapshot`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [wx, wy] = game.outside_zone(450)
  let warp = make_active_warp(App, wx, wy, 2300, 2100)
  App.warps = [warp]

  // Forced admin entry clears AFK cleanly so exiting never leaves afk=true & visible=true
  let afk_ship = game.add_ship(`sleeper`, wx, wy, 0)
  afk_ship.socket.ak_ship = afk_ship
  afk_ship.go_afk()
  assert.equal(afk_ship.afk, true)
  assert.equal(App.enter_rift(afk_ship, warp), false, `non-forced entry skips AFK ships`)
  assert.equal(App.enter_rift(afk_ship, warp, {force: true}), true)
  assert.equal(afk_ship.afk, false)
  assert.equal(game.count_events(`afk_off`, `sleeper`), 1)

  // Win and click a laser 200ms after laser_picker_time (inside RIFT_GRACE_MS) -> still equips & exits
  win_echo(game, afk_ship)
  game.clock.now += App.vars.laser_picker_time + 200
  App.pick_laser(afk_ship.socket, {laser: `blade`})
  assert.equal(afk_ship.laser_type, `blade`)
  assert.equal(afk_ship.rift.phase, `exiting`)
  game.run(App.RIFT_EXIT_ANIM_MS + 50)
  assert.equal(afk_ship.visible, true)
  assert.equal(afk_ship.afk, false)
  let exit_ev = game.events.find(e => (e.type === `rift_exit`) && (e.to === `sleeper`))
  assert.ok(exit_ev && exit_ev.data.ship)
  assert.equal(exit_ev.data.ship.visible, true)
  assert.equal(exit_ev.data.ship.x, 2300)

  // Becoming a skull while in the picker phase exits cleanly on the next simulation tick
  let ace = game.add_ship(`ace`, wx, wy, 0)
  ace.socket.ak_ship = ace
  App.enter_rift(ace, warp, {force: true})
  win_echo(game, ace)
  assert.equal(ace.rift.phase, `picker`)
  ace.skull = true
  game.tick(1)
  assert.equal(ace.rift.phase, `exiting`)
  game.run(App.RIFT_EXIT_ANIM_MS + 50)
  assert.equal(ace.in_rift, false)
  assert.equal(ace.visible, true)
  assert.equal(ace.confused, false)
})

test(`holding arrows while returning from the laser picker or warp rift moves the ship immediately on exit`, () => {
  function make_el(tag, cls = ``, id = ``) {
    let classes = new Set(cls ? cls.split(/\s+/).filter(Boolean) : [])
    let listeners = {}

    return {
      tagName: tag.toUpperCase(),
      id,
      dataset: {},
      style: {
        vars: {},
        setProperty(k, v) { this.vars[k] = v },
        removeProperty(k) { delete this.vars[k] },
      },
      children: [],
      textContent: ``,
      innerHTML: ``,
      title: ``,
      type: ``,
      parent: null,
      clientWidth: 800,
      clientHeight: 450,
      width: 0,
      height: 0,
      setAttribute() {},
      getContext() { return null },
      classList: {
        add(...names) { names.forEach(n => classes.add(n)) },
        remove(...names) { names.forEach(n => classes.delete(n)) },
        contains(n) { return classes.has(n) },
        toggle(n, force) {
          if (force === undefined) {
            if (classes.has(n)) {
              classes.delete(n)
            }
            else {
              classes.add(n)
            }
          }
          else if (force) {
            classes.add(n)
          }
          else {
            classes.delete(n)
          }
        },
      },
      append(...nodes) {
        for (let node of nodes) {
          if (node && (typeof node === `object`)) {
            node.parent = this
          }

          this.children.push(node)
        }
      },
      replaceChildren(...nodes) {
        this.children = []
        this.append(...nodes)
      },
      addEventListener(type, fn) {
        if (!listeners[type]) {
          listeners[type] = []
        }

        listeners[type].push(fn)
      },
      closest(sel) {
        let cur = this

        while (cur) {
          if (sel.startsWith(`.`) && cur.classList.contains(sel.slice(1))) {
            return cur
          }

          if (sel.startsWith(`#`) && (cur.id === sel.slice(1))) {
            return cur
          }

          cur = cur.parent
        }

        return null
      },
    }
  }

  let rift_el = make_el(`div`, `hidden`, `warp_rift`)
  let picker_el = make_el(`div`, `hidden`, `laser_picker`)
  let chat_input = make_el(`input`, ``, `chat_input`)
  let emitted = []
  let timers = []

  let by_id = {
    warp_rift: rift_el,
    laser_picker: picker_el,
    chat_input,
  }

  let DOM = {
    el(sel, scope) {
      if (sel.startsWith(`#`)) {
        let id = sel.slice(1)

        if (!scope && by_id[id]) {
          return by_id[id]
        }

        let walk = (node) => {
          if (!node || (typeof node !== `object`)) {
            return null
          }

          if (node.id === id) {
            return node
          }

          for (let child of node.children || []) {
            let found = walk(child)

            if (found) {
              return found
            }
          }

          return null
        }

        return walk(scope || rift_el)
      }

      return null
    },
    els() { return [] },
    create: make_el,
    ev(el, type, fn) { el?.addEventListener?.(type, fn) },
    show(el) {
      let node = typeof el === `string` ? DOM.el(el) : el
      node?.classList.remove(`hidden`)
    },
    hide(el) {
      let node = typeof el === `string` ? DOM.el(el) : el
      node?.classList.add(`hidden`)
    },
  }

  let App = {
    vars: {laser_picker_time: 12000, warp_rift_time: 14000},
    pickable_lasers: [`double`, `triple`, `spores`],
    laser_info: {spores: {color: `#5eead4`, category: `Homing`, tagline: `Seeks`, stats: []}},
    ship: {username: `pilot`, laser_type: `double`, skull: false, visible: false},
    joined: true,
    socket: {},
    up_arrow: false,
    down_arrow: false,
    left_arrow: false,
    right_arrow: false,
    shift_press: false,
    charge_press: false,
    fire_press: false,
    activity: false,
    // Simulate stale pre-rift activity where up_arrow was already true before warping
    last_sent_activity: {
      up_arrow: true,
      down_arrow: false,
      left_arrow: false,
      right_arrow: false,
      charge_press: false,
      shift_press: false,
      fire_press: false,
    },
    laser_name(type) { return type[0].toUpperCase() + type.slice(1) },
    emit(sock, ev, data) { emitted.push({ev, data}) },
    center_camera_on() {},
    focus_canvas() {},
    chat_msg() {},
    reset_arrows() {
      App.up_arrow = false
      App.down_arrow = false
      App.left_arrow = false
      App.right_arrow = false
      App.shift_press = false
      App.charge_press = false
      App.fire_press = false
      App.activity = true
    },
    // Mimic copy_ship's presence -> stopper -> reset_arrows wipe on visible false -> true
    copy_ship(src) {
      let presence = src.visible !== App.ship.visible
      App.ship.visible = src.visible

      if (presence) {
        App.activity = false
        App.reset_arrows()
      }
    },
    send_activity() {
      if (!App.joined || App.rift_open()) {
        App.activity = false
        return
      }

      if (!App.activity) {
        return
      }

      let state = {
        up_arrow: App.up_arrow,
        down_arrow: App.down_arrow,
        left_arrow: App.left_arrow,
        right_arrow: App.right_arrow,
        charge_press: App.charge_press,
        shift_press: App.shift_press,
        fire_press: App.fire_press,
      }

      let prev = App.last_sent_activity

      let changed = !prev ||
        (prev.up_arrow !== state.up_arrow) ||
        (prev.down_arrow !== state.down_arrow) ||
        (prev.left_arrow !== state.left_arrow) ||
        (prev.right_arrow !== state.right_arrow) ||
        (prev.charge_press !== state.charge_press) ||
        (prev.shift_press !== state.shift_press) ||
        (prev.fire_press !== state.fire_press)

      if (changed) {
        App.emit(App.socket, `ship_update`, state)
        App.last_sent_activity = state
      }

      App.activity = false
    },
  }

  let sandbox = {
    App,
    DOM,
    document: {activeElement: null},
    window: {devicePixelRatio: 1},
    performance: {now: () => 1000},
    Date,
    Math,
    Number,
    Boolean,
    String,
    Array,
    Object,
    setTimeout(fn) {
      let id = timers.length + 1
      timers.push({id, fn, active: true})
      return id
    },
    clearTimeout(id) {
      let entry = timers.find(item => item.id === id)

      if (entry) {
        entry.active = false
      }
    },
  }

  let rift_src = fs.readFileSync(path.join(root, `public`, `js`, `main`, `warp_rift.js`), `utf8`)
  let picker_src = fs.readFileSync(path.join(root, `public`, `js`, `main`, `laser_picker.js`), `utf8`)
  vm.runInNewContext(`${rift_src}\n${picker_src}`, sandbox)

  let key_ev = (key, extra = {}) => ({
    key,
    repeat: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    preventDefault() {},
    ...extra,
  })

  // 1. Win trial, open picker, pick spores -> press ArrowUp right after picking (before rift_exiting arrives)
  App.on_rift_enter({id: 11, duration: 14000, exit_x: 1200, exit_y: 1300})
  App.finish_rift_trial(`win`)
  timers.filter(item => item.active).forEach(item => {
    item.active = false
    item.fn()
  })
  App.pick_laser({from_rift: true, rift_id: 11})
  assert.equal(App.select_picked_laser(`spores`), true)
  assert.equal(App.check_rift_keys(key_ev(`ArrowUp`), false), true)

  // Server starts exit animation; player also presses Shift and Space (Space must NOT buffer)
  App.on_rift_exiting({id: 11, x: 1200, y: 1300, won: true, laser: `spores`, duration: 850})
  assert.equal(App.check_rift_keys(key_ev(`Shift`), false), true)
  assert.equal(App.check_rift_keys(key_ev(` `), false), true)

  // Server completes exit -> buffered ArrowUp + Shift survive copy_ship's reset and emit ship_update immediately
  emitted.length = 0
  App.on_rift_exit({ship: {visible: true}, x: 1200, y: 1300, won: true, laser: `spores`})
  assert.equal(App.up_arrow, true)
  assert.equal(App.shift_press, true)
  assert.equal(App.fire_press, false)
  let update_ev = emitted.find(e => e.ev === `ship_update`)
  assert.ok(update_ev, `buffered movement keys must send ship_update immediately on exit`)
  assert.equal(update_ev.data.up_arrow, true)
  assert.equal(update_ev.data.shift_press, true)

  // 2. Releasing a buffered arrow before rift_exit cancels it cleanly
  App.ship.visible = false
  App.on_rift_enter({id: 12, duration: 14000, exit_x: 1200, exit_y: 1300})
  App.finish_rift_trial(`fail`, `woke`)
  assert.equal(App.check_rift_keys(key_ev(`ArrowUp`), false), true)
  App.on_rift_exiting({id: 12, x: 1200, y: 1300, won: false, confused: true, duration: 850})
  assert.equal(App.check_rift_keys(key_ev(`ArrowUp`), true), true)
  emitted.length = 0
  App.on_rift_exit({ship: {visible: true}, x: 1200, y: 1300, won: false, confused: true})
  assert.equal(App.up_arrow, false)
  assert.equal(emitted.filter(e => e.ev === `ship_update`).length, 0)

  // 3. Aborting a rift trial with Esc and holding ArrowRight right away engages on exit; window blur clears buffer
  App.ship.visible = false
  App.on_rift_enter({id: 13, duration: 14000, exit_x: 1200, exit_y: 1300})
  assert.equal(App.check_rift_keys(key_ev(`Escape`), false), true)
  assert.equal(App.check_rift_keys(key_ev(`ArrowRight`), false), true)
  App.on_rift_exiting({id: 13, x: 1200, y: 1300, won: false, confused: true, duration: 850})
  App.on_rift_exit({ship: {visible: true}, x: 1200, y: 1300, won: false, confused: true})
  assert.equal(App.right_arrow, true)

  // Window blur during exiting clears buffered keys so they never stick
  App.ship.visible = false
  App.on_rift_enter({id: 14, duration: 14000, exit_x: 1200, exit_y: 1300})
  App.on_rift_exiting({id: 14, x: 1200, y: 1300, won: false, confused: true, duration: 850})
  assert.equal(App.check_rift_keys(key_ev(`ArrowUp`), false), true)
  App.reset_rift_keys()
  App.on_rift_exit({ship: {visible: true}, x: 1200, y: 1300, won: false, confused: true})
  assert.equal(App.up_arrow, false)
})

test(`input key-repeat recovers held movement keys after a reset without re-firing one-shot actions`, () => {
  let doc_listeners = {}
  let chat_input = {tagName: `INPUT`, blur() {}, focus() {}}
  let charge_started = 0

  let DOM = {
    el(sel) {
      if (sel === `#chat_input`) {
        return chat_input
      }

      return null
    },
    ev(target, type, fn) {
      if (target === document_mock) {
        if (!doc_listeners[type]) {
          doc_listeners[type] = []
        }

        doc_listeners[type].push(fn)
      }
    },
  }

  let document_mock = {activeElement: null}

  let App = {
    SECOND: 1000,
    started: true,
    joined: true,
    up_arrow: false,
    down_arrow: false,
    left_arrow: false,
    right_arrow: false,
    shift_press: false,
    charge_press: false,
    fire_press: false,
    laser_fire_down: false,
    activity: false,
    ship: {in_safe_zone: false, visible: true, laser_type: `single`, skull: false},
    melee_lasers: [`flame`, `blade`],
    check_viewer_keys: () => false,
    check_laser_info_keys: () => false,
    check_media_keys: () => false,
    any_modal_open: () => false,
    video_open: () => false,
    check_laser_picker_keys: () => false,
    check_rift_keys: () => false,
    check_board_keys: () => false,
    unselect_text() {},
    create_debouncer: () => ({call() { charge_started += 1 }, cancel() {}}),
    stop_charge_sound() {},
    start_self_destruct() { throw new Error(`repeat Enter must not start self-destruct`) },
  }

  let sandbox = {
    App,
    DOM,
    NeedContext: {open: false},
    document: document_mock,
    window: {},
    Date,
    setTimeout,
    clearTimeout,
  }

  let input_src = fs.readFileSync(path.join(root, `public`, `js`, `main`, `input.js`), `utf8`)
  vm.runInNewContext(input_src, sandbox)
  App.activate_key_detection()

  let fire_keydown = (ev) => {
    for (let fn of doc_listeners.keydown || []) {
      fn({ctrlKey: false, altKey: false, metaKey: false, repeat: false, preventDefault() {}, ...ev})
    }
  }

  // Holding ArrowUp across a transition that reset arrows recovers on repeat
  App.up_arrow = false
  App.activity = false
  fire_keydown({key: `ArrowUp`, repeat: true})
  assert.equal(App.up_arrow, true)
  assert.equal(App.activity, true)

  // Once already held, subsequent repeats do not churn activity
  App.activity = false
  fire_keydown({key: `ArrowUp`, repeat: true})
  assert.equal(App.activity, false)

  // Repeat Space and Enter are still ignored
  fire_keydown({key: ` `, repeat: true})
  assert.equal(App.fire_press, false)
  assert.equal(charge_started, 0)
  fire_keydown({key: `Enter`, repeat: true})
})
