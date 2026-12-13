// Anonymous SQLite textboard: threads, replies, bump/sage, bump & reply limits,
// rolling pruning, post deletion cascades, cooldowns, and admin controls
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const path = require(`path`)
const {root} = require(`./helpers/game`)
const real_now = Date.now

// Build an isolated in-memory board instance with a controllable fake clock
function create_board(t, overrides = {}) {
  let clock = {now: 1e12}
  let events = []
  Date.now = () => clock.now

  let App = {
    board_db_path: `:memory:`,
    vars: {
      board_max_threads: 5,
      board_bump_limit: 3,
      board_max_replies: 5,
      board_max_subject_length: 100,
      board_max_body_length: 500,
      board_cooldown_seconds: 10,
      board_thread_cooldown_seconds: 30,
      board_grace_seconds: 0,
      board_max_threads_per_hour: 5,
      board_max_posts_per_hour: 40,
      ...overrides,
    },
    is_loopback_ip(ip) {
      return (ip === `::1`) || String(ip || ``).startsWith(`127.`)
    },
    emit_all(what, obj) {
      events.push({to: `all`, type: obj.type, data: obj})
    },
    emit(socket, what, obj) {
      events.push({to: socket.id || `sock`, type: obj.type, data: obj})
    },
  }

  require(path.join(root, `sockets`, `board.js`))({}, App)
  App.init_board(`:memory:`)

  if (t) {
    t.after(() => {
      App.close_board()
      Date.now = real_now
    })
  }

  return {App, clock, events}
}

function make_socket(id, admin = false, ip = `203.0.113.10`, first_seen = 0) {
  return {
    id,
    ak_admin: admin,
    ak_ip: ip,
    ak_first_seen: first_seen,
    ak_ship: {username: `Pilot`},
    request: {sessionID: `sess_${id}`},
  }
}

test(`threads and replies share sequential ids and preserve greentext`, (t) => {
  let {App, clock} = create_board(t)
  let t1 = App.board_create_thread({
    subject: `  First   thread \n`,
    body: `>be me\r\n>flying in space\n\n\n\nstill here`,
  })

  assert.equal(t1.ok, true)
  assert.equal(t1.thread.id, 1)
  assert.equal(t1.thread.subject, `First thread`)
  assert.equal(t1.thread.body, `>be me\n>flying in space\n\nstill here`)
  assert.equal(t1.thread.thread_id, null)
  assert.equal(`username` in t1.thread, false)

  clock.now += 1000
  let r1 = App.board_create_reply({thread_id: 1, body: `>>1\n>nice`})
  assert.equal(r1.ok, true)
  assert.equal(r1.post.id, 2)
  assert.equal(r1.post.thread_id, 1)

  clock.now += 1000
  let t2 = App.board_create_thread({subject: ``, body: `Second thread`})
  assert.equal(t2.ok, true)
  assert.equal(t2.thread.id, 3)

  // Looking up by reply id resolves its parent thread and replies
  let fetched = App.board_get_thread(2)
  assert.equal(fetched.thread.id, 1)
  assert.equal(fetched.replies.length, 1)
  assert.equal(fetched.replies[0].id, 2)
})

