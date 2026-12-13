// Settings shown under the name field in the window opened from the name chip:
// ship model, layout, image brightness and sound effects (music lives in the top bar player)

const BRIGHTNESS_STEP = 5
const SOUND_STEP = 5

const LAYOUTS = [
  {value: `full`, name: `Full`, title: `Game, minimap and chat`},
  {value: `map`, name: `Map`, title: `Game and chat, no minimap`},
  {value: `minimap`, name: `Mini`, title: `Minimap and chat, no game view`},
]

// The panel is built once and moved into the name window each time it opens.
// Its controls are kept in App.settings_els since the panel is detached while the window is closed
App.setup_settings = () => {
  let els = {}
  App.settings_els = els
  let c = DOM.create(`div`, ``, `settings_container`)

  // Ship: a button with the current ship's image, opens the picker grid
  let ship = DOM.create(`div`, ``, `settings_ship`)
  ship.title = `Pick a ship model`
  els.ship_img = DOM.create(`img`, ``, `settings_ship_image`)
  els.ship_img.draggable = false
  els.ship_random = DOM.create(`div`, `model_random`, `settings_ship_random`)
  els.ship_random.textContent = `?`
  els.ship_name = DOM.create(`span`, ``, `settings_ship_name`)
  ship.append(els.ship_img)
  ship.append(els.ship_random)
  ship.append(els.ship_name)

  DOM.ev(ship, `click`, () => {
    App.model_picker()
  })

  c.append(App.settings_row(`Ship`, ship))

  // Layout: segmented buttons
  let layout = DOM.create(`div`, ``, `settings_layout`)
  els.segments = []

  for (let item of LAYOUTS) {
    let btn = DOM.create(`div`, `settings_segment`)
    btn.textContent = item.name
    btn.title = item.title
    btn.dataset.value = item.value

    DOM.ev(btn, `click`, () => {
      App.set_layout(item.value)
    })

    els.segments.push(btn)
    layout.append(btn)
  }

  c.append(App.settings_row(`Layout`, layout))

  let brightness = App.settings_slider({
    step: BRIGHTNESS_STEP,
    get: () => App.get_brightness(),
    set: (v) => App.set_brightness(v),
  })

  els.brightness_slider = brightness.slider
  els.brightness_value = brightness.value
  c.append(App.settings_row(`Brightness`, brightness.wrap))

  let sound = App.settings_slider({
    step: SOUND_STEP,
    get: () => App.config.sound_volume,
    set: (v) => App.set_sound_volume(v),
  })

  els.sound_slider = sound.slider
  els.sound_value = sound.value
  c.append(App.settings_row(`Sound effects`, sound.wrap))
  App.settings_panel = c
  App.update_settings_ship()
  App.update_settings_layout()
  App.update_brightness_value()
}

// A label on the left and a control on the right
App.settings_row = (label, control) => {
  let row = DOM.create(`div`, `settings_row`)
  let text = DOM.create(`div`, `settings_label`)
  text.textContent = label
  row.append(text)
  row.append(control)
  return row
}

// 0-100 slider with its value shown next to it, the mousewheel nudges it by one step
App.settings_slider = (args) => {
  let wrap = DOM.create(`div`, `settings_slider_wrap`)
  let slider = DOM.create(`input`, `settings_slider`)
  slider.type = `range`
  slider.min = 0
  slider.max = 100
  slider.step = args.step
  slider.value = args.get() ?? 100
  let value = DOM.create(`span`, `settings_value`)
  wrap.append(slider)
  wrap.append(value)

  DOM.ev(slider, `input`, () => {
    args.set(parseInt(slider.value))
  })

  DOM.ev(wrap, `wheel`, (e) => {
    e.preventDefault()
    let step = e.deltaY < 0 ? args.step : -args.step
    args.set((args.get() ?? 100) + step)
  })

  return {wrap, slider, value}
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
      item.title = App.ship_model_name(n)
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

  // The name field swallows Escape, so let it go and Escape closes this picker first
  document.activeElement?.blur()
  let current = String(App.config.model || `random`)

  for (let item of DOM.els(`.model_item`)) {
    item.classList.toggle(`selected`, item.dataset.model === current)
  }

  App.msg_models.show()
}

// Save the chosen model, update the settings row and tell the server if playing
App.set_model = (value) => {
  App.config.model = value
  App.save_config()
  App.update_settings_ship()

  if (App.joined) {
    App.emit(App.socket, `model_change`, {model: value})
  }
}

// Names come from vars.json (ship_names), extra models without one fall back to a number
App.ship_model_name = (n) => {
  return App.vars.ship_names?.[n - 1] || `Ship ${n}`
}

App.get_model_name = () => {
  if (!App.config.model || (App.config.model === `random`)) {
    return `Random`
  }

  return App.ship_model_name(App.config.model)
}

App.update_settings_ship = () => {
  let els = App.settings_els
  let model = App.config.model
  let random = !model || (model === `random`)

  if (!random) {
    els.ship_img.src = `/img/ships/ship${model}.svg`
  }

  els.ship_img.classList.toggle(`hidden`, random)
  els.ship_random.classList.toggle(`hidden`, !random)
  els.ship_name.textContent = App.get_model_name()
}

App.set_layout = (value) => {
  App.config.view = value
  App.save_config()
  App.set_view()
  App.update_settings_layout()
}

App.update_settings_layout = () => {
  let current = App.config.view || `full`

  for (let btn of App.settings_els.segments) {
    btn.classList.toggle(`selected`, btn.dataset.value === current)
  }
}

// Apply and save a brightness value, keeping the slider in sync
App.set_brightness = (value) => {
  value = Math.min(100, Math.max(0, value))
  App.change_images_brightness(value)
  App.update_brightness_value()
}

App.update_brightness_value = () => {
  let value = App.get_brightness()
  App.settings_els.brightness_slider.value = value
  App.settings_els.brightness_value.textContent = `${value}%`
}

App.update_sound_value = () => {
  let value = App.config.sound_volume
  App.settings_els.sound_slider.value = value
  App.settings_els.sound_value.textContent = `${value}%`
}
