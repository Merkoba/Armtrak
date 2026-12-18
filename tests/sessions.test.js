// Session store: only players who joined get the long TTL and are saved across restarts
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const fs = require(`fs`)
const os = require(`os`)
const path = require(`path`)
const {root} = require(`./helpers/game`)
const {MapStore} = require(path.join(root, `app.js`))
const HOUR = 60 * 60 * 1000

// A store that never touches data/sessions.json. The file is set after creating it,
// so the store's own save timer and exit hook stay off
function make_store(t) {
  let dir = fs.mkdtempSync(path.join(os.tmpdir(), `armtrak_sessions_`))
  let store = new MapStore({ttl: 86400, empty_ttl: 3600})
  store.file = path.join(dir, `sessions.json`)

  t.after(() => {
    fs.rmSync(dir, {recursive: true, force: true})
  })

  return store
}

// How long from now a stored session lasts, in hours
function hours_left(store, sid) {
  return (store.sessions.get(sid).expires - Date.now()) / HOUR
}

test(`a session that only watched expires soon, one that joined lasts the full day`, (t) => {
  let store = make_store(t)
  let cookie = {originalMaxAge: 86400000}
  store.set(`visitor`, {cookie})
  store.set(`spectator`, {cookie, ak_first_seen: Date.now()})
  store.set(`player`, {cookie, ak_first_seen: Date.now(), ak_ids: [3], ak_joined: true})
  assert.ok(hours_left(store, `visitor`) <= 1)
  assert.ok(hours_left(store, `spectator`) <= 1, `connecting a socket alone must not earn the full TTL`)
  assert.ok(hours_left(store, `player`) > 23)
})

test(`only joined sessions are saved, without their ship ids, and they load back as joined`, (t) => {
  let store = make_store(t)
  let cookie = {originalMaxAge: 86400000}
  let first_seen = Date.now() - 5000
  store.set(`spectator`, {cookie, ak_first_seen: Date.now()})
  store.set(`player`, {cookie, ak_first_seen: first_seen, ak_ids: [3, 4], ak_joined: true})
  store.save()
  let saved = JSON.parse(fs.readFileSync(store.file, `utf8`))
  assert.deepEqual(saved.map(item => item.sid), [`player`])

  let loaded = new MapStore({ttl: 86400, empty_ttl: 3600})
  loaded.file = store.file
  loaded.load()
  assert.equal(loaded.sessions.size, 1)
  let session

  loaded.get(`player`, (err, data) => {
    session = data
  })

  assert.equal(session.ak_first_seen, first_seen)
  assert.equal(session.ak_joined, true)
  assert.equal(session.ak_ids, undefined, `ship ids restart with the process`)
})

test(`sessions saved before ak_joined existed still count as players after loading`, (t) => {
  let store = make_store(t)
  let data = JSON.stringify({cookie: {originalMaxAge: 86400000}, ak_first_seen: 123})
  fs.writeFileSync(store.file, JSON.stringify([{sid: `old`, data, expires: Date.now() + HOUR}]))
  store.load()
  let session

  store.get(`old`, (err, value) => {
    session = value
  })

  assert.equal(session.ak_first_seen, 123)

  // Saving it again (a reconnect does) keeps it for the full day and in the file
  store.set(`old`, session)
  assert.ok(hours_left(store, `old`) > 23)
  store.save()
  assert.equal(JSON.parse(fs.readFileSync(store.file, `utf8`)).length, 1)
})