test(`replies bump threads unless saged or past bump limit, and stop at max_replies`, (t) => {
  let {App, clock} = create_board(t, {board_bump_limit: 2, board_max_replies: 3})
  let t1 = App.board_create_thread({body: `Thread one`})
  clock.now += 1000
  let t2 = App.board_create_thread({body: `Thread two`})

  // Catalog starts newest first: t2, t1
  assert.deepEqual(App.board_list_threads().map(x => x.id), [t2.thread.id, t1.thread.id])

  // Sage reply to t1 increments reply_count without bumping it over t2
  clock.now += 1000
  let saged = App.board_create_reply({thread_id: t1.thread.id, body: `quiet reply`, sage: true})
  assert.equal(saged.ok, true)
  assert.equal(saged.bumped, false)
  assert.equal(saged.post.sage, true)
  assert.equal(saged.thread.reply_count, 1)
  assert.deepEqual(App.board_list_threads().map(x => x.id), [t2.thread.id, t1.thread.id])

  // Normal reply bumps t1 above t2 (reply_count was 1 < bump_limit 2)
  clock.now += 1000
  let bumped = App.board_create_reply({thread_id: t1.thread.id, body: `bump!`})
  assert.equal(bumped.ok, true)
  assert.equal(bumped.bumped, true)
  assert.equal(bumped.thread.reply_count, 2)
  assert.deepEqual(App.board_list_threads().map(x => x.id), [t1.thread.id, t2.thread.id])

  // Reply to t2 moves t2 back to top
  clock.now += 1000
  App.board_create_reply({thread_id: t2.thread.id, body: `t2 bump`})
  assert.deepEqual(App.board_list_threads().map(x => x.id), [t2.thread.id, t1.thread.id])

  // Third reply to t1 is at bump_limit (2), so it posts without bumping
  clock.now += 1000
  let past_bump = App.board_create_reply({thread_id: t1.thread.id, body: `over bump limit`})
  assert.equal(past_bump.ok, true)
  assert.equal(past_bump.bumped, false)
  assert.equal(past_bump.thread.reply_count, 3)
  assert.deepEqual(App.board_list_threads().map(x => x.id), [t2.thread.id, t1.thread.id])

  // Fourth reply hits max_replies (3) and is rejected
  clock.now += 1000
  let capped = App.board_create_reply({thread_id: t1.thread.id, body: `too many`})
  assert.equal(capped.ok, false)
  assert.match(capped.error, /reply limit/)
})

test(`creating threads past board_max_threads prunes the oldest unbumped thread`, (t) => {
  let {App, clock} = create_board(t, {board_max_threads: 3})
  let t1 = App.board_create_thread({body: `one`})
  clock.now += 1000
  let t2 = App.board_create_thread({body: `two`})
  clock.now += 1000
  let t3 = App.board_create_thread({body: `three`})

  // Bump t1 so t2 becomes the oldest unbumped thread
  clock.now += 1000
  App.board_create_reply({thread_id: t1.thread.id, body: `keep alive`})

  clock.now += 1000
  let t4 = App.board_create_thread({body: `four`})
  assert.deepEqual(t4.pruned, [t2.thread.id])
  assert.equal(App.board_get_thread(t2.thread.id), null)
  assert.deepEqual(App.board_list_threads().map(x => x.id), [t4.thread.id, t1.thread.id, t3.thread.id])
})

test(`deleting replies updates count, deleting OP cascades, and ids are never reused`, (t) => {
  let {App, events} = create_board(t)
  let t1 = App.board_create_thread({body: `op`})
  let r1 = App.board_create_reply({thread_id: t1.thread.id, body: `reply 1`})
  let r2 = App.board_create_reply({thread_id: t1.thread.id, body: `reply 2`})

  let del_r = App.board_remove_post(r1.post.id)
  assert.deepEqual(del_r, {id: r1.post.id, thread_id: t1.thread.id, is_thread: false, reply_count: 1})
  assert.equal(App.board_get_thread(t1.thread.id).replies.length, 1)

  let del_op = App.board_remove_post(t1.thread.id)
  assert.equal(del_op.is_thread, true)
  assert.equal(App.board_get_thread(t1.thread.id), null)
  assert.equal(App.board_get_thread(r2.post.id), null)

  // AUTOINCREMENT guarantees the next post id advances past deleted ids
  let next = App.board_create_thread({body: `fresh`})
  assert.ok(next.thread.id > r2.post.id)
  assert.ok(events.some(e => (e.type === `board_deleted`) && (e.data.id === t1.thread.id)))

  let cleared = App.board_clear()
  assert.equal(cleared, 1)
  assert.equal(App.board_thread_count(), 0)
  assert.ok(events.some(e => e.type === `board_cleared`))
})

