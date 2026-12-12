const CHARGE_PRESS_DELAY = 225
const LASER_CHARGE_DEB_DELAY = 200
const SELF_DESTRUCT_DELAY = 250
const CURSOR_DELAY = 1.2 * App.SECOND
const OPACITY_STEP = 5

App.activate_key_detection = () => {
  DOM.ev(`#canvas`, `click`, () => {
    DOM.el(`#chat_input`).blur()
  })

  // Track IME / composition so we don't interfere with multi-stage input.
  let composing = false
  let input = DOM.el(`#chat_input`)

  DOM.ev(input, `compositionstart`, () => {
    composing = true
  })

  DOM.ev(input, `compositionend`, () => {
    composing = false
  })

  // Helper to detect printable / typable keys (single char, no control modifiers)
  App.is_typable_key = (e) => {
    if (!e.key) {
      return false
    }

    // Filter out control / meta / alt modified strokes
    if (e.ctrlKey || e.metaKey || e.altKey || (e.key === ` `)) {
      return false
    }

    // One visible character (length 1) OR space
    return e.key.length === 1
  }

  // Track Enter key hold state
  let enter_hold_timeout = null

  DOM.ev(document, `keydown`, (e) => {
    if (!App.started || e.ctrlKey || e.altKey || NeedContext.open ||
      App.any_modal_open() || (e.key === `Control`)) {
      return
    }

    let active = document.activeElement

    if (active) {
      if (active.tagName === `SELECT`) {
        return
      }
    }

    let focused = input === document.activeElement
    let enabled = !focused

    // Ignore OS key-repeat for game controls to avoid packet spam and timer resets
    if (enabled && e.repeat) {
      return
    }

    // Only unselect text if chat input is not focused
    if (!focused) {
      App.unselect_text()
    }

    // Allow caret navigation inside chat input with arrow keys; do not forcibly blur.

    // If chat not focused and this is a printable key (and not composing), focus it.
    if (!focused && !composing && App.is_typable_key(e)) {
      input.focus()

      // Let the browser handle the key input naturally
      return
    }

    if (e.key === `Tab`) {
      e.preventDefault()
      App.cycle_chat()
    }

    if (e.key === `Enter`) {
      if (enabled) {
        // Start tracking Enter hold for self-destruct
        enter_hold_timeout = setTimeout(() => {
          App.start_self_destruct()
        }, SELF_DESTRUCT_DELAY)
      }
      else {
        App.send_to_chat()
        App.focus_canvas()
      }
    }
    else if (e.key === `ArrowUp`) {
      if (enabled) {
        App.up_arrow = true
      }
      else {
        e.preventDefault()
        App.cycle_input_history(-1)
      }
    }
    else if (e.key === `ArrowLeft`) {
      if (App.msg_image_viewer.is_open()) {
        App.image_viewer_prev()
      }
      else if (enabled) {
        App.left_arrow = true
      }
      // Allow normal caret navigation when input is focused
    }
    else if (e.key === `ArrowDown`) {
      if (enabled) {
        App.down_arrow = true
      }
      else {
        e.preventDefault()
        App.cycle_input_history(1)
      }
    }
    else if (e.key === `ArrowRight`) {
      if (App.msg_image_viewer.is_open()) {
        App.image_viewer_next()
      }
      else if (enabled) {
        App.right_arrow = true
      }
      // Allow normal caret navigation when input is focused
    }
    else if (e.key === `Escape`) {
      App.clear_chat_input()
      App.focus_canvas()
    }
    else if (e.key === ` `) {
      // If chat focused, space should type a space naturally; only trigger game action when not focused.
      if (enabled) {
        App.laser_fire_down = true
        App.start_laser_charge()
      }
    }
    else if (e.key === `Shift`) {
      if (enabled) {
        App.shift_press = true
      }
    }

    App.activity = true
  })

  DOM.ev(document, `keyup`, (e) => {
    App.activity = true

    if (!App.started) {
      App.reset_arrows()
      return
    }

    if (document.activeElement && (document.activeElement.tagName === `SELECT`)) {
      return
    }

    if (e.key === `Enter`) {
      // Cancel Enter hold timeout if released early
      if (enter_hold_timeout) {
        clearTimeout(enter_hold_timeout)
        enter_hold_timeout = null
      }
    }
    else if (e.key === `ArrowUp`) {
      App.up_arrow = false
    }
    else if (e.key === `ArrowLeft`) {
      App.left_arrow = false
    }
    else if (e.key === `ArrowDown`) {
      App.down_arrow = false
    }
    else if (e.key === `ArrowRight`) {
      App.right_arrow = false
    }
    else if (e.key === ` `) {
      if (App.laser_fire_down) {
        if ((Date.now() - App.charge_press_date) < CHARGE_PRESS_DELAY) {
          App.fire_laser()
        }

        App.laser_fire_down = false
      }

      App.cancel_laser_charge()
    }
    else if (e.key === `Shift`) {
      App.shift_press = false
    }
  })

  App.laser_charge_debouncer = App.create_debouncer(() => {
    if (App.ship.in_safe_zone) {
      App.cancel_laser_charge()
      return
    }

    App.laser_fire_down = false
    App.charge_press = true
    App.activity = true
    App.play_audio(`charge`)
  }, LASER_CHARGE_DEB_DELAY)
}

