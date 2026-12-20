const BOARD_SEEN_KEY = `armtrak_board_seen_id`
const BOARD_LAYOUT_KEY = `armtrak_board_layout`
const BOARD_QUOTE_REGEX = />>(\d+)/g
const BOARD_URL_REGEX = /https?:\/\/[^\s<>()]+/gi
const BOARD_AGE_REFRESH_MS = 30 * 1000
const BOARD_FLASH_MS = 1600
const BOARD_SUBMIT_TIMEOUT_MS = 8000

App.board = {
  open: false,
  view: `catalog`,
  layout: `grid`,
  threads: [],
  filter: ``,
  composer_open: false,
  thread: null,
  replies: [],
  loading_thread_id: 0,
  thread_pruned: false,
  post_map: new Map(),
  backlinks: new Map(),
  bump_limit: 50,
  max_replies: 200,
  max_subject: 100,
  max_body: 2000,
  latest_id: 0,
  seen_id: 0,
  init_latest_id: 0,
  catalog_unread_ids: new Map(),
  thread_latest_id: 0,
  thread_seen_id: 0,
  thread_unread_ids: new Set(),

  // Image name -> {id, reply_count, unread} for every placed image that has a thread
  image_threads: new Map(),
  pending_replies: 0,
  submitting: false,
  submit_scope: ``,
  submit_timer: null,
  built: false,
  age_timer: null,
}

// Read persisted board preference safely
function board_storage_get(key, fallback) {
  try {
    let val = localStorage.getItem(key)
    return val === null ? fallback : val
  }
  catch {
    return fallback
  }
}

// Write persisted board preference safely
function board_storage_set(key, value) {
  try {
    localStorage.setItem(key, String(value))
  }
  catch {
    // Storage unavailable, keep preference in memory only
  }
}

// Short relative age label for thread cards and timestamps
function board_format_age(ts) {
  let secs = Math.max(0, Math.floor((Date.now() - ts) / 1000))

  if (secs < 60) {
    return `now`
  }

  let mins = Math.floor(secs / 60)

  if (mins < 60) {
    return `${mins}m`
  }

  let hours = Math.floor(mins / 60)

  if (hours < 48) {
    return `${hours}h`
  }

  return `${Math.floor(hours / 24)}d`
}

// Compact MM/DD HH:MM timestamp for post headers
function board_format_time(ts) {
  let d = new Date(ts)
  let mon = App.padnum(d.getMonth() + 1, 2)
  let day = App.padnum(d.getDate(), 2)
  let hr = App.padnum(d.getHours(), 2)
  let min = App.padnum(d.getMinutes(), 2)
  return `${mon}/${day} ${hr}:${min}`
}

// Extract unique quoted post ids (>>123) from a post body
function board_extract_quotes(body) {
  let found = new Set()

  for (let match of String(body || ``).matchAll(BOARD_QUOTE_REGEX)) {
    let id = Number(match[1])

    if (Number.isInteger(id) && (id > 0)) {
      found.add(id)
    }
  }

  return [...found]
}

// The placed image with this file name, if it's still on the map
function board_find_image(name) {
  if (!name) {
    return null
  }

  return App.images.find(image => image.name === name) || null
}

// An image thread nobody commented on yet. It only exists here until the first reply
// makes the server create it, so it has no id
function board_is_draft(thread) {
  return Boolean(thread && !thread.id)
}

// Let the map badges and the image viewer catch up with a change in the image threads
function image_threads_changed() {
  App.update_image_badges?.()
  App.update_image_viewer_thread?.()
}

// Remember the thread of an image, keeping its unread mark
function track_image_thread(thread) {
  let b = App.board

  if (!thread || !thread.image || !thread.id) {
    return
  }

  b.image_threads.set(thread.image, {
    id: Number(thread.id),
    reply_count: Number(thread.reply_count) || 0,
    unread: Boolean(b.image_threads.get(thread.image)?.unread),
  })
}

// Replace the known image threads with a full list from the server
function reset_image_threads(threads) {
  let b = App.board
  let old = b.image_threads
  b.image_threads = new Map()

  for (let thread of threads) {
    if (thread.image && thread.id) {
      b.image_threads.set(thread.image, {
        id: Number(thread.id),
        reply_count: Number(thread.reply_count) || 0,
        unread: Boolean(old.get(thread.image)?.unread),
      })
    }
  }

  image_threads_changed()
}

// The tracked entry of an image thread, found by its thread id
function image_thread_by_id(id) {
  for (let [name, entry] of App.board.image_threads) {
    if (entry.id === id) {
      return {name, entry}
    }
  }

  return null
}

// Stop tracking the image threads with these thread ids (deleted or pruned)
function forget_image_threads(ids) {
  let b = App.board
  let changed = false

  for (let [name, entry] of b.image_threads) {
    if (ids.has(entry.id)) {
      b.image_threads.delete(name)
      changed = true
    }
  }

  if (changed) {
    image_threads_changed()
  }
}

// Thread id, reply count and unread mark of an image's thread, if it has one
App.get_image_thread = (name) => {
  return App.board.image_threads.get(name) || null
}

// Open the thread of a placed image. Without one yet, a draft is shown instead and
// the first reply creates the real thread
App.open_image_thread = (image) => {
  if (!image || !image.name) {
    return
  }

  let known = App.board.image_threads.get(image.name)

  if (known) {
    App.open_board(known.id)
  }
  else {
    App.open_board(null, image)
  }
}

// Return whether the board overlay is currently open
App.board_open = () => {
  return App.board.open
}

// Wire up the Board button in the footer and initialize saved preferences
App.setup_board = () => {
  let b = App.board
  b.seen_id = parseInt(board_storage_get(BOARD_SEEN_KEY, `0`), 10) || 0
  let saved_layout = board_storage_get(BOARD_LAYOUT_KEY, `grid`)
  b.layout = saved_layout === `list` ? `list` : `grid`
  b.bump_limit = Number(App.vars?.board_bump_limit) || 50
  b.max_replies = Number(App.vars?.board_max_replies) || 200
  b.max_subject = Number(App.vars?.board_max_subject_length) || 100
  b.max_body = Number(App.vars?.board_max_body_length) || 2000

  let btn = DOM.el(`#board_button`)

  if (btn) {
    DOM.ev(btn, `click`, () => {
      App.toggle_board()
    })
  }
}

// Record initial latest post id sent by server on join so unread dot is accurate
App.init_board_state = (data) => {
  let b = App.board
  let id = Number(data?.board_latest_id) || 0
  b.init_latest_id = Math.max(b.init_latest_id, id)
  b.latest_id = Math.max(b.latest_id, id)
  let image_threads = data?.board_image_threads

  if (image_threads && (typeof image_threads === `object`)) {
    reset_image_threads(Object.entries(image_threads).map(([image, thread]) => {
      return {image, id: thread?.id, reply_count: thread?.reply_count}
    }))
  }

  App.update_board_unread()
}

// Sync admin delete button visibility when admin status changes
App.sync_board_admin = () => {
  let overlay = DOM.el(`#board_overlay`)

  if (overlay) {
    overlay.classList.toggle(`board_admin`, Boolean(App.is_admin))
  }
}

// Return whether the board has unread activity for whichever view is currently active (thread vs catalog)
function board_has_unread() {
  let b = App.board

  if (b.open) {
    return false
  }

  if ((b.view === `thread`) && b.thread) {
    return b.thread_latest_id > b.thread_seen_id
  }

  return b.latest_id > b.seen_id
}

// Mark known posts for the active board view (current thread or full catalog) as seen
App.mark_board_seen = (id) => {
  let b = App.board
  let explicit_id = Number(id) || 0

  if ((b.view === `thread`) && b.thread) {
    let thread_target = Math.max(b.thread_seen_id, b.thread_latest_id, explicit_id)

    if (thread_target > b.thread_seen_id) {
      b.thread_seen_id = thread_target
    }

    b.thread_unread_ids.clear()

    if (thread_target > b.seen_id) {
      b.seen_id = thread_target
      board_storage_set(BOARD_SEEN_KEY, thread_target)
    }

    App.update_board_unread()
    return
  }

  let target = Math.max(b.seen_id, b.latest_id, explicit_id)

  if (target > b.seen_id) {
    b.seen_id = target
    board_storage_set(BOARD_SEEN_KEY, target)
  }

  b.catalog_unread_ids.clear()
  App.update_board_unread()
}

