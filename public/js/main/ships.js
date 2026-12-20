const SKULL_ICON = `💀`
const LOW_HEALTH_ICON = `😰`
const BOOM_ICON = `🤯`
const CLOWN_ICON = `🤡`
const BURN_ICON = `🔥`
const FREEZE_ICON = `🥶`
const DISTANCE_THRESHOLD = 0.1
const INTERPOLATION_FACTOR = 0.22
const WRAP_THRESHOLD = 150
const MAX_EXTRAPOLATION_MS = 350

class Ship {
  constructor(data) {
    this.id = data.id
    this.x = data.x
    this.y = data.y
    this.target_x = data.x
    this.target_y = data.y
    this.last_server_update = Date.now()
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
    this.laser_charging = Boolean(data.laser_charging)
    this.is_bot = Boolean(data.is_bot)
  }

  update_size() {
    this.image.scale.set(this.width / this.image.texture.width, this.height / this.image.texture.height)
    this.label.y = this.height / 2 + 5
  }
}

App.update_ships = (data) => {
  let some_changed = false

  // Ship updates are deltas too, a field like visibility may only be sent once.
  // One ship failing (say, a HUD error on our own) must not skip the ships after it
  for (let item of data.ships) {
    try {
      if (App.update_ship(item)) {
        some_changed = true
      }
    }
    catch (err) {
      // Its fields were likely copied before the failure, so refresh the stats anyway
      console.error(`💥 Ship update failed for ${item.username}:`, err)
      some_changed = true
    }
  }

  // Sticky flag: don't clear true on updates that only carried lasers or warps
  if (some_changed) {
    App.new_stats = true
  }
}

// Apply one ship's update, returns whether anything changed
App.update_ship = (item) => {
  let ship = App.get_or_create_ship(item)
  let changed = App.copy_ship(item, ship)

  if (!changed.length) {
    return false
  }

  ship.updated = true

  if (changed.includes(`model`)) {
    App.update_model(ship)
  }

  if (changed.includes(`width`) || changed.includes(`height`)) {
    ship.update_size()
  }

  App.check_ship_color(ship)
  return true
}

App.get_or_create_ship = (data) => {
  let ship = App.get_ship_by_id(data.id)

  if (!ship) {
    ship = App.create_ship(data)
  }

  return ship
}

// Remove a ship that left. The id is what identifies it: names change, and a rename only
// reaches clients with the next game update, so a ship that left right after renaming
// wasn't found by its new name and stayed on screen forever. The name is only used
// when the server didn't send an id
App.remove_ship = (uname, id) => {
  let has_id = (id !== undefined) && (id !== null)
  let index = App.ships.findIndex(ship => (has_id ? ship.id === id : ship.username === uname))

  if (index !== -1) {
    let ship = App.ships[index]
    App.remove_from_stage(ship.container, `ship`)
    ship.container.destroy({children: true})
    App.ships.splice(index, 1)
  }

  App.new_stats = true
  App.update_minimap()
}

App.create_ship = (data) => {
  let ship = new Ship(data)
  ship.container = new PIXI.Container()
  ship.image = App.create_sprite(App.ship_sheet, data.model - 1)
  ship.container.addChild(ship.image)
  ship.label = App.create_label(ship.username, ship.is_bot)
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
  App.new_stats = true
  App.update_minimap()
  return ship
}

App.show_explosion = (x, y) => {
  let explosion_animation = App.create_animation(App.explosion_sheet, `explode`)

  // Frames are centered and drawn at high resolution, so scale down to the in-game explosion size
  let scale = App.vars.explosion_size / App.explosion_sheet.frames[0].width
  explosion_animation.scale.set(scale)

  explosion_animation.x = x
  explosion_animation.y = y
  App.add_to_stage(explosion_animation, `explosion`)

  // Remove finished explosions so they don't pile up invisibly in the layer
  explosion_animation.onComplete = () => {
    explosion_animation.destroy()
  }

  App.nearby_sound(x, y, () => {
    App.play_audio(`explosion`)
  })
}