App.start_laser_charge = () => {
  if (!App.laser_charge_debouncer) {
    return
  }

  if (App.ship.in_safe_zone || !App.ship.visible) {
    App.cancel_laser_charge()
    return
  }

  App.charge_press_date = Date.now()
  App.laser_charge_debouncer.call()
}

App.cancel_laser_charge = () => {
  if (!App.laser_charge_debouncer) {
    return
  }

  App.laser_charge_debouncer.cancel()
  App.laser_fire_down = false
  App.charge_press_date = 0
  App.charge_press = false
  App.stop_charge_sound()
}

App.setup_clicks = () => {
  DOM.ev(document, `click`, (e) => {
    if (e.target.tagName === `SELECT`) {
      App.reset_arrows()
    }
  })

  DOM.ev(`#sound_toggle`, `click`, () => {
    App.toggle_sound()
  })

  let music = DOM.el(`#music_toggle`)

  DOM.ev(music, `click`, () => {
    App.toggle_music()
  })

  DOM.ev(music, `wheel`, (e) => {
    App.volume_wheel(e)
  })

  DOM.ev(`#volume_container`, `wheel`, (e) => {
    App.volume_wheel(e)
  })

  let models = DOM.el(`#models`)
  models.textContent = App.get_model_name()

  DOM.ev(models, `click`, () => {
    App.model_picker()
  })

  let views = DOM.el(`#views`)
  views.textContent = App.get_view_name()

  DOM.ev(views, `click`, (e) => {
    App.view_picker(e)
  })

  DOM.ev(`#afk_button`, `click`, () => {
    App.toggle_afk()
  })
}

App.setup_focus = () => {
  // The document never fires blur, the window does. Without this, keys held
  // while switching windows never get their keyup and stay pressed
  DOM.ev(window, `blur`, () => {
    App.stopper()
  })

  DOM.ev(window, `resize`, () => {
    App.resize_stage()
    App.scroll_to_bottom()
  })
}

App.setup_upload = () => {
  DOM.ev(document, `dragover`, (e) => {
    e.preventDefault()
  })

  DOM.ev(document, `drop`, (e) => {
    e.preventDefault()
    let files = e.dataTransfer.files
    App.upload_image(files)
  })

  App.file_picker = DOM.create(`input`)

  DOM.ev(App.file_picker, `change`, (e) => {
    let files = e.target.files
    App.upload_image(files)
    App.hide_canvas_cursor()

    // Reset value to allow selecting the same file again
    e.target.value = ``
  })

  App.file_picker.type = `file`
  App.file_picker.accept = `image/jpeg, image/png, image/gif, image/webp`
  App.file_picker.multiple = false
}

// Open the OS file dialog to upload an image to the map
App.open_file_picker = () => {
  // The 'focus' event will handle hiding the cursor on cancel.
  let focus_handler = () => {
    // Use a timeout to allow the 'change' event to fire first.
    setTimeout(() => {
      if (App.file_picker.files.length === 0) {
        App.hide_canvas_cursor()
      }
    }, 200)

    window.removeEventListener(`focus`, focus_handler)
  }

  DOM.ev(window, `focus`, focus_handler)
  App.file_picker.click()
}

App.setup_name_change = () => {
  DOM.ev(`#name_chip`, `click`, () => {
    App.change_name()
  })
}

