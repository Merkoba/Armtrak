const BIG_KILL = 10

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
    this.upgrades = 0
    this.updated = false
  }
}

App.update_ships = (data) => {
  for (let item of data.ships) {
    let ship = App.get_or_create_ship(item)
    let x_change = ship.x !== item.x
    let y_change = ship.y !== item.y
    let model_change = ship.model !== item.model
    let visibility_change = ship.container.visible !== item.visible
    let rotation_change = ship.image.rotation !== item.rotation

    App.copy_ship(item, ship)

    if (ship.updated) {
      if (!x_change && !y_change && !rotation_change && !visibility_change && !model_change) {
        continue
      }
    }

    ship.updated = true

    if (App.my_thing(ship)) {
      if (x_change || y_change) {
        App.update_camera()
      }
    }

    if (model_change) {
      App.update_model(ship)
    }
  }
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
      App.remove_from_stage(ship.container, `ship`)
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

  let label = App.create_label(ship.username)
  ship.container.addChild(label)

  image.onload = function() {
    ship.width = App.vars.ship_width
    ship.height = App.vars.ship_height

    ship.image.regX = ship.width / 2
    ship.image.regY = ship.height / 2

    label.x = 0
    label.y = ship.height / 2 + 5

    ship.container.x = data.x
    ship.container.y = data.y

    App.add_to_stage(ship.container, `ship`)
  }

  App.ships.push(ship)
  return ship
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
  App.add_to_stage(explosion_animation, `explosion`)
  App.play_audio(`explosion`)
}

App.on_destroyed = (data) => {
  let kills = ``

  if (data.destroyed_ship.kills >= BIG_KILL) {
    kills += ` (Big Kill)`
  }

  if (data.kills > 1) {
    kills += ` (${data.kills} kills in a row)`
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

App.copy_ship = (src, ship = App.ship) => {
  let og_health = ship.health
  let og_upgrades = ship.upgrades
  let og_boost = ship.boost

  App.copy_obj(src, ship)

  if (ship.image) {
    ship.image.rotation = src.rotation
  }

  if (ship.container) {
    ship.container.x = src.x
    ship.container.y = src.y
    ship.container.visible = src.visible
  }

  if (ship === App.ship) {
    let changed = (ship.upgrades !== og_upgrades) || (ship.health !== og_health)
    let boosted = ship.boost !== og_boost

    if (changed || boosted || !App.hud_updated) {
      App.update_hud()
    }

    if (boosted) {
      if (App.ship.boost) {
        App.boost_sound()
      }
      else {
        App.stop_boost_sound()
      }
    }
  }
}

App.get_ship_by_username = (uname) => {
  for (let ship of App.ships) {
    if (ship.username === uname) {
      return ship
    }
  }
}

App.update_model = (ship) => {
  console.info(`Updating model: ${ship.model}`)
  let image = new Image()
  image.src = `img/naves/nave${ship.model}.png`
  ship.container.children[0].image = image
}

App.get_ship_coords = () => {
  let x = App.ship.container.x + (App.ship.width / 2)
  let y = App.ship.container.y + (App.ship.height / 2)
  return [x, y]
}