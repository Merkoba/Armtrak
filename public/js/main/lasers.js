const MIN_VEL_LASER = 0.05
const COLOR_DELAY = 200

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
    this.color_change = 0
    this.color_timeout = null
    this.color = ``

    let angle_in_radians = this.rotation * (Math.PI / 180)

    if (this.type === `flamethrower`) {
      this.x = data.x
      this.y = data.y
    }
    else {
      let offset_from_center = data.height * 2
      this.x = data.x - (offset_from_center * Math.sin(angle_in_radians))
      this.y = data.y + (offset_from_center * Math.cos(angle_in_radians))
    }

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
    else if (this.type === `flamethrower`) {
      this.image = new createjs.Sprite(App.laser_sheet)
      this.image.gotoAndStop(0)
    }
    else {
      this.image = new createjs.Sprite(App.laser_sheet)
      this.image.gotoAndStop(0)
    }

    this.image.x = this.x
    this.image.y = this.y
    this.image.rotation = this.rotation

    if (this.type !== `flamethrower`) {
      this.image.scaleX = width / this.image.getBounds().width
      this.image.scaleY = height / this.image.getBounds().height
    }
    else {
      let bounds = this.image.getBounds()

      if (bounds) {
        this.image.scaleX = this.width / bounds.width
        this.image.scaleY = this.height / bounds.height
      }
    }

    this.updated = false
    this.colorize()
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
    else if (this.type === `flamethrower`) {
      App.colorize(this, App.colors.orange)
      this.color = `orange`
    }
  }

  start_color_cycle() {
    if (this.type !== `confusion`) {return}

    this.color_timeout = setTimeout(() => {
      this.cycle_color()
    }, COLOR_DELAY)
  }

  cycle_color() {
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
    if (this.color_timeout) {
      clearTimeout(this.color_timeout)
      this.color_timeout = null
    }
  }
}

App.fire_laser = () => {
  App.socket.emit(`fire_laser`)
}

App.laser_sound = (data) => {
  App.nearby_sound(data.x, data.y, () => {
    if (data.type === `charge`) {
      App.play_audio(`laser_charge`)
    }
    else if (data.type === `skull`) {
      App.play_audio(`laser_skull`)
    }
    else if (data.type === `flamethrower`) {
      App.play_audio(`flamethrower`)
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
  App.remove_laser(data.laser.id)

  App.nearby_sound(data.ship_hit.x, data.ship_hit.y, () => {
    App.play_audio(`hit`)
  })
}

App.update_lasers = (data) => {
  let laser_ids = []
  let origins = []
  let fired_charge = false

  for (let [i, laser_group] of data.lasers.entries()) {
    for (let laser_data of laser_group) {
      let laser = App.get_or_create_laser(laser_data)

      if (!laser.updated && !origins.some(origin => origin.group === i)) {
        origins.push({group: i, laser})
      }

      if ((laser.type === `charge`) && !laser.updated) {
        fired_charge = App.my_thing(laser)
      }

      laser.updated = true
      laser.image.x = laser_data.x
      laser.image.y = laser_data.y
      laser.image.rotation = laser_data.rotation

      if (laser.type === `flamethrower`) {
        let bounds = laser.image.getBounds && laser.image.getBounds()
        if (bounds) {
          laser.image.scaleX = laser_data.width / bounds.width
          laser.image.scaleY = laser_data.height / bounds.height
        }
      }

      laser_ids.push(laser.id)
    }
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

App.move_lasers = () => {
  for (let laser of App.lasers) {
    if (App.laser_moving(laser)) {
      laser.x += laser.vx
      laser.y += laser.vy
    }
  }
}

App.laser_explosion = (data) => {
  App.show_explosion(data.laser.x, data.laser.y)
}