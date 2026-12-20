const crypto = require(`crypto`)
const fs = require(`fs`)
const path = require(`path`)
const process = require(`process`)
const {DatabaseSync} = require(`node:sqlite`)
const DEFAULT_BOARD = `main`
const DEFAULT_MAX_THREADS = 60
const DEFAULT_BUMP_LIMIT = 50
const DEFAULT_MAX_REPLIES = 200
const DEFAULT_MAX_SUBJECT = 100
const DEFAULT_MAX_BODY = 2000
const DEFAULT_COOLDOWN_SECONDS = 10
const DEFAULT_THREAD_COOLDOWN_SECONDS = 60
const DEFAULT_GRACE_SECONDS = 30
const DEFAULT_MAX_THREADS_PER_HOUR = 5
const DEFAULT_MAX_POSTS_PER_HOUR = 40
const MAX_BODY_LINES = 40
const HOUR_MS = 60 * 60 * 1000
const GLOBAL_THREAD_WINDOW_MS = 5 * 60 * 1000
const GLOBAL_THREAD_MAX = 10
const GLOBAL_POST_WINDOW_MS = 60 * 1000
const GLOBAL_POST_MAX = 30
const DUPLICATE_TTL_MS = 5 * 60 * 1000
const MAX_TRACKED_KEYS = 2000
const COOLDOWN_TTL_MS = 10 * 60 * 1000
const MAX_IMAGE_NAME = 200

