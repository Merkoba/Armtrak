// After a reconnect reload, automatically rejoin if this tab was actively flying
App.check_rejoin = () => {
  let rejoin_name = App.take_rejoin_name()

  if (!rejoin_name) {
    return
  }

  App.rejoining = true
  let model = App.config.model
  App.emit(App.socket, `add_user`, {username: rejoin_name, model, rejoin: true})
}

// Open the callsign + controls modal and launch into the arena
App.launch_game = async () => {
  if (App.joined) {
    return
  }

  let username = await App.prompt_username(true)

  if (!username || App.joined) {
    return
  }

  App.config.username = username
  App.save_config()
  let model = App.config.model
  App.emit(App.socket, `add_user`, {username, model, rejoin: false})
}

// Show a styled modal asking for a username.
// Resolves with the cleaned name, or undefined if the dialog was dismissed.
// When `launching` is true, shows the controls guide and Launch/Cancel buttons.
App.prompt_username = (launching = true) => {
  if (App.msg_username && App.msg_username.is_open()) {
    return Promise.resolve()
  }

  return new Promise((resolve) => {
    let max = App.vars.max_username_length
    let result

    App.msg_username = Msg.factory({
      class: `blue`,
      persistent: false,
      window_x: `floating_right`,
      close_on_escape: true,
      close_on_overlay_click: true,
      // Pilots about to launch select the name right away; settings puts the caret at the end
      after_show: () => {
        input.focus()

        if (launching) {
          input.select()
        }
        else {
          input.setSelectionRange(input.value.length, input.value.length)
        }
      },
      after_close: () => {
        App.msg_username = undefined

        // The settings window has no save button, closing it keeps a valid name edit
        if (!launching && (result === undefined)) {
          let username = App.clean_username(input.value)

          if (username && (username.length <= max)) {
            result = username
          }
        }

        resolve(result)
      },
    })

    let c = DOM.create(`div`, ``, `username_container`)
    let title = DOM.create(`div`, ``, `username_title`)
    title.textContent = launching ? `Launch Into Arena` : `Name & Settings`
    let hint = DOM.create(`div`, ``, `username_hint`)
    hint.textContent = `Letters, numbers and spaces (max ${max})`

    if (!launching) {
      hint.textContent += `. Saved on Enter or when you close this window`
    }

    let input = DOM.create(`input`, ``, `username_input`)
    input.type = `text`
    input.maxLength = max
    input.spellcheck = false
    input.autocomplete = `off`
    input.placeholder = `Pick your name`
    input.value = App.config.username || ``
    let error = DOM.create(`div`, ``, `username_error`)

    // Validate inline instead of re-prompting, so the user sees what's wrong
    let confirm = () => {
      let username = App.clean_username(input.value)

      if (!username) {
        error.textContent = `Name can't be empty`
        input.focus()
        return
      }

      if (username.length > max) {
        error.textContent = `Name is too long`
        input.focus()
        return
      }

      result = username
      App.msg_username.close()
    }

    // Keep keystrokes from leaking into the game's global key handlers
    DOM.ev(input, `keydown`, (e) => {
      e.stopPropagation()

      if (e.key === `Enter`) {
        e.preventDefault()
        confirm()
      }
      else if (e.key === `Escape`) {
        App.msg_username.close()
      }
    })

    DOM.ev(input, `input`, () => {
      error.textContent = ``
    })

    c.append(title)

    // Show the controls primer when launching into the arena
    if (launching) {
      c.append(App.create_controls_guide())
    }

    c.append(hint)
    c.append(input)
    c.append(error)

    // Pilots already in the game also get their settings here
    if (!launching) {
      App.update_brightness_value()
      c.append(App.settings_panel)
    }

    // The launch modal has Cancel and Launch buttons; settings saves on Enter or close
    if (launching) {
      let buttons = DOM.create(`div`, ``, `username_buttons`)
      let cancel = DOM.create(`div`, `username_button`, `username_cancel`)
      cancel.textContent = `Cancel`
      let submit = DOM.create(`div`, `username_button`, `username_submit`)
      submit.textContent = `Launch`
      buttons.append(cancel)
      buttons.append(submit)
      c.append(buttons)

      DOM.ev(cancel, `click`, () => {
        App.msg_username.close()
      })

      DOM.ev(submit, `click`, () => {
        confirm()
      })
    }

    App.msg_username.set(c)
    App.msg_username.show()
  })
}

