// Popups for placing images and playing songs, so players don't need to know the img / yt syntax.
// A search shows the results only to the searcher, nothing is shared until one is picked.
// Links skip the picker and go through the same paths as the typed commands

const MEDIA_BUTTONS = [`#image_button`, `#play_song`]

// Same cut the server applies to search queries
const MEDIA_QUERY_MAX = 200

// Just above the server's search cap, so a dropped or stalled search can't lock the popup
const MEDIA_SEARCH_TIMEOUT = 15 * App.SECOND
const MEDIA_DEFAULT_GRID_COLS = 4

App.setup_media = () => {
  DOM.ev(`#image_button`, `click`, () => {
    App.show_image_prompt()
  })

  DOM.ev(`#play_song`, `click`, () => {
    App.show_song_prompt()
  })

  // Keep the normal tooltips to restore them after the grace period
  for (let sel of MEDIA_BUTTONS) {
    let el = DOM.el(sel)
    el.dataset.title = el.title
  }
}

// Format a remaining wait in ms as "42s" or "1m 15s"
App.format_media_wait = (ms) => {
  let total = Math.max(1, Math.ceil(ms / App.SECOND))
  let mins = Math.floor(total / 60)
  let secs = total % 60
  return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`
}

// Keep a 1s UI tick running only while at least one media timer or charge refill is active
App.sync_media_timer = () => {
  clearInterval(App.media_grace_interval)
  let refilling = (App.image_max > 0) && (App.image_charges < App.image_max) && (App.image_next_date > 0)
  let active = (App.media_grace_left() > 0) || (App.image_wait_left() > 0) || (App.youtube_wait_left() > 0) || refilling

  if (active) {
    App.media_grace_interval = setInterval(App.update_media_lock, App.SECOND)
  }
}

// New players wait a few minutes before sharing media (media_grace_minutes).
// The server sends the remaining ms on join and when admin status changes (admins skip it).
// The server still enforces it, this only keeps the UI honest about it
App.set_media_grace = (ms) => {
  let left = Math.max(0, Number(ms) || 0)
  App.media_unlock_date = Date.now() + left

  if (left > 0) {
    App.media_was_locked = true
  }

  App.update_media_lock()
  App.sync_media_timer()
}

// Sync per-button cooldowns and song lock state from the server
App.set_media_state = (state) => {
  if (!state) {
    return
  }

  let now = Date.now()
  let img_wait = Math.max(0, Number(state.image_wait_ms) || 0)
  let img_next = Math.max(0, Number(state.image_next_ms) || 0)
  let yt_wait = Math.max(0, Number(state.youtube_wait_ms) || 0)
  App.image_unlock_date = img_wait > 0 ? now + img_wait : 0
  App.image_next_date = img_next > 0 ? now + img_next : 0
  App.image_refill_ms = Math.max(0, Number(state.image_refill_ms) || 0)
  App.image_charges = Math.max(0, Number(state.image_charges) || 0)
  App.image_max = Math.max(0, Number(state.image_max) || 0)
  App.youtube_unlock_date = yt_wait > 0 ? now + yt_wait : 0
  App.youtube_lock_reason = state.youtube_reason || ``
  App.youtube_lock_picker = state.youtube_picker || ``
  App.update_media_lock()
  App.sync_media_timer()
}

App.media_grace_left = () => {
  return Math.max(0, (App.media_unlock_date || 0) - Date.now())
}

App.image_wait_left = () => {
  return Math.max(0, (App.image_unlock_date || 0) - Date.now())
}

App.youtube_wait_left = () => {
  return Math.max(0, (App.youtube_unlock_date || 0) - Date.now())
}

App.media_wait_text = () => {
  return `New players can share images and music in ${App.format_media_wait(App.media_grace_left())}`
}

App.image_wait_text = () => {
  return `Wait ${App.format_media_wait(App.image_wait_left())} before placing another image`
}

App.youtube_wait_text = () => {
  let time = App.format_media_wait(App.youtube_wait_left())

  if (App.youtube_lock_reason === `lock`) {
    return App.youtube_lock_picker
      ? `Current song is locked for ${time} (picked by ${App.youtube_lock_picker})`
      : `Current song is locked for ${time}`
  }

  return `You can pick another song in ${time}`
}

// Dim the media buttons and show the countdown in their tooltips while locked
App.update_media_lock = () => {
  let img_el = DOM.el(`#image_button`)
  let yt_el = DOM.el(`#play_song`)

  // Spectators can listen to music and view images, but sharing requires launching first
  if (App.joined === false) {
    if (img_el) {
      img_el.classList.add(`media_locked`)
      img_el.title = `Launch to place images`
    }

    if (yt_el) {
      yt_el.classList.add(`media_locked`)
      yt_el.title = `Launch to play a song`
    }

    clearInterval(App.media_grace_interval)
    return
  }

  let now = Date.now()

  // Advance local image charges as each refill completes so the tooltip never stays stale
  while ((App.image_max > 0) && (App.image_charges < App.image_max) && (App.image_next_date > 0) && (now >= App.image_next_date)) {
    App.image_charges += 1

    if ((App.image_charges < App.image_max) && (App.image_refill_ms > 0)) {
      App.image_next_date += App.image_refill_ms
    }
    else {
      App.image_next_date = 0
    }
  }

  let grace_locked = App.media_grace_left() > 0
  let img_locked = App.image_wait_left() > 0
  let yt_locked = App.youtube_wait_left() > 0

  if (!img_locked && (App.image_max > 0) && (App.image_charges === 0)) {
    App.image_charges = 1
  }

  if (img_el) {
    let base = img_el.dataset.title ?? ``
    img_el.classList.toggle(`media_locked`, grace_locked || img_locked)

    if (grace_locked) {
      img_el.title = App.media_wait_text()
    }
    else if (img_locked) {
      img_el.title = App.image_wait_text()
    }
    else if ((App.image_max > 0) && (App.image_charges < App.image_max)) {
      img_el.title = `${base} (${App.image_charges}/${App.image_max} ready)`
    }
    else {
      img_el.title = base
    }
  }

  if (yt_el) {
    let base = yt_el.dataset.title ?? ``
    yt_el.classList.toggle(`media_locked`, grace_locked || yt_locked)

    if (grace_locked) {
      yt_el.title = App.media_wait_text()
    }
    else if (yt_locked) {
      yt_el.title = App.youtube_wait_text()
    }
    else {
      yt_el.title = base
    }
  }

  if (!grace_locked && App.media_was_locked) {
    App.media_was_locked = false
    App.chat_msg({icon: `🔓`, msg: `You can now share images and music`})
  }

  let refilling = (App.image_max > 0) && (App.image_charges < App.image_max) && (App.image_next_date > 0)

  if (!grace_locked && !img_locked && !yt_locked && !refilling) {
    clearInterval(App.media_grace_interval)
  }
}