// Invisible formatting, zero-width spaces, and BiDi override characters that can spoof empty or reversed text
const INVISIBLE_CHARS = /\u034F|[\u00AD\u061C\u180E\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/gu

// Combining diacritic runs (Zalgo text): cap to at most 2 combining marks per base character
const EXCESS_COMBINING = /(\p{Mn}{2})\p{Mn}+/gu

// Strip invisible/BiDi chars and clamp Zalgo combining marks on bounded raw text
function strip_abusive_unicode(text) {
  return text.replace(INVISIBLE_CHARS, ``).replace(EXCESS_COMBINING, `$1`)
}

// Clean single-line subject text for board threads
function clean_subject(value, max_length) {
  if (typeof value !== `string`) {
    return ``
  }

  // Slice before regex work so oversized payloads never spike CPU/memory
  let raw = strip_abusive_unicode(value.slice(0, max_length * 4))
  let text = raw.replace(/\p{Cc}/gu, ` `).trim().replace(/\s+/g, ` `)
  return text.slice(0, max_length).trim()
}

// Clean multi-line post body while keeping newlines and ">" for greentext/quotes
function clean_body(value, max_length) {
  if (typeof value !== `string`) {
    return ``
  }

  // Bound raw input first to avoid pathological allocation on huge strings
  let raw = strip_abusive_unicode(value.slice(0, max_length * 4))
  let text = raw.replace(/\r\n?/g, `\n`).replace(/\t/g, `  `)
  let lines = text.split(`\n`).map(line => line.replace(/\p{Cc}/gu, ``).trimEnd())
  text = lines.join(`\n`).trim().replace(/\n{3,}/g, `\n\n`)

  if (!text || !text.replace(/\u200D/g, ``).trim()) {
    return ``
  }

  let limited = text.split(`\n`)

  if (limited.length > MAX_BODY_LINES) {
    text = limited.slice(0, MAX_BODY_LINES).join(`\n`).trim()
  }

  return text.slice(0, max_length).trim()
}

// Name of a placed image sent by a client (its file name), empty when it isn't usable
function clean_image_name(value) {
  if (typeof value !== `string`) {
    return ``
  }

  let name = value.trim()
  return name.length <= MAX_IMAGE_NAME ? name : ``
}

// Normalized digest used purely in memory to block copy-paste spam floods
function body_digest(body) {
  let norm = String(body || ``).toLowerCase().replace(/\s+/g, ` `).trim()
  return crypto.createHash(`sha256`).update(norm).digest(`hex`).slice(0, 24)
}

// Convert a SQLite post row into a plain object safe for JSON serialization
function format_post(row) {
  return {
    id: Number(row.id),
    board: String(row.board),
    thread_id: row.thread_id === null ? null : Number(row.thread_id),
    subject: String(row.subject || ``),
    body: String(row.body || ``),
    sage: Boolean(row.sage),
    created_at: Number(row.created_at),
    bumped_at: Number(row.bumped_at),
    reply_count: Number(row.reply_count || 0),

    // Name of the placed image this thread is about, empty for normal threads and replies
    image: String(row.image || ``),
  }
}

// Format a wait duration in ms into a compact human string like "45s" or "2m 10s"
function format_wait(ms) {
  let total = Math.max(1, Math.ceil(ms / 1000))
  let mins = Math.floor(total / 60)
  let secs = total % 60
  return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`
}

// Parse a numeric vars.json value safely, falling back on missing/NaN/out-of-range values
function num_var(value, fallback, min = 0) {
  if ((value === undefined) || (value === null) || (value === ``)) {
    return fallback
  }

  let n = Number(value)
  return Number.isFinite(n) && (n >= min) ? n : fallback
}

module.exports = (io, App) => {
  let db = null
  let stmts = null
  let exit_hook_added = false
  let post_cooldowns = new Map()
  let thread_cooldowns = new Map()
  let hourly_posts = new Map()
  let hourly_threads = new Map()
  let recent_owner_hashes = new Map()
  let recent_thread_hashes = new Map()
  let global_post_times = []
  let global_thread_times = []

  function board_config() {
    let vars = App.vars || {}

    return {
      max_threads: num_var(vars.board_max_threads, DEFAULT_MAX_THREADS, 1),
      bump_limit: num_var(vars.board_bump_limit, DEFAULT_BUMP_LIMIT, 1),
      max_replies: num_var(vars.board_max_replies, DEFAULT_MAX_REPLIES, 1),
      max_subject: num_var(vars.board_max_subject_length, DEFAULT_MAX_SUBJECT, 1),
      max_body: num_var(vars.board_max_body_length, DEFAULT_MAX_BODY, 1),
      cooldown_ms: num_var(vars.board_cooldown_seconds, DEFAULT_COOLDOWN_SECONDS, 0) * 1000,
      thread_cooldown_ms: num_var(vars.board_thread_cooldown_seconds, DEFAULT_THREAD_COOLDOWN_SECONDS, 0) * 1000,
      grace_ms: num_var(vars.board_grace_seconds, DEFAULT_GRACE_SECONDS, 0) * 1000,
      max_threads_per_hour: num_var(vars.board_max_threads_per_hour, DEFAULT_MAX_THREADS_PER_HOUR, 0),
      max_posts_per_hour: num_var(vars.board_max_posts_per_hour, DEFAULT_MAX_POSTS_PER_HOUR, 0),
    }
  }

  // Run a synchronous SQLite write inside an immediate transaction so counts stay exact
  function run_tx(fn) {
    db.exec(`BEGIN IMMEDIATE`)

    try {
      let result = fn()
      db.exec(`COMMIT`)
      return result
    }
    catch (err) {
      try {
        db.exec(`ROLLBACK`)
      }
      catch {
        // Ignore rollback failure when transaction is already inactive
      }

      throw err
    }
  }

  // Open data/board.db (or App.board_db_path in tests) and prepare statements
  App.init_board = (db_path) => {
    if (db) {
      return db
    }

    let target = db_path || App.board_db_path || path.join(__dirname, `../data/board.db`)

    if (target !== `:memory:`) {
      fs.mkdirSync(path.dirname(target), {recursive: true})
    }

    db = new DatabaseSync(target)
    db.exec(`PRAGMA busy_timeout = 3000`)

    if (target !== `:memory:`) {
      db.exec(`PRAGMA journal_mode = WAL`)
    }

    db.exec(`PRAGMA foreign_keys = ON`)

    db.exec(`
      CREATE TABLE IF NOT EXISTS posts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        board TEXT NOT NULL DEFAULT 'main',
        thread_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
        subject TEXT NOT NULL DEFAULT '',
        body TEXT NOT NULL,
        sage INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        bumped_at INTEGER NOT NULL,
        reply_count INTEGER NOT NULL DEFAULT 0,
        image TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_posts_catalog
        ON posts (board, bumped_at DESC)
        WHERE thread_id IS NULL;
      CREATE INDEX IF NOT EXISTS idx_posts_thread
        ON posts (thread_id, id ASC)
        WHERE thread_id IS NOT NULL;
    `)

    // Databases made before image threads existed lack the column that links a thread to its image
    let columns = db.prepare(`PRAGMA table_info(posts)`).all().map(col => col.name)

    if (!columns.includes(`image`)) {
      db.exec(`ALTER TABLE posts ADD COLUMN image TEXT`)
    }

    // One thread per image at most
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_posts_image
        ON posts (image)
        WHERE image IS NOT NULL;
    `)

    stmts = {
      list_threads: db.prepare(`
        SELECT id, board, thread_id, subject, body, sage, created_at, bumped_at, reply_count, image
        FROM posts
        WHERE board = ? AND thread_id IS NULL
        ORDER BY bumped_at DESC, id DESC
      `),
      get_post: db.prepare(`
        SELECT id, board, thread_id, subject, body, sage, created_at, bumped_at, reply_count, image
        FROM posts
        WHERE id = ?
      `),
      list_replies: db.prepare(`
        SELECT id, board, thread_id, subject, body, sage, created_at, bumped_at, reply_count, image
        FROM posts
        WHERE thread_id = ?
        ORDER BY id ASC
      `),
      insert_thread: db.prepare(`
        INSERT INTO posts (board, thread_id, subject, body, sage, created_at, bumped_at, reply_count)
        VALUES (?, NULL, ?, ?, 0, ?, ?, 0)
      `),
      insert_reply: db.prepare(`
        INSERT INTO posts (board, thread_id, subject, body, sage, created_at, bumped_at, reply_count)
        VALUES (?, ?, '', ?, ?, ?, ?, 0)
      `),
      get_image_thread: db.prepare(`
        SELECT id, board, thread_id, subject, body, sage, created_at, bumped_at, reply_count, image
        FROM posts
        WHERE image = ? AND thread_id IS NULL
      `),
      list_image_threads: db.prepare(`
        SELECT id, image, reply_count
        FROM posts
        WHERE board = ? AND image IS NOT NULL AND thread_id IS NULL
      `),
      insert_image_thread: db.prepare(`
        INSERT INTO posts (board, thread_id, subject, body, sage, created_at, bumped_at, reply_count, image)
        VALUES (?, NULL, ?, '', 0, ?, ?, 0, ?)
      `),
      update_thread_bump: db.prepare(`
        UPDATE posts
        SET reply_count = reply_count + 1, bumped_at = ?
        WHERE id = ? AND thread_id IS NULL
      `),
      update_thread_sage: db.prepare(`
        UPDATE posts
        SET reply_count = reply_count + 1
        WHERE id = ? AND thread_id IS NULL
      `),
      decrement_reply_count: db.prepare(`
        UPDATE posts
        SET reply_count = MAX(0, reply_count - 1)
        WHERE id = ? AND thread_id IS NULL
      `),
      delete_post: db.prepare(`
        DELETE FROM posts WHERE id = ?
      `),
      clear_board: db.prepare(`
        DELETE FROM posts WHERE board = ?
      `),
      prune_threads: db.prepare(`
        SELECT id
        FROM posts
        WHERE board = ? AND thread_id IS NULL AND image IS NULL
        ORDER BY bumped_at DESC, id DESC
        LIMIT -1 OFFSET ?
      `),
      latest_id: db.prepare(`
        SELECT COALESCE(MAX(id), 0) AS max_id
        FROM posts
        WHERE board = ? AND sage = 0
      `),
      thread_count: db.prepare(`
        SELECT COUNT(*) AS count
        FROM posts
        WHERE board = ? AND thread_id IS NULL
      `),
    }

    if (!exit_hook_added) {
      exit_hook_added = true

      process.on(`exit`, () => {
        App.close_board()
      })
    }

    return db
  }

  // Close the SQLite database cleanly (used in tests and shutdown)
  App.close_board = () => {
    if (db) {
      db.close()
      db = null
      stmts = null
    }
  }

  function ensure_board() {
    if (!db) {
      App.init_board()
    }
  }

  // Track both session ID and non-loopback IP in memory so clearing cookies or opening
  // extra tabs cannot bypass cooldowns, while SQLite posts themselves stay nameless
  function owner_keys(socket) {
    if (!socket) {
      return [`anon`]
    }

    let keys = []
    let sid = socket.request?.sessionID

    if (sid) {
      keys.push(`sid:${sid}`)
    }

    let ip = socket.ak_ip

    if (ip && !(App.is_loopback_ip && App.is_loopback_ip(ip))) {
      keys.push(`ip:${ip}`)
    }

    if (!keys.length) {
      keys.push(`sock:${socket.id || `anon`}`)
    }

    return keys
  }

  function sweep_timestamp_map(map, now, ttl) {
    if (map.size < MAX_TRACKED_KEYS) {
      return
    }

    for (let [key, date] of map) {
      if ((now - date) > ttl) {
        map.delete(key)
      }
    }

    // Hard cap oldest entries so a high-cardinality IP burst can't grow memory unbounded
    while (map.size >= MAX_TRACKED_KEYS) {
      map.delete(map.keys().next().value)
    }
  }

  function sweep_window_map(map, now, window_ms) {
    if (map.size < MAX_TRACKED_KEYS) {
      return
    }

    let cutoff = now - window_ms

    for (let [key, list] of map) {
      let kept = list.filter(ts => ts > cutoff)

      if (kept.length) {
        map.set(key, kept)
      }
      else {
        map.delete(key)
      }
    }

    while (map.size >= MAX_TRACKED_KEYS) {
      map.delete(map.keys().next().value)
    }
  }

  function check_cooldown(keys, map, ms, now) {
    if (!ms) {
      return 0
    }

    let max_left = 0

    for (let key of keys) {
      let last = map.get(key) || 0
      let left = (last + ms) - now

      if (left > max_left) {
        max_left = left
      }
    }

    return max_left
  }

  function mark_cooldown(keys, map, now) {
    sweep_timestamp_map(map, now, COOLDOWN_TTL_MS)

    for (let key of keys) {
      map.set(key, now)
    }
  }

  // Check per-owner rolling window count (returns wait ms until oldest entry expires, or 0)
  function check_window_limit(keys, map, max_count, window_ms, now) {
    if (!max_count) {
      return 0
    }

    let cutoff = now - window_ms
    let max_wait = 0

    for (let key of keys) {
      let list = map.get(key)

      if (!list) {
        continue
      }

      let active = list.filter(ts => ts > cutoff)
      map.set(key, active)

      if (active.length >= max_count) {
        let wait = (active[0] + window_ms) - now

        if (wait > max_wait) {
          max_wait = wait
        }
      }
    }

    return max_wait
  }

  function mark_window(keys, map, window_ms, now) {
    let cutoff = now - window_ms
    sweep_window_map(map, now, window_ms)

    for (let key of keys) {
      let list = map.get(key) || []
      let active = list.filter(ts => ts > cutoff)
      active.push(now)
      map.set(key, active)
    }
  }

  function check_global_limit(list, max_count, window_ms, now) {
    let cutoff = now - window_ms

    while (list.length && (list[0] <= cutoff)) {
      list.shift()
    }

    if (list.length >= max_count) {
      return Math.max(1000, (list[0] + window_ms) - now)
    }

    return 0
  }

  // Check whether this normalized body was already posted recently by the same owner or as a thread OP
  function is_duplicate_post(keys, digest, is_thread, now) {
    if (is_thread) {
      let prev_thread = recent_thread_hashes.get(digest)

      if (prev_thread && ((now - prev_thread) < DUPLICATE_TTL_MS)) {
        return true
      }
    }

    for (let key of keys) {
      let prev = recent_owner_hashes.get(`${key}:${digest}`)

      if (prev && ((now - prev) < DUPLICATE_TTL_MS)) {
        return true
      }
    }

    return false
  }

  function mark_post_digest(keys, digest, is_thread, now) {
    sweep_timestamp_map(recent_owner_hashes, now, DUPLICATE_TTL_MS)
    sweep_timestamp_map(recent_thread_hashes, now, DUPLICATE_TTL_MS)

    if (is_thread) {
      recent_thread_hashes.set(digest, now)
    }

    for (let key of keys) {
      recent_owner_hashes.set(`${key}:${digest}`, now)
    }
  }

  // Remaining ms before a brand-new player may post on the board, 0 if allowed
  function board_grace_left(socket, grace_ms, now) {
    if (!grace_ms || !socket || socket.ak_admin || !socket.ak_first_seen) {
      return 0
    }

    return Math.max(0, (socket.ak_first_seen + grace_ms) - now)
  }

  // Run all anti-spam checks for a socket before inserting a thread or reply
  function check_post_allowed(socket, body, is_thread, cfg) {
    if (socket?.ak_admin) {
      return {ok: true, keys: [], digest: ``}
    }

    let now = Date.now()
    let grace = board_grace_left(socket, cfg.grace_ms, now)

    if (grace > 0) {
      return {ok: false, error: `New players can post on the board in ${format_wait(grace)}`}
    }

    let keys = owner_keys(socket)
    let cooldown = check_cooldown(keys, post_cooldowns, cfg.cooldown_ms, now)

    if (is_thread) {
      cooldown = Math.max(cooldown, check_cooldown(keys, thread_cooldowns, cfg.thread_cooldown_ms, now))
    }

    if (cooldown > 0) {
      let action = is_thread ? `starting another thread` : `posting again`
      return {ok: false, error: `Wait ${format_wait(cooldown)} before ${action}`}
    }

    let hourly_post_wait = check_window_limit(keys, hourly_posts, cfg.max_posts_per_hour, HOUR_MS, now)

    if (hourly_post_wait > 0) {
      return {ok: false, error: `Hourly post limit reached, try again in ${format_wait(hourly_post_wait)}`}
    }

    if (is_thread) {
      let hourly_thread_wait = check_window_limit(keys, hourly_threads, cfg.max_threads_per_hour, HOUR_MS, now)

      if (hourly_thread_wait > 0) {
        return {ok: false, error: `Hourly thread limit reached, try again in ${format_wait(hourly_thread_wait)}`}
      }
    }

    let global_post_wait = check_global_limit(global_post_times, GLOBAL_POST_MAX, GLOBAL_POST_WINDOW_MS, now)

    if (global_post_wait > 0) {
      return {ok: false, error: `The board is busy, try again in ${format_wait(global_post_wait)}`}
    }

    if (is_thread) {
      let global_thread_wait = check_global_limit(global_thread_times, GLOBAL_THREAD_MAX, GLOBAL_THREAD_WINDOW_MS, now)

      if (global_thread_wait > 0) {
        return {ok: false, error: `Too many new threads right now, try again in ${format_wait(global_thread_wait)}`}
      }
    }

    let digest = body_digest(body)

    if (is_duplicate_post(keys, digest, is_thread, now)) {
      return {ok: false, error: `Duplicate post detected, write something new`}
    }

    return {ok: true, keys, digest}
  }

  function record_post_limits(socket, keys, digest, is_thread) {
    if (socket?.ak_admin) {
      return
    }

    let now = Date.now()
    mark_cooldown(keys, post_cooldowns, now)
    mark_window(keys, hourly_posts, HOUR_MS, now)
    global_post_times.push(now)

    if (is_thread) {
      mark_cooldown(keys, thread_cooldowns, now)
      mark_window(keys, hourly_threads, HOUR_MS, now)
      global_thread_times.push(now)
    }

    mark_post_digest(keys, digest, is_thread, now)
  }

  // Latest post id on the board, used for client unread indicators on join
  App.board_latest_id = (board = DEFAULT_BOARD) => {
    ensure_board()
    let row = stmts.latest_id.get(board)
    return row ? Number(row.max_id) : 0
  }

  // Total active threads on the board
  App.board_thread_count = (board = DEFAULT_BOARD) => {
    ensure_board()
    let row = stmts.thread_count.get(board)
    return row ? Number(row.count) : 0
  }

  // List all active threads ordered by latest bump
  App.board_list_threads = (board = DEFAULT_BOARD) => {
    ensure_board()
    return stmts.list_threads.all(board).map(format_post)
  }

  // Fetch one thread OP and all its replies in chronological order
  App.board_get_thread = (id) => {
    ensure_board()
    let num = Number(id)

    if (!Number.isSafeInteger(num) || (num <= 0)) {
      return null
    }

    let row = stmts.get_post.get(num)

    if (!row) {
      return null
    }

    // If asked for a reply id, resolve to its parent thread OP
    let op_row = row.thread_id === null ? row : stmts.get_post.get(row.thread_id)

    if (!op_row) {
      return null
    }

    let replies = stmts.list_replies.all(op_row.id).map(format_post)
    return {thread: format_post(op_row), replies}
  }

  // Remove the oldest unbumped threads past board_max_threads and return their ids.
  // Image threads are left out of this: they are capped by the number of placed images and
  // go away with them. Counting them would let anyone push normal threads out of the catalog
  // by commenting on images, which isn't held back by the thread limits
  function prune_old_threads(board, max_threads) {
    let stale = stmts.prune_threads.all(board, max_threads)
    let pruned = []

    for (let row of stale) {
      let id = Number(row.id)
      stmts.delete_post.run(id)
      pruned.push(id)
    }

    return pruned
  }

  // Create a new anonymous thread, prune overflow threads, and return the OP
  App.board_create_thread = (data, board = DEFAULT_BOARD) => {
    ensure_board()
    let cfg = board_config()
    let subject = clean_subject(data?.subject || ``, cfg.max_subject)
    let body = clean_body(data?.body || ``, cfg.max_body)

    if (!body) {
      return {ok: false, error: `Message can't be empty`}
    }

    let now = Date.now()

    return run_tx(() => {
      let res = stmts.insert_thread.run(board, subject, body, now, now)
      let id = Number(res.lastInsertRowid)
      let thread = format_post(stmts.get_post.get(id))
      let pruned = prune_old_threads(board, cfg.max_threads)
      return {ok: true, thread, pruned}
    })
  }

  // Insert a reply under a thread OP row, bumping it unless saged or at bump limit.
  // Must run inside a transaction so the reply and the OP's counters stay in step
  function add_reply(op_row, body, sage, cfg, now) {
    let thread_id = Number(op_row.id)

    if (Number(op_row.reply_count) >= cfg.max_replies) {
      return {ok: false, error: `This thread reached the reply limit (${cfg.max_replies})`}
    }

    let can_bump = !sage && (Number(op_row.reply_count) < cfg.bump_limit)
    let res = stmts.insert_reply.run(op_row.board, thread_id, body, sage ? 1 : 0, now, now)

    if (can_bump) {
      stmts.update_thread_bump.run(now, thread_id)
    }
    else {
      stmts.update_thread_sage.run(thread_id)
    }

    let post = format_post(stmts.get_post.get(Number(res.lastInsertRowid)))
    let updated_op = format_post(stmts.get_post.get(thread_id))

    return {
      ok: true,
      post,
      thread: updated_op,
      bumped: can_bump,
    }
  }

  // Append an anonymous reply to a thread, bumping it unless saged or at bump limit
  App.board_create_reply = (data) => {
    ensure_board()
    let cfg = board_config()
    let thread_id = Number(data?.thread_id)

    if (!Number.isSafeInteger(thread_id) || (thread_id <= 0)) {
      return {ok: false, error: `Invalid thread`}
    }

    let body = clean_body(data?.body || ``, cfg.max_body)

    if (!body) {
      return {ok: false, error: `Reply can't be empty`}
    }

    let sage = Boolean(data?.sage)
    let now = Date.now()

    return run_tx(() => {
      let op_row = stmts.get_post.get(thread_id)

      if (!op_row || (op_row.thread_id !== null)) {
        return {ok: false, error: `Thread not found`}
      }

      return add_reply(op_row, body, sage, cfg, now)
    })
  }

  // Comment on a placed image. Its thread only starts existing with the first comment, so
  // images nobody talks about don't fill the catalog. The OP is generated here (the image's
  // title as subject, no body) and the comment becomes the first reply. `image` is the
  // placed image, which has to still be on the map
  App.board_reply_to_image = (name, data, image = null, board = DEFAULT_BOARD) => {
    ensure_board()
    let cfg = board_config()
    let image_name = clean_image_name(name)

    if (!image_name) {
      return {ok: false, error: `Invalid image`}
    }

    if (!image) {
      return {ok: false, error: `That image is no longer on the map`}
    }

    let body = clean_body(data?.body || ``, cfg.max_body)

    if (!body) {
      return {ok: false, error: `Reply can't be empty`}
    }

    let sage = Boolean(data?.sage)
    let now = Date.now()

    return run_tx(() => {
      let op_row = stmts.get_image_thread.get(image_name)
      let created = false

      if (!op_row) {
        let subject = clean_subject(image.title || ``, cfg.max_subject)
        let res = stmts.insert_image_thread.run(board, subject, now, now, image_name)
        op_row = stmts.get_post.get(Number(res.lastInsertRowid))
        created = true
      }

      let result = add_reply(op_row, body, sage, cfg, now)
      return {...result, created}
    })
  }

  // The thread of every image that has one, keyed by image name, so clients can show
  // reply counts on the map without loading the catalog
  App.board_image_threads = (board = DEFAULT_BOARD) => {
    ensure_board()
    let threads = {}

    for (let row of stmts.list_image_threads.all(board)) {
      threads[String(row.image)] = {id: Number(row.id), reply_count: Number(row.reply_count)}
    }

    return threads
  }

  // Delete the threads whose image is no longer on the map, whatever removed it (covered,
  // replaced, over the cap, taken down or cleared). Called whenever the placed images change,
  // so a thread never outlives its image. Returns the deleted thread ids
  App.board_sync_image_threads = (board = DEFAULT_BOARD) => {
    ensure_board()
    let placed = new Set((App.images || []).map(image => image.name))
    let removed = []

    for (let row of stmts.list_image_threads.all(board)) {
      if (!placed.has(String(row.image)) && App.board_remove_post(row.id)) {
        removed.push(Number(row.id))
      }
    }

    return removed
  }

  // Delete a single post or an entire thread (if id is an OP)
  App.board_remove_post = (id) => {
    ensure_board()
    let num = Number(id)

    if (!Number.isSafeInteger(num) || (num <= 0)) {
      return null
    }

    let info = run_tx(() => {
      let row = stmts.get_post.get(num)

      if (!row) {
        return null
      }

      let is_thread = row.thread_id === null
      let thread_id = is_thread ? Number(row.id) : Number(row.thread_id)
      stmts.delete_post.run(num)
      let reply_count = 0

      if (!is_thread) {
        stmts.decrement_reply_count.run(thread_id)
        let op_row = stmts.get_post.get(thread_id)
        reply_count = op_row ? Number(op_row.reply_count) : 0
      }

      return {id: num, thread_id, is_thread, reply_count}
    })

    if (!info) {
      return null
    }

    App.emit_all(`update`, {
      type: `board_deleted`,
      ...info,
    })

    return info
  }

  // Wipe every post on the board and notify connected clients
  App.board_clear = (board = DEFAULT_BOARD) => {
    ensure_board()
    let res = stmts.clear_board.run(board)

    App.emit_all(`update`, {
      type: `board_cleared`,
      board,
    })

    return Number(res.changes || 0)
  }

  // Socket handler: send catalog list to requesting player
  App.on_board_list = (socket) => {
    try {
      let cfg = board_config()
      let threads = App.board_list_threads(DEFAULT_BOARD)

      App.emit(socket, `update`, {
        type: `board_list`,
        threads,
        bump_limit: cfg.bump_limit,
        max_replies: cfg.max_replies,
        max_subject: cfg.max_subject,
        max_body: cfg.max_body,
      })
    }
    catch (err) {
      console.error(`Board list failed:`, err.message)
      App.emit(socket, `update`, {type: `board_error`, scope: `list`, message: `Failed to load board`})
    }
  }

  // Socket handler: send one thread and all its replies
  App.on_board_thread = (socket, data) => {
    try {
      let cfg = board_config()
      let found = App.board_get_thread(data?.id)

      if (!found) {
        App.emit(socket, `update`, {
          type: `board_error`,
          scope: `thread`,
          thread_id: Number(data?.id) || 0,
          message: `Thread not found`,
        })

        return
      }

      App.emit(socket, `update`, {
        type: `board_thread`,
        thread: found.thread,
        replies: found.replies,
        bump_limit: cfg.bump_limit,
        max_replies: cfg.max_replies,
      })
    }
    catch (err) {
      console.error(`Board thread load failed:`, err.message)
      App.emit(socket, `update`, {type: `board_error`, scope: `thread`, message: `Failed to load thread`})
    }
  }

  // Socket handler: create a new anonymous thread
  App.on_board_create_thread = (socket, data) => {
    try {
      let cfg = board_config()
      let body = clean_body(data?.body || ``, cfg.max_body)

      if (!body) {
        App.emit(socket, `update`, {
          type: `board_error`,
          scope: `create`,
          message: `Message can't be empty`,
        })

        return
      }

      let check = check_post_allowed(socket, body, true, cfg)

      if (!check.ok) {
        App.emit(socket, `update`, {
          type: `board_error`,
          scope: `create`,
          message: check.error,
        })

        return
      }

      let result = App.board_create_thread(data, DEFAULT_BOARD)

      if (!result.ok) {
        App.emit(socket, `update`, {
          type: `board_error`,
          scope: `create`,
          message: result.error,
        })

        return
      }

      record_post_limits(socket, check.keys, check.digest, true)

      App.emit_all(`update`, {
        type: `board_new_thread`,
        thread: result.thread,
        pruned: result.pruned,
      })

      App.emit(socket, `update`, {
        type: `board_created`,
        thread: result.thread,
      })
    }
    catch (err) {
      console.error(`Board create thread failed:`, err.message)
      App.emit(socket, `update`, {type: `board_error`, scope: `create`, message: `Failed to create thread`})
    }
  }

  // Socket handler: create a reply in an existing thread
  App.on_board_reply = (socket, data) => {
    try {
      let cfg = board_config()
      let body = clean_body(data?.body || ``, cfg.max_body)

      if (!body) {
        App.emit(socket, `update`, {
          type: `board_error`,
          scope: `reply`,
          thread_id: Number(data?.thread_id) || 0,
          message: `Reply can't be empty`,
        })

        return
      }

      let check = check_post_allowed(socket, body, false, cfg)

      if (!check.ok) {
        App.emit(socket, `update`, {
          type: `board_error`,
          scope: `reply`,
          thread_id: Number(data?.thread_id) || 0,
          message: check.error,
        })

        return
      }

      let image_name = clean_image_name(data?.image)
      let result

      // Sent from an image that had no thread yet when the player started writing
      if (image_name) {
        let image = (App.images || []).find(img => img.name === image_name)
        result = App.board_reply_to_image(image_name, data, image)
      }
      else {
        result = App.board_create_reply(data)
      }

      if (!result.ok) {
        App.emit(socket, `update`, {
          type: `board_error`,
          scope: `reply`,
          thread_id: Number(data?.thread_id) || 0,
          message: result.error,
        })

        return
      }

      record_post_limits(socket, check.keys, check.digest, false)

      if (result.created) {
        App.emit_all(`update`, {
          type: `board_new_thread`,
          thread: result.thread,
          pruned: [],
        })
      }

      App.emit_all(`update`, {
        type: `board_new_reply`,
        thread_id: result.thread.id,
        post: result.post,
        reply_count: result.thread.reply_count,
        bumped_at: result.thread.bumped_at,
        bumped: result.bumped,
      })

      App.emit(socket, `update`, {
        type: `board_replied`,
        thread_id: result.thread.id,
        post: result.post,
      })
    }
    catch (err) {
      console.error(`Board reply failed:`, err.message)
      App.emit(socket, `update`, {type: `board_error`, scope: `reply`, message: `Failed to post reply`})
    }
  }

  // Socket handler: admin delete of a post or thread from the board UI
  App.on_board_delete = (socket, data) => {
    if (!socket.ak_admin) {
      return
    }

    try {
      let removed = App.board_remove_post(data?.id)

      if (!removed) {
        App.emit(socket, `update`, {
          type: `board_error`,
          scope: `admin`,
          message: `Post not found`,
        })

        return
      }

      let kind = removed.is_thread ? `thread` : `post`
      let actor = socket.ak_ship ? socket.ak_ship.username : `admin`
      console.info(`Admin command by ${actor}: rmpost ${removed.id} (${kind})`)
    }
    catch (err) {
      console.error(`Board delete failed:`, err.message)
      App.emit(socket, `update`, {type: `board_error`, scope: `admin`, message: `Failed to delete post`})
    }
  }
}