App.create_label = (username, is_bot = false) => {
  let label = new PIXI.Text({
    text: App.space_word(username),
    resolution: App.label_resolution,
    style: {
      fontFamily: `Arial`,
      fontSize: App.label_size,
      fill: is_bot ? `#b8c4d0` : `#ffffff`,
      align: `center`,
      padding: 5,
      dropShadow: {color: `#000000`, alpha: 1, blur: 5, distance: 0},
    },
  })

  // Centered horizontally, hanging below its y position
  label.anchor.set(0.5, 0)
  return label
}

// Text is rasterized into a texture, so re-render the labels when the zoom
// changes enough that they would look blurry or wastefully sharp
App.update_label_resolution = (scale) => {
  let resolution = Math.min(Math.ceil(scale), 8)

  if (resolution === App.label_resolution) {
    return
  }

  App.label_resolution = resolution

  for (let ship of App.ships) {
    if (ship.label) {
      ship.label.resolution = resolution
    }
  }

  for (let badge of App.image_badges.values()) {
    badge.label.resolution = resolution
  }
}

App.copy_ship = (src, ship = App.ship) => {
  let old_health = ship.health
  let changed = App.copy_obj(src, ship, [])

  // Flash the screen edges whenever our own ship loses health
  if ((ship === App.ship) && (old_health !== undefined) && (ship.health < old_health)) {
    App.hit_flash()
  }

  if (changed.includes(`x`) || (ship.target_x === undefined)) {
    ship.target_x = ship.x
  }

  if (changed.includes(`y`) || (ship.target_y === undefined)) {
    ship.target_y = ship.y
  }

  ship.last_server_update = Date.now()

  if (ship.container) {
    if (src.visible && !ship.container.visible) {
      ship.container.x = ship.x
      ship.container.y = ship.y

      if (ship.image && (src.rotation !== undefined)) {
        ship.image.angle = src.rotation
      }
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
  let health = changed.includes(`health`)
  let slowdown = changed.includes(`slowdown`)
  let afk = changed.includes(`afk`)
  let in_rift = changed.includes(`in_rift`)
  let boosted = boost || changed.includes(`booster`)
  let fueled = changed.includes(`laser_fuel`) || changed.includes(`fuel_locked`) || changed.includes(`laser_type`)

  if (ship === App.ship) {
    if (upgraded || boosted || fueled || afk || in_rift || !App.hud_updated) {
      App.update_hud()
    }

    if (changed.includes(`laser_type`) && App.laser_picker_open && App.laser_picker_open()) {
      App.refresh_laser_picker_state(false)
    }

    if (boosted) {
      if (ship.boost && ship.visible) {
        App.boost_sound()
      }
      else {
        App.stop_boost_sound()
      }
    }

    if (changed.includes(`laser_charging`) && !ship.laser_charging) {
      App.stop_charge_sound()
    }

    if (changed.length && !ship.visible) {
      App.stop_stuff()
    }

    if (presence) {
      App.activity = false
      App.stopper()
    }

    if (uname || skull) {
      App.update_name()
    }

    // The server may change a requested name (a number is added when it's taken),
    // so remember the name actually given, not the one typed
    if (uname && (App.config.username !== ship.username)) {
      App.config.username = ship.username
      App.save_config()
    }

    if (afk && !ship.afk) {
      App.check_smooth()
    }
  }

  if (skull && ship.skull) {
    App.feed(`💀`, [{uname: ship.username}, ` is dangerous!`], ship === App.ship)
  }

  // Health covers respawns, where the low health icon must be cleared
  if (boom || uname || skull || confused || burning || health || slowdown) {
    App.update_label(ship)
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
  App.set_sprite_frame(ship.image, ship.model - 1)
}

// App.ship is an empty placeholder object until the server confirms the join,
// so a plain truthiness check doesn't tell whether it has a container yet
App.ship_ready = () => {
  return Boolean(App.ship && App.ship.container && !App.ship.container.destroyed)
}

// Where placed images go. Ship sprites are centered on their position, so this is already
// the ship's center (adding half the ship size shifted searched images off the ship,
// unlike uploads which send the center)
App.get_ship_coords = () => {
  return [App.ship.container.x, App.ship.container.y]
}

App.on_bounce = (data) => {
  App.nearby_sound(data.ship.x, data.ship.y, () => {
    App.bounce_sound_effect()
  })
}

App.move_ships = (delta) => {
  let sim_step = Math.min(delta, 0.1) * App.vars.simulation_fps
  let lerp = 1 - Math.pow(1 - INTERPOLATION_FACTOR, sim_step)
  let now = Date.now()
  let mh = App.vars.bg_height
  let mw = App.vars.bg_width
  let any_moved = false
  let camera_refreshed = false

  for (let ship of App.ships) {
    if (!ship.visible || !ship.container) {
      continue
    }

    let ox = ship.container.x
    let oy = ship.container.y
    let vx = ship.vx || 0
    let vy = ship.vy || 0

    if (ship.target_x === undefined) {
      ship.target_x = ship.x
    }

    if (ship.target_y === undefined) {
      ship.target_y = ship.y
    }

    // 1. Dead-reckon the server target between snapshots (capped for stalled connections)
    if ((now - (ship.last_server_update || 0)) <= MAX_EXTRAPOLATION_MS) {
      ship.target_x += vx * sim_step
      ship.target_y += vy * sim_step

      if (ship.target_x >= mw) {
        ship.target_x -= mw
      }
      else if (ship.target_x < 0) {
        ship.target_x += mw
      }

      if (ship.target_y >= mh) {
        ship.target_y -= mh
      }
      else if (ship.target_y < 0) {
        ship.target_y += mh
      }
    }

    // 2. Prediction: Move the visual container at full simulation speed
    ship.container.x += vx * sim_step
    ship.container.y += vy * sim_step

    if (ship.container.x >= mw) {
      ship.container.x -= mw
    }
    else if (ship.container.x < 0) {
      ship.container.x += mw
    }

    if (ship.container.y >= mh) {
      ship.container.y -= mh
    }
    else if (ship.container.y < 0) {
      ship.container.y += mh
    }

    // 3. Smoothly correct toward dead-reckoned target using toroidal shortest delta
    let dx = ship.target_x - ship.container.x
    let dy = ship.target_y - ship.container.y

    if (dx > (mw / 2)) {
      dx -= mw
    }
    else if (dx < -(mw / 2)) {
      dx += mw
    }

    if (dy > (mh / 2)) {
      dy -= mh
    }
    else if (dy < -(mh / 2)) {
      dy += mh
    }

    let distance = Math.sqrt((dx * dx) + (dy * dy))

    if (distance > WRAP_THRESHOLD) {
      ship.container.x = ship.target_x
      ship.container.y = ship.target_y
    }
    else if (distance > DISTANCE_THRESHOLD) {
      ship.container.x += dx * lerp
      ship.container.y += dy * lerp

      if (ship.container.x >= mw) {
        ship.container.x -= mw
      }
      else if (ship.container.x < 0) {
        ship.container.x += mw
      }

      if (ship.container.y >= mh) {
        ship.container.y -= mh
      }
      else if (ship.container.y < 0) {
        ship.container.y += mh
      }
    }

    // 4. Framerate-independent shortest-arc rotation interpolation
    let rot_diff = App.angle_diff(ship.image.angle, ship.rotation)
    ship.image.angle = (ship.image.angle + (rot_diff * lerp) + 360) % 360

    let nx = ship.container.x
    let ny = ship.container.y

    if ((ox !== nx) || (oy !== ny)) {
      any_moved = true

      if (App.my_thing(ship)) {
        App.refresh_camera()
        camera_refreshed = true
      }
    }
  }

  if (any_moved && !camera_refreshed) {
    App.update_minimap()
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
    App.last_sent_activity = null
    ship.container.x = data.ship.x
    ship.container.y = data.ship.y
    App.refresh_camera()
  }
  else {
    App.update_minimap()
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