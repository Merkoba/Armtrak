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

test(`ripple simulates smoothly offline and resists delayed packets on bad connections`, () => {
  let {App} = load_client()
  App.vars = {simulation_fps: 60, bg_width: 3000, bg_height: 3000}
  require(path.join(root, `public/js/shared/shared.js`))(null, App)

  App.copy_obj = (src, dst) => {
    for (let key in src) {
      dst[key] = src[key]
    }
  }

  let ripple = {
    id: 1,
    type: `ripple`,
    x: 500,
    y: 500,
    base_vx: 0,
    base_vy: -3.2,
    mode: 1,
    ripple_step: 0,
    max_distance: 155,
    rotation: 0,
    last_server_update: Date.now() - 5000,
    distance: 0,
    is_static: () => false,
    image: {x: 500, y: 500, angle: 0},
  }

  App.lasers = [ripple]

  // Advance 19 half-tick frames (120fps, 9.5 sim ticks = quarter cycle of 38) with a
  // stale last_server_update (simulating dropped packets): still glides smoothly to crest
  let xs = []
  let angles = []

  for (let i = 0; i < 19; i++) {
    App.move_lasers(1 / 120)
    xs.push(ripple.image.x)
    angles.push(ripple.image.angle)
  }

  // Reaches the gentle first crest (~+7px) and turns cleanly back toward 0°
  assert.ok((xs[18] > 506.5) && (xs[18] < 508.5), `expected gentle crest near 507, got ${xs[18]}`)
  assert.ok((angles[0] > 12) && (angles[0] < 30), `expected gentle launch tangent, got ${angles[0]}`)
  assert.ok((angles[18] < 5) || (angles[18] > 355), `expected crest tangent near 0°, got ${angles[18]}`)

  // Every sub-frame step advances smoothly without flat jumps
  for (let i = 1; i < xs.length; i++) {
    assert.ok(xs[i] > xs[i - 1], `expected monotonic curve toward crest at frame ${i}`)
  }

  // A delayed server resync packet (from 5 ticks ago on the same ray) must NOT yank backwards
  let step_before = ripple.wave_step
  let cy_before = ripple.center_y
  let late_step = 4.5
  let {offset: late_off} = App.ripple_wave(late_step, 1)

  App.get_or_create_laser({
    id: 1,
    type: `ripple`,
    x: 500 + late_off,
    y: 500 - (3.2 * late_step),
    base_vx: 0,
    base_vy: -3.2,
    mode: 1,
    ripple_step: late_step,
  })

  assert.equal(ripple.wave_step, step_before)
  assert.ok(Math.abs(ripple.target_cy - cy_before) < 0.05)

  // A large desync (e.g. backgrounded tab) snaps both position and wave_step together in phase
  let {offset: far_off} = App.ripple_wave(60, 1)

  App.get_or_create_laser({
    id: 1,
    type: `ripple`,
    x: 500 + far_off,
    y: 500 - (3.2 * 60),
    base_vx: 0,
    base_vy: -3.2,
    mode: 1,
    ripple_step: 60,
    course_seq: 0,
  })

  assert.equal(ripple.wave_step, 60)
  assert.ok(Math.abs(ripple.center_y - (500 - (3.2 * 60))) < 0.05)

  // A course change (bounce/reflection) immediately snaps onto the new trajectory
  App.get_or_create_laser({
    id: 1,
    type: `ripple`,
    x: 500,
    y: 450,
    base_vx: 0,
    base_vy: 3.2,
    mode: 1,
    ripple_step: 10,
    course_seq: 1,
  })

  assert.equal(ripple.wave_step, 10)
  assert.equal(ripple.base_vy, 3.2)
})

