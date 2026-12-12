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

test(`client simulates safe-zone reflection locally, ignores stale pre-bounce packets, and snaps on unexpected turns`, () => {
  let {App} = load_client()
  App.vars = {bg_width: 3000, bg_height: 3000, simulation_fps: 60}
  require(path.join(root, `public/js/shared/shared.js`))(null, App)
  App.safe_zone_center = {x: 1500, y: 1500}
  App.safe_zone_border_radius = 80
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
    width: 32,
    height: 32,
    course_seq: 0,
    local_course_seq: 0,
    local_reflect_time: 0,
    last_server_update: Date.now(),
    is_static: () => false,
    image: {x: 1500, y: 1598, angle: 0},
  }

  App.lasers = [laser]

  // Crossing the outer rim (1500 + 80 + 8 = 1588) immediately reflects locally without waiting for the server
  App.move_lasers(0.05)
  assert.ok(laser.image.y >= 1588, `expected reflected y >= 1588, got ${laser.image.y}`)
  assert.ok(laser.target_y >= 1588, `expected reflected target_y >= 1588, got ${laser.target_y}`)
  assert.equal(laser.vy, 4)
  assert.equal(laser.rotation, 180)
  assert.equal(laser.image.angle, 180)
  assert.equal(laser.local_course_seq, 1)

  // Next frame continues flying smoothly away from the safe zone
  let y_after_bounce = laser.image.y
  App.move_lasers(1 / 60)
  assert.ok(laser.image.y > (y_after_bounce + 3.5))

  // A stale pre-bounce packet still in flight (course_seq: 0) must not revert the local reflection
  let y_before_stale = laser.image.y

  App.get_or_create_laser({
    id: 77,
    type: `charge`,
    username: `pilot`,
    x: 1500,
    y: 1592,
    vx: 0,
    vy: -4,
    rotation: 0,
    width: 32,
    height: 32,
    course_seq: 0,
  })

  assert.equal(laser.vy, 4)
  assert.equal(laser.image.y, y_before_stale)

  // Server confirmation with matching reflected course glides without snapping backwards
  App.get_or_create_laser({
    id: 77,
    type: `charge`,
    username: `pilot`,
    x: 1500,
    y: 1590,
    vx: 0,
    vy: 4,
    rotation: 180,
    width: 32,
    height: 32,
    course_seq: 1,
  })

  assert.equal(laser.local_reflect_time, 0)
  assert.equal(laser.image.y, y_before_stale)

  // Unexpected direction changes (e.g. grazing or ship reflection) still snap immediately
  App.get_or_create_laser({
    id: 77,
    type: `charge`,
    username: `pilot`,
    x: 1505,
    y: 1592,
    vx: 1.37,
    vy: -3.76,
    rotation: 20,
    width: 32,
    height: 32,
    course_seq: 2,
  })

  assert.equal(laser.image.x, 1505)
  assert.equal(laser.image.y, 1592)
  assert.equal(laser.image.angle, 20)
})