// Show or hide the activity indicator on the Board button without changing its size
App.update_board_unread = () => {
  let b = App.board
  let btn = DOM.el(`#board_button`)
  let dot = DOM.el(`#board_unread`)
  let has_unread = board_has_unread()

  if (btn) {
    btn.classList.toggle(`unread`, has_unread)

    if (btn.dataset && !btn.dataset.title && btn.title) {
      btn.dataset.title = btn.title
    }

    let base_title = btn.dataset?.title || `Anonymous text board (or type 'board' in chat)`

    if (has_unread) {
      let thread_open = (b.view === `thread`) && b.thread
      btn.title = thread_open
        ? `Anonymous text board — new replies in thread No. ${b.thread.id}! (or type 'board' in chat)`
        : `Anonymous text board — new activity! (or type 'board' in chat)`
    }
    else {
      btn.title = base_title
    }
  }

  if (dot) {
    dot.classList.toggle(`hidden`, !has_unread)
  }
}

// Build the board overlay DOM once on first open
App.build_board_ui = () => {
  let b = App.board

  if (b.built) {
    return
  }

  let overlay = DOM.el(`#board_overlay`)

  if (!overlay) {
    return
  }

  b.built = true
  overlay.classList.toggle(`board_admin`, Boolean(App.is_admin))

  // Keep wheel/mouse interactions inside the board from panning or zooming the Pixi canvas
  for (let ev_name of [`wheel`, `mousedown`, `pointerdown`, `touchstart`, `contextmenu`]) {
    DOM.ev(overlay, ev_name, (e) => {
      e.stopPropagation()
    })
  }

  let header = DOM.create(`div`, ``, `board_header`)
  let left = DOM.create(`div`, `board_header_left`)
  let back_btn = DOM.create(`button`, `board_btn hidden`, `board_back`)
  back_btn.type = `button`
  back_btn.textContent = `← Catalog`
  let title = DOM.create(`div`, ``, `board_title`)
  let meta = DOM.create(`div`, `hidden`, `board_thread_meta`)
  left.append(back_btn, title, meta)

  let right = DOM.create(`div`, `board_header_right`)
  let cat_controls = DOM.create(`div`, `board_controls`, `board_catalog_controls`)
  let filter_input = DOM.create(`input`, ``, `board_filter`)
  filter_input.type = `text`
  filter_input.placeholder = `Filter threads...`
  filter_input.spellcheck = false
  filter_input.autocomplete = `off`
  let layout_btn = DOM.create(`button`, `board_btn`, `board_layout_toggle`)
  layout_btn.type = `button`
  layout_btn.title = `Switch between catalog grid and list view`
  let new_btn = DOM.create(`button`, `board_btn board_btn_primary`, `board_new_btn`)
  new_btn.type = `button`
  new_btn.textContent = `+ New Thread`
  cat_controls.append(filter_input, layout_btn, new_btn)

  let thread_controls = DOM.create(`div`, `board_controls hidden`, `board_thread_controls`)
  let reply_focus_btn = DOM.create(`button`, `board_btn board_btn_primary`, `board_reply_focus`)
  reply_focus_btn.type = `button`
  reply_focus_btn.textContent = `Reply`
  let bottom_btn = DOM.create(`button`, `board_btn`, `board_bottom_btn`)
  bottom_btn.type = `button`
  bottom_btn.textContent = `↓ Bottom`
  thread_controls.append(reply_focus_btn, bottom_btn)

  let refresh_btn = DOM.create(`button`, `board_btn board_icon_btn`, `board_refresh_btn`)
  refresh_btn.type = `button`
  refresh_btn.title = `Refresh`
  refresh_btn.textContent = `↻`
  let close_btn = DOM.create(`button`, `board_btn board_icon_btn`, `board_close_btn`)
  close_btn.type = `button`
  close_btn.title = `Close board (Esc)`
  close_btn.textContent = `×`
  right.append(cat_controls, thread_controls, refresh_btn, close_btn)
  header.append(left, right)

  let scroll = DOM.create(`div`, ``, `board_scroll`)

  // New thread composer (toggled at the top of the catalog)
  let new_form = DOM.create(`form`, `hidden`, `board_new_form`)
  let subj_input = DOM.create(`input`, ``, `board_subject_input`)
  subj_input.type = `text`
  subj_input.maxLength = b.max_subject
  subj_input.placeholder = `Subject (optional)`
  subj_input.autocomplete = `off`
  let body_input = DOM.create(`textarea`, ``, `board_body_input`)
  body_input.maxLength = b.max_body
  body_input.rows = 4
  body_input.placeholder = `Start an anonymous thread... (>greentext supported, Ctrl+Enter to post)`
  let new_foot = DOM.create(`div`, `board_form_foot`)
  let new_info = DOM.create(`div`, `board_form_info`)
  let new_count = DOM.create(`span`, `board_char_count`, `board_new_count`)
  let new_err = DOM.create(`span`, `board_form_error`, `board_new_error`)
  new_info.append(new_count, new_err)
  let new_actions = DOM.create(`div`, `board_form_actions`)
  let new_cancel = DOM.create(`button`, `board_btn`, `board_new_cancel`)
  new_cancel.type = `button`
  new_cancel.textContent = `Cancel`
  let new_submit = DOM.create(`button`, `board_btn board_btn_primary`, `board_new_submit`)
  new_submit.type = `submit`
  new_submit.textContent = `Create Thread`
  new_actions.append(new_cancel, new_submit)
  new_foot.append(new_info, new_actions)
  new_form.append(subj_input, body_input, new_foot)

  let catalog = DOM.create(`div`, ``, `board_catalog`)
  let thread_view = DOM.create(`div`, `hidden`, `board_thread_view`)
  scroll.append(new_form, catalog, thread_view)

  // Floating pill when new replies arrive while scrolled up in a thread
  let new_pill = DOM.create(`button`, `hidden`, `board_new_pill`)
  new_pill.type = `button`

  // Docked reply bar for thread view
  let reply_bar = DOM.create(`form`, `hidden`, `board_reply_bar`)
  let reply_input = DOM.create(`textarea`, ``, `board_reply_input`)
  reply_input.maxLength = b.max_body
  reply_input.rows = 2
  reply_input.placeholder = `Reply anonymously... (click any No. to quote, Ctrl+Enter to post)`
  let reply_foot = DOM.create(`div`, `board_form_foot`)
  let reply_info = DOM.create(`div`, `board_form_info`)
  let sage_label = DOM.create(`label`, `board_sage_label`)
  sage_label.title = `Reply without bumping the thread to the top`
  let sage_input = DOM.create(`input`, ``, `board_sage_input`)
  sage_input.type = `checkbox`
  let sage_text = DOM.create(`span`)
  sage_text.textContent = `sage`
  sage_label.append(sage_input, sage_text)
  let reply_count = DOM.create(`span`, `board_char_count`, `board_reply_count`)
  let reply_err = DOM.create(`span`, `board_form_error`, `board_reply_error`)
  reply_info.append(sage_label, reply_count, reply_err)
  let reply_actions = DOM.create(`div`, `board_form_actions`)
  let reply_submit = DOM.create(`button`, `board_btn board_btn_primary`, `board_reply_submit`)
  reply_submit.type = `submit`
  reply_submit.textContent = `Post Reply`
  reply_actions.append(reply_submit)
  reply_foot.append(reply_info, reply_actions)
  reply_bar.append(reply_input, reply_foot)

  let preview = DOM.create(`div`, `hidden`, `board_quote_preview`)
  overlay.append(header, scroll, new_pill, reply_bar, preview)

  // Wire up controls
  DOM.ev(back_btn, `click`, () => {
    App.show_board_catalog()
  })

  DOM.ev(close_btn, `click`, () => {
    App.close_board()
  })

  DOM.ev(refresh_btn, `click`, () => {
    App.refresh_board()
  })

  DOM.ev(layout_btn, `click`, () => {
    b.layout = b.layout === `grid` ? `list` : `grid`
    board_storage_set(BOARD_LAYOUT_KEY, b.layout)
    App.render_board_catalog()
  })

  DOM.ev(new_btn, `click`, () => {
    App.toggle_board_composer()
  })

  DOM.ev(new_cancel, `click`, () => {
    App.toggle_board_composer(false)
  })

  DOM.ev(filter_input, `input`, () => {
    b.filter = filter_input.value.trim().toLowerCase()
    App.render_board_catalog()
  })

  DOM.ev(reply_focus_btn, `click`, () => {
    if (!reply_input.disabled) {
      reply_input.focus()
    }
  })

  DOM.ev(bottom_btn, `click`, () => {
    App.scroll_board_bottom(true)
  })

  DOM.ev(new_pill, `click`, () => {
    App.scroll_board_bottom(true)
  })

  DOM.ev(scroll, `scroll`, () => {
    App.hide_board_preview()

    if (App.is_board_near_bottom()) {
      b.pending_replies = 0
      App.update_board_new_pill()
    }
  })

  DOM.ev(body_input, `input`, () => {
    App.update_board_counts()
    new_err.textContent = ``
  })

  DOM.ev(subj_input, `input`, () => {
    new_err.textContent = ``
  })

  DOM.ev(reply_input, `input`, () => {
    App.update_board_counts()
    reply_err.textContent = ``
  })

  // Enter in subject moves focus into body; Ctrl+Enter submits either composer
  DOM.ev(subj_input, `keydown`, (e) => {
    if (e.key === `Enter`) {
      e.preventDefault()

      if (e.ctrlKey || e.metaKey) {
        App.submit_board_thread()
      }
      else {
        body_input.focus()
      }
    }
  })

  DOM.ev(body_input, `keydown`, (e) => {
    if ((e.key === `Enter`) && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      App.submit_board_thread()
    }
  })

  DOM.ev(reply_input, `keydown`, (e) => {
    if ((e.key === `Enter`) && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      App.submit_board_reply()
    }
  })

  DOM.ev(new_form, `submit`, (e) => {
    e.preventDefault()
    App.submit_board_thread()
  })

  DOM.ev(reply_bar, `submit`, (e) => {
    e.preventDefault()
    App.submit_board_reply()
  })

  App.update_board_counts()
}