// Open the settings panel while spectating (no callsign rename field yet)
App.open_settings = () => {
  if (App.joined) {
    App.change_name()
    return
  }

  if (App.msg_settings && App.msg_settings.is_open()) {
    return
  }

  App.msg_settings = Msg.factory({
    class: `blue`,
    persistent: false,
    window_x: `floating_right`,
    after_close: () => {
      App.msg_settings = undefined
    },
  })

  let c = DOM.create(`div`, ``, `username_container`)
  let title = DOM.create(`div`, ``, `username_title`)
  title.textContent = `Settings`
  App.update_brightness_value()
  App.update_settings_ship()
  App.update_settings_layout()
  App.update_sound_value()
  c.append(title)
  c.append(App.settings_panel)
  App.msg_settings.set(c)
  App.msg_settings.show()
}

// Quick confirmation before leaving the arena and returning to spectator mode
App.confirm_spectate = () => {
  if (!App.joined) {
    return
  }

  if (App.msg_spectate && App.msg_spectate.is_open()) {
    return
  }

  App.stopper()
  let has_progress = Boolean(App.ship.kills || App.ship.upgrades || App.ship.skull)

  let c = DOM.create(`div`, ``, `spectate_confirm`)
  let title = DOM.create(`div`, ``, `username_title`)
  title.textContent = `Return to Spectator Mode?`
  let text = DOM.create(`div`, ``, `spectate_confirm_text`)

  text.textContent = has_progress
    ? `Your ship will leave the arena and your current kills and upgrades will reset.`
    : `Your ship will leave the arena. You can still browse the board, watch the map, and launch again anytime.`

  let buttons = DOM.create(`div`, ``, `username_buttons`)
  let cancel = DOM.create(`button`, `username_button`, `spectate_cancel`)
  cancel.type = `button`
  cancel.textContent = `Cancel`
  let confirm = DOM.create(`button`, `username_button`, `spectate_confirm_btn`)
  confirm.type = `button`
  confirm.textContent = `Spectate`
  buttons.append(cancel, confirm)
  c.append(title, text, buttons)

  let do_leave = () => {
    if (App.msg_spectate) {
      App.msg_spectate.close()
    }

    if (App.joined) {
      App.emit(App.socket, `leave_game`, {})
    }
  }

  App.msg_spectate = Msg.factory({
    class: `blue`,
    persistent: false,
    window_x: `floating_right`,
    after_show: () => {
      confirm.focus()
    },
    after_close: () => {
      App.msg_spectate = undefined
    },
  })

  DOM.ev(cancel, `click`, () => {
    App.msg_spectate?.close()
  })

  DOM.ev(confirm, `click`, do_leave)

  DOM.ev(c, `keydown`, (e) => {
    e.stopPropagation()

    if (e.key === `Escape`) {
      App.msg_spectate?.close()
    }
  })

  App.msg_spectate.set(c)
  App.msg_spectate.show()
}

// Keep top bar, footer, chat input, and media buttons aligned with spectator vs playing state
App.sync_spectator_ui = () => {
  let spectating = !App.joined
  DOM.el(`#main`)?.classList.toggle(`spectating`, spectating)

  let input = DOM.el(`#chat_input`)

  if (input) {
    input.readOnly = spectating
    input.tabIndex = spectating ? -1 : 0

    if (spectating) {
      App.close_mention_menu?.()
      input.value = ``
      App.set_placeholder(`Launch to chat`)
    }
    else if (App.ship?.afk) {
      App.set_placeholder(`You are AFK`)
    }
    else {
      App.default_placeholder()
    }
  }

  let global_tab = DOM.el(`#chat_tab_global`)

  if (global_tab) {
    // Save the template's playing tooltip once so toggling back from spectator restores it cleanly
    if (global_tab.dataset && !global_tab.dataset.title && global_tab.title) {
      global_tab.dataset.title = global_tab.title
    }

    let base_title = global_tab.dataset?.title || `Talk to everyone in the arena (Tab to switch)`
    global_tab.title = spectating ? `Read everyone's chat (Launch to chat)` : base_title
  }

  let local_tab = DOM.el(`#chat_tab_local`)

  if (local_tab) {
    if (local_tab.dataset && !local_tab.dataset.title && local_tab.title) {
      local_tab.dataset.title = local_tab.title
    }

    let base_title = local_tab.dataset?.title || `Whisper to nearby ships only (Tab to switch)`
    local_tab.classList.toggle(`disabled`, spectating)
    local_tab.title = spectating ? `Whisper to nearby ships only (Launch to use)` : base_title
  }

  if (App.update_media_lock) {
    App.update_media_lock()
  }

  if (App.update_player) {
    App.update_player()
  }
}

