const CULL_BOX_MARGIN = 0.2
const UPLOAD_MAX_ITEMS = 4
const UPLOAD_DONE_DELAY = 1800
const UPLOAD_ERROR_DELAY = 4500
const UPLOAD_LEAVE_DELAY = 240

// Crisp inline icons for the upload progress popup states
const UPLOAD_ICON_ARROW = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 20h16"></path></svg>`
const UPLOAD_ICON_CHECK = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7"></path></svg>`
const UPLOAD_ICON_ERROR = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 8v5M12 16.5h.01"></path></svg>`

// Thread badges drawn over images, sizes in world units
const BADGE_HEIGHT = 14
const BADGE_PADDING = 5
const BADGE_MARGIN = 5
const BADGE_TAIL = 4
const BADGE_HIT_SLOP = 3
const BADGE_PULSE_MS = 1200
const BADGE_COLOR = 0x131927
const BADGE_ACCENT = 0x5ee1f5

// Image name -> {container, bubble, label, count, unread, width}
App.image_badges = new Map()

// Image command configuration
const IMAGE_CMD_BASES = [`img`]
const IMAGE_CMD_PREFIXES = [``, `.`, `/`]
const IMAGE_CMD_TOKENS = []

for (let p of IMAGE_CMD_PREFIXES) {
  for (let c of IMAGE_CMD_BASES) {
    IMAGE_CMD_TOKENS.push(`${p}${c} `)
  }
}

class PlacedImage {
  static id = 1

  constructor(data) {
    this.id = PlacedImage.id
    this.url = data.url
    this.name = data.name
    this.date = data.date
    this.username = data.username
    this.title = data.title
    this.loaded = false
    this.bitmap = null
    this.width = 0
    this.height = 0
    this.x = data.x
    this.y = data.y
    this.box = null
    this.visible = false
    this.removed = false
    PlacedImage.id += 1
  }

  update_box() {
    this.box = {
      x: this.bitmap.x, y: this.bitmap.y,
      width: this.width, height: this.height,
    }
  }

  update_coords() {
    this.bitmap.x = this.x - (this.width / 2)
    this.bitmap.y = this.y - (this.height / 2)
    let x = this.bitmap.x + this.width
    let y = this.bitmap.y + this.height

    if (x > App.vars.bg_width) {
      this.bitmap.x = this.bitmap.x - (x - App.vars.bg_width)
    }
    else if (this.bitmap.x < 0) {
      this.bitmap.x = 0
    }

    if (y > App.vars.bg_height) {
      this.bitmap.y = this.bitmap.y - (y - App.vars.bg_height)
    }
    else if (this.bitmap.y < 0) {
      this.bitmap.y = 0
    }
  }
}

App.setup_images = () => {
  let t = DOM.el(`#image_viewer_template`)

  App.msg_image_viewer = Msg.factory({
    class: `black`,
  })

  App.msg_image_viewer.set(t.innerHTML)

  DOM.ev(`#image_viewer_prev`, `click`, () => {
    App.image_viewer_prev()
  })

  DOM.ev(`#image_viewer_next`, `click`, () => {
    App.image_viewer_next()
  })

  DOM.ev(`#images_stats`, `click`, () => {
    App.show_image_viewer()
  })

  DOM.ev(`#image_viewer_text`, `click`, () => {
    if (confirm(`Clear images?`)) {
      App.clear_images()
      App.hide_image_viewer()
    }
  })

  DOM.ev(`#image_viewer_delete`, `click`, () => {
    App.delete_viewer_image()
  })

  DOM.ev(`#image_viewer_thread`, `click`, () => {
    let image = App.image_viewer_current
    App.hide_image_viewer()
    App.open_image_thread(image)
  })

  App.image_loader = App.create_debouncer(() => {
    DOM.el(`#image_viewer_text`).textContent = `Loading...`
  }, App.SECOND)

  App.apply_images_brightness(App.get_brightness())
}