// Open the anonymous board overlay over the center arena, optionally straight into a
// thread or into the draft thread of a placed image
App.open_board = (thread_id = null, draft_image = null) => {
  if (!App.started) {
    return
  }

  let b = App.board
  App.build_board_ui()
  App.stopper()
  App.show_canvas_cursor()
  b.open = true
  DOM.show(`#board_overlay`)
  DOM.el(`#board_button`)?.classList.add(`active`)
  App.update_board_unread()

  if (!b.age_timer) {
    b.age_timer = setInterval(() => {
      if (b.open) {
        App.refresh_board_ages()
      }
    }, BOARD_AGE_REFRESH_MS)
  }

  if (thread_id) {
    App.open_board_thread(thread_id)
  }
  else if (draft_image) {
    App.open_board_draft(draft_image)
  }
  else if ((b.view === `thread`) && b.thread) {
    App.open_board_thread(b.thread.id)
  }
  else {
    App.show_board_catalog(true)
  }
}

// Close the board overlay and return focus to the game
App.close_board = () => {
  let b = App.board

  if (!b.open) {
    return
  }

  b.open = false
  b.loading_thread_id = 0
  App.hide_board_preview()
  DOM.hide(`#board_overlay`)
  DOM.el(`#board_button`)?.classList.remove(`active`)

  // Closing mid-load before a thread arrives falls back to catalog without swallowing catalog unread state.
  // A draft isn't a real thread either, there's nothing to come back to
  if ((b.view === `thread`) && (!b.thread || board_is_draft(b.thread))) {
    b.view = `catalog`
    b.thread = null
    b.thread_latest_id = 0
    b.thread_seen_id = 0
    b.thread_unread_ids.clear()
    App.update_board_unread()
  }
  else {
    App.mark_board_seen()
  }

  App.focus_canvas()
}

// Toggle the board overlay open or closed
App.toggle_board = () => {
  if (App.board.open) {
    App.close_board()
  }
  else {
    App.open_board()
  }
}

// Request fresh data for whichever view is currently active
App.refresh_board = () => {
  let b = App.board

  // A draft only lives here, the server has nothing to refresh it from
  if (board_is_draft(b.thread)) {
    return
  }

  if ((b.view === `thread`) && b.thread) {
    App.emit(App.socket, `board_thread`, {id: b.thread.id})
  }
  else {
    App.emit(App.socket, `board_list`)
  }
}

// Switch to catalog view and optionally fetch the latest thread list
App.show_board_catalog = (fetch_list = true) => {
  let b = App.board
  b.view = `catalog`
  b.thread = null
  b.replies = []
  b.loading_thread_id = 0
  b.thread_pruned = false
  b.thread_latest_id = 0
  b.thread_seen_id = 0
  b.thread_unread_ids.clear()
  b.post_map.clear()
  b.backlinks.clear()
  b.pending_replies = 0
  App.hide_board_preview()
  App.update_board_new_pill()
  App.sync_board_chrome()
  App.render_board_catalog()

  let scroll = DOM.el(`#board_scroll`)

  if (scroll) {
    scroll.scrollTop = 0
  }

  if (fetch_list) {
    App.emit(App.socket, `board_list`)
  }
}

// Open a specific thread and request its full post list from the server
App.open_board_thread = (id) => {
  let b = App.board
  let num = Number(id)
  b.view = `thread`
  b.thread = null
  b.replies = []
  b.loading_thread_id = num
  b.thread_pruned = false
  b.thread_latest_id = 0
  b.thread_seen_id = 0
  b.thread_unread_ids.clear()
  b.composer_open = false
  b.pending_replies = 0
  App.hide_board_preview()
  App.update_board_new_pill()
  DOM.hide(`#board_new_form`)
  DOM.el(`#board_reply_error`).textContent = ``
  App.sync_board_chrome()
  let container = DOM.el(`#board_thread_view`)
  container.textContent = ``
  let loading = DOM.create(`div`, `board_empty`)
  loading.textContent = `Loading thread No. ${num}...`
  container.append(loading)
  App.emit(App.socket, `board_thread`, {id: num})
}

// Show the thread of a placed image that has no comments yet. Nothing is sent to the
// server: the thread is created along with its first reply
App.open_board_draft = (image) => {
  let b = App.board
  b.view = `thread`

  b.thread = {
    id: 0,
    thread_id: null,
    subject: image.title || ``,
    body: ``,
    sage: false,
    created_at: Date.now(),
    bumped_at: Date.now(),
    reply_count: 0,
    image: image.name,
  }

  b.replies = []
  b.loading_thread_id = 0
  b.thread_pruned = false
  b.thread_latest_id = 0
  b.thread_seen_id = 0
  b.thread_unread_ids.clear()
  b.composer_open = false
  b.pending_replies = 0
  App.hide_board_preview()
  App.update_board_new_pill()
  DOM.hide(`#board_new_form`)
  DOM.el(`#board_reply_error`).textContent = ``
  App.render_board_thread()
  let scroll = DOM.el(`#board_scroll`)

  if (scroll) {
    scroll.scrollTop = 0
  }

  DOM.el(`#board_reply_input`).focus()
}