// Returns true (and says how long to wait) when the player can't share media yet
App.check_media_lock = () => {
  if (App.media_grace_left() <= 0) {
    return false
  }

  App.chat_msg({icon: `⏳`, msg: App.media_wait_text()})
  return true
}

// Returns true (and explains the wait) when placing an image is currently on cooldown
App.check_image_lock = () => {
  if (App.check_media_lock()) {
    return true
  }

  if (App.image_wait_left() <= 0) {
    return false
  }

  App.chat_msg({icon: `⏳`, msg: App.image_wait_text()})
  return true
}

// Returns true (and explains the wait) when YouTube is currently locked or on cooldown
App.check_youtube_lock = () => {
  if (App.check_media_lock()) {
    return true
  }

  if (App.youtube_wait_left() <= 0) {
    return false
  }

  App.chat_msg({icon: `⏳`, msg: App.youtube_wait_text()})
  return true
}

App.is_url = (s) => {
  return /^https?:\/\//i.test(s)
}

// Also matches links pasted without the scheme, like youtu.be/abc
App.is_youtube_url = (s) => {
  return /^(https?:\/\/)?([a-z]+\.)?(youtube\.com|youtu\.be)\//i.test(s)
}

// Shared modal with a single text field and a results area below it.
// opts: title, hint, placeholder, submit (button text), empty_error, value (initial text),
// on_submit(value), plus optional info (element shown above the field)
// and extra ({text, title, on_click}, placed left of Cancel). The modal stays open after on_submit,
// call App.close_media() when done. Returns the parts that get updated later
App.media_prompt = (opts) => {
  if (App.msg_media && App.msg_media.is_open()) {
    App.msg_media.close()
  }

  if (App.reset_arrows) {
    App.reset_arrows()
  }

  if (App.cancel_laser_charge) {
    App.cancel_laser_charge()
  }

  let input = DOM.create(`input`, `media_input`)
  let ui

  let msg = Msg.factory({
    class: `blue`,
    persistent: false,
    window_x: `floating_right`,
    after_show: () => {
      // Deferred, the chat's Enter handler focuses the canvas right after a typed command opens this
      setTimeout(() => {
        if ((App.media_ui === ui) && !ui.searching) {
          if (ui.results.children.length && (ui.selected_index >= 0)) {
            App.select_media_result(ui.selected_index, true)
          }
          else {
            input.focus()
          }
        }
      }, 0)
    },
    after_close: () => {
      // A newer prompt may have replaced this one already
      if (App.msg_media === msg) {
        clearTimeout(App.media_search_timeout)
        App.msg_media = undefined
        App.media_ui = undefined
        App.focus_canvas()
      }
    },
  })

  App.msg_media = msg
  let c = DOM.create(`div`, `media_container`)
  let title = DOM.create(`div`, `media_title`)
  title.textContent = opts.title
  let hint = DOM.create(`div`, `media_hint`)
  hint.textContent = opts.hint
  input.type = `text`
  input.spellcheck = false
  input.autocomplete = `off`
  input.placeholder = opts.placeholder
  input.value = opts.value || ``
  let status = DOM.create(`div`, `media_status hidden`)
  let loading = DOM.create(`div`, `media_loading hidden`)
  let spinner = DOM.create(`div`, `media_spinner`)
  let loading_text = DOM.create(`div`, `media_loading_text`)
  loading.append(spinner)
  loading.append(loading_text)
  let results = DOM.create(`div`, `media_results hidden`)
  let buttons = DOM.create(`div`, `media_buttons`)
  let extra

  if (opts.extra) {
    extra = DOM.create(`div`, `media_button media_extra`)
    extra.textContent = opts.extra.text
    extra.title = opts.extra.title || ``

    DOM.ev(extra, `click`, () => {
      if (ui.searching) {
        return
      }

      opts.extra.on_click()
    })

    buttons.append(extra)
  }

  let cancel = DOM.create(`div`, `media_button`)
  cancel.textContent = `Cancel`
  let submit = DOM.create(`div`, `media_button media_submit`)
  submit.textContent = opts.submit
  buttons.append(cancel)
  buttons.append(submit)

  ui = {
    container: c,
    input,
    status,
    loading,
    loading_text,
    results,
    submit,
    extra,
    empty_error: opts.empty_error,
    query: ``,
    searching: false,
    search_id: 0,
    selected_index: -1,
    pointer_x: null,
    pointer_y: null,
    pressed_keys: {},
  }

  // Validate inline so an empty submit explains itself instead of silently doing nothing
  let confirm = () => {
    if (ui.searching) {
      return
    }

    let value = App.clean_string(input.value)

    if (!value) {
      App.media_status(opts.empty_error, true)
      input.focus()
      return
    }

    opts.on_submit(value)
  }

  DOM.ev(cancel, `click`, () => {
    App.close_media()
  })

  DOM.ev(submit, `click`, confirm)

  // Keep keystrokes from leaking into the game's global key handlers
  DOM.ev(input, `keydown`, (e) => {
    e.stopPropagation()

    if (e.key === `Enter`) {
      e.preventDefault()
      confirm()
    }
    else if (e.key === `Escape`) {
      App.close_media()
    }
    else if ((e.key === `ArrowDown`) && results.children.length) {
      e.preventDefault()
      let idx = (ui.selected_index >= 0) && (ui.selected_index < results.children.length) ? ui.selected_index : 0
      App.select_media_result(idx, true)
    }
  })

  // Sync hover selection only on genuine pointer motion so scrolling with WASD/Arrows
  // under a stationary mouse cursor never yanks selection back
  DOM.ev(results, `mousemove`, (e) => {
    let item = e.target?.closest?.(`.media_result`)

    if (!item) {
      return
    }

    if ((typeof e.clientX === `number`) && (typeof e.clientY === `number`)) {
      if ((e.clientX === ui.pointer_x) && (e.clientY === ui.pointer_y)) {
        return
      }

      ui.pointer_x = e.clientX
      ui.pointer_y = e.clientY
    }

    let idx = Array.from(results.children).indexOf(item)

    if (idx !== -1) {
      App.select_media_result(idx, false)
    }
  })

  DOM.ev(results, `focusin`, (e) => {
    let item = e.target?.closest?.(`.media_result`)

    if (!item) {
      return
    }

    let idx = Array.from(results.children).indexOf(item)

    if (idx !== -1) {
      App.select_media_result(idx, false)
    }
  })

  c.append(title)
  c.append(hint)

  if (opts.info) {
    c.append(opts.info)
  }

  c.append(input)
  c.append(status)
  c.append(loading)
  c.append(results)
  c.append(buttons)
  App.media_ui = ui
  msg.set(c)
  msg.show()
  return ui
}