test(`client simulates destroyed-warp reflections locally for straight, ripple, and spore lasers`, () => {
  let {App} = load_client()
  App.vars = {bg_width: 3000, bg_height: 3000, simulation_fps: 60, warp_size: 80}
  require(path.join(root, `public/js/shared/shared.js`))(null, App)
  App.copy_obj = (src, dst) => Object.assign(dst, src)

  let destroyed_warp = {number: 1, x: 1000, y: 1000, width: 80, height: 80, active: false, health: 0}
  let active_warp = {number: 2, x: 2000, y: 1000, width: 80, height: 80, active: true, health: 300}
  App.warps = [destroyed_warp, active_warp]

  // 1. Wide bomb hitting destroyed warp's left face near the top corner reflects horizontally, not vertically
  let bomb = {
    id: 80,
    type: `bomb`,
    username: `pilot`,
    x: 943,
    y: 965,
    target_x: 943,
    target_y: 965,
    vx: 4,
    vy: 0,
    rotation: 90,
    width: 60,
    height: 60,
    course_seq: 0,
    local_course_seq: 0,
    local_reflect_time: 0,
    last_server_update: Date.now(),
    is_static: () => false,
    image: {x: 943, y: 965, angle: 90},
  }

  // 2. Shot approaching an active warp is NOT reflected locally
  let active_shot = {
    id: 81,
    type: `single`,
    username: `pilot`,
    x: 1951,
    y: 1000,
    target_x: 1951,
    target_y: 1000,
    vx: 4,
    vy: 0,
    rotation: 90,
    width: 28,
    height: 28,
    course_seq: 0,
    local_course_seq: 0,
    local_reflect_time: 0,
    last_server_update: Date.now(),
    is_static: () => false,
    image: {x: 1951, y: 1000, angle: 90},
  }

  // 3. Ripple bolt reflects off a destroyed warp and updates its centerline and heading
  let ripple = {
    id: 82,
    type: `ripple`,
    username: `pilot`,
    x: 951,
    y: 1000,
    base_vx: 3.2,
    base_vy: 0,
    mode: 1,
    ripple_step: 0,
    max_distance: 155,
    rotation: 90,
    width: 26,
    height: 26,
    course_seq: 0,
    local_course_seq: 0,
    local_reflect_time: 0,
    last_server_update: Date.now(),
    distance: 0,
    is_static: () => false,
    image: {x: 951, y: 1000, angle: 90},
  }

  // 4. Spore reflects both base velocity and drift off a destroyed warp
  let rng = new App.SeededRNG(`spore_warp_test`)

  let spore = {
    id: 83,
    type: `spores`,
    username: `pilot`,
    x: 940,
    y: 1000,
    base_vx: 4,
    base_vy: 0,
    drift_vx: 1.5,
    drift_vy: 0,
    rng_state: rng.state,
    spore_step: 0,
    course_seq: 0,
    local_course_seq: 0,
    local_reflect_time: 0,
    spin_speed: 300,
    max_distance: 120,
    rotation: 0,
    width: 72,
    height: 72,
    last_server_update: Date.now(),
    distance: 0,
    is_static: () => false,
    image: {x: 940, y: 1000, angle: 0},
  }

  App.lasers = [bomb, active_shot, ripple, spore]
  App.move_lasers(1 / 60)

  assert.equal(bomb.vx, -4)
  assert.equal(bomb.vy, 0)
  assert.equal(bomb.rotation, 270)
  assert.ok(bomb.image.x <= (1000 - 40 - 15), `expected bomb snapped outside left face, got ${bomb.image.x}`)
  assert.equal(active_shot.vx, 4)

  // Ripple bounces after crossing x = 1000 - 40 - 6.5 = 953.5
  App.move_lasers(1 / 60)
  assert.equal(ripple.base_vx, -3.2)
  assert.ok(ripple.image.x <= (1000 - 40 - 6.5), `expected ripple outside left face, got ${ripple.image.x}`)

  // Spore crosses x = 1000 - 40 - 18 = 942 and flips both base and drift away from the warp
  App.move_lasers(1 / 60)
  assert.equal(spore.base_vx, -4)
  assert.ok(spore.sim_drift_vx <= 0, `expected spore drift heading outward, got ${spore.sim_drift_vx}`)
})

test(`on_warp_destroyed shows popup feed notification instead of chat message`, () => {
  let feed_calls = []
  let chat_calls = []
  let sounds = []
  let updated = 0

  let App = {
    vars: {warp_size: 80},
    ship: {username: `hero`},
    my_thing: (thing) => thing.username === `hero`,
    feed: (icon, parts, mine) => feed_calls.push({icon, parts, mine}),
    chat_msg: (args) => chat_calls.push(args),
    update_warps: () => { updated += 1 },
    nearby_sound: (x, y, fn) => fn(),
    play_audio: (name) => sounds.push(name),
  }

  let context = vm.createContext({App, performance: {now: () => 0}, Math})
  let source = fs.readFileSync(path.join(root, `public/js/main/warps.js`), `utf8`)
  vm.runInContext(source, context)
  App.update_warps = () => { updated += 1 }

  let warp = {name: `Warp 2`, x: 400, y: 500, active: false, health: 0}
  App.on_warp_destroyed({warps: [warp], warp, ship: {username: `hero`}})

  assert.equal(chat_calls.length, 0)
  assert.equal(feed_calls.length, 1)
  assert.equal(feed_calls[0].icon, `📡`)
  assert.deepEqual(JSON.parse(JSON.stringify(feed_calls[0].parts)), [`Warp 2 was DESTROYED by `, {uname: `hero`}])
  assert.equal(feed_calls[0].mine, true)
  assert.equal(updated, 1)
  assert.deepEqual(sounds, [`explosion`])

  App.on_warp_destroyed({warps: [warp], warp, ship: {username: `rival`}})
  assert.equal(feed_calls[1].mine, false)
})