test(`client blade spin advances smoothly and does not snap backwards on delayed resyncs`, () => {
  let {App} = load_client()
  App.vars = {simulation_fps: 60, bg_width: 3000, bg_height: 3000, blade_spin_speed: 720, ship_width: 24}
  require(path.join(root, `public/js/shared/shared.js`))(null, App)

  App.copy_obj = (src, dst) => {
    for (let key in src) {
      dst[key] = src[key]
    }
  }

  let owner = {
    username: `slicer`,
    visible: true,
    width: 24,
    container: {x: 400, y: 400},
    image: {angle: 0},
  }

  App.get_ship_by_username = (name) => (name === `slicer` ? owner : null)
  let start_spot = App.blade_layout(400, 400, 24, 0, 1)

  let blade = {
    id: 7,
    type: `blade`,
    username: `slicer`,
    blade_index: 1,
    x: start_spot.x,
    y: start_spot.y,
    rotation: start_spot.rotation,
    last_server_update: Date.now(),
    is_static: () => true,
    image: {x: start_spot.x, y: start_spot.y, angle: start_spot.rotation},
  }

  App.lasers = [blade]
  App.move_lasers(0.1)
  assert.ok(Math.abs(blade.blade_spin - 72) < 0.01)

  // A delayed keepalive resync carrying an older server rotation must not snap spin backwards
  let delayed_spot = App.blade_layout(400, 400, 24, 20, 1)

  App.get_or_create_laser({
    id: 7,
    type: `blade`,
    username: `slicer`,
    blade_index: 1,
    x: delayed_spot.x,
    y: delayed_spot.y,
    rotation: delayed_spot.rotation,
  })

  assert.ok(Math.abs(blade.blade_spin - 72) < 0.01)
  App.move_lasers(0.1)
  assert.ok(Math.abs(blade.blade_spin - 144) < 0.01)
})

test(`client spore simulation matches server ticks, interpolates sub-frames, and handles lag or warps`, () => {
  let {App} = load_client()
  App.vars = {simulation_fps: 60, bg_width: 3000, bg_height: 3000}
  require(path.join(root, `public/js/shared/shared.js`))(null, App)

  App.copy_obj = (src, dst) => {
    for (let key in src) {
      dst[key] = src[key]
    }
  }

  let rng = new App.SeededRNG(`spore_test_1`)
  let start = {
    id: 12,
    type: `spores`,
    x: 600,
    y: 600,
    base_vx: 0,
    base_vy: -4,
    drift_vx: 1.5,
    drift_vy: -0.8,
    rng_state: rng.state,
    spore_step: 0,
    course_seq: 0,
    spin_speed: 300,
    max_distance: 120,
    rotation: 0,
  }

  // Run a reference server-side simulation for 40 ticks
  let ref_x = start.x
  let ref_y = start.y
  let ref_dvx = start.drift_vx
  let ref_dvy = start.drift_vy
  let ref_rng = start.rng_state
  let ref_step = 0

  for (let i = 0; i < 40; i++) {
    let next = App.step_spore(start.base_vx, start.base_vy, ref_dvx, ref_dvy, ref_rng, ref_step)
    ref_x += next.vx
    ref_y += next.vy
    ref_dvx = next.drift_vx
    ref_dvy = next.drift_vy
    ref_rng = next.rng_state
    ref_step = next.spore_step
  }

  // Run the client simulator at 120fps (80 half-ticks = 40 sim ticks) with zero snapshots
  let spore = {
    ...start,
    last_server_update: Date.now() - 5000,
    distance: 0,
    is_static: () => false,
    image: {x: start.x, y: start.y, angle: 0},
  }

  App.lasers = [spore]

  for (let i = 0; i < 80; i++) {
    App.move_lasers(1 / 120)
  }

  assert.ok(Math.abs(spore.image.x - ref_x) < 0.05, `x mismatch: ${spore.image.x} vs ${ref_x}`)
  assert.ok(Math.abs(spore.image.y - ref_y) < 0.05, `y mismatch: ${spore.image.y} vs ${ref_y}`)
  assert.notEqual(spore.image.angle, 0)

  // A delayed resync packet (from 6 ticks earlier) must not yank the deterministic sim backwards
  let step_before = spore.sim_spore_step

  App.get_or_create_laser({
    ...start,
    x: ref_x,
    y: ref_y + 20,
    spore_step: 34,
    rng_state: ref_rng,
  })

  assert.equal(spore.sim_spore_step, step_before)

  // A warp or bounce (course_seq incremented) immediately snaps the simulator
  App.get_or_create_laser({
    ...start,
    x: 1500,
    y: 1500,
    base_vx: 4,
    base_vy: 0,
    course_seq: 1,
    spore_step: 41,
    rng_state: ref_rng,
  })

  assert.equal(spore.prev_sim_x, 1500)
  assert.equal(spore.prev_sim_y, 1500)
  assert.equal(spore.sim_spore_step, 42)
})

