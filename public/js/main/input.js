const CHARGE_PRESS_DELAY = 225
const LASER_CHARGE_DEB_DELAY = 200
const SELF_DESTRUCT_DELAY = 250
const CURSOR_DELAY = 1.2 * App.SECOND

// Pending self-destruct hold (Enter or the touch button), cleared if released early
let self_destruct_timeout = null

const MOVE_KEY_PROPS = {
  ArrowUp: `up_arrow`,
  ArrowDown: `down_arrow`,
  ArrowLeft: `left_arrow`,
  ArrowRight: `right_arrow`,
  Shift: `shift_press`,
}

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

  DOM.ev(document, `keydown`, (e) => {
    // The image viewer, laser info, and media search modals use keyboard navigation,
    // and open modals block the game keys below, so handle them first
    if (App.check_viewer_keys(e) || App.check_laser_info_keys(e) || App.check_media_keys(e)) {
      return
    }

    // The video window covers the game, so it blocks game keys like the other windows
    if (!App.started || e.ctrlKey || e.altKey || NeedContext.open ||
      App.any_modal_open() || App.video_open() || (e.key === `Control`)) {
      return
    }

    // Route keyboard navigation and selection to the floating laser picker before the board or chat
    if (App.check_laser_picker_keys && App.check_laser_picker_keys(e)) {
      return
    }

    // Route keys to the active warp rift minigame (unless chat input was clicked explicitly)
    if (App.check_rift_keys && App.check_rift_keys(e, false)) {
      return
    }

    // While the anonymous board is open, keep ship controls and auto-chat focus off
    // unless the player explicitly clicked the sidebar chat input
    if (App.check_board_keys(e)) {
      return
    }

    // Spectators can browse modals and the board, but ship controls and chat typing stay off
    if (!App.joined) {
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

    // Ignore OS key-repeat for one-shot actions (Enter, Space, Tab, Escape), while letting
    // held movement/boost keys recover if a transition (respawn, picker, modal) cleared them
    if (enabled && e.repeat) {
      let prop = MOVE_KEY_PROPS[e.key]

      if (prop && !App[prop]) {
        App[prop] = true
        App.activity = true
      }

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

    // Let the @mention autocomplete dropdown consume navigation/accept/cancel keys first
    if (focused && App.check_mention_keys && App.check_mention_keys(e)) {
      App.activity = true
      return
    }

    if (e.key === `Tab`) {
      e.preventDefault()
      App.cycle_chat()
    }

    if (e.key === `Enter`) {
      if (enabled) {
        App.hold_self_destruct()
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
      if (enabled) {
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
      if (enabled) {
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
        App.press_fire()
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

    if (!App.started || !App.joined) {
      App.reset_arrows()
      return
    }

    if (App.check_rift_keys && App.check_rift_keys(e, true)) {
      return
    }

    if (document.activeElement && (document.activeElement.tagName === `SELECT`)) {
      return
    }

    if (e.key === `Enter`) {
      App.release_self_destruct()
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
      App.release_fire()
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

// Left / Right browse the image viewer while it's the top window. Returns true if handled
App.check_viewer_keys = (e) => {
  let viewer = App.msg_image_viewer

  if (!viewer || !viewer.is_open() || !viewer.is_highest()) {
    return false
  }

  if (e.ctrlKey || e.altKey || e.metaKey) {
    return false
  }

  if (e.key === `ArrowLeft`) {
    e.preventDefault()
    App.image_viewer_prev()
    return true
  }

  if (e.key === `ArrowRight`) {
    e.preventDefault()
    App.image_viewer_next()
    return true
  }

  return false
}

// Fire control going down (Space or the touch fire button): a quick press fires,
// holding it charges a shot (or keeps a melee laser going)
App.press_fire = () => {
  App.laser_fire_down = true
  App.fire_press = true
  App.start_laser_charge()
}

// Fire control released: shoot if it was a quick press, and drop any charge in progress
App.release_fire = () => {
  if (App.laser_fire_down) {
    if ((Date.now() - App.charge_press_date) < CHARGE_PRESS_DELAY) {
      App.fire_laser()
    }

    App.laser_fire_down = false
  }

  App.fire_press = false
  App.cancel_laser_charge()
}

// Self-destruct control going down (Enter or the touch button), it only triggers if held
App.hold_self_destruct = () => {
  clearTimeout(self_destruct_timeout)

  self_destruct_timeout = setTimeout(() => {
    App.start_self_destruct()
  }, SELF_DESTRUCT_DELAY)
}

// Self-destruct control released early, cancel it
App.release_self_destruct = () => {
  clearTimeout(self_destruct_timeout)
  self_destruct_timeout = null
}

App.start_laser_charge = () => {
  if (!App.laser_charge_debouncer) {
    return
  }

  if (App.ship.in_safe_zone || !App.ship.visible) {
    App.cancel_laser_charge()
    return
  }

  // Melee lasers (flame, blade) have no charged shot: holding fire keeps them going
  // instead (the server sees fire_press). The skull replaces every shot, so it still charges
  if (App.melee_lasers.includes(App.ship.laser_type) && !App.ship.skull) {
    App.charge_press_date = Date.now()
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

  DOM.ev(`#afk_button`, `click`, () => {
    App.toggle_afk()
  })

  DOM.ev(`#launch_button`, `click`, () => {
    App.launch_game()
  })

  DOM.ev(`#spectate_button`, `click`, () => {
    App.confirm_spectate()
  })

  DOM.ev(`#settings_button`, `click`, () => {
    App.open_settings()
  })
}

App.setup_focus = () => {
  // The document never fires blur, the window does. Without this, keys held
  // while switching windows never get their keyup and stay pressed
  DOM.ev(window, `blur`, () => {
    App.stopper()
    App.reset_rift_keys?.()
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
  App.fire_press = false

  if (App.joined) {
    App.activity = true
  }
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
  if ((App.board_open && App.board_open()) ||
    (App.laser_picker_open && App.laser_picker_open()) ||
    (App.rift_open && App.rift_open())) {
    return
  }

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
