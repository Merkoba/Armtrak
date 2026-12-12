// Client laser updates: one laser failing must not skip the rest of the update.
// Removals are only sent once, so a skipped removal left a flame drawn forever
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const fs = require(`fs`)
const path = require(`path`)
const vm = require(`vm`)
const {root} = require(`./helpers/game`)

// Run the client's lasers.js in a sandbox with stubs for what it needs from the page
function load_client() {
  let sounds = []
  let errors = []

  let App = {
    vars: {},
    melee_lasers: [`flame`, `blade`],
    my_thing: () => false,
    stop_audio() {},
    nearby_sound(x, y) {
      sounds.push(x)
    },
  }

  let context = vm.createContext({
    App,
    Date,
    Math,
    setTimeout,
    clearTimeout,
    console: {error: (msg) => errors.push(msg)},
  })

  let source = fs.readFileSync(path.join(root, `public/js/main/lasers.js`), `utf8`)
  vm.runInContext(source, context)
  return {App, sounds, errors}
}

// A stand-in for a drawn laser. Its x doubles as its id in the sound log
function fake_laser(id, type, broken_cleanup = false) {
  return {
    id,
    x: id,
    type,
    group: id,
    updated: true,

    cleanup() {
      if (broken_cleanup) {
        throw new Error(`cleanup failed`)
      }
    },
  }
}

// Creates lasers it hasn't seen, throws for the "broken" type
function fake_create(App) {
  return (data) => {
    if (data.type === `broken`) {
      throw new Error(`sprite sheet missing`)
    }

    let laser = App.lasers.find(l => l.id === data.id)

    if (!laser) {
      laser = fake_laser(data.id, data.type)
      laser.updated = false
      App.lasers.push(laser)
    }

    return laser
  }
}

test(`a laser that fails to create doesn't skip the others or the removals`, () => {
  let {App, sounds, errors} = load_client()
  App.lasers = [fake_laser(1, `flame`, true), fake_laser(2, `single`)]
  App.get_or_create_laser = fake_create(App)

  App.update_lasers({
    lasers: [{id: 3, type: `broken`}, {id: 4, type: `double`}],
    removed_lasers: [1],
  })

  // The flame is gone even though its cleanup threw, the double was created
  assert.deepEqual(App.lasers.map(l => l.id), [2, 4])
  assert.deepEqual(sounds, [4])
  assert.equal(errors.length, 2)
})

test(`a full update keeps a laser whose update failed`, () => {
  let {App} = load_client()
  App.lasers = [fake_laser(2, `single`), fake_laser(4, `double`)]

  App.get_or_create_laser = (data) => {
    if (data.id === 2) {
      throw new Error(`bad data`)
    }

    return App.lasers.find(l => l.id === data.id)
  }

  App.update_lasers({
    lasers: [{id: 2, type: `single`}, {id: 4, type: `double`}],
    full_lasers: true,
  })

  assert.deepEqual(App.lasers.map(l => l.id), [2, 4])
})

test(`a full update drops lasers it doesn't carry`, () => {
  let {App} = load_client()
  App.lasers = [fake_laser(2, `single`), fake_laser(4, `double`)]
  App.get_or_create_laser = fake_create(App)
  App.update_lasers({lasers: [{id: 4, type: `double`}], full_lasers: true})

  assert.deepEqual(App.lasers.map(l => l.id), [4])
})

// Lightweight Pixi stubs for exercising public/js/main/charge.js without a WebGL canvas
function load_charge_client() {
  class FakeContainer {
    constructor() {
      this.children = []
      this.visible = true
      this.x = 0
      this.y = 0
      this.parent = null
    }

    addChild(child) {
      child.parent = this
      this.children.push(child)
      return child
    }

    addChildAt(child, index) {
      child.parent = this
      this.children.splice(index, 0, child)
      return child
    }

    getChildIndex(child) {
      return this.children.indexOf(child)
    }
  }

  class FakeSprite {
    constructor(texture) {
      this.texture = texture
      this.visible = true
      this.x = 0
      this.y = 0
      this.alpha = 1
      this.tint = 0xffffff
      this.blendMode = `normal`
      this.scale_val = 1
      this.anchor = {set() {}}
      this.scale = {set: (v) => { this.scale_val = v }}
    }
  }

  let App = {
    vars: {laser_charge_ticks: 50, simulation_fps: 60},
    ships: [],
    to_radians: (deg) => (deg * Math.PI) / 180,
    get_trail_texture: () => ({width: 64, height: 64}),
  }

  let context = vm.createContext({
    App,
    PIXI: {Container: FakeContainer, Sprite: FakeSprite},
    Math,
  })

  let source = fs.readFileSync(path.join(root, `public/js/main/charge.js`), `utf8`)
  vm.runInContext(source, context)
  return {App, FakeContainer, FakeSprite}
}