// Show or hide the new-thread composer in the catalog
App.toggle_board_composer = (force) => {
  let b = App.board
  b.composer_open = typeof force === `boolean` ? force : !b.composer_open
  let form = DOM.el(`#board_new_form`)

  if (!form) {
    return
  }

  form.classList.toggle(`hidden`, !b.composer_open)
  DOM.el(`#board_new_btn`)?.classList.toggle(`active`, b.composer_open)

  if (b.composer_open) {
    DOM.el(`#board_new_error`).textContent = ``
    DOM.el(`#board_subject_input`).focus()
  }
}

// Keep header buttons, title, and docked bars in sync with the active view
App.sync_board_chrome = () => {
  let b = App.board
  let is_thread = b.view === `thread`
  DOM.el(`#board_back`).classList.toggle(`hidden`, !is_thread)
  DOM.el(`#board_catalog_controls`).classList.toggle(`hidden`, is_thread)
  DOM.el(`#board_thread_controls`).classList.toggle(`hidden`, !is_thread)
  DOM.el(`#board_catalog`).classList.toggle(`hidden`, is_thread)
  DOM.el(`#board_thread_view`).classList.toggle(`hidden`, !is_thread)
  DOM.el(`#board_reply_bar`).classList.toggle(`hidden`, !is_thread)
  DOM.el(`#board_new_form`).classList.toggle(`hidden`, is_thread || !b.composer_open)
  DOM.el(`#board_new_btn`).classList.toggle(`active`, !is_thread && b.composer_open)

  let title = DOM.el(`#board_title`)
  let meta = DOM.el(`#board_thread_meta`)
  title.textContent = ``
  meta.textContent = ``

  if (is_thread && b.thread) {
    let label = DOM.create(`span`, `board_title_main`)
    label.textContent = board_is_draft(b.thread) ? `Image` : `No. ${b.thread.id}`
    title.append(label)

    if (b.thread.subject) {
      let subj = DOM.create(`span`, `board_title_sub`)
      subj.textContent = b.thread.subject
      title.append(subj)
    }

    meta.classList.remove(`hidden`)
    let live = DOM.create(`span`, `board_live_pill`)
    live.textContent = `Live`
    let count = DOM.create(`span`, `board_meta_stat`)
    let n = b.replies.length
    count.textContent = `${n} ${n === 1 ? `reply` : `replies`}`
    meta.append(live, count)

    if (b.thread_pruned) {
      let badge = DOM.create(`span`, `board_meta_badge full`)
      badge.textContent = `Pruned`
      meta.append(badge)
    }
    else if (n >= b.max_replies) {
      let badge = DOM.create(`span`, `board_meta_badge full`)
      badge.textContent = `Reply limit`
      meta.append(badge)
    }
    else if (n >= b.bump_limit) {
      let badge = DOM.create(`span`, `board_meta_badge warn`)
      badge.textContent = `Bump limit`
      meta.append(badge)
    }
  }
  else {
    let label = DOM.create(`span`, `board_title_main`)
    label.textContent = `/armtrak/`
    let sub = DOM.create(`span`, `board_title_tag`)
    sub.textContent = `Anonymous`
    title.append(label, sub)
    meta.classList.add(`hidden`)
  }

  // Disable reply composer while loading, pruned, or once max_replies is reached
  let reply_input = DOM.el(`#board_reply_input`)
  let reply_submit = DOM.el(`#board_reply_submit`)
  let sage_input = DOM.el(`#board_sage_input`)
  let locked = is_thread && (!b.thread || b.thread_pruned || (b.replies.length >= b.max_replies))

  if (reply_input) {
    reply_input.disabled = Boolean(locked)
    reply_submit.disabled = Boolean(locked || b.submitting)
    sage_input.disabled = Boolean(locked)

    if (b.thread_pruned) {
      reply_input.placeholder = `This thread was pruned from the board`
    }
    else if (b.thread && (b.replies.length >= b.max_replies)) {
      reply_input.placeholder = `This thread reached the reply limit (${b.max_replies})`
    }
    else if (board_is_draft(b.thread)) {
      reply_input.placeholder = `Be the first to comment on this image... (Ctrl+Enter to post)`
    }
    else {
      reply_input.placeholder = `Reply anonymously... (click any No. to quote, Ctrl+Enter to post)`
    }
  }
}

// Update character counters in both forms
App.update_board_counts = () => {
  let b = App.board
  let body = DOM.el(`#board_body_input`)
  let new_count = DOM.el(`#board_new_count`)
  let reply = DOM.el(`#board_reply_input`)
  let reply_count = DOM.el(`#board_reply_count`)

  if (body && new_count) {
    new_count.textContent = `${body.value.length}/${b.max_body}`
  }

  if (reply && reply_count) {
    reply_count.textContent = `${reply.value.length}/${b.max_body}`
  }
}

// Update relative age stamps across visible cards without full re-render
App.refresh_board_ages = () => {
  let nodes = DOM.els(`#board_overlay [data-board-ts]`)

  for (let node of nodes) {
    let ts = Number(node.dataset.boardTs)

    if (ts > 0) {
      node.textContent = board_format_age(ts)
    }
  }
}

// Check if the board scroll container is close to the bottom
App.is_board_near_bottom = () => {
  let scroll = DOM.el(`#board_scroll`)

  if (!scroll) {
    return true
  }

  return (scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight) < 80
}

// Scroll the board body to the bottom
App.scroll_board_bottom = (smooth = false) => {
  let scroll = DOM.el(`#board_scroll`)

  if (!scroll) {
    return
  }

  scroll.scrollTo({
    top: scroll.scrollHeight,
    behavior: smooth ? `smooth` : `auto`,
  })

  App.board.pending_replies = 0
  App.update_board_new_pill()
}

// Show or hide the floating "new replies" jump button
App.update_board_new_pill = () => {
  let pill = DOM.el(`#board_new_pill`)

  if (!pill) {
    return
  }

  let n = App.board.pending_replies

  if ((App.board.view !== `thread`) || (n <= 0)) {
    pill.classList.add(`hidden`)
    return
  }

  pill.textContent = `↓ ${n} new ${n === 1 ? `reply` : `replies`}`
  pill.classList.remove(`hidden`)
}

// Render one line of text with safe >>quotes and http/https links
function append_formatted_line(container, line, options) {
  let tokens = []
  let pattern = new RegExp(`(${BOARD_QUOTE_REGEX.source})|(${BOARD_URL_REGEX.source})`, `gi`)
  let last = 0

  for (let match of line.matchAll(pattern)) {
    let index = match.index

    if (index > last) {
      tokens.push({type: `text`, text: line.slice(last, index)})
    }

    if (match[1]) {
      tokens.push({type: `quote`, raw: match[1], id: Number(match[2])})
    }
    else if (match[3]) {
      tokens.push({type: `url`, raw: match[3]})
    }

    last = index + match[0].length
  }

  if (last < line.length) {
    tokens.push({type: `text`, text: line.slice(last)})
  }

  for (let token of tokens) {
    if (token.type === `text`) {
      container.append(document.createTextNode(token.text))
      continue
    }

    if (token.type === `quote`) {
      if (options.interactive) {
        container.append(App.make_board_quote_link(token.id))
      }
      else {
        let span = DOM.create(`span`, `board_quote_static`)
        span.textContent = token.raw
        container.append(span)
      }

      continue
    }

    // Strip trailing sentence punctuation from URLs
    let raw = token.raw
    let suffix = ``

    while (raw.length && /[.,!?;:'"]$/.test(raw)) {
      suffix = raw.slice(-1) + suffix
      raw = raw.slice(0, -1)
    }

    let safe_url = null

    try {
      let parsed = new URL(raw)

      if ((parsed.protocol === `http:`) || (parsed.protocol === `https:`)) {
        safe_url = parsed.href
      }
    }
    catch {
      safe_url = null
    }

    if (safe_url && options.interactive) {
      let link = DOM.create(`a`, `board_link`)
      link.href = safe_url
      link.target = `_blank`
      link.rel = `noopener noreferrer`
      link.textContent = raw
      container.append(link)
    }
    else {
      container.append(document.createTextNode(raw))
    }

    if (suffix) {
      container.append(document.createTextNode(suffix))
    }
  }
}

// Render multi-line post text with >greentext, >>quotes and safe URLs (no innerHTML)
App.render_board_body = (container, body, interactive = true) => {
  container.textContent = ``
  let lines = String(body || ``).split(`\n`)

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]
    let is_green = line.startsWith(`>`) && !/^>>\d+/.test(line)

    if (is_green) {
      let span = DOM.create(`span`, `board_greentext`)
      append_formatted_line(span, line, {interactive})
      container.append(span)
    }
    else {
      append_formatted_line(container, line, {interactive})
    }

    if (i < (lines.length - 1)) {
      container.append(document.createElement(`br`))
    }
  }
}