// Build a compact key -> action reference shown in the welcome modal.
App.create_controls_guide = () => {
  let low = App.vars.low_health

  let charged = `Charged shot (100 dmg, not while boosting, not with Flame or Blade)`
  let melee = `With Flame or Blade: keep it going while fuel lasts, refills when released`

  let controls = [
    [`↑`, `Thrust forward`],
    [`↓`, `Brake / reverse`],
    [`← →`, `Turn`],
    [`Space`, `Tap to fire your laser`],
    [`Hold Space`, charged],
    [`Hold Space`, melee],
    [`Shift`, `Boost: extra speed, uses booster, may reflect lasers`],
    [`Hold Enter`, `Self-destruct blast (only at ≤ ${low} HP)`],
    [`Type`, `Chat — Enter sends, Esc cancels`],
    [`Tab`, `Switch Global / Local chat`],
    [`Mouse`, `Drag to pan, wheel to zoom, middle-click resets`],
  ]

  // Players on a touch screen get the on-screen controls explained instead of the keys
  if (App.touch_active()) {
    controls = [
      [`Stick`, `Drag on the left side: point where to fly, push further to thrust`],
      [`Fire`, `Tap to fire your laser`],
      [`Hold Fire`, charged],
      [`Hold Fire`, melee],
      [`Hold Boost`, `Extra speed, uses booster, may reflect lasers`],
      [`Hold Rev`, `Brake / reverse`],
      [`Hold Destruct`, `Self-destruct blast (shows up at ≤ ${low} HP)`],
      [`Spectating`, `Drag to pan, pinch to zoom, double tap resets`],
    ]
  }

  let guide = DOM.create(`div`, ``, `username_guide`)
  let grid = DOM.create(`div`, ``, `username_controls`)

  for (let [key, action] of controls) {
    let k = DOM.create(`div`, `username_key`)
    k.textContent = key
    let a = DOM.create(`div`, `username_action`)
    a.textContent = action
    grid.append(k)
    grid.append(a)
  }

  let tips = DOM.create(`div`, ``, `username_tips`)
  tips.textContent = `The glowing center is the Safe Zone: no damage and faster healing. Shoot warps for upgrades, get 10 kills to become a Skull.`
  guide.append(grid)
  guide.append(tips)
  return guide
}

App.change_name = async () => {
  if (!App.joined) {
    App.open_settings()
    return
  }

  let username = await App.prompt_username(false)

  if (!username || (username === App.ship.username)) {
    return
  }

  App.config.username = username
  App.save_config()
  App.update_name()
  App.emit(App.socket, `change_name`, {username})
}

App.update_hud = () => {
  if (!App.joined || !App.ship) {
    return
  }

  let health = Math.max(0, parseInt(App.ship.health))
  let max_health = App.ship.max_health || 1
  let ratio = Math.min(1, health / max_health)
  let speed = App.ship.speed_level + App.ship.boost
  let booster_ratio = Math.min(1, Math.max(0, App.ship.booster / App.vars.max_booster))
  let low = App.ship.visible && (health <= App.vars.low_health)
  DOM.el(`#health`).innerText = `${health}/${App.ship.max_health}`
  DOM.el(`#health_bar`).style.width = `${ratio * 100}%`
  DOM.el(`#max_speed`).innerText = speed.toFixed(2)
  DOM.el(`#booster_bar`).style.width = `${booster_ratio * 100}%`
  let laser_el = DOM.el(`#laser_type`)
  let laser_label = App.laser_name(App.ship.laser_type)
  laser_el.innerText = `Laser: ${laser_label}`
  laser_el.title = `Click for ${laser_label} laser details`

  // The fuel gauge only matters while a flame or blade is equipped
  let max_fuel = App.vars.max_laser_fuel
  let fuel_ratio = Math.min(1, Math.max(0, (App.ship.laser_fuel ?? max_fuel) / max_fuel))
  let fuel = DOM.el(`#laser_fuel`)
  let fuel_bar = DOM.el(`#laser_fuel_bar`)

  // A page loaded before the gauge existed lacks it, the rest of the HUD still updates
  if (fuel && fuel_bar) {
    fuel.classList.toggle(`hidden`, !App.melee_lasers.includes(App.ship.laser_type))
    fuel.classList.toggle(`locked`, Boolean(App.ship.fuel_locked))
    fuel.classList.toggle(`blade`, App.ship.laser_type === `blade`)
    fuel_bar.style.width = `${fuel_ratio * 100}%`
  }

  // Red at self-destruct range, amber below 60%
  let container = DOM.el(`#health_container`)
  container.classList.toggle(`bad`, low)
  container.classList.toggle(`warn`, !low && (ratio < 0.6))
  DOM.el(`#canvas_wrap`).classList.toggle(`low_health`, low)

  // Entering AFK needs full health (and is unavailable while inside a warp rift)
  let afk = DOM.el(`#afk_button`)
  let afk_blocked = Boolean(App.ship.in_rift) || (!App.ship.afk && (health < max_health))
  afk.classList.toggle(`disabled`, afk_blocked)

  if (App.ship.in_rift) {
    afk.title = `Unavailable while suspended in a warp rift`
  }
  else {
    afk.title = afk_blocked ? `Go AFK (needs full health)` : `Go AFK (hide your ship while away)`
  }

  App.hud_updated = true
}

