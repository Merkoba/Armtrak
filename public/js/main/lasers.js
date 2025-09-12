const MIN_VEL_LASER = 0.05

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

    let offset_from_center = data.height * 2
    let angle_in_radians = this.rotation * (Math.PI / 180)

    this.x = data.x - (offset_from_center * Math.sin(angle_in_radians))
    this.y = data.y + (offset_from_center * Math.cos(angle_in_radians))

    if (data.type === `charge`) {
      this.image = new createjs.Sprite(App.charge_sheet)
      this.image.gotoAndStop(1)
    }
    else {
      this.image = new createjs.Sprite(App.laser_sheet)
      this.image.gotoAndStop(0)
    }

    this.image.x = this.x
    this.image.y = this.y
    this.image.rotation = this.rotation
    this.image.scaleX = this.width / this.image.getBounds().width
    this.image.scaleY = this.height / this.image.getBounds().height
    this.updated = false
    this.colorize()
  }

  colorize() {
    if (this.type === `single`) {
      App.colorize(this, App.colors.red)
    }

    if (this.type === `double`) {
      App.colorize(this, App.colors.red)
    }

    if (this.type === `triple`) {
      App.colorize(this, App.colors.yellow)
    }

    if (this.type === `quad`) {
      App.colorize(this, App.colors.purple)
    }

    if (this.type === `big`) {
      App.colorize(this, App.colors.cyan)
    }

    if (this.type === `ripple`) {
      App.colorize(this, App.colors.orange)
    }

    if (this.type === `ripple_2`) {
      App.colorize(this, App.colors.orange)
    }

    if (this.type === `bomb`) {
      App.colorize(this, App.colors.magenta)
    }

    if (this.type === `mirror`) {
      App.colorize(this, App.colors.yellow)
    }
  }
}

App.fire_laser = () => {
  App.socket.emit(`fire_laser`)
}

App.laser_sound = (data) => {
  App.nearby_sound(data.x, data.y, () => {
    if (data.type === `normal`) {
      App.play_audio(`laser`)
    }
    else if (data.type === `charge`) {
      App.play_audio(`laser_charge`)
    }
  })
}

App.remove_laser = (id) => {
  App.lasers = App.lasers.filter((laser) => {
    if (laser.id === id) {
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
      laser_ids.push(laser.id)
    }
  }

  App.lasers = App.lasers.filter(laser => {
    if (!laser_ids.includes(laser.id)) {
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