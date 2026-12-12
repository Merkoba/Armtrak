const MIN_VEL_LASER = 0.05
const COLOR_DELAY = 200
const LASER_THRESHOLD = 80
const INTERPOLATION_FACTOR_LASER = 0.3
const INTERPOLATION_FACTOR_POSITION = 0.25
const LASER_SNAP_THRESHOLD = 120

// How long a new flame takes to shoot out to full length
const FLAME_IGNITE_MS = 180

// The server skips lasers whose path is predictable and resends them at least
// once a second, so keep dead-reckoning a bit longer than that
const MAX_LASER_EXTRAPOLATION_MS = 1500

class Laser {
  constructor(data) {
    this.id = data.id
    this.group = data.group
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
    this.target_x = data.x
    this.target_y = data.y
    this.spin_speed = data.spin_speed || 0
    this.blade_index = data.blade_index || 1
    this.last_server_update = Date.now()
    this.color_change = 0
    this.color_timeout = null
    this.color = ``
    this.distance = 0
    this.active = true
    let width = this.width
    let height = this.height

    if ([`charge`, `skull`].includes(data.type)) {
      this.image = App.create_sprite(App.charge_sheet, 1)
    }
    else if ([`big`].includes(data.type)) {
      width /= 2
      height /= 2
      this.image = App.create_sprite(App.big_sheet, 0)
    }
    else if ([`mines`].includes(data.type)) {
      this.image = App.create_sprite(App.mine_sheet, 0)
    }
    else if ([`flame`].includes(data.type)) {
      this.image = App.create_animation(App.flame_sheet, `burn`)

      // Start on a random frame so flames from different ships don't burn in sync
      this.image.gotoAndPlay(Math.floor(Math.random() * this.image.totalFrames))
      this.flicker_seed = Math.random() * 1000
      this.born = Date.now()
    }
    else {
      this.image = App.create_sprite(App.laser_sheet, 0)
    }

    this.image.x = this.x
    this.image.y = this.y
    this.image.angle = this.rotation
    this.base_scale_x = width / this.image.texture.width
    this.base_scale_y = height / this.image.texture.height
    this.image.scale.set(this.base_scale_x, this.base_scale_y)
    this.updated = false
    this.colorize()
  }