// Create a clickable/hoverable >>id quote link (used inside bodies and backlinks)
App.make_board_quote_link = (target_id, is_backlink = false) => {
  let b = App.board
  let link = DOM.create(`a`, is_backlink ? `board_backlink` : `board_quote`)
  link.href = `#post_${target_id}`
  link.dataset.postId = String(target_id)
  let exists = b.post_map.has(target_id)
  let is_op = b.thread && (b.thread.id === target_id)
  let label = `>>${target_id}`

  if (!is_backlink && is_op) {
    label += ` (OP)`
  }
  else if (!exists) {
    link.classList.add(`dead`)
  }

  link.textContent = label

  DOM.ev(link, `mouseenter`, () => {
    App.show_board_preview(target_id, link)
  })

  DOM.ev(link, `mouseleave`, () => {
    App.hide_board_preview()
  })

  DOM.ev(link, `click`, (e) => {
    e.preventDefault()
    App.hide_board_preview()
    App.jump_to_board_post(target_id)
  })

  return link
}

// Scroll smoothly to a post in the active thread and flash its border
App.jump_to_board_post = (id) => {
  let el = DOM.el(`#board_post_${id}`)

  if (!el) {
    return
  }

  el.scrollIntoView({behavior: `smooth`, block: `center`})
  el.classList.remove(`flash`)
  void el.offsetWidth
  el.classList.add(`flash`)

  setTimeout(() => {
    el.classList.remove(`flash`)
  }, BOARD_FLASH_MS)
}

// Show a floating chan-style preview of a quoted post next to the hovered link
App.show_board_preview = (target_id, anchor) => {
  let preview = DOM.el(`#board_quote_preview`)
  let overlay = DOM.el(`#board_overlay`)

  if (!preview || !overlay) {
    return
  }

  let post = App.board.post_map.get(target_id)
  preview.textContent = ``

  if (!post) {
    let missing = DOM.create(`div`, `board_preview_missing`)
    missing.textContent = `Post No. ${target_id} not in this thread`
    preview.append(missing)
  }
  else {
    let is_op = App.board.thread && (App.board.thread.id === post.id)
    preview.append(App.build_post_card(post, is_op, true))
  }

  preview.classList.remove(`hidden`)
  let o_rect = overlay.getBoundingClientRect()
  let a_rect = anchor.getBoundingClientRect()
  let p_rect = preview.getBoundingClientRect()
  let left = a_rect.left - o_rect.left
  let top = (a_rect.bottom - o_rect.top) + 6

  // Flip above the link if there isn't room below
  if ((top + p_rect.height) > (o_rect.height - 12)) {
    top = Math.max(10, (a_rect.top - o_rect.top) - p_rect.height - 6)
  }

  // Clamp horizontally inside the overlay
  if ((left + p_rect.width) > (o_rect.width - 12)) {
    left = Math.max(10, o_rect.width - p_rect.width - 12)
  }

  preview.style.left = `${Math.max(10, left)}px`
  preview.style.top = `${top}px`
}

// Hide the floating quote preview card
App.hide_board_preview = () => {
  DOM.el(`#board_quote_preview`)?.classList.add(`hidden`)
}

// Rebuild the post lookup map and backlinks index for the open thread
App.rebuild_board_thread_index = () => {
  let b = App.board
  b.post_map.clear()
  b.backlinks.clear()

  if (!b.thread) {
    return
  }

  let all = [b.thread, ...b.replies]

  for (let post of all) {
    b.post_map.set(post.id, post)
  }

  for (let post of b.replies) {
    for (let target_id of board_extract_quotes(post.body)) {
      if ((target_id === post.id) || !b.post_map.has(target_id)) {
        continue
      }

      let list = b.backlinks.get(target_id)

      if (!list) {
        list = []
        b.backlinks.set(target_id, list)
      }

      list.push(post.id)
    }
  }
}

// Render the catalog grid or list of active threads
App.render_board_catalog = () => {
  let b = App.board
  let catalog = DOM.el(`#board_catalog`)
  let layout_btn = DOM.el(`#board_layout_toggle`)

  if (!catalog) {
    return
  }

  catalog.className = b.layout === `list` ? `list` : `grid`

  if (layout_btn) {
    layout_btn.textContent = b.layout === `list` ? `Grid` : `List`
  }

  catalog.textContent = ``

  let visible = b.threads.filter(thread => {
    if (!b.filter) {
      return true
    }

    let hay = `${thread.id} ${thread.subject} ${thread.body}`.toLowerCase()
    return hay.includes(b.filter)
  })

  if (!visible.length) {
    let empty = DOM.create(`div`, `board_empty`)

    if (b.filter) {
      empty.textContent = `No threads match "${b.filter}"`
    }
    else {
      let msg = DOM.create(`div`)
      msg.textContent = `The board is quiet. Start the first anonymous thread.`
      let btn = DOM.create(`button`, `board_btn board_btn_primary`)
      btn.type = `button`
      btn.textContent = `+ New Thread`

      DOM.ev(btn, `click`, () => {
        App.toggle_board_composer(true)
      })

      empty.append(msg, btn)
    }

    catalog.append(empty)
    return
  }

  for (let thread of visible) {
    let card = DOM.create(`div`, `board_card`)
    card.dataset.threadId = String(thread.id)

    let top = DOM.create(`div`, `board_card_top`)
    let no = DOM.create(`span`, `board_card_no`)
    no.textContent = `No. ${thread.id}`
    let stats = DOM.create(`div`, `board_card_stats`)
    let replies = DOM.create(`span`, `board_card_replies`)
    replies.textContent = `R: ${thread.reply_count}`
    replies.title = `${thread.reply_count} ${thread.reply_count === 1 ? `reply` : `replies`}`

    if (thread.reply_count >= b.max_replies) {
      replies.classList.add(`full`)
    }
    else if (thread.reply_count >= b.bump_limit) {
      replies.classList.add(`warn`)
    }

    let age = DOM.create(`span`, `board_card_age`)
    age.dataset.boardTs = String(thread.bumped_at)
    age.textContent = board_format_age(thread.bumped_at)
    age.title = `Last bumped ${new Date(thread.bumped_at).toLocaleString()}`
    stats.append(replies, age)

    let del = DOM.create(`button`, `board_del_btn`)
    del.type = `button`
    del.title = `Delete thread (admin)`
    del.textContent = `×`

    DOM.ev(del, `click`, (e) => {
      e.stopPropagation()
      App.delete_board_post(thread.id, true)
    })

    stats.append(del)
    top.append(no, stats)
    card.append(top)

    if (thread.subject) {
      let subj = DOM.create(`div`, `board_card_subject`)
      subj.textContent = thread.subject
      card.append(subj)
    }

    // Image threads show their picture, they have no text of their own
    if (thread.image) {
      card.classList.add(`board_card_image`)
      card.append(App.build_board_image_block(thread.image, true))
    }
    else {
      let body = DOM.create(`div`, `board_card_body`)
      App.render_board_body(body, thread.body, false)
      card.append(body)
    }

    DOM.ev(card, `click`, () => {
      App.open_board_thread(thread.id)
    })

    catalog.append(card)
  }
}

