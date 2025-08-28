class Laser {
  constructor(data) {
    this.id = data.id
    this.username = data.username
    this.x = data.x
    this.y = data.y
    this.rotation = data.rotation
    this.speed = data.speed
    this.max_distance = data.max_distance
    this.width = App.vars.laser_width
    this.height = App.vars.laser_height
    this.kind = data.kind

    if (data.kind === `normal`) {
      this.image = new createjs.Bitmap(App.laser_img)
    }
    else if (data.kind === `charge`) {
      this.image = new createjs.Bitmap(App.laser_charge_img)
    }

    this.image.regX = this.width / 2
    this.image.regY = this.height / 2

    this.image.x = this.x
    this.image.y = this.y
    this.image.rotation = this.rotation
    this.updated = false
  }
}

App.setup_lasers = () => {
  App.laser_img = new Image()
  App.laser_img.src = `img/laser.png`
  App.laser_charge_img = new Image()
  App.laser_charge_img.src = `img/laser_charge.png`
}

App.fire_laser = () => {
  App.socket.emit(`fire_laser`)
}

App.create_enemy_laser = (enemy_laser) => {
  let laser_image = new createjs.Bitmap(App.laser_img)

  let laser = new createjs.Container()
  laser.x = enemy_laser.x
  laser.y = enemy_laser.y
  laser.distance = 0
  laser.max_distance = enemy_laser.max_distance
  laser.username = enemy_laser.username

  let laser_width = App.laser_img.width
  let laser_height = App.laser_img.height

  laser_image.regX = laser_width / 2
  laser_image.regY = laser_height / 2
  laser_image.x = laser_width / 2
  laser_image.y = laser_height / 2
  laser_image.rotation = enemy_laser.rotation

  laser.addChild(laser_image)
  App.add_to_stage(laser)

  laser.vx = enemy_laser.vx
  laser.vy = enemy_laser.vy

  App.enemy_lasers.push(laser)
}

App.laser_sound = (data) => {
  let dx = data.x - App.ship.container.x
  let dy = data.y - App.ship.container.y
  let distance = Math.sqrt((dx * dx) + (dy * dy))
  let n = 500

  if (distance <= n) {
    if (data.kind === `normal`) {
      App.play_audio(`laser`)
    }
    else if (data.kind === `charge`) {
      App.play_audio(`laser_charge`)
    }
  }
}

App.remove_laser = (id) => {
  App.lasers = App.lasers.filter((laser) => {
    if (laser.id === id) {
      App.remove_from_stage(laser.image)
      return false
    }

    return true
  })

  App.stage_changed = true
}

App.on_laser_hit = (data) => {
  App.remove_laser(data.laser.id)
  App.play_audio(`hit`)
}

App.on_laser_hit_safe_zone = (data) => {
  App.remove_laser(data.laser.id)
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

      if ((laser.kind === `charge`) && !laser.updated) {
        fired_charge = laser.username === App.ship.username
      }

      laser.updated = true
      laser.image.x = laser_data.x
      laser.image.y = laser_data.y
      laser.image.rotation = laser_data.rotation
      laser_ids.push(laser.id)
      App.stage_changed = true
    }
  }

  if (laser_ids.length) {
    App.lasers = App.lasers.filter((laser) => {
      if (!laser_ids.includes(laser.id)) {
        App.remove_from_stage(laser.image)
        return false
      }

      return true
    })

    App.stage_changed = true
  }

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
    App.add_to_stage(laser.image)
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