test(`socket handlers enforce cooldowns for players and exempt admins`, (t) => {
  let {App, clock, events} = create_board(t, {board_cooldown_seconds: 10, board_thread_cooldown_seconds: 30})
  let player = make_socket(`p1`, false)
  let admin = make_socket(`a1`, true)

  App.on_board_create_thread(player, {subject: `Hi`, body: `Hello board`})
  assert.ok(events.some(e => (e.to === `p1`) && (e.type === `board_created`)))

  // Second thread immediately is rejected by cooldown
  events.length = 0
  App.on_board_create_thread(player, {body: `Spam`})
  assert.equal(events.length, 1)
  assert.equal(events[0].type, `board_error`)
  assert.equal(events[0].data.scope, `create`)

  // Reply is also blocked for 10s, then allowed
  events.length = 0
  App.on_board_reply(player, {thread_id: 1, body: `Too soon`})
  assert.equal(events[0].type, `board_error`)

  clock.now += 10000
  events.length = 0
  App.on_board_reply(player, {thread_id: 1, body: `Now ok`})
  assert.ok(events.some(e => (e.to === `p1`) && (e.type === `board_replied`)))

  // Non-admin delete is ignored; admin can post without cooldown and delete
  App.on_board_delete(player, {id: 1})
  assert.notEqual(App.board_get_thread(1), null)

  App.on_board_create_thread(admin, {body: `Admin 1`})
  App.on_board_create_thread(admin, {body: `Admin 2`})
  assert.equal(App.board_thread_count(), 3)

  App.on_board_delete(admin, {id: 1})
  assert.equal(App.board_get_thread(1), null)
})

test(`anti-spam blocks cookie-clearing IP bypass, grace period, duplicates, and hourly caps`, (t) => {
  let {App, clock, events} = create_board(t, {
    board_grace_seconds: 30,
    board_cooldown_seconds: 10,
    board_thread_cooldown_seconds: 60,
    board_max_threads_per_hour: 2,
    board_max_posts_per_hour: 3,
  })

  // Brand-new session must wait out board_grace_seconds
  let newbie = make_socket(`n1`, false, `198.51.100.1`, clock.now)
  App.on_board_create_thread(newbie, {body: `too early`})
  assert.equal(events.at(-1).type, `board_error`)
  assert.match(events.at(-1).data.message, /New players/)

  // Admin skips grace period
  let admin = make_socket(`adm`, true, `198.51.100.2`, clock.now)
  App.on_board_create_thread(admin, {body: `admin ok`})
  assert.equal(App.board_thread_count(), 1)

  // After grace elapses, newbie can post
  clock.now += 31000
  events.length = 0
  App.on_board_create_thread(newbie, {body: `First real thread`})
  assert.ok(events.some(e => e.type === `board_created`))

  // Clearing cookies (new sessionID) from the SAME IP still hits the thread cooldown
  let alt_tab = make_socket(`n2`, false, `198.51.100.1`, clock.now - 60000)
  events.length = 0
  App.on_board_create_thread(alt_tab, {body: `Sneaky alt thread`})
  assert.equal(events.at(-1).type, `board_error`)
  assert.match(events.at(-1).data.message, /Wait/)

  // Duplicate thread OP is blocked even from a completely different IP
  let other_ip = make_socket(`o1`, false, `198.51.100.99`, clock.now - 60000)
  events.length = 0
  App.on_board_create_thread(other_ip, {body: `  first   REAL thread `})
  assert.equal(events.at(-1).type, `board_error`)
  assert.match(events.at(-1).data.message, /Duplicate/)

  // After thread cooldown, second unique thread succeeds; third hits hourly thread cap (2)
  clock.now += 61000
  events.length = 0
  App.on_board_create_thread(newbie, {body: `Second unique thread`})
  assert.ok(events.some(e => e.type === `board_created`))

  clock.now += 61000
  events.length = 0
  App.on_board_create_thread(newbie, {body: `Third thread over cap`})
  assert.equal(events.at(-1).type, `board_error`)
  assert.match(events.at(-1).data.message, /Hourly thread limit/)

  // Third total post (a reply) succeeds; fourth post hits hourly post cap (3)
  events.length = 0
  App.on_board_reply(newbie, {thread_id: 1, body: `One reply`})
  assert.ok(events.some(e => e.type === `board_replied`))

  clock.now += 11000
  events.length = 0
  App.on_board_reply(newbie, {thread_id: 1, body: `Second reply over cap`})
  assert.equal(events.at(-1).type, `board_error`)
  assert.match(events.at(-1).data.message, /Hourly post limit/)
})