// The picture an image thread is about. `compact` is just the preview (catalog cards
// and quote previews), the full block also says who placed it and can show it on the map.
// Once the image left the map only a note is left
App.build_board_image_block = (name, compact = false) => {
  let block = DOM.create(`div`, compact ? `board_image_block compact` : `board_image_block`)
  block.dataset.boardImage = name
  let image = board_find_image(name)

  if (!image) {
    block.classList.add(`gone`)
    block.textContent = `This image is no longer on the map`
    return block
  }

  let thumb = DOM.create(`img`, `board_image_thumb`)
  thumb.src = image.url
  thumb.alt = image.title || `Image`
  thumb.loading = `lazy`
  thumb.draggable = false
  block.append(thumb)

  if (compact) {
    return block
  }

  thumb.title = `Open in the image viewer`

  DOM.ev(thumb, `click`, () => {
    App.show_image_viewer(image)
  })

  let side = DOM.create(`div`, `board_image_side`)
  let by = DOM.create(`div`, `board_image_by`)
  by.textContent = `Placed by ${image.username || `someone`}`
  let show = DOM.create(`button`, `board_btn`)
  show.type = `button`
  show.textContent = `Show on map`
  show.title = `Close the board and move the camera to this image`

  DOM.ev(show, `click`, () => {
    App.show_image_on_map(image)
  })

  side.append(by, show)
  block.append(side)
  return block
}

// Redraw the pictures shown on the board after images were added to or removed from the map
App.refresh_board_images = () => {
  if (!App.board.built) {
    return
  }

  for (let el of DOM.els(`#board_overlay [data-board-image]`)) {
    el.replaceWith(App.build_board_image_block(el.dataset.boardImage, el.classList.contains(`compact`)))
  }
}

// Build a single post DOM card (used in thread view and quote hover previews)
App.build_post_card = (post, is_op, is_preview = false) => {
  let card = DOM.create(`article`, is_op ? `board_post board_op` : `board_post`)

  if (!is_preview) {
    card.id = `board_post_${post.id}`
  }

  // The OP of an image thread is the image itself, nobody wrote it
  let is_image = Boolean(is_op && post.image)
  let is_draft = board_is_draft(post)
  let head = DOM.create(`div`, `board_post_head`)
  let anon = DOM.create(`span`, `board_anon`)
  anon.textContent = is_image ? `Image thread` : `Anonymous`
  head.append(anon)

  // A draft has no number or date yet
  if (!is_draft) {
    let time = DOM.create(`span`, `board_post_time`)
    time.textContent = board_format_time(post.created_at)
    time.title = new Date(post.created_at).toLocaleString()
    let no = DOM.create(`button`, `board_post_no`)
    no.type = `button`
    no.textContent = `No. ${post.id}`
    no.title = `Quote >>${post.id}`

    if (!is_preview) {
      DOM.ev(no, `click`, () => {
        App.quote_board_post(post.id)
      })
    }

    head.append(time, no)
  }

  if (is_op) {
    let tag = DOM.create(`span`, `board_tag_op`)
    tag.textContent = `OP`
    head.append(tag)
  }
  else if (post.sage) {
    let tag = DOM.create(`span`, `board_tag_sage`)
    tag.textContent = `sage`
    head.append(tag)
  }

  if (!is_preview && !is_draft) {
    let del = DOM.create(`button`, `board_del_btn`)
    del.type = `button`
    del.title = is_op ? `Delete thread (admin)` : `Delete post (admin)`
    del.textContent = `Delete`

    DOM.ev(del, `click`, () => {
      App.delete_board_post(post.id, is_op)
    })

    head.append(del)
  }

  let backlinks = is_preview ? [] : App.board.backlinks.get(post.id) || []

  if (backlinks.length) {
    let bl = DOM.create(`span`, `board_backlinks`)

    for (let reply_id of backlinks) {
      bl.append(App.make_board_quote_link(reply_id, true))
    }

    head.append(bl)
  }

  card.append(head)

  if (is_op && post.subject) {
    let subj = DOM.create(`div`, `board_post_subject`)
    subj.textContent = post.subject
    card.append(subj)
  }

  if (is_image) {
    card.append(App.build_board_image_block(post.image, is_preview))
    return card
  }

  let body = DOM.create(`div`, `board_post_body`)
  App.render_board_body(body, post.body, !is_preview)
  card.append(body)
  return card
}

// Render the open thread (OP + all replies + backlinks)
App.render_board_thread = () => {
  let b = App.board
  let container = DOM.el(`#board_thread_view`)

  if (!container || !b.thread) {
    return
  }

  App.rebuild_board_thread_index()
  App.sync_board_chrome()
  container.textContent = ``
  container.append(App.build_post_card(b.thread, true))

  let replies_wrap = DOM.create(`div`, `board_replies`)

  if (!b.replies.length) {
    let empty = DOM.create(`div`, `board_no_replies`)

    empty.textContent = b.thread.image
      ? `No comments yet. Say something about this image.`
      : `No replies yet. Be the first to answer.`

    replies_wrap.append(empty)
  }
  else {
    for (let reply of b.replies) {
      replies_wrap.append(App.build_post_card(reply, false))
    }
  }

  container.append(replies_wrap)
}

// Insert >>id into the reply box and focus it
App.quote_board_post = (id) => {
  let input = DOM.el(`#board_reply_input`)

  if (!input || input.disabled) {
    return
  }

  let token = `>>${id}\n`
  let val = input.value
  let start = input.selectionStart ?? val.length
  let end = input.selectionEnd ?? val.length
  let prefix = (start > 0) && (val[start - 1] !== `\n`) ? `\n` : ``
  let inserted = prefix + token
  let next = val.slice(0, start) + inserted + val.slice(end)

  if (next.length > App.board.max_body) {
    return
  }

  input.value = next
  let caret = start + inserted.length
  input.focus()
  input.setSelectionRange(caret, caret)
  App.update_board_counts()
}

// Clear in-flight submit state so a lost packet or disconnect never leaves forms locked
App.reset_board_submit = (error_msg = ``) => {
  let b = App.board
  let scope = b.submit_scope
  b.submitting = false
  b.submit_scope = ``

  if (b.submit_timer) {
    clearTimeout(b.submit_timer)
    b.submit_timer = null
  }

  let new_submit = DOM.el(`#board_new_submit`)
  let reply_submit = DOM.el(`#board_reply_submit`)

  if (new_submit) {
    new_submit.disabled = false
  }

  if (reply_submit) {
    let locked = !b.thread || b.thread_pruned || (b.replies.length >= b.max_replies)
    reply_submit.disabled = Boolean(locked)
  }

  if (error_msg) {
    let target = scope === `create` ? DOM.el(`#board_new_error`) : DOM.el(`#board_reply_error`)

    if (target) {
      target.textContent = error_msg
    }
  }
}

// Start a safety watchdog timer for an outgoing board post
function start_board_submit(scope) {
  let b = App.board
  b.submitting = true
  b.submit_scope = scope

  if (b.submit_timer) {
    clearTimeout(b.submit_timer)
  }

  b.submit_timer = setTimeout(() => {
    if (b.submitting) {
      App.reset_board_submit(`Request timed out, try again`)
    }
  }, BOARD_SUBMIT_TIMEOUT_MS)
}

// Send a new thread request to the server
App.submit_board_thread = () => {
  let b = App.board

  if (b.submitting) {
    return
  }

  let subj = DOM.el(`#board_subject_input`)
  let body = DOM.el(`#board_body_input`)
  let err = DOM.el(`#board_new_error`)
  let text = body.value.trim()

  if (!text) {
    err.textContent = `Message can't be empty`
    body.focus()
    return
  }

  err.textContent = ``
  start_board_submit(`create`)
  DOM.el(`#board_new_submit`).disabled = true

  App.emit(App.socket, `board_create_thread`, {
    subject: subj.value,
    body: body.value,
  })
}

