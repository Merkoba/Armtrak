const SKULL_ICON = `💀`
const LOW_HEALTH_ICON = `😰`
const BOOM_ICON = `🤯`
const CLOWN_ICON = `🤡`
const BURN_ICON = `🔥`
const FREEZE_ICON = `🥶`
const MIN_VEL_SHIP = 0.01
const DISTANCE_THRESHOLD = 0.1
const INTERPOLATION_FACTOR = 0.2
const WRAP_THRESHOLD = 50

class Ship {
  constructor(data) {
    this.id = data.id
    this.x = data.x
    this.y = data.y
    this.username = data.username
    this.speed = data.speed
    this.max_health = data.max_health
    this.health = data.health
    this.max_speed = data.max_speed
    this.laser_type = data.laser_type
    this.model = data.model
    this.kills = data.kills
    this.width = App.vars.ship_width
    this.height = App.vars.ship_height
    this.container = null
    this.image = null
    this.upgrades = 0
    this.updated = false
    this.color = ``
  }

  update_size() {
    this.image.scaleX = this.width / this.image.getBounds().width
    this.image.scaleY = this.height / this.image.getBounds().height
    this.label.y = this.height / 2 + 5
  }
}

App.update_ships = (data) => {
  let some_changed = false

  for (let item of data.ships) {
    let ship = App.get_or_create_ship(item)
    let changed = App.copy_ship(item, ship)

    if (changed.length) {
      ship.updated = true
      some_changed = true

      if (changed.includes(`model`)) {
        App.update_model(ship)
      }

      if ([
        `health`,
        `burning`,
        `confused`,
        `slowdown`,
        `boom_charging`,
        `skull`,
      ].some(x => changed.includes(x))) {
        App.update_label(ship)
      }

      if (changed.includes(`width`) || changed.includes(`height`)) {
        ship.update_size()
      }

      App.check_ship_color(ship)
    }
  }

  App.new_stats = some_changed
}

App.get_or_create_ship = (data) => {
  let ship = App.get_ship_by_id(data.id)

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

  App.update_minimap()
}

App.create_ship = (data) => {
  let ship = new Ship(data)
  ship.container = new createjs.Container()

  ship.image = new createjs.Sprite(App.ship_sheet)
  ship.image.gotoAndStop(data.model - 1)
  ship.container.addChild(ship.image)

  ship.label = App.create_label(ship.username)
  ship.container.addChild(ship.label)

  ship.width = App.vars.ship_width
  ship.height = App.vars.ship_height

  ship.label.x = 0
  ship.label.y = ship.height / 2 + 5

  ship.container.x = data.x
  ship.container.y = data.y

  ship.update_size()
  App.add_to_stage(ship.container, `ship`)
  App.ships.push(ship)
  return ship
}

App.show_explosion = (x, y) => {
  let explosion_animation = new createjs.Sprite(App.explosion_sheet)
  explosion_animation.gotoAndPlay(`explode`)
  explosion_animation.name = `explosion`
  explosion_animation.x = x - 33 - (App.vars.ship_width / 2)
  explosion_animation.y = y - 30 - (App.vars.ship_height / 2)
  explosion_animation.currentFrame = 0
  App.add_to_stage(explosion_animation, `explosion`)

  App.nearby_sound(x, y, () => {
    App.play_audio(`explosion`)
  })
}

App.create_label = (username) => {
  let label = new createjs.Text(App.space_word(username), `${App.label_size}px Arial`, `#ffffff`)
  label.textAlign = `center`
  label.shadow = new createjs.Shadow(`#000000`, 0, 0, 5)
  return label
}

App.copy_ship = (src, ship = App.ship) => {
  let changed = App.copy_obj(src, ship, [])

  if (ship.image) {
    ship.image.rotation = src.rotation
  }

  if (ship.container) {
    if (src.visible && !ship.container.visible) {
      ship.container.x = ship.x
      ship.container.y = ship.y
    }

    ship.container.visible = src.visible
  }

  let upgraded = changed.includes(`upgrades`) || changed.includes(`health`)
  let presence = changed.includes(`visible`)
  let boom = changed.includes(`boom_charging`)
  let uname = changed.includes(`username`)
  let skull = changed.includes(`skull`)
  let boost = changed.includes(`boost`)
  let confused = changed.includes(`confused`)
  let burning = changed.includes(`burning`)
  let afk = changed.includes(`afk`)
  let boosted = boost || changed.includes(`booster`)

  if (ship === App.ship) {
    if (upgraded || boosted || !App.hud_updated) {
      App.update_hud()
    }

    if (boosted) {
      if (ship.boost) {
        App.boost_sound()
      }
      else {
        App.stop_boost_sound()
      }
    }

    if (changed.length && !ship.visible) {
      App.stop_stuff()
    }

    if (presence) {
      App.activity = false
      App.stopper()
    }

    if (uname) {
      DOM.el(`#name`).textContent = ship.username
    }

    if (afk && !ship.afk) {
      App.check_smooth()
    }
  }

  if (skull && ship.skull) {
    App.chat_msg({icon: `💀`, msg: `${ship.username} is dangerous!`})
  }

  if (boom || uname || skull || confused || burning) {
    App.update_label(ship)
  }

  if (boost) {
    App.toggle_blur(ship, ship.boost > 0)
  }

  return changed
}