App.close_media = () => {
  if (App.msg_media) {
    App.msg_media.close()
  }
}

// Show a line under the input, red when it's an error; empty text hides it
App.media_status = (text, is_error = false) => {
  let ui = App.media_ui

  if (!ui) {
    return
  }

  ui.status.textContent = text
  ui.status.classList.toggle(`hidden`, !text)
  ui.status.classList.toggle(`media_status_error`, Boolean(text && is_error))
}

// Toggle the loading indicator and lock search controls while waiting on the server.
// Cancel stays active so the player can always bail out of a slow search
App.set_media_searching = (ui, searching, kind = ui?.kind) => {
  if (!ui) {
    return
  }

  ui.searching = searching
  ui.input.disabled = searching
  ui.submit.classList.toggle(`disabled`, searching)
  ui.submit.setAttribute(`aria-disabled`, String(searching))

  if (ui.extra) {
    ui.extra.classList.toggle(`disabled`, searching)
    ui.extra.setAttribute(`aria-disabled`, String(searching))
  }

  ui.loading.classList.toggle(`hidden`, !searching)

  if (searching) {
    ui.loading_text.textContent = kind === `image` ? `Searching images` : `Searching YouTube`
    App.media_status(``)
  }
  else if (App.media_ui === ui) {
    ui.input.focus()
  }
}