App.get_unloaded_image = () => {
  let unloaded = App.images.filter(x => !x.loaded)

  if (!unloaded.length) {
    return
  }

  let shuffled = App.shuffle_array(unloaded)
  return shuffled[0]
}

App.add_image = (data) => {
  if (data.name) {
    let exists = App.images.some(img => img.name === data.name) ||
      Array.from(App.loading_images).some(img => img.name === data.name)

    if (exists) {
      return
    }
  }

  data.x = parseInt(data.x)
  data.y = parseInt(data.y)
  let image = new PlacedImage(data)
  let img_obj = new Image()
  img_obj.src = data.url

  // Empty until the image loads
  image.bitmap = new PIXI.Sprite()
  App.stage_image(image)

  // Tracked until it loads so clears/removals can also catch it while it's loading
  App.loading_images.add(image)

  img_obj.onerror = () => {
    // Otherwise the bitmap stays on the stage, untracked by App.images
    App.loading_images.delete(image)
    App.unstage_image(image)
  }

  img_obj.onload = async () => {
    // Decode off the main thread into an ImageBitmap. Unlike an <img>, its pixels stay decoded,
    // so uploads (first draw, or after a context loss) never trigger a synchronous decode.
    // Alpha is premultiplied while decoding, since premultiplying bitmaps during the GPU upload
    // is deprecated (and may be slower) in Firefox
    let pixels
    let alpha_mode

    try {
      pixels = await createImageBitmap(img_obj, {premultiplyAlpha: `premultiply`})
      alpha_mode = `premultiplied-alpha`
    }
    catch (e) {
      pixels = img_obj
      alpha_mode = `premultiply-alpha-on-upload`
    }

    App.loading_images.delete(image)

    // Cleared or replaced while decoding
    if (image.bitmap.destroyed || !image.bitmap.parent) {
      if (pixels.close) {
        pixels.close()
      }

      return
    }

    // Uncached, so it can be freed when the image is removed.
    // Uploaded right away so flying into its area doesn't pay for it
    image.bitmap.texture = PIXI.Texture.from({resource: pixels, alphaMode: alpha_mode}, true)
    App.upload_texture(image.bitmap.texture)

    image.width = img_obj.width
    image.height = img_obj.height
    image.update_coords()
    image.update_box()
    App.push_image(image)
    App.sync_image_extras()
    App.last_image = image

    if (!data.silent) {
      let s = [`${data.title || `Image`} (`, {uname: data.username}, `)`]

      App.chat_msg({icon: App.image_icon, msg: s, onclick: () => {
        App.show_image_viewer(image)
      }})
    }
  }
}

App.remove_image = (id) => {
  App.images = App.images.filter(img => {
    if (img.id === id) {
      App.unstage_image(img)
      return false
    }

    return true
  })

  App.sync_image_extras()
  App.update_minimap()
}

// Images were added to or removed from the map, update what is drawn from them elsewhere:
// the thread badges and the pictures shown on the board
App.sync_image_extras = () => {
  App.update_image_badges()
  App.refresh_board_images?.()
}

// Fill and outline the speech bubble behind a badge's count
function draw_badge_bubble(badge) {
  let width = Math.max(BADGE_HEIGHT, Math.ceil(badge.label.width) + (BADGE_PADDING * 2))
  let fill = {color: badge.unread ? BADGE_ACCENT : BADGE_COLOR, alpha: 0.92}
  badge.width = width
  badge.bubble.clear()

  // The tail goes first so the box's outline is drawn over where they join
  badge.bubble.poly([4, BADGE_HEIGHT - 1, 4, BADGE_HEIGHT + BADGE_TAIL, 10, BADGE_HEIGHT - 1])
  badge.bubble.fill(fill)
  badge.bubble.roundRect(0, 0, width, BADGE_HEIGHT, 4)
  badge.bubble.fill(fill)
  badge.bubble.stroke({color: badge.unread ? 0xffffff : BADGE_ACCENT, width: 1})
  badge.label.style.fill = badge.unread ? `#06121a` : `#ffffff`
  badge.label.x = (width - badge.label.width) / 2
  badge.label.y = (BADGE_HEIGHT - badge.label.height) / 2
}

