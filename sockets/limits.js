const SECOND = 1000

// Token buckets per socket: up to `max` actions, refilling over `window` ms.
// Limits are generous so normal play never hits them, they only stop floods.
// `notify` sends a chat notice to the client (at most once per window).
const LIMITS = {
  add_user: {max: 5, window: 10 * SECOND},
  leave_game: {max: 5, window: 10 * SECOND},
  ship_update: {max: 60, window: 1 * SECOND},
  fire_laser: {max: 20, window: 1 * SECOND},
  sendchat: {max: 6, window: 6 * SECOND, notify: `You're sending messages too fast`},
  change_name: {max: 3, window: 30 * SECOND, notify: `You're changing names too fast`},
  model_change: {max: 6, window: 10 * SECOND},
  // Flood guards; session-backed image/YouTube cooldowns and locks live in sockets/media.js
  image_place: {max: 6, window: 10 * SECOND},
  youtube_play: {max: 4, window: 20 * SECOND, notify: `Too many song requests, wait a bit`},
  // Searches only show results to the searcher, so they get more room than placing or playing
  media_search: {max: 8, window: 30 * SECOND, notify: `Too many searches, wait a bit`},
  get_images: {max: 3, window: 10 * SECOND},
  pick_laser: {max: 6, window: 5 * SECOND},
  // One message per arrow press; roomy enough for fast play, a dropped press would fail the trial
  rift_press: {max: 30, window: 2 * SECOND},
  rift_abort: {max: 6, window: 5 * SECOND},
  rift_dismiss: {max: 6, window: 5 * SECOND},
  afk: {max: 6, window: 10 * SECOND},
  presence: {max: 10, window: 10 * SECOND},
  self_destruct: {max: 6, window: 5 * SECOND},
  admin_action: {max: 10, window: 10 * SECOND},
  board_read: {max: 20, window: 10 * SECOND},
  board_post: {max: 6, window: 30 * SECOND},
}

module.exports = (io, App) => {
  // Returns true if the action is allowed, false if it should be dropped
  App.rate_limit = (socket, key) => {
    let limit = LIMITS[key]

    if (!limit || !socket) {
      return true
    }

    if (!socket.ak_limits) {
      socket.ak_limits = {}
    }

    let now = Date.now()
    let bucket = socket.ak_limits[key]

    if (!bucket) {
      bucket = {tokens: limit.max, date: now, notified: 0}
      socket.ak_limits[key] = bucket
    }

    // Refill proportionally to the time passed
    let refill = ((now - bucket.date) / limit.window) * limit.max
    bucket.tokens = Math.min(limit.max, bucket.tokens + refill)
    bucket.date = now

    if (bucket.tokens >= 1) {
      bucket.tokens -= 1
      return true
    }

    if (limit.notify && ((now - bucket.notified) >= limit.window)) {
      bucket.notified = now

      App.emit(socket, `update`, {
        type: `error`,
        message: limit.notify,
      })
    }

    return false
  }
}
