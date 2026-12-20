const crypto = require(`crypto`)
const fs = require(`fs`)
const path = require(`path`)
const SECOND = 1000
const YOUTUBE_SEARCH_TIMEOUT = 8000
const YOUTUBE_CACHE_TTL = 10 * 60 * 1000
const YOUTUBE_CACHE_MAX = 100

// Fallback defaults when vars.json omits a media limit key (e.g. unit tests)
const DEFAULT_YOUTUBE_LOCK = 60
const DEFAULT_YOUTUBE_COOLDOWN = 120
const DEFAULT_IMAGE_BURST = 3
const DEFAULT_IMAGE_REFILL = 30
const DEFAULT_MAX_IMAGES_PER_PLAYER = 8
const DEFAULT_IMAGE_COVER_PERCENT = 70
const DEFAULT_BG_SIZE = 3000
const COVER_EPSILON = 1e-9
const RENDER_DIR = path.join(__dirname, `../public/images/render`)

// Tier thresholds and solo/global pacing
const BUSY_HUMANS = 6
const SOLO_IMAGE_BURST = 5
const SOLO_IMAGE_REFILL_MS = 10 * SECOND
const GLOBAL_IMAGE_BURST = 5
const GLOBAL_IMAGE_REFILL_MS = 6 * SECOND
const MAX_SELF_OVERRIDES = 1
const MEDIA_CLEANUP_INTERVAL = 10 * 60 * SECOND
const MEDIA_ENTRY_STALE = 30 * 60 * SECOND

// How many results the pickers get
const IMAGE_RESULTS = 12
const YOUTUBE_RESULTS = 8

// Longest image title kept, they're saved and sent to every client
const MAX_IMAGE_TITLE = 100

// YouTube video ids are always 11 of these characters
const YOUTUBE_ID = /^[a-zA-Z0-9_-]{11}$/

// Read pixel dimensions from PNG, JPEG, GIF, or WebP headers for legacy saved images missing width/height
function read_image_dimensions(file_path) {
  let buf

  try {
    buf = fs.readFileSync(file_path)
  }
  catch {
    return null
  }

  // PNG: 8-byte signature followed by IHDR chunk with width/height at offsets 16 and 20
  if ((buf.length >= 24) &&
    (buf[0] === 0x89) && (buf[1] === 0x50) && (buf[2] === 0x4E) && (buf[3] === 0x47) &&
    (buf[4] === 0x0D) && (buf[5] === 0x0A) && (buf[6] === 0x1A) && (buf[7] === 0x0A) &&
    (buf.subarray(12, 16).toString(`ascii`) === `IHDR`)) {
    let width = buf.readUInt32BE(16)
    let height = buf.readUInt32BE(20)
    return (width > 0) && (height > 0) ? {width, height} : null
  }

  // JPEG: scan marker segments until a Start Of Frame (SOF0..SOF15, excluding DHT/JPG/DAC)
  if ((buf.length >= 2) && (buf[0] === 0xFF) && (buf[1] === 0xD8)) {
    let offset = 2

    while (offset < buf.length) {
      if (buf[offset] !== 0xFF) {
        return null
      }

      while ((offset < buf.length) && (buf[offset] === 0xFF)) {
        offset += 1
      }

      if (offset >= buf.length) {
        return null
      }

      let marker = buf[offset]
      offset += 1

      // Standalone markers without a length field
      if ((marker === 0xD8) || (marker === 0xD9) || (marker === 0x01) || ((marker >= 0xD0) && (marker <= 0xD7))) {
        continue
      }

      // Start Of Scan marks compressed data; dimensions must have appeared earlier
      if ((marker === 0xDA) || ((offset + 2) > buf.length)) {
        return null
      }

      let seg_len = buf.readUInt16BE(offset)

      if (seg_len < 2) {
        return null
      }

      let is_sof = (marker >= 0xC0) && (marker <= 0xCF) &&
        (marker !== 0xC4) && (marker !== 0xC8) && (marker !== 0xCC)

      if (is_sof) {
        if ((offset + 7) > buf.length) {
          return null
        }

        let height = buf.readUInt16BE(offset + 3)
        let width = buf.readUInt16BE(offset + 5)
        return (width > 0) && (height > 0) ? {width, height} : null
      }

      offset += seg_len
    }

    return null
  }

  // GIF: "GIF87a" or "GIF89a" with little-endian width/height at offsets 6 and 8
  if ((buf.length >= 10) &&
    ((buf.subarray(0, 6).toString(`ascii`) === `GIF87a`) || (buf.subarray(0, 6).toString(`ascii`) === `GIF89a`))) {
    let width = buf.readUInt16LE(6)
    let height = buf.readUInt16LE(8)
    return (width > 0) && (height > 0) ? {width, height} : null
  }

  // WebP: RIFF....WEBP followed by VP8X, VP8L, or VP8 chunk
  if ((buf.length >= 30) &&
    (buf.subarray(0, 4).toString(`ascii`) === `RIFF`) &&
    (buf.subarray(8, 12).toString(`ascii`) === `WEBP`)) {
    let chunk = buf.subarray(12, 16).toString(`ascii`)

    if (chunk === `VP8X`) {
      let width = 1 + buf.readUIntLE(24, 3)
      let height = 1 + buf.readUIntLE(27, 3)
      return (width > 0) && (height > 0) ? {width, height} : null
    }

    if ((chunk === `VP8L`) && (buf[20] === 0x2F)) {
      let bits = buf.readUInt32LE(21)
      let width = (bits & 0x3FFF) + 1
      let height = ((bits >> 14) & 0x3FFF) + 1
      return (width > 0) && (height > 0) ? {width, height} : null
    }

    if (chunk === `VP8 `) {
      let width = buf.readUInt16LE(26) & 0x3FFF
      let height = buf.readUInt16LE(28) & 0x3FFF
      return (width > 0) && (height > 0) ? {width, height} : null
    }
  }

  return null
}

