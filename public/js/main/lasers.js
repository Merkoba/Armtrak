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

    if (data.kind === `normal`) {
      this.image = new createjs.Bitmap(App.laser_img)
    }
    else if (data.kind === `charge`) {
      this.image = new createjs.Bitmap(App.laser_charge_img)
    }

    this.image.onload = () => {
      this.image.width = App.vars.laser_width
      this.image.height = App.vars.laser_height

      this.image.regX = this.image.width / 2
      this.image.regY = this.image.height / 2
    }
  }
}

App.setup_lasers = () => {
  App.laser_img = new Image()
  App.laser_img.src = `img/laser.png`
  App.laser_charge_img = new Image()
  App.laser_charge_img.src = `img/laser_charge.png`
}

App.create_lasers = (data) => {
  if (data.username === App.ship.username) {
    App.stop_audio(`charge`)
  }

  for (let item of data.lasers) {
    let laser = {}
    let laser_image

    if (data.kind === `normal`) {
      laser_image = new createjs.Bitmap(App.laser_img)
    }
    else if (data.kind === `charge`) {
      laser_image = new createjs.Bitmap(App.laser_charge_img)
    }

    let container = new createjs.Container()
    laser.container = container
    container.x = item.x
    container.y = item.y
    laser.distance = 0
    let laser_width = App.laser_img.width
    let laser_height = App.laser_img.height
    laser_image.regX = laser_width / 2
    laser_image.regY = laser_height / 2
    laser_image.x = laser_width / 2
    laser_image.y = laser_height / 2
    laser_image.rotation = item.rotation
    container.addChild(laser_image)
    App.stage.addChild(container)

    let velocities = App.get_vector_velocities(container, item.speed)
    laser.vx = velocities[0]
    laser.vy = velocities[1]
    laser.id = item.id
    laser.username = data.username

    laser.max_distance = item.max_distance
    App.lasers.push(laser)
  }

  App.laser_sound(data)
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
  App.stage.addChild(laser)

  laser.vx = enemy_laser.vx
  laser.vy = enemy_laser.vy

  App.enemy_lasers.push(laser)
}

App.laser_sound = (data) => {
  if (!App.sound) {
    return
  }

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
  for (let [i, laser] of App.lasers.entries()) {
    if (laser.id === id) {
      App.stage.removeChild(laser.container)
      App.lasers.splice(i, 1)
      break
    }
  }
}

App.on_laser_hit = (data) => {
  App.remove_laser(data.laser.id)
  App.play_audio(`hit`)
}

App.on_laser_hit_safe_zone = (data) => {
  App.remove_laser(data.laser.id)
}

App.update_lasers = (data) => {
  App.laser_created = false

  for (let laser_group of data.lasers) {
    for (let laser_data of laser_group) {
      let laser = App.get_or_create_laser(laser_data)
      laser.image.x = laser_data.x + (laser.width / 2)
      laser.image.y = laser_data.y + (laser.height / 2)
      laser.image.rotation = laser_data.rotation
    }
  }

  if (App.laser_created) {
    App.refresh_stage()
  }
}

App.get_or_create_laser = (data) => {
  let laser = App.get_laser_by_id(data.id)

  if (!laser) {
    laser = new Laser(data)
    App.add_to_stage(laser.image, false)
    App.lasers.push(laser)
    App.laser_created = true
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