// Keep one badge on every image whose thread has replies: a small speech bubble with the
// reply count in the image's top right corner. Clicking it opens the thread. Images
// without replies get none, so the map isn't littered with buttons
App.update_image_badges = () => {
  if (!App.badge_layer) {
    return
  }

  let wanted = new Set()

  for (let image of App.images) {
    let thread = image.name ? App.get_image_thread?.(image.name) : null

    if (!thread || (thread.reply_count <= 0) || !image.box) {
      continue
    }

    wanted.add(image.name)
    let badge = App.image_badges.get(image.name)

    if (!badge) {
      badge = {container: new PIXI.Container(), bubble: new PIXI.Graphics(), count: -1, unread: false, width: 0}

      badge.label = new PIXI.Text({
        text: ``,
        resolution: App.label_resolution,
        style: {fontFamily: `Arial`, fontSize: 9, fontWeight: `bold`, fill: `#ffffff`},
      })

      badge.container.addChild(badge.bubble, badge.label)
      App.add_to_stage(badge.container, `badge`)
      App.image_badges.set(image.name, badge)
    }

    let unread = Boolean(thread.unread)

    if ((badge.count !== thread.reply_count) || (badge.unread !== unread)) {
      badge.count = thread.reply_count
      badge.unread = unread
      badge.label.text = String(thread.reply_count)
      badge.container.alpha = 1
      draw_badge_bubble(badge)
    }

    badge.label.resolution = App.label_resolution
    badge.container.x = image.box.x + image.box.width - badge.width - BADGE_MARGIN
    badge.container.y = image.box.y + BADGE_MARGIN
    badge.container.visible = image.bitmap.visible
  }

  for (let [name, badge] of App.image_badges) {
    if (!wanted.has(name)) {
      badge.container.destroy({children: true})
      App.image_badges.delete(name)
    }
  }
}

// Called every frame: badges with unread replies pulse until their thread is opened
App.animate_image_badges = () => {
  let wave = 0.5 + (0.5 * Math.sin((Date.now() / BADGE_PULSE_MS) * Math.PI * 2))

  for (let badge of App.image_badges.values()) {
    if (badge.unread) {
      badge.container.alpha = 0.6 + (0.4 * wave)
    }
  }
}

// The image whose thread badge is at this world position, if any
App.image_badge_at = (x, y) => {
  if (!App.badge_layer || !App.badge_layer.visible) {
    return null
  }

  // Newest first, like they are drawn
  for (let image of [...App.images].reverse()) {
    let badge = App.image_badges.get(image.name)

    if (!badge || !badge.container.visible) {
      continue
    }

    let left = badge.container.x - BADGE_HIT_SLOP
    let top = badge.container.y - BADGE_HIT_SLOP
    let right = badge.container.x + badge.width + BADGE_HIT_SLOP
    let bottom = badge.container.y + BADGE_HEIGHT + BADGE_TAIL + BADGE_HIT_SLOP

    if ((x >= left) && (x <= right) && (y >= top) && (y <= bottom)) {
      return image
    }
  }

  return null
}

// A click or tap landed on the arena at this window position (CSS pixels). Opens the
// thread of the image whose badge is there. Returns true if it did.
// Pixi's pointer events are off (see create_stage), so the hit test is done by hand
App.click_image_badge = (client_x, client_y) => {
  if (!App.started || !App.stage || App.board_open() || App.any_modal_open()) {
    return false
  }

  let rect = App.renderer.canvas.getBoundingClientRect()

  // Hidden canvas (minimap view)
  if (!rect.width) {
    return false
  }

  let world_per_px = App.view.width / rect.width
  let x = App.stage.pivot.x + ((client_x - rect.left) * world_per_px)
  let y = App.stage.pivot.y + ((client_y - rect.top) * world_per_px)
  let image = App.image_badge_at(x, y)

  if (!image) {
    return false
  }

  App.open_image_thread(image)
  return true
}