  // Layered sines on top of the frame animation make the flame breathe in length,
  // width and brightness. It also shoots out from the nose over the first moments
  flame_flicker(now) {
    let t = (now / 1000) + this.flicker_seed
    let ignite = Math.min(1, (now - this.born) / FLAME_IGNITE_MS)
    let grow = 1 - Math.pow(1 - ignite, 3)
    let length = 0.92 + (0.06 * Math.sin(t * 11)) + (0.04 * Math.sin(t * 27.3))
    let width = 1 + (0.05 * Math.sin(t * 17.1)) + (0.03 * Math.sin(t * 31.7))
    let alpha = 0.88 + (0.08 * Math.sin(t * 23.9)) + (0.04 * Math.sin(t * 41.3))

    return {
      length: length * (0.35 + (0.65 * grow)),
      width: width * (0.6 + (0.4 * grow)),
      alpha,
    }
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
    if (this.type !== `confusion`) {
      return
    }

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

  // Stop the color cycle and take the sprite off the stage for good
  cleanup() {
    this.active = false
    clearTimeout(this.color_timeout)
    this.color_timeout = null
    this.image.destroy()

    if (App.melee_lasers.includes(this.type)) {
      App.check_flame_sound()
    }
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

App.on_lasers_fired = (data) => {
  if (!data || !Array.isArray(data.lasers)) {
    return
  }

  let applied = App.apply_lasers(data.lasers)
  App.after_lasers_applied(applied)
}

// Game updates only carry new or changed lasers, plus the ids of removed ones.
// A full update (full_lasers) carries all of them, anything missing is gone
App.update_lasers = (data) => {
  let removed_ids = new Set(data.removed_lasers || [])
  let applied = App.apply_lasers(data.lasers)

  App.lasers = App.lasers.filter(laser => {
    let gone = removed_ids.has(laser.id) || (data.full_lasers && !applied.ids.has(laser.id))

    if (!gone) {
      return true
    }

    // Drop it from the list even if its cleanup fails, or it lingers as a ghost
    try {
      laser.cleanup()
    }
    catch (err) {
      console.error(`💥 Laser cleanup failed for ${laser.type}:`, err)
    }

    return false
  })

  App.after_lasers_applied(applied, Boolean(data.full_lasers))
}

// Create or update each laser on its own, so one failing (say, a sprite sheet that
// didn't load) can't skip the rest, nor the removals that follow in the same update.
// Returns the ids seen, new lasers to play a sound for, and whether our charge shot fired
App.apply_lasers = (list) => {
  let ids = new Set()
  let origins = []
  let fired_charge = false

  for (let laser_data of list) {
    // A failed laser still counts as present, a full update must not remove its old copy
    ids.add(laser_data.id)

    try {
      let laser = App.get_or_create_laser(laser_data)

      if (!laser.updated && !origins.some(origin => origin.group === laser.group)) {
        origins.push({group: laser.group, laser})
      }

      if ((laser.type === `charge`) && !laser.updated && App.my_thing(laser)) {
        fired_charge = true
      }

      laser.updated = true
    }
    catch (err) {
      console.error(`💥 Laser update failed for ${laser_data.type}:`, err)
    }
  }

  return {ids, origins, fired_charge}
}

// Sounds for newly fired lasers, once per group. Skip release flashes on full
// snapshots (join/resync) so mid-flight charge shots don't flash at the ship's nose
App.after_lasers_applied = (applied, full_snapshot = false) => {
  if (applied.fired_charge) {
    App.stop_audio(`charge`)
  }

  for (let origin of applied.origins) {
    App.laser_sound(origin.laser)

    if (!full_snapshot && (origin.laser.type === `charge`) && App.trigger_charge_flash && App.get_ship_by_username) {
      App.trigger_charge_flash(App.get_ship_by_username(origin.laser.username))
    }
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
    laser.target_x = laser.x
    laser.target_y = laser.y
    laser.last_server_update = Date.now()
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
  let dt = Math.min(delta, 0.1)
  let sim_step = dt * App.vars.simulation_fps
  let pos_lerp = 1 - Math.pow(1 - INTERPOLATION_FACTOR_POSITION, sim_step)
  let rot_lerp = 1 - Math.pow(1 - INTERPOLATION_FACTOR_LASER, sim_step)
  let now = Date.now()
  let mw = App.vars.bg_width
  let mh = App.vars.bg_height

  for (let laser of App.lasers) {
    if (!laser.image) {
      continue
    }

    if (laser.type === `flame`) {
      let owner = App.get_ship_by_username(laser.username)

      if (owner && owner.visible && owner.container && owner.image) {
        let rot = owner.image.angle
        let rad = App.to_radians(rot)
        let flicker = laser.flame_flicker(now)
        laser.image.scale.set(laser.base_scale_x * flicker.width, laser.base_scale_y * flicker.length)
        laser.image.alpha = flicker.alpha

        // Offset by the drawn length so the flame's base stays on the nose while it flickers
        let total_offset = (owner.height / 2) + ((laser.height * flicker.length) / 2)

        laser.image.angle = rot
        laser.image.x = owner.container.x + (Math.sin(rad) * total_offset)
        laser.image.y = owner.container.y - (Math.cos(rad) * total_offset)
        continue
      }
    }

    // Blades spin around the ship on their own. The server's last angle (read back
    // from the blade's rotation) is carried forward at the spin speed, and the
    // triangle is laid out around the drawn ship so it always sits at the center
    if (laser.type === `blade`) {
      let owner = App.get_ship_by_username(laser.username)

      if (owner && owner.visible && owner.container && owner.image) {
        let edge_angle = App.blade_layout(0, 0, 1, 0, laser.blade_index).rotation
        let elapsed = now - laser.last_server_update
        let spin = laser.rotation - edge_angle + ((App.vars.blade_spin_speed * elapsed) / 1000)
        let width = owner.width || App.vars.ship_width
        let spot = App.blade_layout(owner.container.x, owner.container.y, width, spin, laser.blade_index)
        laser.image.x = spot.x
        laser.image.y = spot.y
        laser.image.angle = spot.rotation
        continue
      }
    }

    if (laser.is_static()) {
      laser.image.x = laser.x
      laser.image.y = laser.y
      laser.image.angle = laser.rotation
      continue
    }

    let vx = laser.vx || 0
    let vy = laser.vy || 0

    if (laser.target_x === undefined) {
      laser.target_x = laser.x
    }

    if (laser.target_y === undefined) {
      laser.target_y = laser.y
    }

    // 1. Dead-reckon authoritative server target between snapshots (prevents backwards snaps on lag)
    if ((now - (laser.last_server_update || 0)) <= MAX_LASER_EXTRAPOLATION_MS) {
      laser.target_x += vx * sim_step
      laser.target_y += vy * sim_step

      if (laser.target_x >= mw) {
        laser.target_x -= mw
      }
      else if (laser.target_x < 0) {
        laser.target_x += mw
      }

      if (laser.target_y >= mh) {
        laser.target_y -= mh
      }
      else if (laser.target_y < 0) {
        laser.target_y += mh
      }
    }

    // 2. Predict visual sprite position at full velocity
    laser.image.x += vx * sim_step
    laser.image.y += vy * sim_step

    if (laser.image.x >= mw) {
      laser.image.x -= mw
    }
    else if (laser.image.x < 0) {
      laser.image.x += mw
    }

    if (laser.image.y >= mh) {
      laser.image.y -= mh
    }
    else if (laser.image.y < 0) {
      laser.image.y += mh
    }

    // 3. Smoothly correct toward dead-reckoned target using toroidal shortest delta
    let dx = laser.target_x - laser.image.x
    let dy = laser.target_y - laser.image.y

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

    let dist = Math.hypot(dx, dy)

    if (dist > LASER_SNAP_THRESHOLD) {
      laser.image.x = laser.target_x
      laser.image.y = laser.target_y
    }
    else {
      laser.image.x += dx * pos_lerp
      laser.image.y += dy * pos_lerp

      if (laser.image.x >= mw) {
        laser.image.x -= mw
      }
      else if (laser.image.x < 0) {
        laser.image.x += mw
      }

      if (laser.image.y >= mh) {
        laser.image.y -= mh
      }
      else if (laser.image.y < 0) {
        laser.image.y += mh
      }
    }

    // 4. Rotation: continuous spin for spores, smooth shortest-arc for other projectiles
    if ((laser.type === `spores`) && laser.spin_speed) {
      laser.image.angle = (laser.image.angle + (laser.spin_speed * dt) + 360) % 360
    }
    else {
      let rot_diff = App.angle_diff(laser.image.angle, laser.rotation)

      if (Math.abs(rot_diff) > 30) {
        laser.image.angle = laser.rotation
      }
      else {
        laser.image.angle = (laser.image.angle + (rot_diff * rot_lerp) + 360) % 360
      }
    }

    laser.distance += sim_step
  }
}

App.laser_explosion = (data) => {
  App.show_explosion(data.laser.x, data.laser.y)
}

// Display names for laser types, the ids stay lowercase everywhere else
App.laser_names = {
  single: `Single`,
  double: `Double`,
  triple: `Triple`,
  quad: `Quad`,
  big: `Big`,
  ripple: `Ripple`,
  bomb: `Bomb`,
  mirror: `Mirror`,
  freeze: `Freeze`,
  confusion: `Confusion`,
  flame: `Flame`,
  mines: `Mines`,
  blade: `Blade`,
  spores: `Spores`,
  charge: `Charge`,
  skull: `Skull`,
}

// Display name of a laser type, capitalized as a fallback for unknown ones
App.laser_name = (type) => {
  if (!type) {
    return ``
  }

  return App.laser_names[type] || (type.charAt(0).toUpperCase() + type.slice(1))
}

// Types the Laser Picker offers (single is the default starter; charge and skull are earned)
App.pickable_lasers = [
  `double`, `triple`, `quad`, `big`, `ripple`, `bomb`,
  `mirror`, `freeze`, `confusion`, `flame`, `mines`, `blade`, `spores`,
]

App.pick_laser = () => {
  App.reset_arrows()
  clearTimeout(App.context_timeout)
  let c = DOM.el(`#laser_picker`)

  if (!App.pick_laser_created) {
    let opts = App.pickable_lasers.map(type => [type, App.laser_name(type)])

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

// The picker takes the chat's place, tabs included, since switching tabs would do nothing visible
App.show_laser_picker = () => {
  DOM.show(`#laser_picker`)
  DOM.hide(`#chat_tabs`)
  DOM.hide(`#chat_main`)
}

App.hide_laser_picker = () => {
  DOM.hide(`#laser_picker`)
  DOM.show(`#chat_tabs`)
  DOM.show(`#chat_main`)
}

// Flames and blades last for as long as fire is held, so the sound shouldn't outlast them.
// Blades share the sound, so it only stops once neither is left
App.check_flame_sound = () => {
  let burning = App.lasers.some(laser => laser.active && App.melee_lasers.includes(laser.type))

  if (!burning) {
    App.stop_audio(`laser_flame`)
  }
}

App.remove_laser = (id) => {
  App.lasers = App.lasers.filter((laser) => {
    if (laser.id === id) {
      laser.cleanup()
      return false
    }

    return true
  })
}

App.on_laser_hit = (data) => {
  if (App.melee_lasers.includes(data.laser.type)) {
    return
  }

  App.remove_laser(data.laser.id)

  App.nearby_sound(data.ship_hit.x, data.ship_hit.y, () => {
    App.play_audio(`hit`)
  })
}