// Send a reply request for the open thread
App.submit_board_reply = () => {
  let b = App.board

  if (b.submitting || !b.thread || b.thread_pruned) {
    return
  }

  let input = DOM.el(`#board_reply_input`)
  let sage = DOM.el(`#board_sage_input`)
  let err = DOM.el(`#board_reply_error`)

  if (input.disabled) {
    return
  }

  if (!input.value.trim()) {
    err.textContent = `Reply can't be empty`
    input.focus()
    return
  }

  err.textContent = ``
  start_board_submit(`reply`)
  DOM.el(`#board_reply_submit`).disabled = true

  let payload = {body: input.value, sage: sage.checked}

  // A draft has no thread to reply to yet, the server finds or creates it from the image
  if (board_is_draft(b.thread)) {
    payload.image = b.thread.image
  }
  else {
    payload.thread_id = b.thread.id
  }

  App.emit(App.socket, `board_reply`, payload)
}

// Admin delete action from the board UI
App.delete_board_post = (id, is_thread) => {
  if (!App.is_admin) {
    return
  }

  let label = is_thread ? `thread No. ${id} and all its replies` : `post No. ${id}`

  if (!confirm(`Delete ${label} for everyone?`)) {
    return
  }

  App.emit(App.socket, `board_delete`, {id})
}

// Handle Escape while the board overlay is open (returns true when consumed)
App.check_board_keys = (e) => {
  let b = App.board

  if (!b.open) {
    return false
  }

  // Let chat input keep working normally when the user explicitly clicked it
  let active = document.activeElement

  if (active === DOM.el(`#chat_input`)) {
    return false
  }

  if (e.key === `Escape`) {
    e.preventDefault()
    App.hide_board_preview()

    if (b.composer_open && (b.view === `catalog`)) {
      App.toggle_board_composer(false)
    }
    else if (b.view === `thread`) {
      App.show_board_catalog(true)
    }
    else {
      App.close_board()
    }

    return true
  }

  // Swallow other keys while browsing/typing on the board so ship controls never trigger
  return true
}

// Chat command ("board", "/board", ".board") to toggle the anonymous board
App.check_board_cmd = (msg) => {
  if (![`board`, `/board`, `.board`].includes(msg)) {
    return false
  }

  App.toggle_board()
  return true
}

// Socket update: received full catalog list
App.on_board_list = (data) => {
  let b = App.board
  b.threads = Array.isArray(data.threads) ? data.threads : []
  b.bump_limit = Number(data.bump_limit) || b.bump_limit
  b.max_replies = Number(data.max_replies) || b.max_replies
  b.max_subject = Number(data.max_subject) || b.max_subject
  b.max_body = Number(data.max_body) || b.max_body

  // Keep form maxLength limits synced with the server's vars.json
  let subj = DOM.el(`#board_subject_input`)
  let body = DOM.el(`#board_body_input`)
  let reply = DOM.el(`#board_reply_input`)

  if (subj) {
    subj.maxLength = b.max_subject
  }

  if (body) {
    body.maxLength = b.max_body
  }

  if (reply) {
    reply.maxLength = b.max_body
  }

  App.update_board_counts()
  reset_image_threads(b.threads)

  for (let thread of b.threads) {
    b.latest_id = Math.max(b.latest_id, thread.id)
  }

  if (b.open && (b.view === `catalog`)) {
    App.mark_board_seen()
    App.sync_board_chrome()
    App.render_board_catalog()
  }
}

// Socket update: received one thread and its replies
App.on_board_thread = (data) => {
  let b = App.board

  if (!data.thread) {
    return
  }

  // Drop stale responses if the player switched threads or returned to the catalog
  if (!b.open || (b.view !== `thread`)) {
    return
  }

  let expected = b.loading_thread_id || (b.thread ? b.thread.id : 0)

  if (expected && (data.thread.id !== expected)) {
    return
  }

  b.loading_thread_id = 0
  b.thread_pruned = false
  b.thread = data.thread
  b.replies = Array.isArray(data.replies) ? data.replies : []
  b.bump_limit = Number(data.bump_limit) || b.bump_limit
  b.max_replies = Number(data.max_replies) || b.max_replies
  let thread_max = b.thread.id

  for (let reply of b.replies) {
    if (!reply.sage) {
      thread_max = Math.max(thread_max, reply.id)
    }
  }

  b.latest_id = Math.max(b.latest_id, thread_max)
  b.thread_latest_id = thread_max
  b.thread_seen_id = thread_max
  b.thread_unread_ids.clear()

  if (b.thread.image) {
    track_image_thread(b.thread)
    b.image_threads.get(b.thread.image).unread = false
    image_threads_changed()
  }

  App.mark_board_seen()
  App.render_board_thread()
  let scroll = DOM.el(`#board_scroll`)

  if (scroll) {
    scroll.scrollTop = 0
  }
}

// Socket update: another player (or us) created a new thread
App.on_board_new_thread = (data) => {
  let b = App.board
  let thread = data.thread

  if (!thread) {
    return
  }

  b.latest_id = Math.max(b.latest_id, thread.id)
  let pruned = new Set(Array.isArray(data.pruned) ? data.pruned : [])

  if (!b.open || (b.view !== `catalog`)) {
    b.catalog_unread_ids.set(thread.id, thread.id)
  }

  for (let [post_id, tid] of b.catalog_unread_ids) {
    if (pruned.has(tid)) {
      b.catalog_unread_ids.delete(post_id)
    }
  }

  b.threads = [thread, ...b.threads.filter(t => (t.id !== thread.id) && !pruned.has(t.id))]
  forget_image_threads(pruned)

  if (thread.image) {
    track_image_thread(thread)
    image_threads_changed()

    // The image being drafted on just got its real thread (from us or someone else), move into it.
    // Whatever is typed in the reply box stays there
    if (b.open && (b.view === `thread`) && board_is_draft(b.thread) && (b.thread.image === thread.image)) {
      App.open_board_thread(thread.id)
      return
    }
  }

  if (b.thread && pruned.has(b.thread.id)) {
    if (b.open) {
      b.thread_pruned = true

      if (b.view === `thread`) {
        App.sync_board_chrome()
      }
    }
    else {
      // A pruned thread can never receive new replies; return to catalog tracking
      b.view = `catalog`
      b.thread = null
      b.replies = []
      b.loading_thread_id = 0
      b.thread_pruned = false
      b.thread_latest_id = 0
      b.thread_seen_id = 0
      b.thread_unread_ids.clear()
    }
  }

  if (b.open) {
    if (b.view === `catalog`) {
      App.mark_board_seen(thread.id)
      App.render_board_catalog()
    }
  }
  else {
    App.update_board_unread()
  }
}

// Socket update: our own new thread succeeded
App.on_board_created = (data) => {
  let b = App.board
  App.reset_board_submit()
  DOM.el(`#board_subject_input`).value = ``
  DOM.el(`#board_body_input`).value = ``
  DOM.el(`#board_new_error`).textContent = ``
  App.update_board_counts()
  App.toggle_board_composer(false)

  if (data?.thread) {
    App.mark_board_seen(data.thread.id)
  }

  if (b.open && data.thread) {
    App.open_board_thread(data.thread.id)
  }
}

// Append one live reply into the open thread without wiping existing posts or text selection
function append_live_reply(post) {
  let b = App.board
  b.post_map.set(post.id, post)
  let replies_wrap = DOM.el(`#board_thread_view .board_replies`)

  if (!replies_wrap) {
    App.render_board_thread()
    return
  }

  DOM.el(`.board_no_replies`, replies_wrap)?.remove()
  replies_wrap.append(App.build_post_card(post, false))

  // Add backlinks onto any posts in this thread that the new reply quoted
  for (let target_id of board_extract_quotes(post.body)) {
    if ((target_id === post.id) || !b.post_map.has(target_id)) {
      continue
    }

    let list = b.backlinks.get(target_id)

    if (!list) {
      list = []
      b.backlinks.set(target_id, list)
    }

    if (list.includes(post.id)) {
      continue
    }

    list.push(post.id)
    let target_el = DOM.el(`#board_post_${target_id}`)

    if (!target_el) {
      continue
    }

    let bl = DOM.el(`.board_backlinks`, target_el)

    if (!bl) {
      bl = DOM.create(`span`, `board_backlinks`)
      DOM.el(`.board_post_head`, target_el)?.append(bl)
    }

    bl.append(App.make_board_quote_link(post.id, true))
  }

  App.sync_board_chrome()
}

