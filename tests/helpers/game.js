// Builds a server game state for tests. Only the game modules are loaded and
// App.init() never runs, so nothing touches data files, sockets or real timers.
// Time comes from a fake clock that each tick advances by one simulation step
const fs = require(`fs`)
const path = require(`path`)
const root = path.join(__dirname, `..`, `..`)

const game_modules = [
  `sockets/thing.js`,
  `sockets/utils.js`,
  `sockets/game.js`,
  `sockets/lasers.js`,
  `sockets/ships.js`,
  `sockets/warps.js`,
  `sockets/players.js`,
  `sockets/bots.js`,
  `sockets/bot_chat.js`,
  `public/js/shared/shared.js`,
]

const real_now = Date.now

// Create a game for one test. Pass the test context so the real clock is restored after it
function create_game(t) {
  let vars = JSON.parse(fs.readFileSync(path.join(root, `vars.json`), `utf8`))

  if (!vars.num_models && Array.isArray(vars.ship_names)) {
    vars.num_models = vars.ship_names.length
  }

  // The bigger bot crowd of an empty arena is opt-in here, so tests of the
  // normal fill rules don't depend on it. Tests about it set the var themselves
  delete vars.bot_spectator_ships

  let App = {vars}
  let io = {}
  let step_ms = 1000 / vars.simulation_fps
  let clock = {now: 1e12}
  let events = []
  Date.now = () => clock.now

  if (t) {
    t.after(() => {
      Date.now = real_now
    })
  }

  for (let file of game_modules) {
    require(path.join(root, file))(io, App)
  }

  // Record what would be sent instead of sending it
  App.emit_all = (what, obj) => events.push({to: `all`, type: obj.type, data: obj})
  App.emit = (socket, what, obj) => events.push({to: socket.name, type: obj.type, data: obj})

  App.setup_safe_zone()
  let zone = App.safe_zone
  let zone_radius = Math.sqrt(zone.radius_squared)

  let game = {
    App,
    io,
    clock,
    events,
    zone,
    zone_radius,

    // One simulation step, or several
    tick(count = 1) {
      for (let i = 0; i < count; i++) {
        clock.now += step_ms
        App.update_simulation()
      }
    },

    // Run for a while of game time
    run(ms) {
      game.tick(Math.round(ms / step_ms))
    },

    // A connected, vulnerable ship at (x, y), facing up unless told otherwise
    add_ship(name, x, y, rotation = 0) {
      let ship = new App.Ship(name, 1)
      ship.spawn_time = 0
      ship.rotation = rotation
      ship.socket = {connected: true, name}
      game.place(ship, x, y)
      App.ships.push(ship)
      return ship
    },

    // Teleport a ship and refresh its safe zone flag (a still ship never refreshes it)
    place(ship, x, y) {
      ship.coords([x, y])
      ship.update_safe_zone()
    },

    // A spot this far outside the safe zone's edge (negative is inside)
    outside_zone(distance) {
      return [zone.centerX, zone.centerY + zone_radius + distance]
    },

    // Lasers of a type that are still alive
    live(type) {
      return App.lasers.filter(laser => (laser.type === type) && !laser.removed)
    },

    // Events of a type, optionally only those sent to one ship
    count_events(type, to) {
      return events.filter(e => (e.type === type) && (!to || (e.to === to))).length
    },
  }

  return game
}

module.exports = {create_game, root}