test(`trails emit glowing orange wake particles behind ripple bolts and pool them when faded`, () => {
  let added = []

  class FakeSprite {
    constructor() {
      this.x = 0
      this.y = 0
      this.alpha = 1
      this.tint = 0xffffff
      this.visible = true
      this.anchor = {set() {}}
      this.scale = {set: (v) => { this.scale_val = v }}
    }
  }

  let App = {
    vars: {ship_width: 24, laser_width: 32, laser_height: 32},
    ships: [],
    lasers: [
      {
        type: `ripple`,
        active: true,
        width: 32,
        height: 32,
        image: {x: 200, y: 200, angle: 0, visible: true},
      },
      {
        type: `single`,
        active: true,
        width: 28,
        height: 28,
        image: {x: 300, y: 300, angle: 0, visible: true},
      },
    ],
    trail_layer: {addChild: (s) => added.push(s)},
    to_radians: (deg) => (deg * Math.PI) / 180,
  }

  let context = vm.createContext({
    App,
    PIXI: {Sprite: FakeSprite, Texture: {from: () => ({})}},
    document: {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({
          createRadialGradient: () => ({addColorStop() {}}),
          fillRect() {},
        }),
      }),
    },
    Math,
  })

  let source = fs.readFileSync(path.join(root, `public/js/main/trails.js`), `utf8`)
  vm.runInContext(source, context)

  App.update_trails(0.05)
  let emitted = App.trail_particles.length
  assert.ok(emitted >= 2, `expected ripple trail particles, got ${emitted}`)
  assert.equal(App.trail_particles.every(p => p.sprite.tint === 0xff8c2b), true)

  // A stalled ripple bolt (e.g. lost removal packet) stops piling up particles in place
  App.update_trails(0.05)
  assert.equal(App.trail_particles.length, emitted)

  // Moving the bolt resumes smooth wake emission
  App.lasers[0].image.y -= 10
  App.update_trails(0.05)
  assert.ok(App.trail_particles.length > emitted)

  // Single bolts do not emit ripple trail particles
  assert.equal(App.lasers[1].trail_time, undefined)

  // Aging past particle lifetime returns sprites cleanly to the pool
  App.lasers[0].active = false

  for (let i = 0; i < 6; i++) {
    App.update_trails(0.1)
  }

  assert.equal(App.trail_particles.length, 0)
  assert.equal(App.trail_pool.length, added.length)
})

test(`client charge shot snaps on bounce and clamps dead-reckoning at the safe zone rim`, () => {
  let {App} = load_client()
  App.vars = {bg_width: 3000, bg_height: 3000, simulation_fps: 60}
  App.safe_zone_center = {x: 1500, y: 1500}
  App.safe_zone_border_radius = 80
  App.angle_diff = (a, b) => (((b - a) + 540) % 360) - 180
  App.normalize_angle = (a) => ((a % 360) + 360) % 360
  App.copy_obj = (src, dst) => Object.assign(dst, src)

  let laser = {
    id: 77,
    type: `charge`,
    username: `pilot`,
    x: 1500,
    y: 1598,
    target_x: 1500,
    target_y: 1598,
    vx: 0,
    vy: -4,
    rotation: 0,
    width: 28,
    height: 28,
    last_server_update: Date.now(),
    is_static: () => false,
    image: {x: 1500, y: 1598, angle: 0},
  }

  App.lasers = [laser]

  // Dead-reckoning before the server's bounce packet arrives cannot push the sprite inside the rim
  App.move_lasers(0.05)
  assert.ok(laser.image.y >= (1500 + 80 + 7 - 0.001), `expected clamped y >= 1587, got ${laser.image.y}`)
  assert.ok(laser.target_y >= (1500 + 80 + 7 - 0.001), `expected clamped target_y >= 1587, got ${laser.target_y}`)

  // Shallow grazing bounces (e.g. 20° deflection) also snap immediately instead of lerping
  App.get_or_create_laser({
    id: 77,
    type: `charge`,
    username: `pilot`,
    x: 1505,
    y: 1592,
    vx: 1.37,
    vy: -3.76,
    rotation: 20,
    width: 28,
    height: 28,
  })

  assert.equal(laser.image.x, 1505)
  assert.equal(laser.image.y, 1592)
  assert.equal(laser.image.angle, 20)

  // Head-on reflected velocity also snaps immediately to the bounced state
  App.get_or_create_laser({
    id: 77,
    type: `charge`,
    username: `pilot`,
    x: 1500,
    y: 1610,
    vx: 0,
    vy: 4,
    rotation: 180,
    width: 28,
    height: 28,
  })

  assert.equal(laser.image.y, 1610)
  assert.equal(laser.image.angle, 180)
})