App.setup_about = () => {
  DOM.ev(`#about`, `click`, () => {
    App.show_credits()
  })
}

App.setup_opacity = () => {
  let el = DOM.el(`#opacity`)
  el.textContent = App.get_opacity_name()

  DOM.ev(el, `click`, () => {
    App.toggle_opacity_popup()
  })

  // Scroll over the button to nudge the opacity without opening anything
  DOM.ev(el, `wheel`, (e) => {
    e.preventDefault()
    let step = e.deltaY < 0 ? OPACITY_STEP : -OPACITY_STEP
    App.set_opacity(App.get_opacity() + step)
  })
}

App.setup_selects = () => {
  DOM.ev(document, `change`, (e) => {
    if (e.target.tagName === `SELECT`) {
      e.target.blur()
      App.focus_canvas()
    }
  })
}

App.scroll_to_bottom = () => {
  setTimeout(() => {
    let el = DOM.el(`#canvas_container`)

    if (el) {
      el.scrollTo({
        top: el.scrollHeight,
        behavior: `smooth`,
      })
    }
  }, App.SECOND)
}

App.reset_arrows = () => {
  App.left_arrow = false
  App.right_arrow = false
  App.up_arrow = false
  App.down_arrow = false
  App.charge_press = false
  App.shift_press = false
  App.activity = true
}

App.unselect_text = () => {
  if (window.getSelection) {
    let selection = window.getSelection()
    selection.removeAllRanges()
  }
}

App.setup_cursor = () => {
  App.cursor_debouncer = App.create_debouncer(() => {
    App.hide_canvas_cursor()
  }, CURSOR_DELAY)

  DOM.ev(`#main`, `mousemove`, (e) => {
    App.show_canvas_cursor()
    App.cursor_debouncer.call()
  })
}

App.hide_canvas_cursor = () => {
  DOM.el(`#main`).classList.add(`hide_cursor`)
}

App.show_canvas_cursor = () => {
  DOM.el(`#main`).classList.remove(`hide_cursor`)
}

App.toggle_focus = () => {
  let input = DOM.el(`#chat_input`)
  let focused = input === document.activeElement

  if (focused) {
    // Chat is focused, switch to canvas
    input.blur()
    App.focus_canvas()
  }
  else {
    // Canvas is focused (or nothing), switch to chat
    App.focus_chat()
  }
}

// Window with a grid of ship images (plus Random) to pick the ship model
App.model_picker = () => {
  if (!App.msg_models) {
    App.msg_models = Msg.factory({
      class: `blue`,
    })

    let c = DOM.create(`div`, ``, `models_container`)
    let title = DOM.create(`div`, ``, `models_title`)
    title.textContent = `Pick a Ship`
    let grid = DOM.create(`div`, ``, `models_grid`)
    let random = DOM.create(`div`, `model_item`)
    random.dataset.model = `random`
    random.title = `Random`
    let dice = DOM.create(`div`, `model_random`)
    dice.textContent = `?`
    random.append(dice)
    grid.append(random)

    for (let n = 1; n <= App.vars.num_models; n++) {
      let item = DOM.create(`div`, `model_item`)
      item.dataset.model = n
      item.title = `Ship ${n}`
      let img = DOM.create(`img`, `model_image`)
      img.src = `/img/ships/ship${n}.svg`
      img.draggable = false
      item.append(img)
      grid.append(item)
    }

    // One delegated listener for every tile
    DOM.ev(grid, `click`, (e) => {
      let item = e.target.closest(`.model_item`)

      if (!item) {
        return
      }

      let model = item.dataset.model
      App.set_model(model === `random` ? model : parseInt(model))
      App.msg_models.close()
    })

    c.append(title)
    c.append(grid)
    App.msg_models.set(c)
  }

  let current = String(App.config.model || `random`)

  for (let item of DOM.els(`.model_item`)) {
    item.classList.toggle(`selected`, item.dataset.model === current)
  }

  App.msg_models.show()
}

// Save the chosen model, update the HUD label and tell the server
App.set_model = (value) => {
  App.config.model = value
  App.save_config()
  DOM.el(`#models`).textContent = App.get_model_name()
  App.emit(App.socket, `model_change`, {model: value})
}

App.get_model_name = () => {
  if (!App.config.model || (App.config.model === `random`)) {
    return `Random`
  }

  return `Ship ${App.config.model}`
}

