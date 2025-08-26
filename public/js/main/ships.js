class Ship {
  constructor(data) {
    this.id = data.id
    this.username = data.username
    this.speed = data.speed
    this.max_health = data.max_health
    this.health = data.health
    this.max_speed = data.max_speed
    this.laser_level = data.laser_level
    this.model = data.model
    this.width = App.vars.ship_width
    this.height = App.vars.ship_height
    this.kills = data.kills
    this.container = null
    this.image = null
  }
}

App.on_update_ships = (data) => {
  if (App.update_ships(data)) {
    App.update_minimap()
  }

  App.update_hud()
}

App.update_ships = (data) => {
  let changed = false

  for (let item of data.ships) {
    if (App.ship && (App.ship.username === item.username)) {
      if (!App.ship.container || !App.ship.image) {
        continue
      }

      let diff_x = item.x - App.ship.container.x
      let diff_y = item.y - App.ship.container.y
      let og_model = App.ship.model
      let visibility_change = App.ship.container.visible !== item.visible
      let rotation_change = App.ship.image.rotation !== item.rotation

      App.copy_ship(item)

      if ((diff_x === 0) && (diff_y === 0) && !rotation_change && !visibility_change) {
        continue
      }

      changed = true

      if (og_model !== item.model) {
        let image = new Image()
        image.src = `img/naves/nave${item.model}.png`
        App.ship.container.children[0].image = image
      }

      console.log(item.username)

      if (App.ship.container.x <= 0) {
        App.move_background(App.ship.container.x - (App.background.canvas.width / 2) + (App.ship.width / 2), App.background.regY)
      }
      else if (App.ship.container.x >= App.vars.bg_width) {
        App.move_background(App.ship.container.x - (App.background.canvas.width / 2) + (App.ship.width / 2), App.background.regY)
      }
      else if (App.ship.container.y <= 0) {
        App.move_background(App.background.regX, App.ship.container.y - (App.background.canvas.height / 2) + (App.ship.height / 2))
      }
      else if (App.ship.container.y >= App.vars.bg_height) {
        App.move_background(App.background.regX, App.ship.container.y - (App.background.canvas.height / 2) + (App.ship.height / 2))
      }
      else {
        App.move_background(App.background.regX + diff_x, App.background.regY + diff_y)
      }
    }
    else {
      let ship = App.get_or_create_ship(item)

      if (ship) {
        let visibility_change = ship.container.visible !== item.visible
        let rotation_change = ship.image.rotation !== item.rotation

        if ((ship.container.x === item.x) &&
        (ship.container.y === item.y) &&
        !rotation_change && !visibility_change) {
          continue
        }

        changed = true
        ship.container.x = item.x
        ship.container.y = item.y
        ship.container.visible = item.visible

        if (ship.model !== item.model) {
          let image = new Image()
          image.src = `img/naves/nave${item.model}.png`
          ship.container.children[0].image = image
        }

        ship.model = item.model
        ship.image.rotation = item.rotation
      }
    }
  }

  return changed
}

App.get_or_create_ship = (data) => {
  let ship = App.get_ship_by_username(data.username)

  if (!ship) {
    ship = App.create_ship(data)
  }

  return ship
}

App.remove_ship = (uname) => {
  for (let [i, ship] of App.ships.entries()) {
    if (ship.username === uname) {
      App.remove_from_background(ship.container)
      App.ships.splice(i, 1)
      break
    }
  }
}

App.create_ship = (data) => {
  let ship = new Ship(data)
  ship.container = new createjs.Container()

  let image = new Image()
  image.src = `/img/naves/nave${data.model}.png`
  ship.image = new createjs.Bitmap(image)
  ship.container.addChild(ship.image)

  let label = App.create_label(App.username)
  ship.container.addChild(label)
  App.add_to_background(ship.container)

  image.onload = function() {
    ship.width = App.vars.ship_width
    ship.height = App.vars.ship_height

    let bg_coords_1 = data.x - (App.background.canvas.width / 2) + (ship.width / 2)
    let bg_coords_2 = data.y - (App.background.canvas.height / 2) + (ship.height / 2)
    App.move_background(bg_coords_1, bg_coords_2)

    ship.image.regX = ship.width / 2
    ship.image.regY = ship.height / 2
    ship.image.x = ship.width / 2
    ship.image.y = ship.height / 2

    label.x = ship.width / 2
    label.y = ship.height
  }

  App.ships.push(ship)
  return ship
}

App.create_a_ship = (enemy, x, y, model) => {
  let image = new Image()
  image.src = `img/naves/nave${model}.png`
  let enemy_image = new createjs.Bitmap(image)
  let enemy_ship = new createjs.Container()
  enemy_ship.x = x
  enemy_ship.y = y
  enemy.model = model
  enemy.image = enemy_image
  enemy_ship.addChild(enemy_image)

  let label = App.create_label(enemy.username)
  enemy_ship.addChild(label)

  enemy.container = enemy_ship
  App.add_to_background(enemy_ship)

  image.onload = function() {
    enemy_image.regX = image.width / 2
    enemy_image.regY = image.height / 2
    enemy_image.x = image.width / 2
    enemy_image.y = image.height / 2
    label.x = image.width / 2
    label.y = image.height
  }
}

App.check_ship_collision = (laser) => {
  if (App.ship.container.visible) {
    let x1 = App.ship.container.x - (App.ship.width / 4)
    let x2 = App.ship.container.x + (App.ship.width / 4)
    let y1 = App.ship.container.y - (App.ship.height / 4)
    let y2 = App.ship.container.y + (App.ship.height / 4)

    if (((laser.x >= x1) && (laser.x <= x2)) && ((laser.y >= y1) && (laser.y <= y2))) {
      return true
    }
  }

  return false
}

App.show_explosion = (x, y) => {
  let explosion_animation = new createjs.Sprite(App.explosion_sheet)
  explosion_animation.gotoAndPlay(`explode`)
  explosion_animation.name = `explosion`
  explosion_animation.x = x - 33
  explosion_animation.y = y - 30
  explosion_animation.currentFrame = 0
  App.background.addChild(explosion_animation)

  if (App.sound) {
    App.play_audio(`explosion`)
  }
}

App.on_destroyed = (data) => {
  let kills = ``

  if (data.kills > 1) {
    kills = `<br>(` + data.kills + ` kills in a row)`
  }

  let u1 = data.destroyer_ship.username
  let u2 = data.destroyed_ship.username
  App.show_explosion(data.destroyed_ship.x, data.destroyed_ship.y)
  App.chat_msg(`💥 ${u1} destroyed ${u2}${kills}`)
}

App.create_label = (username) => {
  let label = new createjs.Text(App.space_word(username), `${App.label_size}px Arial`, `#ffffff`)
  label.textAlign = `center`
  label.shadow = new createjs.Shadow(`#000000`, 0, 0, 5)
  return label
}

App.copy_ship = (src) => {
  App.copy_obj(src, App.ship, [`rotation`, `x`, `y`, `visible`])

  if (App.ship.image) {
    App.ship.image.rotation = src.rotation
  }

  if (App.ship.container) {
    App.ship.container.x = src.x
    App.ship.container.y = src.y
    App.ship.container.visible = src.visible
  }
}

App.get_ship_by_username = (uname) => {
  for (let ship of App.ships) {
    if (ship.username === uname) {
      return ship
    }
  }
}