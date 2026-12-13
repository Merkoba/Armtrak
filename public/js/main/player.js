App.get_username = async () => {
  // After a reconnect reload, rejoin with the same name instead of prompting
  let rejoin_name = App.take_rejoin_name()
  let rejoin = Boolean(rejoin_name)
  let username = rejoin_name || await App.prompt_username()

  if (!username) {
    return
  }

  App.ship.username = username
  let model = App.config.model
  App.emit(App.socket, `add_user`, {username, model, rejoin})
}

// Show a styled modal asking for a username.
// Resolves with the cleaned name, or undefined if the dialog was dismissed.
// When `required` is true the modal can't be dismissed until a valid name is given.
App.prompt_username = (required = true) => {
  if (App.msg_username && App.msg_username.is_open()) {
    return Promise.resolve()
  }

  return new Promise((resolve) => {
    let max = App.vars.max_username_length
    let result

    App.msg_username = Msg.factory({
      class: `blue`,
      persistent: false,
      window_x: required ? `none` : `floating_right`,
      close_on_escape: !required,
      close_on_overlay_click: !required,
      // New pilots type right away, the settings window just puts the caret at the end
      after_show: () => {
        input.focus()

        if (required) {
          input.select()
        }
        else {
          input.setSelectionRange(input.value.length, input.value.length)
        }
      },
      after_close: () => {
        App.msg_username = undefined

        // The settings window has no save button, closing it keeps a valid name edit
        if (!required && (result === undefined)) {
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
    title.textContent = required ? `Welcome, Pilot` : `Name & Settings`
    let hint = DOM.create(`div`, ``, `username_hint`)
    hint.textContent = `Letters, numbers and spaces (max ${max})`

    if (!required) {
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
      else if ((e.key === `Escape`) && !required) {
        App.msg_username.close()
      }
    })

    DOM.ev(input, `input`, () => {
      error.textContent = ``
    })

    c.append(title)

    // Only first-time pilots get the controls primer
    if (required) {
      c.append(App.create_controls_guide())
    }

    c.append(hint)
    c.append(input)
    c.append(error)

    // Pilots already in the game also get their settings here
    if (!required) {
      App.update_opacity_value()
      c.append(App.settings_panel)
    }

    // Only the welcome window has a button, the settings window saves on Enter or close
    if (required) {
      let buttons = DOM.create(`div`, ``, `username_buttons`)
      let submit = DOM.create(`div`, `username_button`, `username_submit`)
      submit.textContent = `Launch`
      buttons.append(submit)
      c.append(buttons)

      DOM.ev(submit, `click`, () => {
        confirm()
      })
    }

    App.msg_username.set(c)
    App.msg_username.show()
  })
}

// Build a compact key -> action reference shown in the welcome modal.
App.create_controls_guide = () => {
  let low = App.vars.low_health

  let controls = [
    [`↑`, `Thrust forward`],
    [`↓`, `Brake / reverse`],
    [`← →`, `Turn`],
    [`Space`, `Tap to fire your laser`],
    [`Hold Space`, `Charged shot (100 dmg, not while boosting, not with Flame or Blade)`],
    [`Hold Space`, `With Flame or Blade: keep it going while fuel lasts, refills when released`],
    [`Shift`, `Boost: extra speed, uses booster, may reflect lasers`],
    [`Hold Enter`, `Self-destruct blast (only at ≤ ${low} HP)`],
    [`Type`, `Chat — Enter sends, Esc cancels`],
    [`Tab`, `Switch Global / Local chat`],
    [`Mouse`, `Drag to pan, wheel to zoom, middle-click resets`],
  ]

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
  if (!App.ship) {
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

  // Entering AFK needs full health, leaving it is always allowed
  let afk = DOM.el(`#afk_button`)
  let afk_blocked = !App.ship.afk && (health < max_health)
  afk.classList.toggle(`disabled`, afk_blocked)
  afk.title = afk_blocked ? `Go AFK (needs full health)` : `Go AFK (hide your ship while away)`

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
  App.float_text(App.ship, text, color)
}

// Refresh the name chip in the top right corner (full name on hover, skull state)
App.update_name = () => {
  let ship = App.ship
  DOM.el(`#name`).textContent = ship.username
  let chip = DOM.el(`#name_chip`)
  chip.title = `${ship.username} (click for your name and settings)`
  chip.classList.toggle(`dangerous`, Boolean(ship.skull))

  if (ship.skull && App.laser_picker_open && App.laser_picker_open()) {
    App.hide_laser_picker()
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
  if (App.ship.health > App.vars.low_health) {
    return
  }

  if (!App.ship.visible || App.ship.destroyed) {
    return
  }

  if (App.ship.about_to_explode) {
    return
  }

  App.ship.about_to_explode = true
  App.emit(App.socket, `self_destruct`, {})
  App.start_boom_sound()
}