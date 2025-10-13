const MIN_VEL_LASER = 0.05
const COLOR_DELAY = 200
const LASER_THRESHOLD = 80
const INTERPOLATION_FACTOR_LASER = 0.3
const INTERPOLATION_FACTOR_POSITION = 0.3
const LASER_DIFF = 20

class Laser {
  constructor(data) {
    this.id = data.id
    this.username = data.username
    this.rotation = data.rotation
    this.speed = data.speed
    this.max_distance = data.max_distance
    this.width = data.width
    this.height = data.height
    this.type = data.type
    this.vx = data.vx
    this.vy = data.vy
    this.x = data.x
    this.y = data.y
    this.color_change = 0
    this.color_timeout = null
    this.color = ``
    this.distance = 0
    this.active = true

    let width = this.width
    let height = this.height

    if ([`charge`, `skull`].includes(data.type)) {
      this.image = new createjs.Sprite(App.charge_sheet)
      this.image.gotoAndStop(1)
    }
    else if ([`big`].includes(data.type)) {
      width /= 2
      height /= 2

      this.image = new createjs.Sprite(App.big_sheet)
      this.image.gotoAndStop(0)
    }
    else if ([`mines`].includes(data.type)) {
      this.image = new createjs.Sprite(App.mine_sheet)
      this.image.gotoAndStop(0)
    }
    else {
      this.image = new createjs.Sprite(App.laser_sheet)
      this.image.gotoAndStop(0)
    }

    this.image.x = this.x
    this.image.y = this.y
    this.image.rotation = this.rotation

    this.image.scaleX = width / this.image.getBounds().width
    this.image.scaleY = height / this.image.getBounds().height

    this.updated = false
    this.colorize()
  }

  is_static() {
    return [`flame`, `blade`, `mines`].includes(this.type)
  }

  colorize() {
    if (this.type === `single`) {
      this.color = `original`
    }
    else if (this.type === `double`) {
      this.color = `original`
    }
    else if (this.type === `triple`) {
      App.colorize(this, App.colors.yellow)
      this.color = `yellow`
    }
    else if (this.type === `quad`) {
      App.colorize(this, App.colors.green)
      this.color = `green`
    }
    else if (this.type === `big`) {
      App.colorize(this, App.colors.red)
      this.color = `red`
    }
    else if (this.type === `ripple`) {
      App.colorize(this, App.colors.orange)
      this.color = `orange`
    }
    else if (this.type === `bomb`) {
      App.colorize(this, App.colors.magenta)
      this.color = `magenta`
    }
    else if (this.type === `mirror`) {
      App.colorize(this, App.colors.yellow)
      this.color = `yellow`
    }
    else if (this.type === `confusion`) {
      App.colorize(this, App.colors.red)
      this.color = `red`
      this.start_color_cycle()
    }
    else if (this.type === `freeze`) {
      App.colorize(this, App.colors.cyan)
      this.color = `cyan`
      this.start_color_cycle()
    }
    else if (this.type === `charge`) {
      App.colorize(this, App.colors.blue)
      this.color = `blue`
    }
    else if (this.type === `skull`) {
      App.colorize(this, App.colors.white)
      this.color = `white`
    }
    else if (this.type === `flame`) {
      this.color = `original`
    }
    else if (this.type === `mines`) {
      this.color = `original`
    }
    else if (this.type === `blade`) {
      App.colorize(this, App.colors.gray)
      this.color = `gray`
    }
    else if (this.type === `spores`) {
      App.colorize(this, App.colors.light_blue)
      this.color = `light_blue`
    }
  }

  start_color_cycle() {
    if (this.type !== `confusion`) {return}

    this.color_timeout = setTimeout(() => {
      this.cycle_color()
    }, COLOR_DELAY)
  }

  cycle_color() {
    if (!this.active) {
      return
    }

    if (this.color === `red`) {
      App.colorize(this, App.colors.green)
      this.color = `green`
    }
    else if (this.color === `green`) {
      App.colorize(this, App.colors.blue)
      this.color = `blue`
    }
    else {
      App.colorize(this, App.colors.red)
      this.color = `red`
    }

    this.start_color_cycle()
  }

  cleanup() {
    this.active = false
    clearTimeout(this.color_timeout)
    this.color_timeout = null
  }
}

App.fire_laser = () => {
  App.emit(App.socket, `fire_laser`)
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

App.update_lasers = (data) => {
  let laser_ids = []
  let origins = []
  let fired_charge = false

  for (let laser_data of data.lasers) {
    let laser = App.get_or_create_laser(laser_data)

    if (!laser.updated && !origins.some(origin => origin.group === laser.group)) {
      origins.push({group: laser.group, laser})
    }

    if ((laser.type === `charge`) && !laser.updated) {
      fired_charge = App.my_thing(laser)
    }

    laser_ids.push(laser.id)
    laser.updated = true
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
    laser = new Laser(data)
    App.add_to_stage(laser.image, `laser`)
    App.lasers.push(laser)
  }
  else {
    App.copy_obj(data, laser)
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

App.move_lasers = (delta) => {
  for (let laser of App.lasers) {
    if (!laser.image) {
      continue
    }

    let diff_x = laser.x - laser.image.x
    let diff_y = laser.y - laser.image.y

    if (laser.is_static() || [`spores`].includes(laser.type)) {
      laser.image.x = laser.x
      laser.image.y = laser.y
      laser.image.rotation = laser.rotation
    }
    else if ([`ripple`].includes(laser.type)) {
      // Move the image a fraction of the way towards the target each frame
      laser.image.x += diff_x * INTERPOLATION_FACTOR_POSITION
      laser.image.y += diff_y * INTERPOLATION_FACTOR_POSITION

      // For ripple, rotation is usually fine to set directly as it's less jarring
      laser.image.rotation = laser.rotation
    }
    else if ((Math.abs(diff_x) >= LASER_DIFF) || (Math.abs(diff_y) >= LASER_DIFF)) {
      laser.image.x = laser.x
      laser.image.y = laser.y
      laser.image.rotation = laser.rotation
    }
    else {
      // --- EXTRAPOLATION/PREDICTION for simple projectiles ---
      laser.image.x += laser.vx
      laser.image.y += laser.vy

      // Interpolate rotation
      let rot_diff = laser.rotation - laser.image.rotation

      if (rot_diff > 180) {
        rot_diff -= 360
      }
      else if (rot_diff < -180) {
        rot_diff += 360
      }

      if (Math.abs(rot_diff) > 10) {
        laser.image.rotation = laser.rotation
      }
      else {
        laser.image.rotation += rot_diff * INTERPOLATION_FACTOR_LASER
      }

      laser.distance += 1
    }
  }
}

App.laser_explosion = (data) => {
  App.show_explosion(data.laser.x, data.laser.y)
}

App.pick_laser = () => {
  App.reset_arrows()
  clearTimeout(App.context_timeout)
  let c = DOM.el(`#laser_picker`)

  if (!App.pick_laser_created) {
    let opts = [
      [`single`, `Single`],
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

    opts.sort((a, b) => a[1].localeCompare(b[1]))

    for (let o of opts) {
      let el = DOM.create(`div`)
      el.textContent = `👲🏻 Pick ${o[1]}`

      DOM.ev(el, `click`, () => {
        App.emit(App.socket, `pick_laser`, {laser: o[0]})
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
  DOM.show(`#laser_picker`)
  DOM.hide(`#chat_main`)
}

App.hide_laser_picker = () => {
  DOM.hide(`#laser_picker`)
  DOM.show(`#chat_main`)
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