App.view_picker = (e) => {
  let items = []

  function on_action(value, name) {
    App.config.view = value
    App.save_config()
    DOM.el(`#views`).textContent = name
    App.set_view()
  }

  // The footer shows the short name, the menu the full one
  items.push({
    text: `Full View`,
    value: `full`,
    action: () => {
      on_action(`full`, `Full`)
    },
  })

  items.push({
    text: `Map View`,
    value: `map`,
    action: () => {
      on_action(`map`, `Map`)
    },
  })

  items.push({
    text: `Minimap`,
    value: `minimap`,
    action: () => {
      on_action(`minimap`, `Mini`)
    },
  })

  // Get the cursor positon
  let x = e.clientX
  let y = e.clientY

  App.show_context({items, x, y})
}

App.get_view_name = () => {
  let v = App.config.view

  if (!v) {
    return `Full`
  }
  else if (v === `full`) {
    return `Full`
  }
  else if (v === `map`) {
    return `Map`
  }
  else if (v === `minimap`) {
    return `Mini`
  }
}

// Small popup with a slider anchored to the opacity button
App.toggle_opacity_popup = () => {
  if (App.opacity_popup && !DOM.is_hidden(App.opacity_popup)) {
    App.hide_opacity_popup()
    return
  }

  if (!App.opacity_popup) {
    App.create_opacity_popup()
  }

  let popup = App.opacity_popup
  DOM.el(`#opacity_slider`).value = App.get_opacity()
  App.update_opacity_value()
  DOM.show(popup)

  // Open above the button when it sits low on the screen (the bottom bar), below otherwise
  let rect = DOM.el(`#opacity`).getBoundingClientRect()
  let width = popup.offsetWidth
  let left = Math.min(Math.max(8, rect.left + (rect.width / 2) - (width / 2)), window.innerWidth - width - 8)
  popup.style.left = `${left}px`

  if (rect.top > (window.innerHeight / 2)) {
    popup.style.top = `${rect.top - popup.offsetHeight - 8}px`
  }
  else {
    popup.style.top = `${rect.bottom + 8}px`
  }

  DOM.el(`#opacity_slider`).focus()
}

App.create_opacity_popup = () => {
  let popup = DOM.create(`div`, `hidden`, `opacity_popup`)
  let header = DOM.create(`div`, ``, `opacity_header`)
  let label = DOM.create(`span`)
  label.textContent = `Image opacity`
  let value = DOM.create(`span`, ``, `opacity_value`)
  header.append(label)
  header.append(value)
  let slider = DOM.create(`input`, ``, `opacity_slider`)
  slider.type = `range`
  slider.min = 0
  slider.max = 100
  slider.step = OPACITY_STEP
  popup.append(header)
  popup.append(slider)
  document.body.append(popup)
  App.opacity_popup = popup

  // Apply live while dragging
  DOM.ev(slider, `input`, () => {
    App.set_opacity(parseInt(slider.value))
  })

  // Keep slider keys away from the game controls, Escape or Enter closes
  DOM.evs(popup, [`keydown`, `keyup`], (e) => {
    e.stopPropagation()

    if ((e.type === `keydown`) && ((e.key === `Escape`) || (e.key === `Enter`))) {
      App.hide_opacity_popup()
    }
  })

  // Clicking anywhere outside the popup or its button closes it
  DOM.ev(document, `pointerdown`, (e) => {
    if (DOM.is_hidden(popup)) {
      return
    }

    if (!popup.contains(e.target) && !e.target.closest(`#opacity`)) {
      App.hide_opacity_popup()
    }
  }, true)
}

App.hide_opacity_popup = () => {
  DOM.hide(App.opacity_popup)
  App.focus_canvas()
}

// Apply and save an opacity value, keeping the button and popup labels in sync
App.set_opacity = (value) => {
  value = Math.min(100, Math.max(0, value))
  App.change_images_opacity(value)
  DOM.el(`#opacity`).textContent = App.get_opacity_name()

  if (App.opacity_popup) {
    DOM.el(`#opacity_slider`).value = value
    App.update_opacity_value()
  }
}

App.update_opacity_value = () => {
  DOM.el(`#opacity_value`).textContent = `${App.get_opacity()}%`
}

App.get_opacity_name = () => {
  let o = App.config.opacity

  if (o !== undefined) {
    return `${o}% img`
  }

  return `100% img`
}