// End an active search with an error so a timeout or disconnect unlocks the popup cleanly
App.fail_media_search = (message) => {
  let ui = App.media_ui

  if (!ui || !ui.searching) {
    return
  }

  clearTimeout(App.media_search_timeout)
  App.set_media_searching(ui, false)
  App.media_status(message, true)
}

// Ask the server for results, they arrive in App.on_media_results
App.media_search = (kind, query) => {
  let ui = App.media_ui

  if (!ui || ui.searching) {
    return
  }

  // Match the server's trimming and length cap before sending
  query = String(query || ``).trim().slice(0, MEDIA_QUERY_MAX).trim()

  if (!query) {
    App.media_status(ui.empty_error || `Type something to search for`, true)
    ui.input.focus()
    return
  }

  if (!App.socket || !App.socket.connected) {
    App.media_status(`Not connected to the server`, true)
    ui.input.focus()
    return
  }

  App.media_search_seq = (App.media_search_seq || 0) + 1
  let search_id = App.media_search_seq
  ui.kind = kind
  ui.query = query
  ui.search_id = search_id
  ui.selected_index = -1
  ui.pointer_x = null
  ui.pointer_y = null
  ui.pressed_keys = {}
  ui.results.replaceChildren()
  ui.results.classList.add(`hidden`)
  ui.container.classList.remove(`media_wide`)
  App.set_media_searching(ui, true, kind)
  App.emit(App.socket, `media_results`, {kind, query, id: search_id})

  // Safety net: a dropped, stalled, or timed-out search can never leave the popup locked
  clearTimeout(App.media_search_timeout)

  App.media_search_timeout = setTimeout(() => {
    if ((App.media_ui === ui) && ui.searching && (ui.search_id === search_id)) {
      App.fail_media_search(`No answer from the server, try again in a bit`)
    }
  }, MEDIA_SEARCH_TIMEOUT)
}

