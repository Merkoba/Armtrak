// Ship laser-charge visuals: a growing plasma glow and converging sparks at the nose
// while a ship charges a shot, plus a brief muzzle flash when the shot releases.
// Driven by the server-synced ship.laser_charging flag and rendered on each ship's container

const CHARGE_FX_SPARKS = 6
const CHARGE_FX_FLASH_TIME = 0.16
const CHARGE_FX_NOSE_OFFSET = 0.5
const CHARGE_FX_DEFAULT_TICKS = 50
const CHARGE_FX_DEFAULT_FPS = 60
const CHARGE_FX_HALO_TINT = 0x60a5fa
const CHARGE_FX_FLASH_TINT = 0x93c5fd
const CHARGE_FX_SPARK_TINT = 0x93c5fd
const CHARGE_FX_CORE_TINT = 0xffffff

// Total charge duration in seconds, matching the server's tick threshold
App.charge_duration = () => {
  let ticks = App.vars.laser_charge_ticks || CHARGE_FX_DEFAULT_TICKS
  let fps = App.vars.simulation_fps || CHARGE_FX_DEFAULT_FPS
  return ticks / fps
}

// Create a centered additive glow sprite using the shared radial trail texture
App.create_charge_glow = (tint) => {
  let sprite = new PIXI.Sprite(App.get_trail_texture())
  sprite.anchor.set(0.5)
  sprite.blendMode = `add`
  sprite.tint = tint
  return sprite
}

// Lazily build and attach the nose charge container to a ship (above hull, below username)
App.get_charge_fx = (ship) => {
  if (ship.charge_fx) {
    return ship.charge_fx
  }

  let container = new PIXI.Container()
  container.visible = false
  let halo = App.create_charge_glow(CHARGE_FX_HALO_TINT)
  let core = App.create_charge_glow(CHARGE_FX_CORE_TINT)
  let sparks = []
  container.addChild(halo)

  for (let i = 0; i < CHARGE_FX_SPARKS; i++) {
    let spark = App.create_charge_glow(CHARGE_FX_SPARK_TINT)
    container.addChild(spark)
    sparks.push(spark)
  }

  container.addChild(core)

  // Keep the glow behind the username label so text stays legible when facing down
  if (ship.label && (ship.label.parent === ship.container)) {
    ship.container.addChildAt(container, ship.container.getChildIndex(ship.label))
  }
  else {
    ship.container.addChild(container)
  }

  ship.charge_fx = {container, halo, core, sparks}
  return ship.charge_fx
}

// Trigger the brief nose muzzle flash when a ship releases a charged shot.
// lasers_fired arrives ahead of the next game_update snapshot, so clear the
// active charge state here to transition cleanly without a 50ms lag
App.trigger_charge_flash = (ship) => {
  if (!ship || !ship.visible || !ship.container || ship.container.destroyed) {
    return
  }

  ship.laser_charging = false
  ship.charge_active = false
  ship.charge_time = 0
  ship.charge_flash = CHARGE_FX_FLASH_TIME
}

// Position the charge container right at the ship's nose using its current drawn heading
App.position_charge_fx = (ship, fx) => {
  let angle = ship.image ? ship.image.angle : ship.rotation || 0
  let rad = App.to_radians(angle)
  let nose = ship.height * CHARGE_FX_NOSE_OFFSET
  fx.container.x = Math.sin(rad) * nose
  fx.container.y = -Math.cos(rad) * nose
}

// Render the active charging glow and spiraling inward sparks at progress p (0..1)
App.draw_charge_build = (ship, fx, p, t) => {
  let tex_size = fx.halo.texture.width || 64
  let size = Math.max(ship.width, ship.height)
  let late = p * p
  let pulse = 1 + (Math.sin(t * 28) * 0.08 * late)
  let halo_diam = size * (0.45 + (0.85 * p)) * pulse
  let core_diam = size * (0.22 + (0.54 * late)) * pulse
  fx.halo.tint = CHARGE_FX_HALO_TINT
  fx.halo.alpha = 0.24 + (0.5 * p)
  fx.halo.scale.set(halo_diam / tex_size)
  fx.core.alpha = 0.35 + (0.55 * p)
  fx.core.scale.set(core_diam / tex_size)
  let max_dist = size * (0.48 + (0.44 * p))
  let count = fx.sparks.length

  for (let i = 0; i < count; i++) {
    let spark = fx.sparks[i]
    let cycle = ((t * 1.9) + (i / count)) % 1
    let dist = (1 - cycle) * max_dist
    let ang = ((i / count) * Math.PI * 2) + (t * 2.8) + (cycle * 1.4)
    let fade_in = Math.min(1, cycle / 0.25)
    let fade_out = Math.min(1, (1 - cycle) / 0.15)
    let spark_diam = size * (0.18 + (0.11 * p)) * (0.5 + (0.5 * cycle))
    spark.visible = true
    spark.x = Math.cos(ang) * dist
    spark.y = Math.sin(ang) * dist
    spark.alpha = fade_in * fade_out * (0.3 + (0.45 * p))
    spark.scale.set(spark_diam / tex_size)
  }
}

// Render the brief expanding muzzle flash right after a charged shot fires
App.draw_charge_flash = (ship, fx, remaining) => {
  let tex_size = fx.halo.texture.width || 64
  let size = Math.max(ship.width, ship.height)
  let fade = remaining / CHARGE_FX_FLASH_TIME
  let expand = 1 - fade
  let halo_diam = size * (1.18 + (0.62 * expand))
  let core_diam = size * (0.8 - (0.28 * expand))
  fx.halo.tint = CHARGE_FX_FLASH_TINT
  fx.halo.alpha = 0.65 * fade
  fx.halo.scale.set(halo_diam / tex_size)
  fx.core.alpha = 0.9 * fade
  fx.core.scale.set(core_diam / tex_size)

  for (let spark of fx.sparks) {
    spark.visible = false
  }
}

// Advance laser-charge visuals for every ship, called once per render frame
App.update_charge_fx = (delta) => {
  let step = Math.min(delta, 0.1)
  let duration = App.charge_duration()

  for (let ship of App.ships) {
    if (!ship.visible || !ship.container || ship.container.destroyed || !ship.container.visible) {
      ship.charge_active = false
      ship.charge_time = 0
      ship.charge_flash = 0

      if (ship.charge_fx && !ship.charge_fx.container.destroyed) {
        ship.charge_fx.container.visible = false
      }

      continue
    }

    if (ship.laser_charging) {
      if (!ship.charge_active) {
        ship.charge_active = true
        ship.charge_time = 0
        ship.charge_flash = 0
      }

      ship.charge_time = (ship.charge_time || 0) + step
      let p = Math.min(1, ship.charge_time / duration)
      let fx = App.get_charge_fx(ship)
      fx.container.visible = true
      App.position_charge_fx(ship, fx)
      App.draw_charge_build(ship, fx, p, ship.charge_time)
      continue
    }

    ship.charge_active = false
    ship.charge_time = 0

    if (ship.charge_flash > 0) {
      ship.charge_flash = Math.max(0, ship.charge_flash - step)

      if (ship.charge_flash > 0) {
        let fx = App.get_charge_fx(ship)
        fx.container.visible = true
        App.position_charge_fx(ship, fx)
        App.draw_charge_flash(ship, fx, ship.charge_flash)
        continue
      }
    }

    if (ship.charge_fx) {
      ship.charge_fx.container.visible = false
    }
  }
}