App.reduce_ship_speed = () => {
  App.ship.speed -= 0.2

  if (App.ship.speed < 0) {
    App.ship.speed = 0
  }
}

App.increase_ship_speed = () => {
  if (App.ship.speed < App.ship.max_speed) {
    App.ship.speed += App.ship.max_speed * 0.10
  }
}

App.turn_left = () => {
  App.ship.image.angle -= 3
}

App.turn_right = () => {
  App.ship.image.angle += 3
}

// Upgrades pop up as floating text over your ship instead of a chat line
App.on_upgrade = (data) => {
  let text
  let color

  if (data.what === `laser`) {
    text = `Laser: ${App.laser_name(data.ship.laser_type)}`
    color = `#a68bfa`
  }
  else if (data.what === `health`) {
    text = `Max HP ${data.ship.max_health}`
    color = `#86efac`
  }
  else if (data.what === `speed`) {
    text = `Speed ${Number(data.ship.speed_level).toFixed(2)}`
    color = `#5ee1f5`
  }
  else {
    text = `Upgraded ${data.what}`
    color = `#ffffff`
  }

  App.copy_ship(data.ship)

  if (!App.rift_open || !App.rift_open()) {
    App.float_text(App.ship, text, color)
  }
}

// Refresh the name chip in the top right corner (full name on hover, skull state)
App.update_name = () => {
  let ship = App.ship
  DOM.el(`#name`).textContent = ship.username
  let chip = DOM.el(`#name_chip`)
  chip.title = `${ship.username} (click for your name and settings)`
  chip.classList.toggle(`dangerous`, Boolean(ship.skull))

  if (ship.skull && App.laser_picker_open && App.laser_picker_open()) {
    App.dismiss_laser_picker()
  }
}

App.toggle_afk = () => {
  let ship = App.ship

  // The server only allows entering AFK at full health and ignores the request otherwise,
  // so explain it here (in the visible chat tab) instead of appearing to do nothing
  if (ship && !ship.afk && (ship.health < ship.max_health)) {
    let args = {icon: `💤`, msg: `You need full health to go AFK`}

    if (App.chat_mode === `local`) {
      App.local_chat_msg(args)
    }
    else {
      App.chat_msg(args)
    }

    return
  }

  App.emit(App.socket, `afk`, {})
}

App.afk_on = () => {
  App.set_placeholder(`You are AFK`)
  DOM.el(`#afk_button`).classList.add(`active`)
  App.update_hud()
}

App.afk_off = () => {
  App.default_placeholder()
  DOM.el(`#afk_button`).classList.remove(`active`)
  App.update_hud()
}

App.check_afk_cmd = (msg) => {
  if (msg === `afk`) {
    App.toggle_afk()
    return true
  }

  return false
}

App.start_self_destruct = () => {
  if (!App.joined) {
    return
  }

  if (App.ship.health > App.vars.low_health) {
    return
  }

  if (!App.ship.visible || App.ship.destroyed || (App.rift_open && App.rift_open())) {
    return
  }

  if (App.ship.about_to_explode) {
    return
  }

  App.ship.about_to_explode = true
  App.emit(App.socket, `self_destruct`, {})
  App.start_boom_sound()
}