App.on_media_results = (data) => {
  let ui = App.media_ui

  if (!ui || !ui.searching) {
    return
  }

  let same_id = (data.id === undefined) || (ui.search_id === data.id)

  // Closed, timed out, or a newer search was sent since
  if (!same_id || (ui.kind !== data.kind) || (ui.query !== data.query)) {
    return
  }

  clearTimeout(App.media_search_timeout)
  App.set_media_searching(ui, false)

  if (data.error) {
    App.media_status(data.error, true)
    return
  }

  let results = Array.isArray(data.results) ? data.results : []

  if (!results.length) {
    App.media_status(`Nothing was found`, true)
    return
  }

  App.media_status(`Pick one to share · WASD / Arrows · Space / Enter`)
  ui.results.classList.toggle(`media_grid`, data.kind === `image`)
  ui.results.classList.toggle(`media_list`, data.kind === `youtube`)
  ui.container.classList.toggle(`media_wide`, data.kind === `image`)

  for (let item of results) {
    let el = data.kind === `image` ? App.image_result_item(item) : App.song_result_item(item)
    ui.results.append(el)
  }

  ui.pointer_x = null
  ui.pointer_y = null
  ui.pressed_keys = {}
  ui.results.classList.remove(`hidden`)
  App.select_media_result(0, true)
}