module.exports = (io, App) => {
  // YouTube search key -> {date, videos}
  App.youtube_cache = new Map()

  // Owner key -> {tokens, date, last} for image placements
  App.image_buckets = new Map()

  // Owner key -> {date} for last successful YouTube play
  App.youtube_cooldowns = new Map()

  // Server-wide image pacing bucket so bursts from many players don't swamp Sharp/clients
  App.global_image_bucket = {tokens: GLOBAL_IMAGE_BURST, date: Date.now()}

  // Drop old per-owner entries so long-running servers don't accumulate stale keys
  let cleanup_timer = setInterval(() => {
    let now = Date.now()

    for (let [key, entry] of App.image_buckets) {
      if ((now - entry.last) > MEDIA_ENTRY_STALE) {
        App.image_buckets.delete(key)
      }
    }

    for (let [key, entry] of App.youtube_cooldowns) {
      if ((now - entry.date) > MEDIA_ENTRY_STALE) {
        App.youtube_cooldowns.delete(key)
      }
    }
  }, MEDIA_CLEANUP_INTERVAL)

  if (cleanup_timer.unref) {
    cleanup_timer.unref()
  }

  // Format a remaining duration in ms as "42s" or "1m 15s"
  App.format_wait = (ms) => {
    let total = Math.max(1, Math.ceil(ms / SECOND))
    let mins = Math.floor(total / 60)
    let secs = total % 60
    return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`
  }

  // Parse YouTube ISO-8601 duration (e.g. "PT3M45S") into whole seconds; 0 if unknown/live
  App.parse_iso_duration = (iso) => {
    if (typeof iso !== `string`) {
      return 0
    }

    let match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/)

    if (!match) {
      return 0
    }

    let hours = Number(match[1]) || 0
    let mins = Number(match[2]) || 0
    let secs = Number(match[3]) || 0
    return (hours * 3600) + (mins * 60) + secs
  }

  // Number of connected human players (bots don't care about music or image clutter)
  App.human_count = () => {
    if (!Array.isArray(App.ships)) {
      return 0
    }

    let count = 0

    for (let ship of App.ships) {
      if (!ship.is_bot) {
        count += 1
      }
    }

    return count
  }

  // Read a numeric media config var, preserving explicit 0 as disabled
  function read_media_var(name, fallback) {
    if (App.vars && (App.vars[name] !== undefined)) {
      let val = Number(App.vars[name])
      return Number.isFinite(val) && (val >= 0) ? val : fallback
    }

    return fallback
  }

  // Effective YouTube and image limits scaled by active human count:
  // solo (<=1) is relaxed, 2-5 uses vars.json defaults, 6+ tightens up to keep order
  App.get_media_limits = () => {
    let humans = App.human_count()
    let base_lock = read_media_var(`youtube_lock_seconds`, DEFAULT_YOUTUBE_LOCK) * SECOND
    let base_yt_cd = read_media_var(`youtube_cooldown_seconds`, DEFAULT_YOUTUBE_COOLDOWN) * SECOND
    let base_burst = read_media_var(`image_burst`, DEFAULT_IMAGE_BURST)
    let base_refill = read_media_var(`image_refill_seconds`, DEFAULT_IMAGE_REFILL) * SECOND
    let base_per_player = read_media_var(`max_images_per_player`, DEFAULT_MAX_IMAGES_PER_PLAYER)

    if (humans <= 1) {
      return {
        humans,
        youtube_lock_ms: 0,
        youtube_cooldown_ms: 0,
        image_burst: base_burst > 0 ? Math.max(base_burst, SOLO_IMAGE_BURST) : 0,
        image_refill_ms: base_refill > 0 ? Math.min(base_refill, SOLO_IMAGE_REFILL_MS) : 0,
        max_images_per_player: 0,
      }
    }

    if (humans >= BUSY_HUMANS) {
      return {
        humans,
        youtube_lock_ms: Math.round(base_lock * 1.5),
        youtube_cooldown_ms: Math.round(base_yt_cd * 1.5),
        image_burst: base_burst > 0 ? Math.max(1, base_burst - 1) : 0,
        image_refill_ms: Math.round(base_refill * 1.5),
        max_images_per_player: base_per_player > 0 ? Math.max(1, Math.round(base_per_player * 0.75)) : 0,
      }
    }

    return {
      humans,
      youtube_lock_ms: base_lock,
      youtube_cooldown_ms: base_yt_cd,
      image_burst: base_burst,
      image_refill_ms: base_refill,
      max_images_per_player: base_per_player,
    }
  }

  // Stable opaque owner key for a player (hashed session id so reloads/tabs share limits
  // without ever exposing raw session cookies; falls back to IP or ship id in tests)
  App.media_owner_key = (socket) => {
    let sid = socket?.request?.sessionID || socket?.ak_session_id

    if (sid) {
      let hash = crypto.createHash(`sha256`).update(String(sid)).digest(`hex`).slice(0, 16)
      return `s:${hash}`
    }

    let ip = socket?.ak_ip

    if (ip && (!App.is_loopback_ip || !App.is_loopback_ip(ip))) {
      return `ip:${ip}`
    }

    return `ship:${socket?.ak_ship?.id || socket?.id || `anon`}`
  }

  // Strip server-only ownership fields before sending image data to clients
  App.public_image = (image) => {
    if (!image) {
      return image
    }

    let {owner, ...pub} = image
    return pub
  }

  // Strip server-only ownership/override fields before sending YouTube data to clients
  App.public_youtube = (yt) => {
    if (!yt) {
      return yt
    }

    let {owner, self_overrides, ...pub} = yt
    return pub
  }

  // Refill and return this owner's image token bucket
  App.get_image_bucket = (owner, limits, now = Date.now()) => {
    let burst = limits.image_burst
    let refill_ms = limits.image_refill_ms
    let bucket = App.image_buckets.get(owner)

    if (!bucket) {
      bucket = {tokens: burst, date: now, last: now}
      App.image_buckets.set(owner, bucket)
      return bucket
    }

    if ((burst > 0) && (refill_ms > 0)) {
      let gained = (now - bucket.date) / refill_ms
      bucket.tokens = Math.min(burst, bucket.tokens + gained)
    }
    else {
      bucket.tokens = burst
    }

    bucket.date = now
    return bucket
  }

  // Refill and return the server-wide image pacing bucket
  App.get_global_image_bucket = (now = Date.now()) => {
    let bucket = App.global_image_bucket
    let gained = (now - bucket.date) / GLOBAL_IMAGE_REFILL_MS
    bucket.tokens = Math.min(GLOBAL_IMAGE_BURST, bucket.tokens + gained)
    bucket.date = now
    return bucket
  }

  // Check and reserve an image placement slot (per-owner + global). Refunds on failure
  App.try_reserve_image = (socket) => {
    let owner = App.media_owner_key(socket)

    if (!socket || socket.ak_admin) {
      return {ok: true, owner, spent: false, global_spent: false, is_admin: Boolean(socket?.ak_admin)}
    }

    let now = Date.now()
    let limits = App.get_media_limits()
    let spent = false
    let global_spent = false

    if ((limits.image_burst > 0) && (limits.image_refill_ms > 0)) {
      let bucket = App.get_image_bucket(owner, limits, now)

      if (bucket.tokens < 1) {
        let wait_ms = Math.ceil((1 - bucket.tokens) * limits.image_refill_ms)
        App.emit_media_state(socket)

        return {
          ok: false,
          wait_ms,
          message: `Wait ${App.format_wait(wait_ms)} before placing another image`,
        }
      }

      if (limits.humans > 1) {
        let global = App.get_global_image_bucket(now)

        if (global.tokens < 1) {
          let wait_ms = Math.ceil((1 - global.tokens) * GLOBAL_IMAGE_REFILL_MS)

          return {
            ok: false,
            wait_ms,
            message: `Lots of images right now, try again in ${App.format_wait(wait_ms)}`,
          }
        }

        global.tokens -= 1
        global_spent = true
      }

      bucket.tokens -= 1
      bucket.last = now
      spent = true
    }

    App.emit_media_state(socket)
    return {ok: true, owner, spent, global_spent, is_admin: false}
  }

  // Refund a reserved image slot when search, upload, or download fails
  App.refund_image_slot = (owner, opts = {}) => {
    let now = Date.now()
    let limits = App.get_media_limits()

    if (opts.spent && owner && (limits.image_burst > 0)) {
      let bucket = App.get_image_bucket(owner, limits, now)
      bucket.tokens = Math.min(limits.image_burst, bucket.tokens + 1)
    }

    if (opts.global_spent) {
      let global = App.get_global_image_bucket(now)
      global.tokens = Math.min(GLOBAL_IMAGE_BURST, global.tokens + 1)
    }

    if (opts.socket) {
      App.emit_media_state(opts.socket)
    }
  }

  // Whether the current song has already finished based on its known duration
  App.youtube_song_ended = (yt, now = Date.now()) => {
    if (!yt || !(yt.duration > 0) || !yt.date) {
      return false
    }

    return now >= (yt.date + (yt.duration * SECOND))
  }

  // Remaining ms of the current song's lock window, capped to the song's duration if known
  App.youtube_lock_left = (yt, limits, now = Date.now()) => {
    if (!yt || !yt.date || !(limits.youtube_lock_ms > 0)) {
      return 0
    }

    let lock_ms = yt.duration > 0
      ? Math.min(limits.youtube_lock_ms, yt.duration * SECOND)
      : limits.youtube_lock_ms

    return Math.max(0, (yt.date + lock_ms) - now)
  }

  // Check whether this socket may change the current YouTube song right now
  App.check_youtube_allowed = (socket) => {
    if (!socket || socket.ak_admin) {
      return {ok: true, owner: socket ? App.media_owner_key(socket) : null, self_override: false}
    }

    let now = Date.now()
    let limits = App.get_media_limits()
    let owner = App.media_owner_key(socket)
    let yt = App.youtube
    let same_picker = Boolean(yt && yt.owner && (yt.owner === owner))
    let song_ended = App.youtube_song_ended(yt, now)

    // Compute both the current song's lock and this player's DJ cooldown so we always
    // report whichever blocks them longer (prevents the button from unlocking early
    // when a short clip's lock ends before the player's own cooldown)
    let lock_left = yt && !same_picker ? App.youtube_lock_left(yt, limits, now) : 0

    // Allow one free self-override while your own song is playing (e.g. picked wrong video),
    // and skip cooldown if your own song already finished naturally
    let can_self_override = same_picker && (song_ended || ((yt.self_overrides || 0) < MAX_SELF_OVERRIDES))
    let cd_left = 0

    if ((limits.youtube_cooldown_ms > 0) && !can_self_override) {
      let entry = App.youtube_cooldowns.get(owner)

      if (entry) {
        cd_left = Math.max(0, (entry.date + limits.youtube_cooldown_ms) - now)
      }
    }

    if ((lock_left > 0) && (lock_left >= cd_left)) {
      return {
        ok: false,
        reason: `lock`,
        wait_ms: lock_left,
        picker: yt.username || ``,
        message: `Current song is locked for ${App.format_wait(lock_left)} (picked by ${yt.username})`,
      }
    }

    if (cd_left > 0) {
      return {
        ok: false,
        reason: `cooldown`,
        wait_ms: cd_left,
        picker: ``,
        message: `You can pick another song in ${App.format_wait(cd_left)}`,
      }
    }

    return {ok: true, owner, self_override: same_picker && !song_ended}
  }

  // Snapshot of current image and YouTube limit state tailored to one socket's UI
  App.media_state_for = (socket) => {
    if (!socket || socket.ak_admin) {
      return {
        type: `media_state`,
        image_wait_ms: 0,
        image_next_ms: 0,
        image_refill_ms: 0,
        image_charges: 0,
        image_max: 0,
        youtube_wait_ms: 0,
        youtube_reason: ``,
        youtube_picker: ``,
      }
    }

    let now = Date.now()
    let limits = App.get_media_limits()
    let owner = App.media_owner_key(socket)
    let image_wait_ms = 0
    let image_next_ms = 0
    let image_refill_ms = 0
    let image_charges = 0
    let image_max = 0

    if ((limits.image_burst > 0) && (limits.image_refill_ms > 0)) {
      let bucket = App.get_image_bucket(owner, limits, now)
      image_max = limits.image_burst
      image_refill_ms = limits.image_refill_ms
      image_charges = Math.floor(bucket.tokens)

      if (bucket.tokens < 1) {
        image_wait_ms = Math.ceil((1 - bucket.tokens) * limits.image_refill_ms)
        image_next_ms = image_wait_ms
      }
      else if (image_charges < image_max) {
        image_next_ms = Math.ceil(((image_charges + 1) - bucket.tokens) * limits.image_refill_ms)
      }
    }

    let yt_check = App.check_youtube_allowed(socket)

    return {
      type: `media_state`,
      image_wait_ms,
      image_next_ms,
      image_refill_ms,
      image_charges,
      image_max,
      youtube_wait_ms: yt_check.ok ? 0 : yt_check.wait_ms,
      youtube_reason: yt_check.ok ? `` : yt_check.reason,
      youtube_picker: yt_check.ok ? `` : yt_check.picker || ``,
    }
  }

  // Push current media cooldown state to one player
  App.emit_media_state = (socket) => {
    if (!socket || !socket.ak_ship) {
      return
    }

    App.emit(socket, `update`, App.media_state_for(socket))
  }

  // Push tailored media cooldown state to every connected human player (optionally skipping one)
  App.broadcast_media_state = (exclude = null) => {
    let sockets = io?.sockets?.sockets

    if (!sockets) {
      return
    }

    for (let socket of sockets.values()) {
      if ((socket !== exclude) && socket.ak_ship && !socket.ak_ship.is_bot) {
        App.emit(socket, `update`, App.media_state_for(socket))
      }
    }
  }

  App.get_youtube_id = (url) => {
    // Handle youtu.be URLs
    if (url.includes(`youtu.be/`)) {
      const match = url.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/)
      return match ? match[1] : null
    }

    // Handle youtube.com URLs
    if (url.includes(`youtube.com/watch`)) {
      const match = url.match(/[?&]v=([a-zA-Z0-9_-]{11})/)
      return match ? match[1] : null
    }

    // Handle youtube.com/embed URLs
    if (url.includes(`youtube.com/embed/`)) {
      const match = url.match(/embed\/([a-zA-Z0-9_-]{11})/)
      return match ? match[1] : null
    }

    // Handle youtube.com/shorts URLs
    if (url.includes(`youtube.com/shorts/`)) {
      const match = url.match(/shorts\/([a-zA-Z0-9_-]{11})/)
      return match ? match[1] : null
    }

    return null
  }

  // Image titles come from players and from third-party search results (4get), so they
  // can be any type or length. They used to be saved and broadcast as they arrived
  App.clean_image_title = (title) => {
    let text = typeof title === `string` ? title.slice(0, MAX_IMAGE_TITLE * 4) : ``
    text = App.clean_string ? App.clean_string(text) : text.trim()
    return text.slice(0, MAX_IMAGE_TITLE).trim() || `Image`
  }

  // A whole map coordinate inside the arena. Clients send where an image goes, and any
  // finite number was accepted (parseInt even read 1e21 as 1)
  function map_coord(value, size) {
    let n = Math.round(Number(value))

    if (!Number.isFinite(n)) {
      return Math.round(size / 2)
    }

    return Math.min(size, Math.max(0, n))
  }

  App.on_image_processed = (data) => {
    let url = `images/render/${data.name}`
    let ship = App.get_image_owner(data)

    // The ship left or reloaded while processing; refund the slot and drop the orphan
    if (!ship) {
      App.refund_image_slot(data.owner, {
        spent: data.spent,
        global_spent: data.global_spent,
      })

      App.clean_unused_images()
      return
    }

    let obj = {
      type: `add_image`,
      url,
      x: map_coord(data.x, Number(App.vars?.bg_width) || DEFAULT_BG_SIZE),
      y: map_coord(data.y, Number(App.vars?.bg_height) || DEFAULT_BG_SIZE),
      title: App.clean_image_title(data.title),
      username: ship.username,
      date: Date.now(),
      name: data.name,
      owner: data.owner || ``,
    }

    let width = Number(data.width) > 0 ? Math.round(Number(data.width)) : 0
    let height = Number(data.height) > 0 ? Math.round(Number(data.height)) : 0

    if ((width > 0) && (height > 0)) {
      obj.width = width
      obj.height = height
    }

    App.add_image(obj, {is_admin: Boolean(data.is_admin)})
    App.emit_all(`update`, App.public_image(obj))
  }

  // The ship that queued an image job, if it's still connected. Found by id: by name,
  // a rename while the image downloaded dropped it, and a player who left could have
  // their name taken by someone else who then got the credit
  App.get_image_owner = (data) => {
    let ship = App.ships.find(s => s.id === data.ship_id)

    if (!ship || !ship.get_socket()) {
      return null
    }

    return ship
  }

  // The download or processing failed, the image itself was found (or uploaded) fine
  App.on_image_error = (data) => {
    let ship = App.get_image_owner(data)
    let socket = ship ? ship.get_socket() : null

    App.refund_image_slot(data.owner, {
      spent: data.spent,
      global_spent: data.global_spent,
      socket,
    })

    if (socket) {
      App.emit(socket, `update`, {
        type: `error`,
        message: `Couldn't load that image, try another one`,
      })
    }
  }

  App.do_youtube_search = (socket, data) => {
    let ship = socket ? socket.ak_ship : null
    let username = ship ? ship.username : data && data.username

    if (!data || !username) {
      return
    }

    // Prevent overlapping lookups from the same socket from racing and burning a self-override
    if (socket && socket.ak_yt_pending) {
      return
    }

    let initial_check = App.check_youtube_allowed(socket)

    if (!initial_check.ok) {
      App.emit(socket, `update`, {type: `error`, message: initial_check.message})
      App.emit_media_state(socket)
      return
    }

    function clear_pending() {
      if (socket) {
        socket.ak_yt_pending = false
      }
    }

    function use_obj(obj) {
      clear_pending()

      if (socket && !socket.ak_ship) {
        return
      }

      // Re-check right before committing in case another song landed while the API ran
      let check = App.check_youtube_allowed(socket)

      if (!check.ok) {
        App.emit(socket, `update`, {type: `error`, message: check.message})
        App.emit_media_state(socket)
        return
      }

      let prev = App.youtube
      let self_overrides = check.self_override ? (prev?.self_overrides || 0) + 1 : 0

      let stored = {
        ...obj,
        owner: check.owner || ``,
        self_overrides,
      }

      if (socket && !socket.ak_admin && check.owner) {
        App.youtube_cooldowns.set(check.owner, {date: stored.date})
      }

      App.youtube = stored

      if (App.write_file) {
        App.write_file(`youtube`, JSON.stringify(stored), false)
      }

      App.emit_all(`update`, App.public_youtube(stored))
      App.broadcast_media_state()
    }

    function handle_error() {
      clear_pending()

      if (socket) {
        App.search_error(socket)
      }
      else {
        console.error(`YouTube search failed`)
      }
    }

    // If video_id provided directly, prefer that
    if ((typeof data.video_id === `string`) && data.video_id) {
      // Client controlled, anything else would be sent to the YouTube API as it is
      if (!YOUTUBE_ID.test(data.video_id)) {
        handle_error()
        return
      }

      if (socket) {
        socket.ak_yt_pending = true
      }

      App.perform_youtube_search({id: data.video_id}, (result) => {
        if (result.success) {
          use_obj({
            type: `youtube_result`,
            id: result.id,
            title: result.title,
            duration: result.duration || 0,
            username,
            date: Date.now(),
          })
        }
        else {
          handle_error()
        }
      })

      return
    }

    if ((typeof data.query !== `string`) || !data.query.trim()) {
      return
    }

    if (socket) {
      socket.ak_yt_pending = true
    }

    if (data.query.includes(`youtube`) || data.query.includes(`youtu.be`)) {
      let video_id = App.get_youtube_id(data.query)

      if (video_id) {
        // If we have an ID, try to fetch the title and duration via API
        App.perform_youtube_search({id: video_id}, (result) => {
          if (result.success) {
            use_obj({
              type: `youtube_result`,
              id: video_id,
              title: result.title,
              duration: result.duration || 0,
              username,
              date: Date.now(),
            })
          }
          else {
            // Fallback to default title if API lookup fails
            use_obj({
              type: `youtube_result`,
              id: video_id,
              title: `YouTube Video`,
              duration: 0,
              username,
              date: Date.now(),
            })
          }
        })

        return
      }
    }

    App.perform_youtube_search(data.query, (result) => {
      if (socket && !socket.ak_ship) {
        clear_pending()
        return
      }

      if (result.success) {
        let obj = {
          type: `youtube_result`,
          id: result.id,
          title: result.title,
          duration: result.duration || 0,
          username,
          date: Date.now(),
        }

        use_obj(obj)
      }
      else {
        handle_error()
      }
    })
  }

  App.do_image_search = async (socket, data) => {
    let ship = socket.ak_ship

    if (!ship) {
      return
    }

    let reserve = App.try_reserve_image(socket)

    if (!reserve.ok) {
      App.emit(socket, `update`, {type: `error`, message: reserve.message})
      return
    }

    let query = (data.query || ``).trim()
    let x = Number.isFinite(Number(data.x)) ? Number(data.x) : ship.x
    let y = Number.isFinite(Number(data.y)) ? Number(data.y) : ship.y

    // Client controlled, it could be any type
    let def_title = ((typeof data.title === `string`) && data.title.slice(0, 100)) || `Image`

    // If the query is a URL, bypass search and directly download it
    if (query.startsWith(`http://`) || query.startsWith(`https://`)) {
      let title

      try {
        let u = new URL(query)

        // Use filename from URL as title if present; otherwise default
        let last = u.pathname.split(`/`).pop()
        title = last && (last.length > 0) ? decodeURIComponent(last).slice(0, 100) : def_title
      }
      catch (e) {
        // Fallbacks if URL parsing fails
        title = def_title
      }

      App.image_worker.postMessage({
        type: `download`,
        data: {
          url: query,
          title,
          x,
          y,
          username: ship.username,
          ship_id: ship.id,
          owner: reserve.owner,
          spent: reserve.spent,
          global_spent: reserve.global_spent,
          is_admin: reserve.is_admin,
        },
      })

      return
    }

    let ans

    try {
      ans = await App.perform_image_search(query)
    }
    catch (err) {
      App.refund_image_slot(reserve.owner, {
        spent: reserve.spent,
        global_spent: reserve.global_spent,
        socket,
      })

      throw err
    }

    if (ans) {
      App.image_worker.postMessage({
        type: `download`,
        data: {
          url: ans.url,
          title: ans.title,
          x,
          y,
          username: ship.username,
          ship_id: ship.id,
          owner: reserve.owner,
          spent: reserve.spent,
          global_spent: reserve.global_spent,
          is_admin: reserve.is_admin,
        },
      })
    }
    else {
      App.refund_image_slot(reserve.owner, {
        spent: reserve.spent,
        global_spent: reserve.global_spent,
        socket,
      })

      App.search_error(socket)
    }
  }

  // Call a YouTube Data API endpoint. Resolves with the parsed JSON, throws on any failure
  App.youtube_api = async (endpoint, params) => {
    App.read_file(`youtube_key`)

    if (!App.youtube_key) {
      throw new Error(`YouTube API key not configured`)
    }

    let query = new URLSearchParams({...params, key: App.youtube_key})

    // Without a timeout a stalled request would never resolve
    let res = await fetch(`https://www.googleapis.com/youtube/v3/${endpoint}?${query}`, {
      signal: AbortSignal.timeout(YOUTUBE_SEARCH_TIMEOUT),
    })

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`)
    }

    return await res.json()
  }

  // Search titles come HTML-escaped (like &#39;), and the client shows them as plain text
  App.decode_entities = (s) => {
    let map = {"&amp;": `&`, "&quot;": `"`, "&#39;": `'`, "&lt;": `<`, "&gt;": `>`}
    return String(s).replace(/&(amp|quot|#39|lt|gt);/g, (m) => map[m])
  }

  // Search YouTube, resolves with up to `max` videos as {id, title, channel, thumb}.
  // A search costs 100 of the daily 10k API quota units, so recent queries are cached
  App.youtube_search_list = async (query, max) => {
    let key = `${max}:${query.toLowerCase()}`
    let cached = App.youtube_cache.get(key)

    if (cached && ((Date.now() - cached.date) < YOUTUBE_CACHE_TTL)) {
      return cached.videos
    }

    let response = await App.youtube_api(`search`, {
      part: `snippet`,
      type: `video`,
      q: query,
      maxResults: max,
    })

    let items = Array.isArray(response?.items) ? response.items : []
    let videos = []

    for (let item of items) {
      let id = item?.id?.videoId

      if (!id || !item.snippet) {
        continue
      }

      let thumbs = item.snippet.thumbnails || {}

      videos.push({
        id,
        title: App.decode_entities(item.snippet.title || `YouTube Video`),
        channel: App.decode_entities(item.snippet.channelTitle || ``),
        thumb: (thumbs.medium || thumbs.default || {}).url || ``,
      })
    }

    App.youtube_cache.delete(key)
    App.youtube_cache.set(key, {date: Date.now(), videos})

    // Maps keep insertion order, so the first key is the oldest
    if (App.youtube_cache.size > YOUTUBE_CACHE_MAX) {
      App.youtube_cache.delete(App.youtube_cache.keys().next().value)
    }

    return videos
  }

  // Find one video by text query or by {id}, and call back with {success, id, title, duration} or {success: false, message}
  App.perform_youtube_search = (opts, callback) => {
    let is_id_lookup = (typeof opts === `object`) && opts && opts.id

    let run = async () => {
      if (is_id_lookup) {
        // Requesting contentDetails alongside snippet costs the same 1 API unit and gives duration
        let response = await App.youtube_api(`videos`, {part: `snippet,contentDetails`, id: opts.id, maxResults: 1})
        let video = response?.items?.[0]

        if (video && video.id && video.snippet && video.snippet.title) {
          let duration = App.parse_iso_duration(video.contentDetails?.duration)
          return {success: true, id: video.id, title: video.snippet.title, duration}
        }

        return {success: false, message: `No video found for ID`}
      }

      let videos = await App.youtube_search_list(opts, 1)

      if (videos.length) {
        return {success: true, id: videos[0].id, title: videos[0].title, duration: 0}
      }

      return {success: false, message: `No search results found`}
    }

    // catch before then, so an error thrown by the callback itself can't make it run twice
    run()
      .catch((error) => {
        console.error(`YouTube API request failed:`, error.message)
        return {success: false, message: `YouTube search request failed`}
      })
      .then(callback)
      .catch((error) => {
        // An unhandled rejection would crash the whole server (Node's default)
        console.error(`YouTube search callback failed:`, error)
      })
  }

  // Reply to a media_results request with an error so the popup unlocks right away
  App.emit_media_error = (socket, data, error) => {
    if (!socket || !data || ![`image`, `youtube`].includes(data.kind)) {
      return
    }

    let query = typeof data.query === `string` ? data.query.trim().slice(0, 200).trim() : ``
    let id = Number.isInteger(data.id) ? data.id : undefined

    App.emit(socket, `update`, {
      type: `media_results`,
      kind: data.kind,
      query,
      id,
      results: [],
      error,
    })
  }

  // Search images or YouTube and send the results back to the searcher only, to pick from.
  // Nothing is shared until they pick one (image_url / youtube_search with a video_id)
  App.do_media_results = async (socket, kind, query, id) => {
    let results
    let error

    if (kind === `image`) {
      results = await App.search_images(query)

      if (results) {
        results = results.slice(0, IMAGE_RESULTS)
      }
      else {
        error = `Image search isn't available right now`
      }
    }
    else {
      try {
        results = await App.youtube_search_list(query, YOUTUBE_RESULTS)
      }
      catch (e) {
        console.error(`YouTube search failed:`, e.message)
        error = `YouTube search isn't available right now`
      }
    }

    App.emit(socket, `update`, {
      type: `media_results`,
      kind,
      query,
      id,
      results: results || [],
      error,
    })
  }

  // Matches whether an existing map image belongs to the same player (by owner key, or
  // fallback to username for older persisted images without an owner field)
  function same_image_owner(image, target) {
    if (target.owner && image.owner) {
      return image.owner === target.owner
    }

    if (target.username && image.username) {
      return image.username.toLowerCase() === target.username.toLowerCase()
    }

    return false
  }

  // Ensure an image record carries positive pixel dimensions, backfilling from disk for legacy entries
  App.ensure_image_dimensions = (image) => {
    if (!image) {
      return null
    }

    let width = Number(image.width)
    let height = Number(image.height)

    if ((width > 0) && (height > 0)) {
      return {width, height}
    }

    if ((typeof image.name !== `string`) || !image.name) {
      return null
    }

    let render_dir = App.render_dir || RENDER_DIR
    let dims = read_image_dimensions(path.join(render_dir, path.basename(image.name)))

    if (!dims) {
      return null
    }

    image.width = dims.width
    image.height = dims.height
    return dims
  }

  // Compute the clamped world bounding box an image occupies on the canvas (matching PlacedImage.update_coords)
  App.get_image_box = (image) => {
    let dims = App.ensure_image_dimensions(image)

    if (!dims) {
      return null
    }

    let cx = parseInt(image.x, 10)
    let cy = parseInt(image.y, 10)

    if (!Number.isFinite(cx) || !Number.isFinite(cy)) {
      return null
    }

    let {width, height} = dims
    let left = cx - (width / 2)
    let top = cy - (height / 2)
    let right = left + width
    let bottom = top + height
    let bg_width = Number(App.vars?.bg_width) || DEFAULT_BG_SIZE
    let bg_height = Number(App.vars?.bg_height) || DEFAULT_BG_SIZE

    if (right > bg_width) {
      left = left - (right - bg_width)
    }
    else if (left < 0) {
      left = 0
    }

    if (bottom > bg_height) {
      top = top - (bottom - bg_height)
    }
    else if (top < 0) {
      top = 0
    }

    return {
      x: left,
      y: top,
      width,
      height,
    }
  }

  // Exact fraction [0, 1] of target_box covered by the union of cover_boxes (no double-counting overlaps)
  App.covered_image_ratio = (target_box, cover_boxes) => {
    if (!target_box || !Array.isArray(cover_boxes) || !cover_boxes.length) {
      return 0
    }

    let total_area = target_box.width * target_box.height

    if (!(total_area > 0)) {
      return 0
    }

    let tx1 = target_box.x
    let ty1 = target_box.y
    let tx2 = tx1 + target_box.width
    let ty2 = ty1 + target_box.height
    let clipped = []

    for (let box of cover_boxes) {
      let x1 = Math.max(tx1, box.x)
      let y1 = Math.max(ty1, box.y)
      let x2 = Math.min(tx2, box.x + box.width)
      let y2 = Math.min(ty2, box.y + box.height)

      if ((x2 > x1) && (y2 > y1)) {
        clipped.push({x1, y1, x2, y2})
      }
    }

    if (!clipped.length) {
      return 0
    }

    if (clipped.length === 1) {
      let r = clipped[0]
      return ((r.x2 - r.x1) * (r.y2 - r.y1)) / total_area
    }

    // Sweep along unique x-coordinates and merge covered y-intervals in each vertical strip
    let xs = []

    for (let r of clipped) {
      xs.push(r.x1, r.x2)
    }

    xs.sort((a, b) => a - b)
    let covered_area = 0

    for (let i = 0; i < (xs.length - 1); i++) {
      let sx1 = xs[i]
      let sx2 = xs[i + 1]
      let dx = sx2 - sx1

      if (dx <= 0) {
        continue
      }

      let intervals = []

      for (let r of clipped) {
        if ((r.x1 <= sx1) && (r.x2 >= sx2)) {
          intervals.push([r.y1, r.y2])
        }
      }

      if (!intervals.length) {
        continue
      }

      intervals.sort((a, b) => a[0] - b[0])
      let cur_start = intervals[0][0]
      let cur_end = intervals[0][1]
      let covered_y = 0

      for (let k = 1; k < intervals.length; k++) {
        let [start, end] = intervals[k]

        if (start <= cur_end) {
          if (end > cur_end) {
            cur_end = end
          }
        }
        else {
          covered_y += cur_end - cur_start
          cur_start = start
          cur_end = end
        }
      }

      covered_y += cur_end - cur_start
      covered_area += dx * covered_y
    }

    return covered_area / total_area
  }

  // Find images that are at least cover_percent% covered by surviving newer images drawn above them.
  // Walks newest to oldest so a removed image does not keep counting as cover over older images beneath it
  App.find_covered_images = (images, cover_percent) => {
    if (!Array.isArray(images) || (images.length < 2) || !(cover_percent > 0)) {
      return []
    }

    let threshold = Math.min(100, cover_percent) / 100
    let cover_boxes = []
    let covered = []

    for (let i = images.length - 1; i >= 0; i--) {
      let image = images[i]
      let box = App.get_image_box(image)

      if (!box) {
        continue
      }

      if (cover_boxes.length) {
        let ratio = App.covered_image_ratio(box, cover_boxes)

        if ((ratio + COVER_EPSILON) >= threshold) {
          covered.push(image)
          continue
        }
      }

      cover_boxes.push(box)
    }

    return covered.reverse()
  }

  // Delete rendered image files immediately from disk, ignoring files that are already gone
  App.delete_image_files = (names) => {
    if (!Array.isArray(names) || !names.length) {
      return
    }

    let render_dir = App.render_dir || RENDER_DIR

    for (let name of names) {
      if ((typeof name !== `string`) || !name) {
        continue
      }

      fs.unlink(path.join(render_dir, path.basename(name)), (err) => {
        if (err && (err.code !== `ENOENT`)) {
          console.error(`Failed to delete image ${name}:`, err)
        }
      })
    }
  }

  // An image that leaves the map takes its board thread with it. A board failure must not
  // get in the way of placing or removing images
  function sync_image_threads() {
    if (!App.board_sync_image_threads) {
      return
    }

    try {
      App.board_sync_image_threads()
    }
    catch (err) {
      console.error(`Image thread cleanup failed:`, err.message)
    }
  }

  App.add_image = (data, opts = {}) => {
    if (!Array.isArray(App.images)) {
      App.images = []
    }

    App.images.push(data)
    let evicted = []
    let cover_percent = read_media_var(`image_cover_percent`, DEFAULT_IMAGE_COVER_PERCENT)

    // Remove older images that are now mostly buried underneath newer ones before applying caps
    if (cover_percent > 0) {
      let covered = App.find_covered_images(App.images, cover_percent)

      if (covered.length) {
        let drop = new Set(covered)

        for (let img of covered) {
          if (img.name) {
            evicted.push(img.name)
          }
        }

        App.images = App.images.filter(img => !drop.has(img))
      }
    }

    let per_player = App.get_media_limits().max_images_per_player

    // Cap active images per player so one person can't push everyone else's art off the map.
    // Their own oldest image(s) are replaced instead
    if ((per_player > 0) && !opts.is_admin && (data.owner || data.username)) {
      let owned = App.images.filter(img => same_image_owner(img, data))

      if (owned.length > per_player) {
        let drop = new Set(owned.slice(0, owned.length - per_player))

        for (let img of drop) {
          if (img.name) {
            evicted.push(img.name)
          }
        }

        App.images = App.images.filter(img => !drop.has(img))
      }
    }

    if (App.images.length > App.vars.max_images) {
      App.images = App.images.slice(-App.vars.max_images)
    }

    sync_image_threads()

    if (evicted.length) {
      App.delete_image_files(evicted)

      App.emit_all(`update`, {
        type: `remove_images`,
        names: evicted,
      })
    }

    if (App.write_file) {
      App.write_file(`images`, JSON.stringify(App.images), false)
    }

    App.clean_unused_images()
  }

  App.clean_unused_images = () => {
    let render_dir = App.render_dir || RENDER_DIR

    fs.readdir(render_dir, (err, files) => {
      if (err) {
        console.error(`Failed to read render directory:`, err)
        return
      }

      let valid_names = new Set(App.images.map(image => image.name))

      files.forEach(file => {
        let name = path.basename(file)

        if (name.startsWith(`.`)) {
          return
        }

        if (!valid_names.has(name)) {
          let file_path = path.join(render_dir, file)

          fs.stat(file_path, (err, stats) => {
            if (err) {
              return
            }

            // Don't delete files younger than 60 seconds
            if ((Date.now() - stats.mtimeMs) < 60000) {
              return
            }

            fs.unlink(file_path, (err) => {
              if (err) {
                console.error(`Failed to delete file ${file}:`, err)
              }
            })
          })
        }
      })
    })
  }

  // Removes the placed images matching `filter`, for everyone. Their files are deleted
  // right away (not left to clean_unused_images) since this is used to take down bad content.
  // Returns the removed images.
  App.remove_images = (filter) => {
    let removed = App.images.filter(filter)

    if (!removed.length) {
      return removed
    }

    App.images = App.images.filter(image => !removed.includes(image))
    App.write_file(`images`, JSON.stringify(App.images), false)
    let names = removed.map(image => image.name)
    App.delete_image_files(names)

    App.emit_all(`update`, {
      type: `remove_images`,
      names,
    })

    sync_image_threads()

    return removed
  }

  App.clear_images = () => {
    App.write_file(`images`, ``, false)
    App.images = []
    sync_image_threads()

    App.emit_all(`update`, {
      type: `clear_images`,
    })

    App.clean_unused_images()
  }

  App.enable_nsfw = () => {
    App.write_file(`nsfw`, `yes`)
  }

  App.disable_nsfw = () => {
    App.write_file(`nsfw`, `no`)
  }

  App.stop_youtube = () => {
    if (App.write_file) {
      App.write_file(`youtube`, ``, false)
    }

    App.youtube = undefined

    App.emit_all(`update`, {
      type: `stop_youtube`,
    })

    App.broadcast_media_state()
  }

  App.search_error = (socket) => {
    App.emit(socket, `update`, {
      type: `search_error`,
    })
  }
}