// Close the board and move the camera to a placed image
App.show_image_on_map = (image) => {
  if (!image || !image.box) {
    return
  }

  App.close_board()
  App.center_camera_on(image.box.x + (image.box.width / 2), image.box.y + (image.box.height / 2))

  // Counts as a camera drag, so neither the spectator follow nor our own ship takes it right back
  App.last_drag_time = Date.now()
}

App.stage_image = (image) => {
  App.add_to_stage(image.bitmap, `image`)
}

// Remove an image from the stage and free its GPU texture
App.unstage_image = (image) => {
  if (image.bitmap.destroyed) {
    return
  }

  let texture = image.bitmap.texture
  image.bitmap.destroy()

  if (texture !== PIXI.Texture.EMPTY) {
    let resource = texture.source.resource
    texture.destroy(true)

    // Release the decoded pixels too
    if (resource && resource.close) {
      resource.close()
    }
  }
}

App.beyond_edge = (image) => {
  let x = (image.x + image.width) > App.vars.bg_width
  let y = (image.y + image.height) > App.vars.bg_height
  return {x, y}
}

App.push_image = (image) => {
  App.images.push(image)

  if (App.images.length > App.vars.max_images) {
    let excess = App.images.slice(0, App.images.length - App.vars.max_images)

    for (let image of excess) {
      App.unstage_image(image)
    }

    App.images = App.images.slice(-App.vars.max_images)
  }

  App.update_minimap()
}

App.check_img_command = (msg) => {
  let token = IMAGE_CMD_TOKENS.find(t => msg.startsWith(t))

  if (token) {
    let q = msg.slice(token.length).trim()

    if ((q !== ``) && App.check_image_lock()) {
      return true
    }

    // Links are placed right away, searches open the picker so a bad first result isn't shared
    if (App.is_url(q)) {
      App.img_search(q)
      return true
    }

    if (q !== ``) {
      App.show_image_prompt(q)
      return true
    }
  }

  return false
}

App.img_search = (q) => {
  let [x, y] = App.get_ship_coords()
  App.emit(App.socket, `image_search`, {query: q, x, y})
  App.searching()
}

App.clear_images = () => {
  for (let image of [...App.images, ...App.loading_images]) {
    App.unstage_image(image)
  }

  App.images = []
  App.loading_images.clear()
  App.sync_image_extras()
  App.refresh_stage()

  // Nothing left to show, browsing an empty viewer used to throw
  if (App.msg_image_viewer.is_open()) {
    App.hide_image_viewer()
  }
}

// Removes the images with these names (sent by the server for covered images, caps, or admin takedowns)
App.remove_images = (names) => {
  if (!Array.isArray(names)) {
    return
  }

  let to_remove = new Set(names)

  for (let image of App.loading_images) {
    if (to_remove.has(image.name)) {
      App.loading_images.delete(image)
      App.unstage_image(image)
    }
  }

  App.images = App.images.filter(image => {
    if (to_remove.has(image.name)) {
      App.unstage_image(image)
      return false
    }

    return true
  })

  if (App.last_image && to_remove.has(App.last_image.name)) {
    App.last_image = null
  }

  App.sync_image_extras()
  App.refresh_stage()

  // Don't keep showing a removed image in the viewer, and keep the counter in sync
  if (App.msg_image_viewer && App.msg_image_viewer.is_open()) {
    let shown = DOM.el(`#image_viewer_image`)?.src || ``

    let current_removed = Boolean(App.image_viewer_current && to_remove.has(App.image_viewer_current.name)) ||
      names.some(name => shown.endsWith(`/${name}`))

    if (current_removed) {
      if (App.images.length) {
        App.image_viewer_image = 0
        App.load_image_viewer()
      }
      else {
        App.hide_image_viewer()
      }
    }
    else if (App.image_viewer_current) {
      let sorted = [...App.images].sort((a, b) => b.date - a.date)
      let idx = sorted.indexOf(App.image_viewer_current)

      if (idx !== -1) {
        App.image_viewer_image = idx
        DOM.el(`#image_viewer_text`).textContent = `Images (${idx + 1}/${sorted.length})`
      }
    }
  }
}