test(`sanitization rejects invisible-only posts, strips BiDi overrides, clamps Zalgo, and caps size`, (t) => {
  let {App} = create_board(t, {board_max_body_length: 120, board_max_subject_length: 40})

  // Zero-width and BiDi-only body is rejected as empty
  let blank = App.board_create_thread({body: `\u200B\u202E\uFEFF   \n\u200D`})
  assert.equal(blank.ok, false)

  // BiDi overrides stripped and Zalgo combining marks clamped to at most 2 per char
  let zalgo = `a${`\u0301`.repeat(25)}b\u202Etest`
  let cleaned = App.board_create_thread({subject: `sub\u202Eject`, body: zalgo})
  assert.equal(cleaned.ok, true)
  assert.equal(cleaned.thread.subject, `subject`)
  assert.equal(cleaned.thread.body, `a\u0301\u0301btest`)

  // Massive payload and excessive newlines are cleanly bounded
  let huge = Array.from({length: 80}, (_, i) => `line ${i}`).join(`\n`) + `x`.repeat(10000)
  let bounded = App.board_create_thread({body: huge})
  assert.equal(bounded.ok, true)
  assert.ok(bounded.thread.body.length <= 120)
  assert.ok(bounded.thread.body.split(`\n`).length <= 40)
})

test(`global flood guard stops multi-IP thread storms from wiping the catalog`, (t) => {
  let {App, events} = create_board(t, {board_max_threads: 30})

  for (let i = 1; i <= 10; i++) {
    let sock = make_socket(`bot_${i}`, false, `198.51.100.${i}`)
    App.on_board_create_thread(sock, {body: `Distributed thread ${i}`})
  }

  assert.equal(App.board_thread_count(), 10)

  events.length = 0
  let eleventh = make_socket(`bot_11`, false, `198.51.100.11`)
  App.on_board_create_thread(eleventh, {body: `Distributed thread 11`})
  assert.equal(events.at(-1).type, `board_error`)
  assert.match(events.at(-1).data.message, /Too many new threads/)
  assert.equal(App.board_thread_count(), 10)
})

test(`handles unsafe integer ids, invalid vars.json config, and preserves compound emoji`, (t) => {
  let {App} = create_board(t, {board_cooldown_seconds: `not-a-number`, board_max_body_length: -5})

  // Unsafe huge integers, floats, negatives, and NaN are rejected cleanly without throwing
  assert.equal(App.board_get_thread(1e20), null)
  assert.equal(App.board_get_thread(1.5), null)
  assert.equal(App.board_get_thread(-3), null)
  assert.equal(App.board_remove_post(1e20), null)
  assert.equal(App.board_create_reply({thread_id: 1e20, body: `hi`}).ok, false)

  // Compound ZWJ emoji stays intact while ZWJ-only post is rejected
  let emoji = App.board_create_thread({body: `space 👨‍🚀 vibe`})
  assert.equal(emoji.ok, true)
  assert.equal(emoji.thread.body, `space 👨‍🚀 vibe`)
  assert.equal(App.board_create_thread({body: `\u200D\u200D`}).ok, false)
})

