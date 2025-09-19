const SKULL_ICON = `💀`
const LOW_HEALTH_ICON = `😰`
const BOOM_ICON = `🤯`
const CLOWN_ICON = `🤡`
const BURN_ICON = `🔥`
const MIN_VEL_SHIP = 0.01

class Ship {
  constructor(data) {
    this.id = data.id
    this.username = data.username
    this.speed = data.speed
    this.max_health = data.max_health
    this.health = data.health
    this.max_speed = data.max_speed
    this.laser_type = data.laser_type
    this.model = data.model
    this.width = App.vars.ship_width
    this.height = App.vars.ship_height
    this.kills = data.kills
    this.container = null
    this.image = null
    this.upgrades = 0
    this.updated = false

    // interpolation / latency compensation fields
    this.snap_prev = null
    this.snap_next = null
    this.snap_buffer_ms = 110
    this.last_server_time = 0
    this.correction = null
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

      if (App.my_thing(ship)) {
        if ([`x`, `y`].some(k => changed.includes(k))) {
          App.update_camera()
          App.cull_images()
        }
      }

      if (changed.includes(`model`)) {
        App.update_model(ship)
      }

      if (changed.includes(`health`)) {
        App.update_label(ship)
      }

      if (changed.includes(`width`) || changed.includes(`height`)) {
        ship.update_size()
      }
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
    // always keep visibility in sync
    ship.container.visible = src.visible

    // for the local player's ship keep direct authoritative position (prediction layer can adjust later)
    if (ship === App.ship) {
      ship.container.x = src.x
      ship.container.y = src.y
    }
    else {
      // queue snapshot for interpolation instead of snapping position
      if (typeof src.x === `number` && typeof src.y === `number`) {
        App.ingest_ship_snapshot(ship, {x: src.x, y: src.y, rotation: src.rotation, server_time_ms: src.server_time_ms, vx: src.vx, vy: src.vy})
      }
    }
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

// ingest a position snapshot for interpolation
App.ingest_ship_snapshot = (ship, data) => {
  let now = performance.now()
  let server_t = data.server_time_ms || now

  if (!ship.snap_next) {
    ship.snap_prev = {
      x: data.x,
      y: data.y,
      rotation: data.rotation,
      t: server_t - (1000 / App.vars.game_fps),
    }
    ship.snap_next = {
      x: data.x,
      y: data.y,
      rotation: data.rotation,
      t: server_t,
    }
  }
  else {
    ship.snap_prev = ship.snap_next
    ship.snap_next = {
      x: data.x,
      y: data.y,
      rotation: data.rotation,
      t: server_t,
    }
  }

  ship.last_server_time = server_t
  if (typeof data.vx === `number`) {
    ship.vx = data.vx
  }
  if (typeof data.vy === `number`) {
    ship.vy = data.vy
  }
}

// interpolate remote ships between snapshots, with limited extrapolation when late
App.interpolate_ship = (ship, now) => {
  if (!ship.snap_prev || !ship.snap_next) {
    return
  }

  let buffer = ship.snap_buffer_ms
  // we intentionally render a bit in the past to smooth jitter
  let render_t = now - buffer

  let p = ship.snap_prev
  let n = ship.snap_next

  // ensure ordering
  if (n.t < p.t) {
    return
  }

  // if we are before previous snapshot, just hold
  if (render_t <= p.t) {
    ship.container.x = p.x
    ship.container.y = p.y
    return
  }

  let span = n.t - p.t
  if (span <= 0) {
    return
  }

  let alpha = (render_t - p.t) / span

  if (alpha <= 1) {
    ship.container.x = p.x + (n.x - p.x) * alpha
    ship.container.y = p.y + (n.y - p.y) * alpha
  }
  else {
    // extrapolate a short distance using velocity if present
    let late_alpha = alpha - 1
    let max_late_ms = 250
    let late_ms = Math.min((render_t - n.t), max_late_ms)
    let vx = ship.vx || (n.x - p.x) / span
    let vy = ship.vy || (n.y - p.y) / span
    ship.container.x = n.x + vx * late_ms
    ship.container.y = n.y + vy * late_ms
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
  if (!delta) {
    return
  }

  // break up very large hitches to avoid tunneling
  let max_step = 33 // ~30fps slices
  let remaining = delta
  while (remaining > 0) {
    let step = remaining > max_step ? max_step : remaining
    App._move_ships_inner(step)
    remaining -= step
  }
}

App._move_ships_inner = (delta) => {
  let move_factor = delta / (1000 / App.vars.game_fps)
  let now = performance.now()

  for (let ship of App.ships) {
    if (!ship.visible) {
      continue
    }

    if (ship === App.ship) {
      // local ship keeps simple velocity integration (prediction hook point)
      if (App.ship_moving(ship)) {
        ship.container.x += ship.vx * move_factor
        ship.container.y += ship.vy * move_factor
      }
      App.update_camera()
    }
    else {
      if (ship.snap_prev && ship.snap_next) {
        App.interpolate_ship(ship, now)
      }
      else if (App.ship_moving(ship)) {
        // fallback until first two snapshots arrive
        ship.container.x += ship.vx * move_factor
        ship.container.y += ship.vy * move_factor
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