const fs = require(`fs`)
const path = require(`path`)
const process = require(`process`)
const {DatabaseSync} = require(`node:sqlite`)

// What is tracked, each is the best a pilot did in a single life. `min` keeps
// trivial values (the first kill on a new server) from counting as a record
const RECORDS = [
  {key: `streak`, min: 3},
  {key: `warps`, min: 2},
  {key: `upgrades`, min: 5},
  {key: `kamikaze`, min: 2},
]

// Each record is kept twice: the best ever, and the best of the current day (UTC)
const SCOPES = [`all`, `day`]

module.exports = (io, App) => {
  let db = null
  let stmts = null
  let exit_hook_added = false

  // scope -> key -> {value, username, date}
  let cache = {all: {}, day: {}}
  let cache_day = ``

  // The current day as YYYY-MM-DD (UTC), daily records belong to one of these
  function today() {
    return new Date(Date.now()).toISOString().slice(0, 10)
  }

  // Open data/records.db (or App.records_db_path in tests) and load what's saved
  App.init_records = (db_path) => {
    if (db) {
      return db
    }

    let target = db_path || App.records_db_path || path.join(__dirname, `../data/records.db`)

    if (target !== `:memory:`) {
      fs.mkdirSync(path.dirname(target), {recursive: true})
    }

    db = new DatabaseSync(target)
    db.exec(`PRAGMA busy_timeout = 3000`)

    if (target !== `:memory:`) {
      db.exec(`PRAGMA journal_mode = WAL`)
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS records (
        scope TEXT NOT NULL,
        key TEXT NOT NULL,
        value INTEGER NOT NULL,
        username TEXT NOT NULL,
        date INTEGER NOT NULL,
        day TEXT NOT NULL,
        PRIMARY KEY (scope, key)
      );
    `)

    stmts = {
      all: db.prepare(`SELECT scope, key, value, username, date, day FROM records`),
      upsert: db.prepare(`
        INSERT INTO records (scope, key, value, username, date, day)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (scope, key) DO UPDATE SET
          value = excluded.value,
          username = excluded.username,
          date = excluded.date,
          day = excluded.day
      `),
      clear_scope: db.prepare(`DELETE FROM records WHERE scope = ?`),
      clear: db.prepare(`DELETE FROM records`),
    }

    cache = {all: {}, day: {}}
    cache_day = today()

    for (let row of stmts.all.all()) {
      let known = SCOPES.includes(row.scope) && RECORDS.some(def => def.key === row.key)

      // Daily records saved on an earlier day are over
      if (!known || ((row.scope === `day`) && (row.day !== cache_day))) {
        continue
      }

      cache[row.scope][row.key] = {
        value: Number(row.value),
        username: String(row.username),
        date: Number(row.date),
      }
    }

    if (!exit_hook_added) {
      exit_hook_added = true

      process.on(`exit`, () => {
        App.close_records()
      })
    }

    return db
  }

  // Close the database cleanly (used in tests and shutdown)
  App.close_records = () => {
    if (db) {
      db.close()
      db = null
      stmts = null
    }
  }

  // Start a new set of daily records once the day changes. Returns true if it did
  function roll_day() {
    let now_day = today()

    if (now_day === cache_day) {
      return false
    }

    cache_day = now_day
    cache.day = {}
    stmts.clear_scope.run(`day`)
    return true
  }

  // Every record as a flat list for clients: {scope, key, value, username, date}
  App.public_records = () => {
    if (!db) {
      return []
    }

    roll_day()
    let list = []

    for (let scope of SCOPES) {
      for (let def of RECORDS) {
        let record = cache[scope][def.key]

        if (record) {
          list.push({scope, key: def.key, ...record})
        }
      }
    }

    return list
  }

  // Called whenever a ship's count for `key` goes up in its current life. Saves it when
  // it beats the all-time or daily best, and tells everyone. A pilot extending their own
  // record keeps updating it, but it's only announced once per life (per scope), or a
  // long streak would announce every single kill
  App.check_record = (ship, key, value) => {
    let def = RECORDS.find(item => item.key === key)

    // Bots fight each other all day in an empty arena, records are for pilots.
    // A ship that already left (its deadly warp can still score) doesn't count either
    if (!db || !def || !ship || ship.is_bot || !App.ships.includes(ship)) {
      return
    }

    if (!Number.isFinite(value) || (value < def.min)) {
      return
    }

    roll_day()
    let now = Date.now()
    let beaten = []

    for (let scope of SCOPES) {
      let current = cache[scope][key]

      if (current && (value <= current.value)) {
        continue
      }

      cache[scope][key] = {value, username: ship.username, date: now}
      stmts.upsert.run(scope, key, value, ship.username, now, cache_day)
      beaten.push(scope)
    }

    if (!beaten.length) {
      return
    }

    if (!ship.record_marks) {
      ship.record_marks = {}
    }

    let fresh = beaten.filter(scope => !ship.record_marks[`${scope}:${key}`])

    for (let scope of fresh) {
      ship.record_marks[`${scope}:${key}`] = true
    }

    // The all-time record is the bigger news when both fall at once
    let announce = fresh.length ? {scope: fresh[0], key, value, username: ship.username} : null

    App.emit_all(`update`, {
      type: `records`,
      records: App.public_records(),
      announce,
    })
  }

  // Wipe every record and tell connected clients (admin command)
  App.clear_records = () => {
    if (!db) {
      return
    }

    stmts.clear.run()
    cache = {all: {}, day: {}}

    for (let ship of App.ships) {
      ship.record_marks = {}
    }

    App.emit_all(`update`, {
      type: `records`,
      records: [],
      announce: null,
    })
  }
}