test(`client charge fx grows at the ship nose, hides on cancel, and flashes on release`, () => {
  let {App, FakeContainer} = load_charge_client()
  let container = new FakeContainer()
  let image = {angle: 90}
  let label = new FakeContainer()
  container.addChild(image)
  container.addChild(label)

  let ship = {
    username: `pilot`,
    visible: true,
    width: 24,
    height: 24,
    rotation: 90,
    laser_charging: false,
    container,
    image,
    label,
  }

  App.ships.push(ship)

  // Idle ships do not allocate charge sprites
  App.update_charge_fx(0.016)
  assert.equal(ship.charge_fx, undefined)

  // Charging attaches the effect behind the username label and places it at the nose (90° = +x)
  ship.laser_charging = true
  App.update_charge_fx(0.05)
  assert.ok(ship.charge_fx)
  assert.equal(container.getChildIndex(ship.charge_fx.container), 1)
  assert.equal(container.getChildIndex(label), 2)
  assert.equal(ship.charge_fx.container.visible, true)
  assert.ok(ship.charge_fx.container.x > 10)
  assert.ok(Math.abs(ship.charge_fx.container.y) < 0.001)
  let early_scale = ship.charge_fx.halo.scale_val
  let early_alpha = ship.charge_fx.halo.alpha

  // Advancing further grows the glow and keeps every spark finite
  App.update_charge_fx(0.5)
  assert.ok(ship.charge_fx.halo.scale_val > early_scale)
  assert.ok(ship.charge_fx.halo.alpha > early_alpha)

  for (let spark of ship.charge_fx.sparks) {
    assert.equal(spark.visible, true)
    assert.ok(Number.isFinite(spark.x) && Number.isFinite(spark.y) && Number.isFinite(spark.alpha))
  }

  // Cancelling early hides the glow immediately
  ship.laser_charging = false
  App.update_charge_fx(0.016)
  assert.equal(ship.charge_fx.container.visible, false)

  // Firing clears active charge right away (lasers_fired arrives before game_update)
  // and plays a brief muzzle flash that fades out with sparks hidden
  ship.laser_charging = true
  App.update_charge_fx(0.1)
  App.trigger_charge_flash(ship)
  assert.equal(ship.laser_charging, false)
  assert.equal(ship.charge_active, false)
  App.update_charge_fx(0.05)
  assert.equal(ship.charge_fx.container.visible, true)
  assert.equal(ship.charge_fx.sparks.every(s => !s.visible), true)
  App.update_charge_fx(0.08)
  App.update_charge_fx(0.08)
  assert.equal(ship.charge_fx.container.visible, false)

  // Destroyed containers are ignored safely
  container.destroyed = true
  App.trigger_charge_flash(ship)
  App.update_charge_fx(0.016)
  assert.equal(ship.charge_flash, 0)
})

test(`after_lasers_applied triggers charge flash on live shots but skips full snapshots`, () => {
  let {App} = load_client()
  let flashed = []
  let pilot = {username: `pilot`}
  App.get_ship_by_username = (u) => (u === `pilot` ? pilot : null)
  App.trigger_charge_flash = (ship) => flashed.push(ship)
  App.laser_sound = () => {}

  let applied = {
    fired_charge: false,
    origins: [
      {group: 1, laser: {type: `single`, username: `pilot`}},
      {group: 2, laser: {type: `charge`, username: `pilot`}},
    ],
  }

  App.after_lasers_applied(applied, true)
  assert.deepEqual(flashed, [])
  App.after_lasers_applied(applied, false)
  assert.deepEqual(flashed, [pilot])
})