// Socket update: a live reply arrived for any thread
App.on_board_new_reply = (data) => {
  let b = App.board
  let post = data.post

  if (!post) {
    return
  }

  let is_watched_thread = Boolean(b.thread && (b.thread.id === data.thread_id))

  // Saged replies intentionally stay quiet and don't light the Board button indicator
  if (!post.sage) {
    b.latest_id = Math.max(b.latest_id, post.id)

    if (!b.open || (b.view !== `catalog`)) {
      b.catalog_unread_ids.set(post.id, data.thread_id)
    }

    if (is_watched_thread) {
      b.thread_latest_id = Math.max(b.thread_latest_id, post.id)

      if (!b.open) {
        b.thread_unread_ids.add(post.id)
      }
    }
  }

  let image_thread = image_thread_by_id(data.thread_id)

  if (image_thread) {
    let watching = b.open && (is_watched_thread || (b.loading_thread_id === data.thread_id))
    image_thread.entry.reply_count = Number(data.reply_count)

    if (!post.sage && !watching) {
      image_thread.entry.unread = true
    }

    image_threads_changed()
  }

  let existing = b.threads.find(t => t.id === data.thread_id)

  if (existing) {
    existing.reply_count = Number(data.reply_count)
    existing.bumped_at = Number(data.bumped_at)

    if (data.bumped) {
      b.threads.sort((a, c) => (c.bumped_at - a.bumped_at) || (c.id - a.id))
    }
  }

  if (!b.open) {
    if (!post.sage) {
      App.update_board_unread()
    }

    return
  }

  if (b.view === `catalog`) {
    App.mark_board_seen(post.id)
    App.render_board_catalog()
    return
  }

  if (is_watched_thread) {
    App.mark_board_seen(post.id)
    let was_near_bottom = App.is_board_near_bottom()
    let is_new = !b.replies.some(r => r.id === post.id)

    if (is_new) {
      b.replies.push(post)
    }

    b.thread.reply_count = Number(data.reply_count)
    b.thread.bumped_at = Number(data.bumped_at)

    if (is_new) {
      append_live_reply(post)
    }
    else {
      App.sync_board_chrome()
    }

    if (was_near_bottom) {
      App.scroll_board_bottom(true)
    }
    else if (is_new) {
      b.pending_replies += 1
      App.update_board_new_pill()
    }
  }
}

// Socket update: our own reply succeeded
App.on_board_replied = (data) => {
  let b = App.board
  App.reset_board_submit()
  let input = DOM.el(`#board_reply_input`)
  let sage = DOM.el(`#board_sage_input`)

  if (input) {
    input.value = ``
  }

  if (sage) {
    sage.checked = false
  }

  DOM.el(`#board_reply_error`).textContent = ``
  App.update_board_counts()

  // The image already had a thread we didn't know about, so no new thread was announced
  if (b.open && (b.view === `thread`) && board_is_draft(b.thread) && data?.thread_id) {
    App.open_board_thread(data.thread_id)
    return
  }

  if (data?.post) {
    if (b.open) {
      if ((b.view !== `thread`) || (b.thread?.id === data.thread_id)) {
        App.mark_board_seen(data.post.id)
      }
    }
    else {
      // If the user closed the board before the ack arrived, clear only their own post
      if (b.catalog_unread_ids.delete(data.post.id)) {
        b.latest_id = Math.max(b.seen_id, b.init_latest_id, ...b.catalog_unread_ids.keys())
      }

      if ((b.thread?.id === data.thread_id) && b.thread_unread_ids.delete(data.post.id)) {
        b.thread_latest_id = b.thread_unread_ids.size
          ? Math.max(...b.thread_unread_ids)
          : b.thread_seen_id
      }

      App.update_board_unread()
    }
  }

  if (b.open && (b.view === `thread`)) {
    App.scroll_board_bottom(true)
  }
}

// Socket update: a post or thread was removed by an admin
App.on_board_deleted = (data) => {
  let b = App.board

  let removed_catalog_unread = false

  if (data.is_thread) {
    forget_image_threads(new Set([data.thread_id]))

    for (let [post_id, tid] of b.catalog_unread_ids) {
      if (tid === data.thread_id) {
        b.catalog_unread_ids.delete(post_id)
        removed_catalog_unread = true
      }
    }

    b.threads = b.threads.filter(t => t.id !== data.thread_id)
    let viewing = (b.thread && (b.thread.id === data.thread_id)) || (b.loading_thread_id === data.thread_id)

    if (b.open && (b.view === `thread`) && viewing) {
      App.show_board_catalog(true)
      return
    }

    if (!b.open && viewing) {
      b.view = `catalog`
      b.thread = null
      b.replies = []
      b.loading_thread_id = 0
      b.thread_pruned = false
      b.thread_latest_id = 0
      b.thread_seen_id = 0
      b.thread_unread_ids.clear()
      removed_catalog_unread = true
    }
  }
  else {
    if (b.catalog_unread_ids.delete(data.id)) {
      removed_catalog_unread = true
    }

    let t = b.threads.find(item => item.id === data.thread_id)

    if (t) {
      t.reply_count = Number(data.reply_count)
    }

    let image_thread = image_thread_by_id(data.thread_id)

    if (image_thread) {
      image_thread.entry.reply_count = Number(data.reply_count)
      image_threads_changed()
    }

    if (b.thread && (b.thread.id === data.thread_id)) {
      b.replies = b.replies.filter(r => r.id !== data.id)
      b.thread.reply_count = Number(data.reply_count)
      b.pending_replies = Math.min(b.pending_replies, b.replies.length)
      App.update_board_new_pill()

      if (!b.open && b.thread_unread_ids.delete(data.id)) {
        b.thread_latest_id = b.thread_unread_ids.size
          ? Math.max(...b.thread_unread_ids)
          : b.thread_seen_id

        App.update_board_unread()
      }

      if (b.open && (b.view === `thread`)) {
        App.render_board_thread()
        return
      }
    }
  }

  if (removed_catalog_unread) {
    b.latest_id = Math.max(b.seen_id, b.init_latest_id, ...b.catalog_unread_ids.keys())
    App.update_board_unread()
  }

  if (b.open && (b.view === `catalog`)) {
    App.render_board_catalog()
  }
}

// Socket update: entire board was cleared by an admin
App.on_board_cleared = () => {
  let b = App.board
  b.view = `catalog`
  b.threads = []
  b.thread = null
  b.replies = []
  b.loading_thread_id = 0
  b.thread_pruned = false
  b.latest_id = 0
  b.init_latest_id = 0
  b.catalog_unread_ids.clear()
  b.thread_latest_id = 0
  b.thread_seen_id = 0
  b.thread_unread_ids.clear()
  b.post_map.clear()
  b.backlinks.clear()
  b.image_threads.clear()
  image_threads_changed()
  App.update_board_unread()

  if (b.open) {
    App.show_board_catalog(false)
  }
}

// Socket update: inline error feedback for create/reply/thread actions
App.on_board_error = (data) => {
  let b = App.board
  App.reset_board_submit()
  let msg = data.message || `Something went wrong`

  if (data.scope === `create`) {
    let err = DOM.el(`#board_new_error`)

    if (err) {
      err.textContent = msg
    }
  }
  else if (data.scope === `reply`) {
    let err = DOM.el(`#board_reply_error`)

    if (err) {
      err.textContent = msg
    }
  }
  else if (data.scope === `thread`) {
    if (b.open && (b.view === `thread`)) {
      App.show_board_catalog(true)
    }
  }
  else {
    App.chat_msg({msg})
  }
}