App.image_is_visible = (image, cull_box) => {
  let a = image.box

  return !(
    (a.x > (cull_box.x + cull_box.width)) ||
    ((a.x + a.width) < cull_box.x) ||
    (a.y > (cull_box.y + cull_box.height)) ||
    ((a.y + a.height) < cull_box.y)
  )
}

App.cull_images = () => {
  if (App.get_brightness() === 0) {
    return
  }

  let b = App.camera_box

  if (!b) {
    return
  }

  let cull_box = {
    width: b.width * (1 + (CULL_BOX_MARGIN * 2)),
    height: b.height * (1 + (CULL_BOX_MARGIN * 2)),
    x: b.x - (b.width * CULL_BOX_MARGIN),
    y: b.y - (b.height * CULL_BOX_MARGIN),
  }

  for (let image of App.images) {
    // Hide the bitmap itself so offscreen images aren't drawn
    image.visible = App.image_is_visible(image, cull_box)
    image.bitmap.visible = image.visible
    let badge = App.image_badges.get(image.name)

    if (badge) {
      badge.container.visible = image.visible
    }
  }
}

// Format a byte count into a compact human-readable label (B, KB, MB)
App.format_upload_bytes = (bytes) => {
  let n = Math.max(0, Number(bytes) || 0)

  if (n < 1024) {
    return `${Math.round(n)} B`
  }

  if (n < (1024 * 1024)) {
    return `${Math.round(n / 1024)} KB`
  }

  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

// Create a floating upload progress card inside #upload_progress and return its state controller
App.create_upload_popup = (filename, opts = {}) => {
  let tray = DOM.el(`#upload_progress`)

  if (!tray) {
    return null
  }

  let label = filename || `Image`
  let item = DOM.create(`div`, `upload_item`)
  let header = DOM.create(`div`, `upload_header`)
  let icon = DOM.create(`span`, `upload_icon`)
  icon.innerHTML = UPLOAD_ICON_ARROW
  let name = DOM.create(`span`, `upload_name`)
  name.textContent = label
  name.title = label
  let close_btn = DOM.create(`button`, `upload_close`)
  close_btn.type = `button`
  close_btn.tabIndex = -1
  close_btn.textContent = `×`
  close_btn.title = opts.on_cancel ? `Cancel upload` : `Dismiss`
  header.append(icon, name, close_btn)
  let bar = DOM.create(`div`, `upload_bar`)
  let fill = DOM.create(`div`, `upload_bar_fill`)
  bar.append(fill)
  let meta = DOM.create(`div`, `upload_meta`)
  let status = DOM.create(`span`, `upload_status`)
  let percent = DOM.create(`span`, `upload_percent`)
  meta.append(status, percent)
  item.append(header, bar, meta)

  // Keep the stack bounded if several uploads happen back-to-back, dropping leaving/finished cards first
  while (tray.children.length >= UPLOAD_MAX_ITEMS) {
    let children = Array.from(tray.children)

    let target = children.find(el => el.classList.contains(`leaving`)) ||
      children.find(el => el.classList.contains(`done`) || el.classList.contains(`error`)) ||
      tray.firstElementChild

    if (target.upload_dismiss) {
      target.upload_dismiss(true)
    }
    else {
      target.remove()
    }
  }

  tray.append(item)
  let state = `uploading`
  let dismissed = false
  let dismiss_timer = null
  let leave_timer = null

  let clear_timers = () => {
    if (dismiss_timer) {
      clearTimeout(dismiss_timer)
      dismiss_timer = null
    }

    if (leave_timer) {
      clearTimeout(leave_timer)
      leave_timer = null
    }
  }

  let dismiss = (immediate = false) => {
    // Immediate eviction still needs to clear the leave timer and remove a leaving card
    if (immediate) {
      dismissed = true
      clear_timers()
      item.remove()
      return
    }

    if (dismissed) {
      return
    }

    dismissed = true
    clear_timers()
    item.classList.add(`leaving`)

    leave_timer = setTimeout(() => {
      item.remove()
    }, UPLOAD_LEAVE_DELAY)
  }

  let schedule_dismiss = (delay) => {
    clear_timers()

    dismiss_timer = setTimeout(() => {
      dismiss()
    }, delay)
  }

  item.upload_dismiss = dismiss

  // Prevent mousedown from taking keyboard focus off the canvas or chat input
  DOM.ev(close_btn, `mousedown`, (e) => {
    e.preventDefault()
  })

  DOM.ev(close_btn, `click`, (e) => {
    e.stopPropagation()

    if (((state === `uploading`) || (state === `processing`)) && opts.on_cancel) {
      opts.on_cancel()
    }

    dismiss()
    close_btn.blur()
    let typing_in_chat = (typeof document !== `undefined`) && (document.activeElement?.id === `chat_input`)

    if (App.focus_canvas && !typing_in_chat) {
      App.focus_canvas()
    }
  })

  return {
    el: item,

    set_progress(loaded, total) {
      if (dismissed || (state !== `uploading`)) {
        return
      }

      let safe_loaded = Number(loaded) || 0
      let safe_total = Number(total) || 0

      if (safe_total > 0) {
        let clamped = Math.min(Math.max(0, safe_loaded), safe_total)
        let pct = Math.min(100, Math.round((clamped / safe_total) * 100))
        fill.style.width = `${pct}%`
        percent.textContent = `${pct}%`
        status.textContent = `Uploading · ${App.format_upload_bytes(clamped)} / ${App.format_upload_bytes(safe_total)}`
      }
      else {
        fill.style.width = `0%`
        percent.textContent = `0%`
        status.textContent = `Uploading…`
      }
    },

    set_processing() {
      if (dismissed || (state !== `uploading`)) {
        return
      }

      state = `processing`
      item.classList.add(`processing`)
      fill.style.width = `100%`
      percent.textContent = `100%`
      status.textContent = `Processing…`
    },

    set_done() {
      if (dismissed) {
        return
      }

      state = `done`
      item.classList.remove(`processing`, `error`)
      item.classList.add(`done`)
      icon.innerHTML = UPLOAD_ICON_CHECK
      fill.style.width = `100%`
      percent.textContent = `100%`
      status.textContent = `Uploaded`
      close_btn.title = `Dismiss`
      schedule_dismiss(UPLOAD_DONE_DELAY)
    },

    set_error(msg) {
      if (dismissed) {
        return
      }

      state = `error`
      item.classList.remove(`processing`, `done`)
      item.classList.add(`error`)
      icon.innerHTML = UPLOAD_ICON_ERROR
      fill.style.width = `100%`
      status.textContent = msg || `Upload failed`
      close_btn.title = `Dismiss`
      schedule_dismiss(UPLOAD_ERROR_DELAY)
    },

    dismiss,
  }
}

// Show a standalone upload error in the popup (falling back to chat if the tray is absent)
App.show_upload_error = (filename, msg) => {
  let popup = App.create_upload_popup(filename)

  if (popup) {
    popup.set_error(msg)
  }
  else {
    App.chat_msg({icon: `😩`, msg})
  }
}

App.upload_image = (files) => {
  // Drops can happen at the name prompt, the server would just refuse them
  if (!files || !App.joined || !files.length) {
    return
  }

  if (App.check_image_lock()) {
    return
  }

  let file = files[0]
  let name = file.name || `Image`
  let max_bytes = App.vars.max_image_size * 1024 * 1024

  if (file.size > max_bytes) {
    App.show_upload_error(name, `Image is too big (max ${App.vars.max_image_size} MB)`)
    return
  }

  if (!file.type || !file.type.startsWith(`image/`)) {
    App.show_upload_error(name, `That file is not an image`)
    return
  }

  let form_data = new FormData()
  form_data.append(`image`, file)
  form_data.append(`x`, App.ship.x)
  form_data.append(`y`, App.ship.y)
  let xhr = new XMLHttpRequest()

  let popup = App.create_upload_popup(name, {
    on_cancel: () => {
      xhr.abort()
    },
  })

  if (popup) {
    popup.set_progress(0, file.size || 0)
  }

  if (xhr.upload) {
    xhr.upload.addEventListener(`progress`, (e) => {
      if (popup && e.lengthComputable && (e.total > 0)) {
        popup.set_progress(e.loaded, e.total)
      }
    })

    // Bytes have reached the server; show processing while it writes the temp file
    xhr.upload.addEventListener(`load`, () => {
      if (popup && (xhr.readyState !== 4)) {
        popup.set_processing()
      }
    })
  }

  xhr.addEventListener(`load`, () => {
    if ((xhr.status >= 200) && (xhr.status < 300)) {
      console.info(`File uploaded successfully`)

      if (popup) {
        popup.set_done()
      }

      return
    }

    let payload = null

    try {
      payload = JSON.parse(xhr.responseText)
    }
    catch {
      // Non-JSON error body
    }

    let msg = payload?.error || `Upload failed`
    console.error(`Failed to upload file:`, msg)

    if (popup) {
      popup.set_error(msg)
    }
    else {
      let icon = xhr.status === 429 ? `⏳` : `😩`
      App.chat_msg({icon, msg})
    }
  })

  xhr.addEventListener(`error`, () => {
    console.error(`Error uploading file`)

    if (popup) {
      popup.set_error(`Upload failed`)
    }
    else {
      App.chat_msg({icon: `😩`, msg: `Upload failed`})
    }
  })

  xhr.addEventListener(`abort`, () => {
    if (popup) {
      popup.dismiss()
    }
  })

  // The server checks this ship belongs to our session, tabs share the session
  xhr.open(`POST`, `/upload?ship_id=${encodeURIComponent(App.ship.id)}`)
  xhr.send(form_data)
}

App.show_image_viewer = (image) => {
  if (!App.images.length) {
    return
  }

  App.msg_image_viewer.show()
  App.image_viewer_image = 0
  App.load_image_viewer(image)
}

App.load_image_viewer = (image) => {
  let images = [...App.images].sort((a, b) => b.date - a.date)
  let i

  if (!images.length) {
    App.hide_image_viewer()
    return
  }

  // The list can shrink while the viewer is open (max_images trims old ones), keep the index in range
  if ((App.image_viewer_image < 0) || (App.image_viewer_image >= images.length)) {
    App.image_viewer_image = 0
  }

  if (image) {
    i = images.indexOf(image)

    // The image could have been removed since
    if (i === -1) {
      i = 0
      image = images[0]
    }

    // So prev/next continue from this image
    App.image_viewer_image = i
  }
  else {
    i = App.image_viewer_image
    image = images[i]
  }

  // What the admin Delete button and the Thread button act on
  App.image_viewer_current = image
  App.update_image_viewer_thread()

  let url = image.url
  let len = images.length
  let el = DOM.el(`#image_viewer_image`)
  let text_el = DOM.el(`#image_viewer_text`)
  text_el.textContent = `Images (${i + 1}/${len})`

  let on_loaded = () => {
    el.removeEventListener(`load`, on_loaded)
    el.removeEventListener(`error`, on_error)
    el.title = `${image.title} - ${image.username}`
    text_el.textContent = `Images (${i + 1}/${len})`
    App.image_loader.cancel()
  }

  let on_error = () => {
    el.removeEventListener(`load`, on_loaded)
    el.removeEventListener(`error`, on_error)
    text_el.textContent = `Error`
    App.image_loader.cancel()
  }

  App.image_loader.call()
  DOM.ev(el, `load`, on_loaded)
  DOM.ev(el, `error`, on_error)
  el.src = url
}

// Show the reply count of the viewed image's thread on the viewer's Thread button
App.update_image_viewer_thread = () => {
  let btn = DOM.el(`#image_viewer_thread`)
  let image = App.image_viewer_current

  if (!btn) {
    return
  }

  // Images without a file name can't be linked to a thread
  if (!image || !image.name) {
    btn.classList.add(`hidden`)
    return
  }

  let thread = App.get_image_thread?.(image.name)
  let count = thread ? thread.reply_count : 0
  btn.classList.remove(`hidden`)
  btn.textContent = count > 0 ? `Thread (${count})` : `Thread`
  btn.classList.toggle(`unread`, Boolean(thread?.unread))
}

App.image_viewer_prev = () => {
  if (App.image_viewer_image === 0) {
    App.image_viewer_image = App.images.length - 1
  }
  else {
    App.image_viewer_image -= 1
  }

  App.load_image_viewer()
}

App.image_viewer_next = () => {
  if (App.image_viewer_image >= App.images.length - 1) {
    App.image_viewer_image = 0
  }
  else {
    App.image_viewer_image += 1
  }

  App.load_image_viewer()
}

// The server tells the client when it gains or loses admin rights
App.on_admin_status = (data) => {
  App.is_admin = Boolean(data.admin)
  App.set_media_grace(data.media_grace_left)

  if (data.media_state) {
    App.set_media_state(data.media_state)
  }

  if (App.is_admin) {
    DOM.show(`#image_viewer_delete`)
  }
  else {
    DOM.hide(`#image_viewer_delete`)
  }

  if (App.sync_board_admin) {
    App.sync_board_admin()
  }
}

// Asks the server to delete the image shown in the viewer, for everyone (admins only)
App.delete_viewer_image = () => {
  let image = App.image_viewer_current

  if (!App.is_admin || !image || !image.name) {
    return
  }

  if (!confirm(`Delete "${image.title || `Image`}" by ${image.username} for everyone?`)) {
    return
  }

  App.emit(App.socket, `admin_remove_image`, {name: image.name})
}

App.hide_image_viewer = () => {
  App.image_viewer_current = null
  App.msg_image_viewer.close()
  App.image_loader.cancel()
}

// Apply a brightness value (0-100) to the image layer without modifying saved config.
// Dims RGB via Container.tint instead of lowering alpha so images fade smoothly
// toward the black canvas without letting the starfield underneath bleed through
App.apply_images_brightness = (brightness) => {
  if (brightness === undefined) {
    brightness = App.vars.images_brightness
  }

  if (brightness <= 0) {
    App.image_layer.visible = false
    App.badge_layer.visible = false
    return
  }

  let level = Math.round((Math.min(100, brightness) / 100) * 255)
  App.image_layer.visible = true
  App.badge_layer.visible = true
  App.image_layer.alpha = 1
  App.image_layer.tint = level * 0x010101

  // Culling is skipped while at 0%, refresh it
  App.cull_images()
}

// Save a user-chosen brightness value and apply it to the image layer
App.change_images_brightness = (brightness) => {
  if (brightness === undefined) {
    brightness = App.vars.images_brightness
  }

  App.config.brightness = brightness
  delete App.config.opacity
  App.apply_images_brightness(brightness)
  App.save_config()
}

// Return the active image brightness, preserving legacy saved opacity configs
App.get_brightness = () => {
  if (App.config.brightness !== undefined) {
    return App.config.brightness
  }

  if (App.config.opacity !== undefined) {
    return App.config.opacity
  }

  return App.vars.images_brightness
}