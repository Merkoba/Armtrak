// Engine trails: short-lived glow particles dropped behind moving ships.
// Purely visual and client-side, driven by each ship's drawn position and velocity.
// Particles live in world space on their own layer, so wrapping or warping ships
// just leave their old particles to fade where they are

const TRAIL_MIN_SPEED = 0.05
const TRAIL_MAX_PARTICLES = 800
const TRAIL_TEXTURE_SIZE = 64

// Sizes are fractions of the ship width, times are in seconds
const TRAIL_STYLES = {
  normal: {
    interval: 0.035,
    life: 0.35,
    size: 0.32,
    end_size: 0.08,
    alpha: 0.35,
    tint: 0x9fd8ff,
    jitter: 0.06,
    offset: 0.38,
    count: 1,
  },
  boost: {
    interval: 0.016,
    life: 0.6,
    size: 0.5,
    end_size: 0.12,
    alpha: 0.75,
    tint: 0xffa040,
    jitter: 0.12,
    offset: 0.38,
    count: 2,
  },
  ripple: {
    interval: 0.012,
    life: 0.34,
    size: 0.24,
    end_size: 0.03,
    alpha: 0.42,
    tint: 0xff8c2b,
    jitter: 0.008,
    offset: 0.12,
    count: 1,
  },
}

App.trail_particles = []
App.trail_pool = []

// Soft round glow drawn once on a canvas, shared by every particle
App.get_trail_texture = () => {
  if (App.trail_texture) {
    return App.trail_texture
  }

  let size = TRAIL_TEXTURE_SIZE
  let half = size / 2
  let canvas = document.createElement(`canvas`)
  canvas.width = size
  canvas.height = size
  let ctx = canvas.getContext(`2d`)
  let gradient = ctx.createRadialGradient(half, half, 0, half, half, half)
  gradient.addColorStop(0, `rgba(255, 255, 255, 1)`)
  gradient.addColorStop(0.35, `rgba(255, 255, 255, 0.6)`)
  gradient.addColorStop(1, `rgba(255, 255, 255, 0)`)
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, size, size)
  App.trail_texture = PIXI.Texture.from(canvas)
  return App.trail_texture
}

// Reuse a hidden sprite when possible so steady flight doesn't allocate every frame
App.get_trail_sprite = () => {
  let sprite = App.trail_pool.pop()

  if (!sprite) {
    sprite = new PIXI.Sprite(App.get_trail_texture())
    sprite.anchor.set(0.5)
    sprite.blendMode = `add`
    App.trail_layer.addChild(sprite)
  }

  sprite.visible = true
  return sprite
}

App.spawn_trail_particle = (x, y, style, ref_size = App.vars.ship_width) => {
  if (App.trail_particles.length >= TRAIL_MAX_PARTICLES) {
    return
  }

  let sprite = App.get_trail_sprite()
  let jitter = style.jitter * ref_size
  sprite.x = x + ((Math.random() - 0.5) * jitter)
  sprite.y = y + ((Math.random() - 0.5) * jitter)
  sprite.tint = style.tint
  sprite.alpha = style.alpha

  App.trail_particles.push({
    sprite,
    age: 0,
    life: style.life * (0.8 + (Math.random() * 0.4)),
    alpha: style.alpha,
    start_scale: (style.size * ref_size) / TRAIL_TEXTURE_SIZE,
    end_scale: (style.end_size * ref_size) / TRAIL_TEXTURE_SIZE,
  })

  sprite.scale.set(App.trail_particles.at(-1).start_scale)
}

// Drop new particles behind each moving ship at its style's rate
App.emit_trails = (delta) => {
  for (let ship of App.ships) {
    if (!ship.visible || !ship.container || !ship.container.visible) {
      ship.trail_time = 0
      continue
    }

    let vx = ship.vx || 0
    let vy = ship.vy || 0
    let speed = Math.sqrt((vx * vx) + (vy * vy))

    if (speed < TRAIL_MIN_SPEED) {
      ship.trail_time = 0
      continue
    }

    let style = ship.boost > 0 ? TRAIL_STYLES.boost : TRAIL_STYLES.normal
    ship.trail_time = (ship.trail_time || 0) + delta

    if (ship.trail_time < style.interval) {
      continue
    }

    // Particles go opposite the direction of travel, which also covers moving in reverse
    let back = style.offset * ship.width
    let x = ship.container.x - ((vx / speed) * back)
    let y = ship.container.y - ((vy / speed) * back)

    while (ship.trail_time >= style.interval) {
      ship.trail_time -= style.interval

      for (let i = 0; i < style.count; i++) {
        App.spawn_trail_particle(x, y, style)
      }
    }
  }
}

// Drop glowing plasma wakes behind weaving ripple bolts so their wave ribbons linger in space
App.emit_laser_trails = (delta) => {
  if (!App.lasers) {
    return
  }

  let style = TRAIL_STYLES.ripple

  for (let laser of App.lasers) {
    if (!laser.active || (laser.type !== `ripple`) || !laser.image || !laser.image.visible) {
      continue
    }

    laser.trail_time = (laser.trail_time || 0) + delta

    if (laser.trail_time < style.interval) {
      continue
    }

    let rad = App.to_radians(laser.image.angle || 0)
    let back = style.offset * (laser.height || App.vars.laser_height)
    let x = laser.image.x - (Math.sin(rad) * back)
    let y = laser.image.y + (Math.cos(rad) * back)
    let ref_size = laser.width || App.vars.laser_width
    let steps = Math.floor(laser.trail_time / style.interval)
    laser.trail_time -= steps * style.interval

    // Spread multi-step frames smoothly between the previous and current tail point
    // so the ribbon stays seamless even on slower frames, skipping map wraps or warps
    let prev_x = laser.last_trail_x
    let prev_y = laser.last_trail_y
    let dist = prev_x !== undefined ? Math.hypot(x - prev_x, y - prev_y) : Infinity

    // Skip if the bolt stalled past max range (lost removal packet) so glow doesn't pile up
    if (dist < 0.1) {
      continue
    }

    let can_interp = dist < 80

    for (let i = 1; i <= steps; i++) {
      let frac = can_interp ? i / steps : 1
      let px = can_interp ? prev_x + ((x - prev_x) * frac) : x
      let py = can_interp ? prev_y + ((y - prev_y) * frac) : y
      App.spawn_trail_particle(px, py, style, ref_size)
    }

    laser.last_trail_x = x
    laser.last_trail_y = y
  }
}

// Age particles: fade and shrink them, returning finished ones to the pool
App.age_trails = (delta) => {
  let particles = App.trail_particles

  for (let i = particles.length - 1; i >= 0; i--) {
    let p = particles[i]
    p.age += delta

    if (p.age >= p.life) {
      p.sprite.visible = false
      App.trail_pool.push(p.sprite)

      // Swap-remove since order doesn't matter for additive particles
      particles[i] = particles.at(-1)
      particles.pop()
      continue
    }

    let t = p.age / p.life
    p.sprite.alpha = p.alpha * (1 - t) * (1 - t)
    p.sprite.scale.set(p.start_scale + ((p.end_scale - p.start_scale) * t))
  }
}

App.update_trails = (delta) => {
  // Clamp long frames (tab switches) so ships don't dump a burst of particles
  let step = Math.min(delta, 0.1)
  App.age_trails(step)
  App.emit_trails(step)
  App.emit_laser_trails(step)
}
