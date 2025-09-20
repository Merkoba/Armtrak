const MIN_VEL_LASER = 0.05
const COLOR_DELAY = 200
const LASER_THRESHOLD = 80

App.emit_fire_laser = () => {
  App.socket.emit(`fire_laser`)
}

App.laser_sound = (data) => {
  App.nearby_sound(data.x, data.y, () => {
    if (data.type === `charge`) {
      App.play_audio(`laser_charge`)
    }
    else if (data.type === `flame`) {
      App.play_audio(`laser_flame`)
    }
    else if (data.type === `blade`) {
      App.play_audio(`laser_flame`)
    }
    else if (data.type === `skull`) {
      App.play_audio(`laser_skull`)
    }
    else if (data.type === `confusion`) {
      App.play_audio(`confusion`)
    }
    else {
      App.play_audio(`laser`)
    }
  })
}

App.remove_laser = (id) => {
  App.lasers = App.lasers.filter((laser) => {
    if (laser.id === id) {
      laser.cleanup()
      App.remove_from_stage(laser.image, `laser`)
      return false
    }

    return true
  })
}

App.on_laser_hit = (data) => {
  if ([`flame`, `blade`].includes(data.laser.type)) {
    return
  }

  App.remove_laser(data.laser.id)

  App.nearby_sound(data.ship_hit.x, data.ship_hit.y, () => {
    App.play_audio(`hit`)
  })
}

App.update_lasers = (data) => {
  let laser_ids = []
  let origins = []
  let fired_charge = false

  for (let laser_data of data.lasers) {
    let laser = App.get_or_create_laser(laser_data)

    if (!laser.updated && !origins.some(o => o.group === laser.group)) {
      origins.push({group: laser.group, laser})
    }

    if ((laser.type === `charge`) && !laser.updated) {
      fired_charge = App.my_thing(laser)
    }

    laser.updated = true
    App.copy_laser(laser_data, laser)
    laser_ids.push(laser.id)
  }

  App.lasers = App.lasers.filter(laser => {
    if (!laser_ids.includes(laser.id)) {
      laser.cleanup()
      App.remove_from_stage(laser.image, `laser`)
      return false
    }

    return true
  })

  if (fired_charge) {
    App.stop_audio(`charge`)
  }

  for (let origin of origins) {
    App.laser_sound(origin.laser)
  }
}

App.get_or_create_laser = (data) => {
  let laser = App.get_laser_by_id(data.id)

  if (!laser) {
    let ship = App.get_ship_by_id(data.ship_id)
    laser = new App.Laser(data.type, data.source, ship, data.rotation, data.x, data.y)
    laser.create_image()
    App.add_to_stage(laser.image, `laser`)
    App.lasers.push(laser)
  }

  return laser
}

App.get_laser_by_id = (id) => {
  for (let laser of App.lasers) {
    if (laser.id === id) {
      return laser
    }
  }
}

App.laser_moving = (laser) => {
  return (Math.abs(laser.vx) >= MIN_VEL_LASER) && (Math.abs(laser.vy) >= MIN_VEL_LASER)
}

App.move_lasers_client = () => {
  for (let laser of App.lasers) {
    laser.do_move()
    laser.update_image()
  }
}

App.laser_explosion = (data) => {
  App.show_explosion(data.laser.x, data.laser.y)
}

App.show_pick_laser = () => {
  App.reset_arrows()
  clearTimeout(App.context_timeout)
  let c = DOM.el(`#laser_picker`)

  if (!App.pick_laser_created) {
    let opts = [
      [`double`, `Double`],
      [`triple`, `Triple`],
      [`quad`, `Quad`],
      [`big`, `Big`],
      [`ripple`, `Ripple`],
      [`bomb`, `Bomb`],
      [`mirror`, `Mirror`],
      [`freeze`, `Freeze`],
      [`confusion`, `Confusion`],
      [`flame`, `Flame`],
      [`mines`, `Mines`],
      [`blade`, `Blade`],
      [`spores`, `Spores`],
    ]

    for (let o of opts) {
      let el = DOM.create(`div`)
      el.textContent = `👲🏻 Pick ${o[1]}`

      DOM.ev(el, `click`, () => {
        App.socket.emit(`pick_laser`, {laser: o[0]})
        App.hide_laser_picker()
      })

      c.append(el)
    }

    App.pick_laser_created = true
  }

  App.show_laser_picker()

  App.context_timeout = setTimeout(() => {
    App.hide_laser_picker()
  }, App.vars.laser_picker_time)
}

App.show_laser_picker = () => {
  if (!App.laser_pick_on) {
    DOM.show(`#laser_picker`)
    DOM.hide(`#chat_area`)
    App.laser_pick_on = true
  }
}

App.hide_laser_picker = () => {
  if (App.laser_pick_on) {
    DOM.hide(`#laser_picker`)
    DOM.show(`#chat_area`)
    App.laser_pick_on = false
  }
}

App.copy_laser = (src, laser) => {
  return App.copy_obj(src, laser, [])
}