// Popups for placing images and playing songs, so players don't need to know the img / yt syntax.
// A search shows the results only to the searcher, nothing is shared until one is picked.
// Links skip the picker and go through the same paths as the typed commands

const MEDIA_BUTTONS = [`#image_button`, `#play_song`]

// Same cut the server applies to search queries
const MEDIA_QUERY_MAX = 200

// Image searches can be slow, only give up on a reply well after that
const MEDIA_SEARCH_TIMEOUT = 20 * App.SECOND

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

// New players wait a few minutes before sharing media (media_grace_minutes).
// The server sends the remaining ms on join and when admin status changes (admins skip it).
// The server still enforces it, this only keeps the UI honest about it
App.set_media_grace = (ms) => {
  let left = Math.max(0, Number(ms) || 0)
  App.media_unlock_date = Date.now() + left
  clearInterval(App.media_grace_interval)
  App.update_media_lock()

  if (left > 0) {
    App.media_was_locked = true
    App.media_grace_interval = setInterval(App.update_media_lock, App.SECOND)
  }
}

App.media_grace_left = () => {
  return Math.max(0, (App.media_unlock_date || 0) - Date.now())
}

App.media_wait_text = () => {
  let total = Math.ceil(App.media_grace_left() / App.SECOND)
  let mins = Math.floor(total / 60)
  let secs = total % 60
  let time = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`
  return `New players can share images and music in ${time}`
}

// Dim the media buttons and show the countdown in their tooltips while locked
App.update_media_lock = () => {
  let locked = App.media_grace_left() > 0

  for (let sel of MEDIA_BUTTONS) {
    let el = DOM.el(sel)
    el.classList.toggle(`media_locked`, locked)
    el.title = locked ? App.media_wait_text() : el.dataset.title
  }

  if (!locked) {
    clearInterval(App.media_grace_interval)

    // Only announce it to players that actually had to wait
    if (App.media_was_locked) {
      App.media_was_locked = false
      App.chat_msg({icon: `🔓`, msg: `You can now share images and music`})
    }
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
// and extra (button placed left of Cancel). The modal stays open after on_submit,
// call App.close_media() when done. Returns the parts that get updated later
App.media_prompt = (opts) => {
  if (App.msg_media && App.msg_media.is_open()) {
    App.msg_media.close()
  }

  let input = DOM.create(`input`, `media_input`)

  let msg = Msg.factory({
    class: `blue`,
    persistent: false,
    window_x: `floating_right`,
    after_show: () => {
      // Deferred, the chat's Enter handler focuses the canvas right after a typed command opens this
      setTimeout(() => {
        input.focus()
      }, 0)
    },
    after_close: () => {
      // A newer prompt may have replaced this one already
      if (App.msg_media === msg) {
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
  let status = DOM.create(`div`, `media_status`)
  let results = DOM.create(`div`, `media_results hidden`)
  let buttons = DOM.create(`div`, `media_buttons`)

  if (opts.extra) {
    opts.extra.classList.add(`media_button`, `media_extra`)
    buttons.append(opts.extra)
  }

  let cancel = DOM.create(`div`, `media_button`)
  cancel.textContent = `Cancel`
  let submit = DOM.create(`div`, `media_button media_submit`)
  submit.textContent = opts.submit
  buttons.append(cancel)
  buttons.append(submit)

  let ui = {container: c, input, status, results, query: ``}

  // Validate inline so an empty submit explains itself instead of silently doing nothing
  let confirm = () => {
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
    else if ((e.key === `ArrowDown`) && results.firstElementChild) {
      e.preventDefault()
      results.firstElementChild.focus()
    }
  })

  c.append(title)
  c.append(hint)

  if (opts.info) {
    c.append(opts.info)
  }

  c.append(input)
  c.append(status)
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

// Show a line under the input, red when it's an error
App.media_status = (text, is_error = false) => {
  let ui = App.media_ui

  if (!ui) {
    return
  }

  ui.status.textContent = text
  ui.status.classList.toggle(`media_status_error`, is_error)
}

// Ask the server for results, they arrive in App.on_media_results
App.media_search = (kind, query) => {
  let ui = App.media_ui

  if (!ui) {
    return
  }

  // The server trims and cuts the query before echoing it back, and replies are matched
  // by query, so a longer one never matched and stayed on "Searching..." for good
  query = query.slice(0, MEDIA_QUERY_MAX).trim()

  ui.kind = kind
  ui.query = query
  ui.answered = false
  ui.results.replaceChildren()
  ui.results.classList.add(`hidden`)
  ui.container.classList.remove(`media_wide`)
  App.media_status(`Searching...`)
  App.emit(App.socket, `media_results`, {kind, query})

  // Rate limited searches are dropped by the server without a reply
  clearTimeout(App.media_search_timeout)

  App.media_search_timeout = setTimeout(() => {
    if ((App.media_ui === ui) && (ui.query === query) && !ui.answered) {
      App.media_status(`No answer from the server, try again in a bit`, true)
    }
  }, MEDIA_SEARCH_TIMEOUT)
}

App.on_media_results = (data) => {
  let ui = App.media_ui

  // Closed, or a newer search was sent since
  if (!ui || (ui.kind !== data.kind) || (ui.query !== data.query)) {
    return
  }

  ui.answered = true

  if (data.error) {
    App.media_status(data.error, true)
    return
  }

  let results = Array.isArray(data.results) ? data.results : []

  if (!results.length) {
    App.media_status(`Nothing was found`, true)
    return
  }

  App.media_status(`Pick one to share it with everyone`)
  ui.results.classList.toggle(`media_grid`, data.kind === `image`)
  ui.results.classList.toggle(`media_list`, data.kind === `youtube`)
  ui.container.classList.toggle(`media_wide`, data.kind === `image`)

  for (let item of results) {
    let el = data.kind === `image` ? App.image_result_item(item) : App.song_result_item(item)
    ui.results.append(el)
  }

  ui.results.classList.remove(`hidden`)
}

// Make a result clickable and reachable with Tab / arrow keys, Enter picks it
App.media_result_events = (el, on_pick) => {
  el.tabIndex = 0
  DOM.ev(el, `click`, on_pick)

  DOM.ev(el, `keydown`, (e) => {
    e.stopPropagation()

    if (e.key === `Enter`) {
      e.preventDefault()
      on_pick()
    }
    else if (e.key === `Escape`) {
      App.close_media()
    }
    else if ([`ArrowRight`, `ArrowDown`].includes(e.key)) {
      e.preventDefault()
      el.nextElementSibling?.focus()
    }
    else if ([`ArrowLeft`, `ArrowUp`].includes(e.key)) {
      e.preventDefault()
      let prev = el.previousElementSibling

      if (prev) {
        prev.focus()
      }
      else {
        App.media_ui?.input.focus()
      }
    }
  })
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
    el.remove()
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
  if (App.check_media_lock()) {
    return
  }

  let upload = DOM.create(`div`)
  upload.textContent = `Upload File`
  upload.title = `Pick an image from your device`

  // The file picker lives outside the modal, so close it first and hand over
  DOM.ev(upload, `click`, () => {
    App.close_media()
    App.open_file_picker()
  })

  App.media_prompt({
    title: `Place an Image`,
    hint: `Search for an image, or paste an image link to place it right away. It appears at your ship for everyone. You can also drag and drop an image anywhere`,
    placeholder: `Search or image URL`,
    submit: `Search`,
    empty_error: `Type something to search for`,
    value: query,
    extra: upload,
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
  if (App.check_media_lock()) {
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
