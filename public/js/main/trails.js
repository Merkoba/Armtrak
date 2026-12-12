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
  spore_mist: {
    interval: 0.055,
    life: 0.58,
    size: 0.52,
    end_size: 0.16,
    alpha: 0.24,
    tint: 0x2dd4bf,
    jitter: 0.22,
    drift: 9,
    drag: 2.2,
    wobble: 7,
  },
  spore_mote: {
    interval: 0.045,
    life: 0.85,
    size: 0.17,
    end_size: 0.04,
    alpha: 0.8,
    tints: [0xd9f99d, 0x5eead4, 0x7dd3fc, 0xa7f3d0],
    jitter: 0.1,
    ring: 0.28,
    drift: 16,
    drag: 1.8,
    wobble: 14,
    shimmer: true,
  },
  spore_seek_mote: {
    interval: 0.032,
    life: 0.65,
    size: 0.2,
    end_size: 0.04,
    alpha: 0.92,
    tints: [0xd9f99d, 0xbef264, 0x5eead4],
    jitter: 0.08,
    ring: 0.26,
    drift: 20,
    drag: 2.0,
    wobble: 12,
    shimmer: true,
  },
  spore_launch_glow: {
    life: 0.22,
    size: 0.72,
    end_size: 1.0,
    alpha: 0.42,
    tint: 0x5eead4,
    jitter: 0.04,
  },
  spore_launch_mote: {
    life: 0.45,
    size: 0.18,
    end_size: 0.03,
    alpha: 0.88,
    tints: [0xd9f99d, 0x5eead4, 0x7dd3fc],
    jitter: 0.08,
    drift: 68,
    drag: 3.6,
    wobble: 12,
    shimmer: true,
  },
  spore_pop_glow: {
    life: 0.34,
    size: 0.82,
    end_size: 1.25,
    alpha: 0.4,
    tint: 0x5eead4,
    jitter: 0.06,
  },
  spore_pop_mote: {
    life: 0.72,
    size: 0.2,
    end_size: 0.035,
    alpha: 0.88,
    tints: [0xd9f99d, 0x5eead4, 0x7dd3fc, 0xa7f3d0],
    jitter: 0.08,
    drift: 34,
    drag: 2.8,
    wobble: 16,
    shimmer: true,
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

App.spawn_trail_particle = (x, y, style, ref_size = App.vars.ship_width, motion = null) => {
  if (App.trail_particles.length >= TRAIL_MAX_PARTICLES) {
    return
  }

  let sprite = App.get_trail_sprite()
  let jitter = (style.jitter || 0) * ref_size
  let tint = style.tints ? style.tints[Math.floor(Math.random() * style.tints.length)] : style.tint
  sprite.x = x + ((Math.random() - 0.5) * jitter)
  sprite.y = y + ((Math.random() - 0.5) * jitter)
  sprite.tint = tint
  sprite.alpha = style.alpha

  let particle = {
    sprite,
    age: 0,
    life: style.life * (0.8 + (Math.random() * 0.4)),
    alpha: style.alpha,
    start_scale: (style.size * ref_size) / TRAIL_TEXTURE_SIZE,
    end_scale: (style.end_size * ref_size) / TRAIL_TEXTURE_SIZE,
  }

  if (motion) {
    particle.vx = motion.vx || 0
    particle.vy = motion.vy || 0
    particle.drag = motion.drag || 0
    particle.wobble = motion.wobble || 0
    particle.wobble_freq = motion.wobble_freq || 6
    particle.phase = motion.phase || 0
    particle.shimmer = Boolean(motion.shimmer)
  }

  App.trail_particles.push(particle)
  sprite.scale.set(particle.start_scale)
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

// Emit a soft bioluminescent mist puff and floating pollen motes around a drifting spore
App.emit_spore_bio = (laser, delta) => {
  let x = laser.image.x
  let y = laser.image.y
  let ref_size = laser.width || App.vars.laser_width
  let prev_x = laser.last_trail_x
  let prev_y = laser.last_trail_y
  let dist = prev_x !== undefined ? Math.hypot(x - prev_x, y - prev_y) : Infinity

  // Skip if the spore stalled past max range (lost removal packet) so bio-glow doesn't pile up
  if (dist < 0.05) {
    return
  }

  let mist_style = TRAIL_STYLES.spore_mist
  let mote_style = laser.seeking ? TRAIL_STYLES.spore_seek_mote : TRAIL_STYLES.spore_mote
  let launching = (laser.sim_spore_step !== undefined) && (laser.sim_spore_step < 22)
  let mist_interval = launching ? mist_style.interval * 0.6 : mist_style.interval
  laser.mist_time = (laser.mist_time || 0) + delta
  laser.mote_time = (laser.mote_time || 0) + delta

  if (laser.mist_time >= mist_interval) {
    let steps = Math.min(3, Math.floor(laser.mist_time / mist_interval))
    laser.mist_time -= steps * mist_interval

    for (let i = 0; i < steps; i++) {
      let ang = Math.random() * Math.PI * 2
      let speed = mist_style.drift * (0.4 + (Math.random() * 0.6))

      App.spawn_trail_particle(x, y, mist_style, ref_size, {
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        drag: mist_style.drag,
        wobble: mist_style.wobble,
        wobble_freq: 4.5 + (Math.random() * 2.5),
        phase: Math.random() * Math.PI * 2,
      })
    }
  }

  if (laser.mote_time >= mote_style.interval) {
    let steps = Math.min(3, Math.floor(laser.mote_time / mote_style.interval))
    laser.mote_time -= steps * mote_style.interval
    let ring_r = mote_style.ring * ref_size

    for (let i = 0; i < steps; i++) {
      let ang = Math.random() * Math.PI * 2
      let r = ring_r * (0.7 + (Math.random() * 0.55))
      let speed = mote_style.drift * (0.55 + (Math.random() * 0.7))

      App.spawn_trail_particle(x + (Math.cos(ang) * r), y + (Math.sin(ang) * r), mote_style, ref_size, {
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        drag: mote_style.drag,
        wobble: mote_style.wobble,
        wobble_freq: 5.5 + (Math.random() * 3.5),
        phase: Math.random() * Math.PI * 2,
        shimmer: mote_style.shimmer,
      })
    }
  }

  laser.last_trail_x = x
  laser.last_trail_y = y
}

// Release a forward pollen puff at the ship's nose when launching a spore volley
App.spawn_spore_launch = (x, y, rotation = 0, ref_size = 32) => {
  if (!App.trail_layer) {
    return
  }

  let glow_style = TRAIL_STYLES.spore_launch_glow
  let mote_style = TRAIL_STYLES.spore_launch_mote
  App.spawn_trail_particle(x, y, glow_style, ref_size)
  let base_rad = App.to_radians((rotation || 0) - 90)

  for (let i = 0; i < 6; i++) {
    let spread = (Math.random() - 0.5) * 1.1
    let ang = base_rad + spread
    let speed = mote_style.drift * (0.55 + (Math.random() * 0.6))

    App.spawn_trail_particle(x, y, mote_style, ref_size, {
      vx: Math.cos(ang) * speed,
      vy: Math.sin(ang) * speed,
      drag: mote_style.drag,
      wobble: mote_style.wobble,
      wobble_freq: 6 + (Math.random() * 3),
      phase: Math.random() * Math.PI * 2,
      shimmer: mote_style.shimmer,
    })
  }
}

// Release a soft bioluminescent pollen burst when a spore pops on impact or expiry
App.spawn_spore_burst = (x, y, ref_size = App.vars.laser_width) => {
  if (!App.trail_layer) {
    return
  }

  let glow_style = TRAIL_STYLES.spore_pop_glow
  let mote_style = TRAIL_STYLES.spore_pop_mote
  App.spawn_trail_particle(x, y, glow_style, ref_size)
  let count = 8

  for (let i = 0; i < count; i++) {
    let ang = ((i / count) * Math.PI * 2) + ((Math.random() - 0.5) * 0.45)
    let speed = mote_style.drift * (0.55 + (Math.random() * 0.65))
    let r = ref_size * (0.1 + (Math.random() * 0.12))

    App.spawn_trail_particle(x + (Math.cos(ang) * r), y + (Math.sin(ang) * r), mote_style, ref_size, {
      vx: Math.cos(ang) * speed,
      vy: Math.sin(ang) * speed,
      drag: mote_style.drag,
      wobble: mote_style.wobble,
      wobble_freq: 6 + (Math.random() * 3),
      phase: Math.random() * Math.PI * 2,
      shimmer: mote_style.shimmer,
    })
  }
}

// Drop glowing plasma wakes behind weaving ripple bolts and living bio-clouds around spores
App.emit_laser_trails = (delta) => {
  if (!App.lasers) {
    return
  }

  let style = TRAIL_STYLES.ripple

  for (let laser of App.lasers) {
    if (!laser.active || !laser.image || !laser.image.visible) {
      continue
    }

    if (laser.type === `spores`) {
      App.emit_spore_bio(laser, delta)
      continue
    }

    if (laser.type !== `ripple`) {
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

    if (p.vx || p.vy || p.wobble) {
      if (p.drag) {
        let damp = Math.exp(-p.drag * delta)
        p.vx *= damp
        p.vy *= damp
      }

      let wx = p.wobble ? Math.sin((p.age * p.wobble_freq) + p.phase) * p.wobble : 0
      let wy = p.wobble ? Math.cos((p.age * p.wobble_freq) + p.phase) * p.wobble : 0
      p.sprite.x += (p.vx + wx) * delta
      p.sprite.y += (p.vy + wy) * delta
    }

    let shimmer = p.shimmer ? 0.72 + (0.28 * Math.sin((p.age * 16) + p.phase)) : 1
    p.sprite.alpha = p.alpha * (1 - t) * (1 - t) * shimmer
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