// Detect the active column count for the media results area (1 for YouTube list, responsive grid for images)
function get_media_columns(ui) {
  if (!ui || (ui.kind !== `image`)) {
    return 1
  }

  let grid = ui.results

  if (grid && (typeof window !== `undefined`) && (typeof window.getComputedStyle === `function`)) {
    let tracks = window.getComputedStyle(grid)?.gridTemplateColumns

    if (tracks && (tracks !== `none`)) {
      let trimmed = tracks.trim()
      let repeat_match = trimmed.match(/^repeat\(\s*(\d+)\s*,/)

      if (repeat_match) {
        let count = parseInt(repeat_match[1])

        if (count > 0) {
          return count
        }
      }
      else if (!trimmed.includes(`(`)) {
        let count = trimmed.split(/\s+/).filter(Boolean).length

        if (count > 0) {
          return count
        }
      }
    }
  }

  // Fallback to measuring how many tiles share the first row when layout rects are available
  let items = grid ? Array.from(grid.children) : []

  if ((items.length >= 2) && (typeof items[0].getBoundingClientRect === `function`)) {
    let first_top = items[0].getBoundingClientRect().top
    let cols = 0

    for (let item of items) {
      let rect = item.getBoundingClientRect()

      if ((rect.width > 0) && (Math.abs(rect.top - first_top) <= 4)) {
        cols += 1
      }
      else {
        break
      }
    }

    if (cols > 0) {
      return cols
    }
  }

  return MEDIA_DEFAULT_GRID_COLS
}

// Highlight one media result item and optionally focus and scroll it into view
App.select_media_result = (index, focus_el = false) => {
  let ui = App.media_ui

  if (!ui) {
    return null
  }

  let items = Array.from(ui.results.children)

  if (!items.length) {
    ui.selected_index = -1
    return null
  }

  let next = Math.max(0, Math.min(items.length - 1, index))
  ui.selected_index = next

  for (let i = 0; i < items.length; i++) {
    let selected = i === next
    items[i].classList.toggle(`selected`, selected)
    items[i].setAttribute(`aria-selected`, selected ? `true` : `false`)
  }

  let active = items[next]

  if (focus_el) {
    active.focus?.({preventScroll: true})
    active.scrollIntoView?.({block: `nearest`, inline: `nearest`})
  }

  return active
}

// Move the active media result selection across the image grid or YouTube list
App.move_media_result = (dx, dy, allow_input_jump = false) => {
  let ui = App.media_ui

  if (!ui) {
    return null
  }

  let items = Array.from(ui.results.children)
  let len = items.length

  if (!len) {
    return null
  }

  let idx = (ui.selected_index >= 0) && (ui.selected_index < len) ? ui.selected_index : 0
  let cols = Math.min(len, get_media_columns(ui))
  let next = idx

  if (dx !== 0) {
    next = (idx + dx + len) % len
  }
  else if (dy !== 0) {
    if ((dy < 0) && (idx < cols) && allow_input_jump) {
      ui.input.focus?.()
      return null
    }

    let col = idx % cols

    if (dy > 0) {
      next = (idx + cols) < len ? idx + cols : col
    }
    else {
      next = (idx - cols) >= 0 ? idx - cols : col + (Math.floor((len - 1 - col) / cols) * cols)
    }
  }

  return App.select_media_result(next, true)
}

// Pick the currently selected media result item (equivalent to clicking it)
App.pick_selected_media_result = () => {
  let ui = App.media_ui

  if (!ui || ui.searching) {
    return false
  }

  let items = Array.from(ui.results.children)

  if (!items.length) {
    return false
  }

  let idx = (ui.selected_index >= 0) && (ui.selected_index < items.length) ? ui.selected_index : 0
  let active = items[idx]

  if (!active || !active.on_media_pick) {
    return false
  }

  active.on_media_pick()
  return true
}

// Route WASD, Arrow keys, Space/Enter, and / to the active media results modal
App.check_media_keys = (e) => {
  let modal = App.msg_media
  let ui = App.media_ui

  if (!modal || !modal.is_open() || !ui || ui.searching) {
    return false
  }

  if (modal.is_highest && !modal.is_highest()) {
    return false
  }

  if (e.ctrlKey || e.altKey || e.metaKey) {
    return false
  }

  // Let typing and editing inside the search input work normally
  if ((typeof document !== `undefined`) && (document.activeElement === ui.input)) {
    return false
  }

  if (!ui.results.children.length) {
    return false
  }

  let raw = e.key
  let lower = typeof raw === `string` ? raw.toLowerCase() : ``

  // Slash jumps straight back to the search input without needing the mouse
  if (raw === `/`) {
    e.preventDefault()
    ui.input.focus?.()
    ui.input.select?.()
    return true
  }

  let dir = null
  let allow_input_jump = false

  if ((raw === `ArrowLeft`) || (lower === `a`)) {
    dir = [-1, 0]
  }
  else if ((raw === `ArrowRight`) || (lower === `d`)) {
    dir = [1, 0]
  }
  else if ((raw === `ArrowUp`) || (lower === `w`)) {
    dir = [0, -1]
    allow_input_jump = raw === `ArrowUp`
  }
  else if ((raw === `ArrowDown`) || (lower === `s`)) {
    dir = [0, 1]
  }

  if (dir) {
    e.preventDefault()

    // Ignore repeats of keys already held before results appeared
    if (e.repeat && !ui.pressed_keys[lower]) {
      return true
    }

    ui.pressed_keys[lower] = true
    App.move_media_result(dir[0], dir[1], allow_input_jump)
    return true
  }

  if ((raw === ` `) || (raw === `Enter`)) {
    e.preventDefault()

    if (!e.repeat) {
      App.pick_selected_media_result()
    }

    return true
  }

  return false
}

// Make a result clickable and focusable while App.check_media_keys handles keyboard navigation
App.media_result_events = (el, on_pick) => {
  el.tabIndex = 0
  el.on_media_pick = on_pick
  DOM.ev(el, `click`, on_pick)
}

// Thumbnail tile. Thumbnails load from the search engine's servers, without sending a referrer
App.image_result_item = (item) => {
  let el = DOM.create(`div`, `media_result media_image_result`)
  el.title = item.title
  let img = DOM.create(`img`)
  img.loading = `lazy`
  img.referrerPolicy = `no-referrer`
  img.alt = item.title

  // Dead thumbnails would leave empty tiles, the full image may still be fine but there's nothing to show
  DOM.ev(img, `error`, () => {
    let ui = App.media_ui
    let in_results = ui && (el.parentElement === ui.results)
    let idx = in_results ? Array.from(ui.results.children).indexOf(el) : -1
    el.remove()

    if (!in_results) {
      return
    }

    if (!ui.results.children.length) {
      ui.selected_index = -1
      ui.results.classList.add(`hidden`)
      ui.container.classList.remove(`media_wide`)
      App.media_status(`Couldn't load any previews, try another search`, true)
      ui.input.focus?.()
      return
    }

    // Keep keyboard selection alive and on the right tile when a broken thumbnail disappears
    if (idx !== -1) {
      if (ui.selected_index === idx) {
        let next = Math.min(idx, ui.results.children.length - 1)
        let keep_focus = (typeof document === `undefined`) || (document.activeElement !== ui.input)
        App.select_media_result(next, keep_focus)
      }
      else if (ui.selected_index > idx) {
        ui.selected_index -= 1
      }
    }
  })

  img.src = item.thumb
  el.append(img)

  App.media_result_events(el, () => {
    App.close_media()
    let [x, y] = App.get_ship_coords()
    App.emit(App.socket, `image_url`, {url: item.url, title: item.title, x, y})
    App.chat_msg({icon: `🖼️`, msg: `Placing image...`})
  })

  return el
}

App.song_result_item = (item) => {
  let el = DOM.create(`div`, `media_result media_song_result`)
  let img = DOM.create(`img`)
  img.loading = `lazy`
  img.alt = ``

  DOM.ev(img, `error`, () => {
    img.remove()
  })

  if (item.thumb) {
    img.src = item.thumb
    el.append(img)
  }

  let text = DOM.create(`div`, `media_song_text`)
  let title = DOM.create(`div`, `media_song_title`)
  title.textContent = item.title
  let channel = DOM.create(`div`, `media_song_channel`)
  channel.textContent = item.channel
  text.append(title)
  text.append(channel)
  el.append(text)

  // The server looks the id up and plays it for everyone
  App.media_result_events(el, () => {
    App.close_media()
    App.emit(App.socket, `youtube_search`, {video_id: item.id})
  })

  return el
}

// Search for an image, fetch an image URL, or upload a file, placed at the ship for everyone.
// A query opens the popup with its results already loading
App.show_image_prompt = (query = ``) => {
  if (App.joined === false) {
    App.launch_game?.()
    return
  }

  if (App.check_image_lock()) {
    return
  }

  App.media_prompt({
    title: `Place an Image`,
    hint: `Search for an image, or paste an image link to place it right away. It appears at your ship for everyone. You can also drag and drop an image anywhere`,
    placeholder: `Search or image URL`,
    submit: `Search`,
    empty_error: `Type something to search for`,
    value: query,
    extra: {
      text: `Upload File`,
      title: `Pick an image from your device`,
      on_click: () => {
        // The file picker lives outside the modal, so close it first and hand over
        App.close_media()
        App.open_file_picker()
      },
    },
    on_submit: (value) => {
      if (App.is_url(value)) {
        App.close_media()
        App.img_search(value)
      }
      else {
        App.media_search(`image`, value)
      }
    },
  })

  if (query) {
    App.media_search(`image`, query)
  }
}

// Search YouTube or play a YouTube URL for everyone
App.show_song_prompt = (query = ``) => {
  if (App.joined === false) {
    App.launch_game?.()
    return
  }

  if (App.check_youtube_lock()) {
    return
  }

  let info

  // The top bar player already shows the current song, only warn when music is off,
  // otherwise picking a song and hearing nothing would look broken
  if (!App.config.music) {
    info = DOM.create(`div`, `media_info`)
    let off = DOM.create(`div`, `media_warning`)
    off.textContent = `Your music is off, turn it on with the speaker in the top bar player to hear it`
    info.append(off)
  }

  App.media_prompt({
    title: `Play a Song`,
    hint: `Search YouTube, or paste a YouTube link to play it right away. It plays for everyone`,
    placeholder: `Song name or YouTube URL`,
    submit: `Search`,
    empty_error: `Type a song to search for`,
    value: query,
    info,
    on_submit: (value) => {
      if (App.is_youtube_url(value)) {
        App.close_media()
        App.yt_search(value)
      }
      else {
        App.media_search(`youtube`, value)
      }
    },
  })

  if (query) {
    App.media_search(`youtube`, query)
  }
}