test(`grazing safe-zone and warp reflections match across 60fps and 120fps steps`, () => {
  let {App: App60} = load_client()
  let {App: App120} = load_client()

  for (let App of [App60, App120]) {
    App.vars = {bg_width: 3000, bg_height: 3000, simulation_fps: 60, warp_size: 80}
    require(path.join(root, `public/js/shared/shared.js`))(null, App)
    App.safe_zone_center = {x: 1500, y: 1500}
    App.safe_zone_border_radius = 80
    App.warps = [{number: 1, x: 1000, y: 1000, width: 80, height: 80, active: false, health: 0}]
  }

  let make_pair = (props) => [App60, App120].map((App) => {
    let laser = {
      id: 1,
      username: `pilot`,
      course_seq: 0,
      local_course_seq: 0,
      local_reflect_time: 0,
      last_server_update: Date.now(),
      is_static: () => false,
      target_x: props.x,
      target_y: props.y,
      image: {x: props.x, y: props.y, angle: props.rotation},
      ...props,
    }

    App.lasers = [laser]
    return laser
  })

  // Grazing charge shot hitting the safe zone rim at an oblique angle
  let [z60, z120] = make_pair({type: `charge`, x: 1555, y: 1580, vx: 0, vy: -4, rotation: 0, width: 32, height: 32})

  for (let i = 0; i < 6; i++) {
    App60.move_lasers(1 / 60)
    App120.move_lasers(1 / 120)
    App120.move_lasers(1 / 120)
  }

  assert.equal(z60.local_course_seq, 1)
  assert.equal(z120.local_course_seq, 1)
  assert.ok(Math.abs(z60.rotation - z120.rotation) < 0.01, `angle drift: ${z60.rotation} vs ${z120.rotation}`)
  assert.ok(Math.hypot(z60.image.x - z120.image.x, z60.image.y - z120.image.y) < 0.05)

  // Straight laser hitting a destroyed warp at 60fps vs 120fps
  let [w60, w120] = make_pair({type: `single`, x: 945.5, y: 1000, vx: 4, vy: 0, rotation: 90, width: 28, height: 28})

  for (let i = 0; i < 5; i++) {
    App60.move_lasers(1 / 60)
    App120.move_lasers(1 / 120)
    App120.move_lasers(1 / 120)
  }

  assert.equal(w60.vx, -4)
  assert.equal(w120.vx, -4)
  assert.ok(Math.abs(w60.image.x - w120.image.x) < 0.05, `warp bounce x drift: ${w60.image.x} vs ${w120.image.x}`)

  // Spore resyncs its position even if predicted_match has identical velocity and course_seq (e.g. teleported)
  let rng = new App60.SeededRNG(`spore_pos_snap`)
  App60.copy_obj = (src, dst) => Object.assign(dst, src)

  let spore = {
    id: 99,
    type: `spores`,
    username: `pilot`,
    x: 940,
    y: 1000,
    base_vx: 4,
    base_vy: 0,
    drift_vx: 1,
    drift_vy: 0,
    rng_state: rng.state,
    spore_step: 5,
    course_seq: 0,
    local_course_seq: 1,
    local_reflect_time: Date.now(),
    sim_x: 940,
    sim_y: 1000,
    prev_sim_x: 936,
    prev_sim_y: 1000,
    sim_drift_vx: 1,
    sim_drift_vy: 0,
    sim_rng_state: rng.state,
    sim_spore_step: 6,
    sim_frac: 0,
    is_static: () => false,
    image: {x: 940, y: 1000, angle: 0},
  }

  App60.lasers = [spore]

  App60.get_or_create_laser({
    id: 99,
    type: `spores`,
    username: `pilot`,
    x: 2200,
    y: 2200,
    base_vx: 4,
    base_vy: 0,
    drift_vx: 1,
    drift_vy: 0,
    rng_state: rng.state,
    spore_step: 5,
    course_seq: 1,
  })

  assert.equal(spore.prev_sim_x, 2200)
  assert.equal(spore.prev_sim_y, 2200)
})

