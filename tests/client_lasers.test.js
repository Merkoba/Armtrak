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