App.get_ship_by_username = (uname) => {
  for (let ship of App.ships) {
    if (ship.username === uname) {
      return ship
    }
  }
}

App.get_ship_by_id = (id) => {
  for (let ship of App.ships) {
    if (ship.id === id) {
      return ship
    }
  }
}

App.update_model = (ship) => {
  console.info(`Updating model: ${ship.model}`)
  ship.image.gotoAndStop(ship.model - 1)
}

App.get_ship_coords = () => {
  let x = App.ship.container.x + (App.ship.width / 2)
  let y = App.ship.container.y + (App.ship.height / 2)
  return [x, y]
}

App.on_bounce = (data) => {
  App.nearby_sound(data.ship.x, data.ship.y, () => {
    App.bounce_sound_effect()
  })
}

App.ship_moving = (ship) => {
  return (Math.abs(ship.vx) >= MIN_VEL_SHIP) && (Math.abs(ship.vy) >= MIN_VEL_SHIP)
}

App.move_ships = (delta) => {
  for (let ship of App.ships) {
    if (!ship.visible || !ship.container) {
      continue
    }

    let ox = ship.container.x
    let oy = ship.container.y

    // 1. Prediction: Move the container based on velocity AND delta time
    // This ensures movement is smooth and framerate independent.
    ship.container.x += ship.vx * delta
    ship.container.y += ship.vy * delta

    // 2. Correction: Interpolate towards the authoritative server position (this part is unchanged)
    let dx = ship.x - ship.container.x
    let dy = ship.y - ship.container.y
    let distance = Math.sqrt((dx * dx) + (dy * dy))

    if (distance > WRAP_THRESHOLD) {
      ship.container.x = ship.x
      ship.container.y = ship.y
    }
    else {
      ship.container.x += dx * INTERPOLATION_FACTOR
      ship.container.y += dy * INTERPOLATION_FACTOR
    }

    // Interpolate rotation (unchanged)
    let rot_diff = ship.rotation - ship.image.rotation

    if (rot_diff > 180) {
      rot_diff -= 360
    }
    else if (rot_diff < -180) {
      rot_diff += 360
    }

    ship.image.rotation += rot_diff * INTERPOLATION_FACTOR

    // 3. Handle screen wrapping for the container (unchanged)
    let mh = App.vars.bg_height
    let mw = App.vars.bg_width

    if (ship.container.x >= mw) {
      ship.container.x = 0
    }
    else if (ship.container.x <= 0) {
      ship.container.x = mw
    }

    if (ship.container.y >= mh) {
      ship.container.y = 0
    }
    else if (ship.container.y <= 0) {
      ship.container.y = mh
    }

    let nx = ship.container.x
    let ny = ship.container.y

    if (App.my_thing(ship)) {
      if ((ox !== nx) || (oy !== ny)) {
        App.refresh_camera()
      }
    }
  }
}

App.update_label = (ship) => {
  let uname = App.space_word(ship.username)
  let text = uname

  if (ship.health <= App.vars.low_health) {
    text = `${LOW_HEALTH_ICON} ${text}`
  }

  if (ship.confused) {
    text = `${CLOWN_ICON} ${text}`
  }

  if (ship.burning) {
    text = `${BURN_ICON} ${text}`
  }

  if (ship.slowdown) {
    text = `${FREEZE_ICON} ${text}`
  }

  if (ship.boom_charging) {
    text = `${BOOM_ICON} ${text}`
  }

  if (ship.skull) {
    text = `${SKULL_ICON} ${text}`
  }

  ship.label.text = text
}

App.update_size = (ship, data) => {
  ship.width = data.width
  ship.height = data.height
}

App.ship_burning = (data) => {
  let x = data.ship.x
  let y = data.ship.y

  App.nearby_sound(x, y, () => {
    App.play_audio(`burning`)
  })
}

App.on_respawn = (data) => {
  if (!data || !data.ship) {
    return
  }

  let ship = App.get_or_create_ship(data.ship)
  App.copy_ship(data.ship, ship)

  if (App.my_thing(ship)) {
    ship.container.x = data.ship.x
    ship.container.y = data.ship.y
    App.refresh_camera()
  }
}

App.check_ship_color = (ship) => {
  if (ship.slowdown) {
    if (ship.color !== `light_blue`) {
      App.colorize(ship, App.colors.light_blue)
      ship.color = `light_blue`
    }
  }
  else if (ship.color === `light_blue`) {
    App.uncolorize(ship)
    ship.color = ``
  }
}