test(`trails emit drifting bio-mist, pollen motes, and pop bursts for spores`, () => {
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
    vars: {ship_width: 24, laser_width: 24, laser_height: 24},
    ships: [],
    lasers: [
      {
        type: `spores`,
        active: true,
        width: 32,
        height: 32,
        image: {x: 400, y: 400, angle: 0, visible: true},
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

  App.update_trails(0.08)
  let emitted = App.trail_particles.length
  assert.ok(emitted >= 2, `expected spore bio-mist and pollen motes, got ${emitted}`)
  let first = App.trail_particles[0]
  let start_x = first.sprite.x
  let start_y = first.sprite.y

  // Stalled spore stops piling up bio-particles, while existing particles continue drifting
  App.update_trails(0.08)
  assert.equal(App.trail_particles.length, emitted)
  assert.ok(Math.hypot(first.sprite.x - start_x, first.sprite.y - start_y) > 0)

  // Moving the spore resumes emission
  App.lasers[0].image.x += 12
  App.update_trails(0.08)
  assert.ok(App.trail_particles.length > emitted)

  // Pop burst spawns expanding bio-glow + 8 pollen motes
  let before_burst = App.trail_particles.length
  App.spawn_spore_burst(420, 400, 32)
  assert.equal(App.trail_particles.length, before_burst + 9)

  // Launch puff spawns nose bio-glow + 6 forward pollen motes
  let before_launch = App.trail_particles.length
  App.spawn_spore_launch(380, 400, 90, 32)
  assert.equal(App.trail_particles.length, before_launch + 7)

  // Aging past particle lifetime returns all sprites cleanly to the pool
  App.lasers[0].active = false

  for (let i = 0; i < 14; i++) {
    App.update_trails(0.1)
  }

  assert.equal(App.trail_particles.length, 0)
  assert.equal(App.trail_pool.length, added.length)
})

test(`spore lasers use animated spore_sheet, pulse organically, and burst on normal removal only`, () => {
  let {App} = load_client()
  let bursts = []
  let created_anim = null
  App.vars = {bg_width: 3000, bg_height: 3000, simulation_fps: 60, laser_width: 24}
  App.spore_sheet = {frames: [0, 1, 2, 3, 4, 5]}
  App.lasers = []
  App.add_to_stage = () => undefined
  App.spawn_spore_burst = (x, y, size) => bursts.push({x, y, size})
  App.normalize_angle = (a) => ((a % 360) + 360) % 360

  App.create_animation = (sheet, name) => {
    created_anim = {sheet, name}

    return {
      x: 0,
      y: 0,
      angle: 0,
      alpha: 1,
      visible: true,
      totalFrames: 6,
      texture: {width: 128, height: 128},
      scale: {
        x: 1,
        y: 1,
        set(sx, sy = sx) {
          this.x = sx
          this.y = sy
        },
      },
      gotoAndPlay() {},
      destroy() {},
    }
  }

  let spore_a = App.get_or_create_laser({
    id: 201,
    type: `spores`,
    username: `pilot`,
    x: 500,
    y: 500,
    vx: 4,
    vy: 0,
    rotation: 90,
    spin_speed: 300,
    width: 32,
    height: 32,
  })

  let spore_b = App.get_or_create_laser({
    id: 202,
    type: `spores`,
    username: `pilot`,
    x: 600,
    y: 600,
    vx: 4,
    vy: 0,
    rotation: 90,
    spin_speed: -280,
    width: 32,
    height: 32,
  })

  assert.equal(created_anim.sheet, App.spore_sheet)
  assert.equal(created_anim.name, `pulse`)
  assert.equal(spore_a.color, `original`)

  // Organic squish-breathe modulates scale smoothly on move_lasers
  App.move_lasers(1 / 60)
  assert.ok((spore_a.image.scale.x > 0) && (spore_a.image.scale.y > 0))
  assert.ok((spore_a.image.alpha >= 0.8) && (spore_a.image.alpha <= 1))

  // Normal removal triggers a bio-burst at the spore's drawn position
  App.update_lasers({lasers: [], removed_lasers: [201]})
  assert.equal(bursts.length, 1)
  assert.equal(bursts[0].size, 32)

  // Full snapshot drop (reconnect resync) stays silent
  App.update_lasers({lasers: [], full_lasers: true})
  assert.equal(bursts.length, 1)
  assert.equal(spore_b.active, false)
})

test(`multi-client spore parity: 60fps and lagged 144fps clients match server across free flight and seek arcs`, () => {
  let make_client = () => {
    let {App} = load_client()
    App.vars = {bg_width: 3000, bg_height: 3000, simulation_fps: 60, laser_width: 32}
    require(path.join(root, `public/js/shared/shared.js`))(null, App)
    App.copy_obj = (src, dst) => Object.assign(dst, src)
    App.lasers = []
    return App
  }

  let client_a = make_client()
  let client_b = make_client()
  let rng = new client_a.SeededRNG(`parity_spore`)
  let round2 = (n) => Math.round(n * 100) / 100
  let round3 = (n) => Math.round(n * 1000) / 1000

  let srv = {
    x: 1000,
    y: 1000,
    bvx: 0,
    bvy: -4.6,
    dvx: 1.1,
    dvy: 0,
    rng: rng.state,
    step: 0,
    seek_turn: 0,
    seeking: false,
  }

  let snap = () => ({
    id: 501,
    type: `spores`,
    username: `pilot`,
    x: round2(srv.x),
    y: round2(srv.y),
    base_vx: round3(srv.bvx),
    base_vy: round3(srv.bvy),
    drift_vx: round3(srv.dvx),
    drift_vy: round3(srv.dvy),
    rng_state: srv.rng,
    spore_step: srv.step,
    seek_turn: round3(srv.seek_turn),
    seeking: srv.seeking,
    course_seq: 0,
    spin_speed: 300,
    max_distance: 130,
    width: 32,
    height: 32,
    rotation: 0,
  })

  let spawn = snap()
  let spore_a = {...spawn, is_static: () => false, image: {x: spawn.x, y: spawn.y, angle: 0}}
  let spore_b = {...spawn, is_static: () => false, image: {x: spawn.x, y: spawn.y, angle: 0}}
  client_a.lasers = [spore_a]
  client_b.lasers = [spore_b]

  // Delayed delivery queue for Client B (3 server ticks = 50ms latency)
  let delayed_b = []

  // Run 50 server ticks: free flight (0..11), seek right (12..29), aligned straight (30..49)
  // Only transmit packets on the 2 seek_turn transitions (zero 20Hz spam in between)
  for (let t = 0; t < 50; t++) {
    let prev_turn = srv.seek_turn
    srv.seek_turn = (t >= 12) && (t < 30) ? 0.055 : 0
    srv.seeking = t >= 12

    let next = client_a.step_spore(srv.bvx, srv.bvy, srv.dvx, srv.dvy, srv.rng, srv.step, srv.seek_turn)
    srv.x += next.vx
    srv.y += next.vy
    srv.bvx = next.base_vx
    srv.bvy = next.base_vy
    srv.dvx = next.drift_vx
    srv.dvy = next.drift_vy
    srv.rng = next.rng_state
    srv.step = next.spore_step

    // Advance Client A at 60fps (1 frame per server tick)
    client_a.move_lasers(1 / 60)

    // Advance Client B at 120fps (2 frames per server tick)
    client_b.move_lasers(1 / 120)
    client_b.move_lasers(1 / 120)

    if (srv.seek_turn !== prev_turn) {
      let pkt = snap()
      client_a.get_or_create_laser(pkt)
      delayed_b.push({deliver_at: t + 3, pkt})
    }

    while (delayed_b.length && (delayed_b[0].deliver_at <= t)) {
      let {pkt} = delayed_b.shift()
      client_b.get_or_create_laser(pkt)
    }
  }

  let err_a = Math.hypot(spore_a.image.x - srv.x, spore_a.image.y - srv.y)
  let err_b = Math.hypot(spore_b.image.x - srv.x, spore_b.image.y - srv.y)
  let pair_err = Math.hypot(spore_a.image.x - spore_b.image.x, spore_a.image.y - spore_b.image.y)

  assert.ok(err_a < 0.25, `Client A diverged from server by ${err_a}px`)
  assert.ok(err_b < 0.25, `Client B (lagged 120fps) diverged from server by ${err_b}px`)
  assert.ok(pair_err < 0.25, `Client A and Client B diverged by ${pair_err}px`)
  assert.equal(spore_a.sim_rng_state, spore_b.sim_rng_state)
  assert.equal(spore_a.sim_spore_step, spore_b.sim_spore_step)
})
