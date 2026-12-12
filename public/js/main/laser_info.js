// Modal showing details and an animated sprite preview for each laser type,
// opened by clicking the laser name in the top HUD bar

const PREVIEW_W = 480
const PREVIEW_H = 224
const ACTION_Y = 92
const SPRITE_SIZE = 128
const CONFUSION_CYCLE_MS = 200
const FLAME_FPS = 18
const SPORE_FPS = 10

// Display order for browsing the arsenal, matching App.laser_names
App.laser_info_order = [
  `single`, `double`, `triple`, `quad`, `big`, `ripple`, `bomb`, `mirror`,
  `freeze`, `confusion`, `flame`, `mines`, `blade`, `spores`, `charge`, `skull`,
]

// Metadata for every laser type, kept in sync with sockets/lasers.js and sockets/ships.js
App.laser_info = {
  single: {
    category: `Standard`,
    color: `#ff6b6b`,
    tagline: `Focused single-barrel plasma bolt`,
    description: `Your default weapon on spawn. A crisp nose-mounted shot with a fast reload.`,
    tip: `Hold Space to charge a 100-damage plasma comet instead of a regular shot.`,
    still_time: 0.42,
    stats: [
      {label: `Damage`, value: `12`, accent: true},
      {label: `Cooldown`, value: `0.3s`},
      {label: `Pattern`, value: `1 bolt`},
      {label: `Special`, value: `Default`},
    ],
  },
  double: {
    category: `Standard`,
    color: `#ff6b6b`,
    tagline: `Twin wing-mounted laser cannons`,
    description: `Your first upgrade from Single. Fires two parallel bolts from your wings for reliable coverage and steady pressure.`,
    tip: `Hold Space to fire a 100-damage charged shot (not available while boosting).`,
    still_time: 0.42,
    stats: [
      {label: `Damage`, value: `12 × 2`, accent: true},
      {label: `Cooldown`, value: `0.3s`},
      {label: `Pattern`, value: `Parallel`},
      {label: `Special`, value: `1st upgrade`},
    ],
  },
  triple: {
    category: `Burst`,
    color: `#fde047`,
    tagline: `High-velocity 3-round inline burst`,
    description: `Launches three medium bolts in rapid succession at higher projectile speed than standard lasers, punishing ships caught in line.`,
    tip: `Faster bolt speed makes leading agile pilots noticeably easier.`,
    still_time: 0.46,
    stats: [
      {label: `Damage`, value: `12 × 3`, accent: true},
      {label: `Cooldown`, value: `0.5s`},
      {label: `Pattern`, value: `3-burst`},
      {label: `Special`, value: `Fast shot`, accent: true},
    ],
  },
  quad: {
    category: `Spread`,
    color: `#4ade80`,
    tagline: `Four-bolt fan volley`,
    description: `Fires two straight wing bolts flanked by two outer bolts angled ±15° outward, sweeping a wide cone ahead of your ship.`,
    tip: `Deadly at close range when multiple bolts connect on the same target.`,
    still_time: 0.36,
    stats: [
      {label: `Damage`, value: `12 × 4`, accent: true},
      {label: `Cooldown`, value: `0.4s`},
      {label: `Pattern`, value: `4-spread`},
      {label: `Special`, value: `±15° cone`},
    ],
  },
  big: {
    category: `Disruptor`,
    color: `#ff5c6c`,
    tagline: `Heavy warhead that doubles target size`,
    description: `A heavy rocket that enlarges hit ships to 2× scale for 12 seconds—turning them into huge targets, though their shots also deal double damage.`,
    tip: `Double-edged: giant rivals are easy to hit, but stay out of their line of fire.`,
    still_time: 0.55,
    stats: [
      {label: `Damage`, value: `20`, accent: true},
      {label: `Cooldown`, value: `0.5s`},
      {label: `Pattern`, value: `Warhead`},
      {label: `Special`, value: `2× size 12s`, accent: true},
    ],
  },
  ripple: {
    category: `Wave`,
    color: `#fb923c`,
    tagline: `Interlocking twin wave streams`,
    description: `Unleashes four weaving orange bolts in opposing sinusoidal arcs, blanketing a broad corridor that is tricky to sidestep.`,
    tip: `Ideal for pressuring strafing pilots and controlling open space.`,
    still_time: 0.58,
    stats: [
      {label: `Damage`, value: `12 × 4`, accent: true},
      {label: `Cooldown`, value: `0.5s`},
      {label: `Pattern`, value: `Dual wave`},
      {label: `Special`, value: `Wide sweep`},
    ],
  },
  bomb: {
    category: `Explosive`,
    color: `#f064ff`,
    tagline: `High-yield explosive plasma shell`,
    description: `Fires a massive magenta shell that detonates on impact or at max range, blasting every ship in its shockwave for 100 damage.`,
    tip: `Ricochets off the Safe Zone perimeter—use bank shots or time an airburst.`,
    still_time: 1.18,
    stats: [
      {label: `Damage`, value: `100 AoE`, accent: true},
      {label: `Cooldown`, value: `0.6s`},
      {label: `Pattern`, value: `Blast shell`},
      {label: `Special`, value: `Ricochets`, accent: true},
    ],
  },
  mirror: {
    category: `Dual-Axis`,
    color: `#fde047`,
    tagline: `Simultaneous front-and-rear cannons`,
    description: `Fires two oversized yellow bolts in opposite directions at once—straight ahead and directly behind you—covering both pursuit and retreat.`,
    tip: `Punish pursuers while escaping without ever needing to turn around.`,
    still_time: 0.34,
    stats: [
      {label: `Damage`, value: `12 × 2`, accent: true},
      {label: `Cooldown`, value: `0.4s`},
      {label: `Pattern`, value: `Front & back`},
      {label: `Special`, value: `180° cover`},
    ],
  },
  freeze: {
    category: `Control`,
    color: `#5ee1f5`,
    tagline: `Cryo beam that chills enemy engines`,
    description: `A wide icy bolt that chills a target's thrusters on impact, sharply slowing their movement speed for 5 seconds.`,
    tip: `Tag fast pilots first to bog them down, then finish them with a charged shot.`,
    still_time: 0.38,
    stats: [
      {label: `Damage`, value: `12`, accent: true},
      {label: `Cooldown`, value: `0.4s`},
      {label: `Pattern`, value: `Wide cryo`},
      {label: `Special`, value: `Slows 5s`, accent: true},
    ],
  },
  confusion: {
    category: `Control`,
    color: `#c084fc`,
    tagline: `Prismatic beam that scrambles controls`,
    description: `A color-cycling bolt that reverses a hit pilot's steering for 5 seconds. Destroying a warp with Confusion turns it into a deadly trap.`,
    tip: `Fast 0.3s fire rate—keep rivals disoriented or weaponize destroyed warps.`,
    still_time: 0.36,
    stats: [
      {label: `Damage`, value: `12`, accent: true},
      {label: `Cooldown`, value: `0.3s`},
      {label: `Pattern`, value: `Prismatic`},
      {label: `Special`, value: `Inverts 5s`, accent: true},
    ],
  },
  flame: {
    category: `Melee · Fueled`,
    color: `#fb923c`,
    tagline: `Nose-mounted plasma flamethrower`,
    description: `Projects a roaring jet of fire from your nose while Space is held, igniting every ship it touches with burn damage over time.`,
    tip: `Hold Space to burn (3s tank, refills on release; no charged shot). Stops in the Safe Zone.`,
    still_time: 0.65,
    stats: [
      {label: `Damage`, value: `7 / burn`, accent: true},
      {label: `Fuel Tank`, value: `3.0s`},
      {label: `Pattern`, value: `Nose jet`},
      {label: `Special`, value: `Multi-burn`, accent: true},
    ],
  },
  mines: {
    category: `Trap`,
    color: `#f87171`,
    tagline: `Stationary proximity warheads`,
    description: `Drops spiked floating mines that linger for 60 seconds and detonate for 100 AoE damage when touched—or when anyone shoots them.`,
    tip: `Up to 20 mines per ship (oldest vanishes first). Shoot mines to trigger traps.`,
    still_time: 0.85,
    stats: [
      {label: `Damage`, value: `100 AoE`, accent: true},
      {label: `Cooldown`, value: `0.6s`},
      {label: `Lifetime`, value: `60s (×20)`},
      {label: `Special`, value: `Shootable`, accent: true},
    ],
  },
  blade: {
    category: `Melee · Shield`,
    color: `#cbd5e1`,
    tagline: `Spinning defensive blade triangle`,
    description: `Orbits three whirling blades around your ship while Space is held, slicing nearby enemies and reflecting 66% of incoming shots with full control.`,
    tip: `Hold Space to spin (2s tank, refills on release; no charged shot). Stops in the Safe Zone.`,
    still_time: 0.52,
    stats: [
      {label: `Damage`, value: `7 / burn`, accent: true},
      {label: `Fuel Tank`, value: `2.0s`},
      {label: `Pattern`, value: `3× orbit`},
      {label: `Special`, value: `66% reflect`, accent: true},
    ],
  },
  spores: {
    category: `Swarm`,
    color: `#5eead4`,
    tagline: `Bio-seeking swarm of warp-jumping orbs`,
    description: `Launches three nimble bioluminescent orbs that surge outward in smooth organic curves and gently home in on nearby enemies. Spores teleport through active warps and burst out refreshed.`,
    tip: `Aim near dodging pilots to let the swarm curve onto them, or fire through an active warp to ambush across the map.`,
    still_time: 0.62,
    stats: [
      {label: `Damage`, value: `12 × 3`, accent: true},
      {label: `Cooldown`, value: `0.5s`},
      {label: `Range`, value: `Extended`},
      {label: `Special`, value: `Seeks · Warps`, accent: true},
    ],
  },
  charge: {
    category: `Charged Shot`,
    color: `#60a5fa`,
    tagline: `Overcharged 100-damage plasma comet`,
    description: `Hold Space with any ranged laser to gather energy and unleash a blazing blue comet over extended range—enough to obliterate a base-health ship.`,
    tip: `Unavailable while boosting or using Flame/Blade. Ricochets off the Safe Zone.`,
    still_time: 1.28,
    stats: [
      {label: `Damage`, value: `100`, accent: true},
      {label: `Trigger`, value: `Hold Space`},
      {label: `Range`, value: `Extended`},
      {label: `Special`, value: `Ricochets`, accent: true},
    ],
  },
  skull: {
    category: `Apex · 10 Kills`,
    color: `#f7869d`,
    tagline: `Triple high-damage apex volley`,
    description: `Automatically unlocked at 10 kills. Replaces every shot with a devastating 3-way fan of white plasma comets dealing 80 damage each.`,
    tip: `Skulls are barred from the Safe Zone and award 3 upgrades to whoever defeats them.`,
    still_time: 0.42,
    stats: [
      {label: `Damage`, value: `80 × 3`, accent: true},
      {label: `Cooldown`, value: `0.6s`},
      {label: `Unlock`, value: `10 kills`},
      {label: `Special`, value: `No Safe Zone`, accent: true},
    ],
  },
}

// Deterministic starfield for the hero preview so stars never jump between openings
const PREVIEW_STARS = Array.from({length: 44}, (_, i) => {
  let seed = (i + 1) * 2654435761
  let rand = (shift) => ((((seed >>> shift) ^ (i * 193)) >>> 0) % 1000) / 1000

  return {
    x: rand(3) * PREVIEW_W,
    y: rand(7) * (PREVIEW_H - 24),
    r: 0.55 + (rand(11) * 1.25),
    speed: 4 + (rand(15) * 16),
    phase: rand(19) * Math.PI * 2,
    alpha: 0.22 + (rand(23) * 0.55),
  }
})

let preview_sprites = new Map()
let preview_tinted = new Map()
let preview_raf = null
let preview_start = 0

// Wire the click handler on the laser name in the top HUD bar
App.setup_laser_info = () => {
  let el = DOM.el(`#laser_type`)

  if (!el) {
    return
  }

  DOM.ev(el, `click`, () => {
    App.show_laser_info()
  })
}

// Open the laser info modal for the given laser type (defaults to the player's equipped laser)
App.show_laser_info = (type) => {
  let target = type || App.ship?.laser_type || `single`

  if (!App.laser_info[target]) {
    target = `single`
  }

  if (!App.msg_laser_info) {
    App.msg_laser_info = Msg.factory({
      class: `blue`,
      window_x: `floating_right`,
      disable_content_padding: true,
      after_show: () => {
        let info = App.laser_info[App.laser_info_current]

        if (info && App.msg_laser_info.window) {
          App.msg_laser_info.window.style.borderTopColor = info.color
        }

        App.start_laser_preview()
      },
      after_close: () => {
        App.stop_laser_preview()
      },
    })

    App.msg_laser_info.set(App.make_laser_info())
  }

  // Release any focused input (e.g. Fleet Roster filter) so Esc and arrows act on this modal
  document.activeElement?.blur()
  App.set_laser_info(target)
  App.msg_laser_info.show()
}

// Build the modal's DOM skeleton once and reuse it as the player browses lasers
App.make_laser_info = () => {
  let c = DOM.create(`div`, ``, `laser_info_container`)

  c.innerHTML = `
    <div id="laser_info_hero">
      <div id="laser_info_grid"></div>
      <canvas id="laser_info_canvas"></canvas>

      <div id="laser_info_badges">
        <span id="laser_info_category"></span>
        <span id="laser_info_equipped" class="hidden">Equipped</span>
      </div>

      <div id="laser_info_heading">
        <div id="laser_info_title"></div>
        <div id="laser_info_tagline"></div>
      </div>
    </div>

    <div id="laser_info_body">
      <p id="laser_info_desc"></p>
      <div id="laser_info_stats"></div>

      <div id="laser_info_tip">
        <span id="laser_info_tip_label">Tip</span>
        <span id="laser_info_tip_text"></span>
      </div>
    </div>

    <div id="laser_info_footer">
      <button type="button" id="laser_info_prev" class="laser_nav_btn" title="Previous laser (←)" aria-label="Previous laser">&#8249;</button>
      <div id="laser_info_dots"></div>
      <button type="button" id="laser_info_next" class="laser_nav_btn" title="Next laser (→)" aria-label="Next laser">&#8250;</button>
    </div>
  `

  let dots = DOM.el(`#laser_info_dots`, c)

  for (let type of App.laser_info_order) {
    let info = App.laser_info[type]
    let dot = DOM.create(`button`, `laser_dot`)
    dot.type = `button`
    dot.dataset.laser = type
    dot.title = App.laser_name(type)
    dot.setAttribute(`aria-label`, App.laser_name(type))
    dot.style.setProperty(`--dot_color`, info.color)
    dots.append(dot)
  }

  DOM.ev(dots, `click`, (e) => {
    let dot = e.target.closest(`.laser_dot`)

    if (!dot) {
      return
    }

    App.set_laser_info(dot.dataset.laser)
  })

  DOM.ev(DOM.el(`#laser_info_prev`, c), `click`, () => {
    App.step_laser_info(-1)
  })

  DOM.ev(DOM.el(`#laser_info_next`, c), `click`, () => {
    App.step_laser_info(1)
  })

  App.laser_info_el = c
  return c
}

// Populate the modal with a specific laser's text, specs, accent color, and preview
App.set_laser_info = (type) => {
  let info = App.laser_info[type]

  if (!info || !App.laser_info_el) {
    return
  }

  App.laser_info_current = type
  let c = App.laser_info_el
  let equipped = App.ship?.laser_type
  c.style.setProperty(`--laser_color`, info.color)

  if (App.msg_laser_info && App.msg_laser_info.window) {
    App.msg_laser_info.window.style.borderTopColor = info.color
  }

  DOM.el(`#laser_info_category`, c).textContent = info.category
  DOM.el(`#laser_info_equipped`, c).classList.toggle(`hidden`, type !== equipped)
  DOM.el(`#laser_info_title`, c).textContent = App.laser_name(type)
  DOM.el(`#laser_info_tagline`, c).textContent = info.tagline
  DOM.el(`#laser_info_desc`, c).textContent = info.description
  DOM.el(`#laser_info_tip_text`, c).textContent = info.tip
  let stats_el = DOM.el(`#laser_info_stats`, c)
  let stat_nodes = []

  for (let stat of info.stats) {
    let tile = DOM.create(`div`, `laser_stat`)

    if (stat.accent) {
      tile.classList.add(`accent`)
    }

    let val = DOM.create(`div`, `laser_stat_value`)
    val.textContent = stat.value
    let lbl = DOM.create(`div`, `laser_stat_label`)
    lbl.textContent = stat.label
    tile.append(val, lbl)
    stat_nodes.push(tile)
  }

  stats_el.replaceChildren(...stat_nodes)

  for (let dot of DOM.els(`.laser_dot`, c)) {
    dot.classList.toggle(`active`, dot.dataset.laser === type)
    dot.classList.toggle(`equipped`, dot.dataset.laser === equipped)
  }

  preview_start = performance.now()
  App.preload_laser_sprites(type)
  App.render_laser_preview_frame()
}

// Move forward or backward through the arsenal list, wrapping around the ends
App.step_laser_info = (delta) => {
  let list = App.laser_info_order
  let idx = list.indexOf(App.laser_info_current)
  let next = (idx + delta + list.length) % list.length
  App.set_laser_info(list[next])
}

// Left / Right browse lasers while the laser info modal is the top window
App.check_laser_info_keys = (e) => {
  let modal = App.msg_laser_info

  if (!modal || !modal.is_open() || !modal.is_highest()) {
    return false
  }

  if (e.ctrlKey || e.altKey || e.metaKey) {
    return false
  }

  if (e.key === `ArrowLeft`) {
    e.preventDefault()
    App.step_laser_info(-1)
    return true
  }

  if (e.key === `ArrowRight`) {
    e.preventDefault()
    App.step_laser_info(1)
    return true
  }

  return false
}

// Return the player's resolved ship model number for the preview banner
App.preview_ship_model = () => {
  let model = parseInt(App.ship?.model)

  if (Number.isFinite(model) && (model >= 1)) {
    return model
  }

  return 1
}

// Load and rasterize an SVG sprite once at SPRITE_SIZE for crisp canvas drawing
App.load_preview_sprite = (key, url) => {
  if (preview_sprites.has(key)) {
    return preview_sprites.get(key)
  }

  // Mark as pending so concurrent calls don't fetch the same SVG twice
  preview_sprites.set(key, null)

  let loader = App.load_image ? App.load_image(url) : new Promise((resolve, reject) => {
    let img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = url
  })

  loader.then((img) => {
    let canvas = document.createElement(`canvas`)
    canvas.width = SPRITE_SIZE
    canvas.height = SPRITE_SIZE
    let ctx = canvas.getContext(`2d`)
    ctx.drawImage(img, 0, 0, SPRITE_SIZE, SPRITE_SIZE)
    preview_sprites.set(key, canvas)

    // Redraw immediately once a sprite finishes loading (important in reduced-motion mode)
    if (App.msg_laser_info && App.msg_laser_info.is_open()) {
      App.render_laser_preview_frame()
    }
  }).catch(() => {
    preview_sprites.delete(key)
  })

  return null
}

// Return a cached luminance-tinted copy of a loaded preview sprite, matching App.tinted_texture
App.get_tinted_preview_sprite = (key, color_name) => {
  let base = preview_sprites.get(key)

  if (!base) {
    return null
  }

  if (!color_name || (color_name === `original`)) {
    return base
  }

  let cache_key = `${key}:${color_name}`
  let cached = preview_tinted.get(cache_key)

  if (cached) {
    return cached
  }

  let rgb = App.colors?.[color_name]

  if (!rgb) {
    return base
  }

  let canvas = document.createElement(`canvas`)
  canvas.width = SPRITE_SIZE
  canvas.height = SPRITE_SIZE
  let ctx = canvas.getContext(`2d`, {willReadFrequently: true})
  ctx.drawImage(base, 0, 0)
  let pixels = ctx.getImageData(0, 0, SPRITE_SIZE, SPRITE_SIZE)
  let data = pixels.data
  let [r, g, b] = rgb

  for (let i = 0; i < data.length; i += 4) {
    let lum = (data[i] * 0.299) + (data[i + 1] * 0.587) + (data[i + 2] * 0.114)
    data[i] = Math.min(255, r * lum)
    data[i + 1] = Math.min(255, g * lum)
    data[i + 2] = Math.min(255, b * lum)
  }

  ctx.putImageData(pixels, 0, 0)
  preview_tinted.set(cache_key, canvas)
  return canvas
}

// Kick off loading for the ship sprite and whichever weapon sprites this laser uses
App.preload_laser_sprites = (type) => {
  let model = App.preview_ship_model()
  App.load_preview_sprite(`ship_${model}`, `/img/ships/ship${model}.svg`)

  if (type === `big`) {
    App.load_preview_sprite(`big_1`, `/img/bigs/big_1.svg`)
  }
  else if ((type === `charge`) || (type === `skull`)) {
    App.load_preview_sprite(`charge_2`, `/img/charges/charge_2.svg`)
  }
  else if (type === `mines`) {
    App.load_preview_sprite(`mine`, `/img/mines/mine.svg`)
  }
  else if (type === `flame`) {
    for (let n = 1; n <= 6; n++) {
      App.load_preview_sprite(`flame_${n}`, `/img/flames/flame_${n}.svg`)
    }
  }
  else if (type === `spores`) {
    for (let n = 1; n <= 6; n++) {
      App.load_preview_sprite(`spore_${n}`, `/img/spores/spore_${n}.svg`)
    }
  }
  else {
    App.load_preview_sprite(`laser_1`, `/img/lasers/laser_1.svg`)
  }
}

// Start the preview animation loop while the modal is open (single still frame if reduced motion)
App.start_laser_preview = () => {
  App.stop_laser_preview()
  preview_start = performance.now()
  let reduced = window.matchMedia && window.matchMedia(`(prefers-reduced-motion: reduce)`).matches

  if (reduced) {
    App.render_laser_preview_frame()
    return
  }

  let tick = () => {
    if (!App.msg_laser_info || !App.msg_laser_info.is_open()) {
      preview_raf = null
      return
    }

    App.render_laser_preview_frame()
    preview_raf = requestAnimationFrame(tick)
  }

  preview_raf = requestAnimationFrame(tick)
}

// Stop the preview animation loop when the modal closes so it uses zero CPU
App.stop_laser_preview = () => {
  if (preview_raf !== null) {
    cancelAnimationFrame(preview_raf)
    preview_raf = null
  }
}

// Draw a single frame of the active laser preview onto the hero canvas
App.render_laser_preview_frame = () => {
  let c = App.laser_info_el

  if (!c) {
    return
  }

  let canvas = DOM.el(`#laser_info_canvas`, c)

  if (!canvas) {
    return
  }

  let dpr = Math.min(window.devicePixelRatio || 1, 2)
  let target_w = Math.round(PREVIEW_W * dpr)
  let target_h = Math.round(PREVIEW_H * dpr)

  if ((canvas.width !== target_w) || (canvas.height !== target_h)) {
    canvas.width = target_w
    canvas.height = target_h
  }

  let ctx = canvas.getContext(`2d`)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, PREVIEW_W, PREVIEW_H)
  let type = App.laser_info_current || `single`
  let info = App.laser_info[type]
  let reduced = window.matchMedia && window.matchMedia(`(prefers-reduced-motion: reduce)`).matches
  let t = reduced ? info.still_time : (performance.now() - preview_start) / 1000
  draw_preview_stars(ctx, t, info.color)
  draw_laser_scene(ctx, type, t)
}

// Render subtle drifting stars and an ambient nebula wash in the laser's color
function draw_preview_stars(ctx, t, color) {
  for (let star of PREVIEW_STARS) {
    let x = ((star.x - (t * star.speed)) % PREVIEW_W + PREVIEW_W) % PREVIEW_W
    let twinkle = 0.72 + (0.28 * Math.sin((t * 2.2) + star.phase))
    ctx.fillStyle = `rgba(228, 236, 255, ${(star.alpha * twinkle).toFixed(3)})`
    ctx.beginPath()
    ctx.arc(x, star.y, star.r, 0, Math.PI * 2)
    ctx.fill()
  }

  // Soft tinted ambient bloom behind the firing lane
  let grad = ctx.createRadialGradient(260, ACTION_Y, 10, 260, ACTION_Y, 195)
  grad.addColorStop(0, hex_rgba(color, 0.16))
  grad.addColorStop(1, hex_rgba(color, 0))
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, PREVIEW_W, PREVIEW_H)
}

// Draw a sprite centered on (x, y) rotated by angle_deg (0 = up, 90 = right)
function draw_sprite(ctx, img, x, y, w, h, angle_deg, alpha = 1) {
  if (!img) {
    return
  }

  ctx.save()
  ctx.globalAlpha = alpha
  ctx.translate(x, y)
  ctx.rotate((angle_deg * Math.PI) / 180)
  ctx.drawImage(img, -w / 2, -h / 2, w, h)
  ctx.restore()
}

// Draw an additive radial glow at (x, y)
function draw_glow(ctx, x, y, radius, hex, alpha) {
  ctx.save()
  ctx.globalCompositeOperation = `lighter`
  let grad = ctx.createRadialGradient(x, y, 0, x, y, radius)
  grad.addColorStop(0, hex_rgba(hex, alpha))
  grad.addColorStop(0.45, hex_rgba(hex, alpha * 0.4))
  grad.addColorStop(1, hex_rgba(hex, 0))
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

// Draw a tapered glowing streak behind a fast-moving projectile
function draw_streak(ctx, x1, y1, x2, y2, width, hex, alpha) {
  ctx.save()
  ctx.globalCompositeOperation = `lighter`
  let grad = ctx.createLinearGradient(x1, y1, x2, y2)
  grad.addColorStop(0, hex_rgba(hex, 0))
  grad.addColorStop(1, hex_rgba(hex, alpha))
  ctx.strokeStyle = grad
  ctx.lineWidth = width
  ctx.lineCap = `round`
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.stroke()
  ctx.restore()
}

// Draw the player's ship with a gentle hover bob and flickering engine plume
function draw_preview_ship(ctx, x, y, angle_deg, t, skull = false) {
  let bob = Math.sin(t * 2.6) * 2.2
  let sy = y + bob
  let rad = ((angle_deg - 90) * Math.PI) / 180
  let fx = Math.cos(rad)
  let fy = Math.sin(rad)
  let plume_len = 22 + (5 * Math.sin(t * 28))
  let tail_x = x - (fx * 18)
  let tail_y = sy - (fy * 18)

  if (skull) {
    let pulse = 0.24 + (0.1 * Math.sin(t * 5))
    draw_glow(ctx, x, sy, 42, `#f7869d`, pulse)
  }

  draw_streak(
    ctx,
    tail_x - (fx * plume_len),
    tail_y - (fy * plume_len),
    tail_x,
    tail_y,
    5,
    skull ? `#f7869d` : `#5ee1f5`,
    0.55,
  )

  draw_glow(ctx, tail_x, tail_y, 12, skull ? `#f7869d` : `#5ee1f5`, 0.4)
  let model = App.preview_ship_model()
  let ship_img = preview_sprites.get(`ship_${model}`)
  draw_sprite(ctx, ship_img, x, sy, 44, 44, angle_deg, 1)
  return sy
}

// Dispatch to the visual demonstration matching the selected laser
function draw_laser_scene(ctx, type, t) {
  if (type === `single`) {
    draw_scene_linear(ctx, t, {
      color: `original`,
      glow: `#ff6b6b`,
      period: 0.65,
      count: 3,
      speed: 250,
      size: 32,
      offsets: [{dy: 0, angle: 0, delay: 0}],
    })
  }
  else if (type === `double`) {
    draw_scene_linear(ctx, t, {
      color: `original`,
      glow: `#ff6b6b`,
      period: 0.65,
      count: 3,
      speed: 250,
      size: 30,
      offsets: [{dy: -13, angle: 0, delay: 0}, {dy: 13, angle: 0, delay: 0}],
    })
  }
  else if (type === `triple`) {
    draw_scene_linear(ctx, t, {
      color: `yellow`,
      glow: `#fde047`,
      period: 1.15,
      count: 2,
      speed: 340,
      size: 34,
      offsets: [
        {dy: 0, angle: 0, delay: 0},
        {dy: 0, angle: 0, delay: 0.135},
        {dy: 0, angle: 0, delay: 0.27},
      ],
    })
  }
  else if (type === `quad`) {
    draw_scene_linear(ctx, t, {
      color: `green`,
      glow: `#4ade80`,
      period: 0.85,
      count: 3,
      speed: 255,
      size: 30,
      offsets: [
        {dy: -12, angle: 0, delay: 0},
        {dy: 12, angle: 0, delay: 0},
        {dy: -12, angle: -15, delay: 0},
        {dy: 12, angle: 15, delay: 0},
      ],
    })
  }
  else if (type === `big`) {
    draw_scene_big(ctx, t)
  }
  else if (type === `ripple`) {
    draw_scene_ripple(ctx, t)
  }
  else if (type === `bomb`) {
    draw_scene_bomb(ctx, t)
  }
  else if (type === `mirror`) {
    draw_scene_mirror(ctx, t)
  }
  else if (type === `freeze`) {
    draw_scene_freeze(ctx, t)
  }
  else if (type === `confusion`) {
    draw_scene_confusion(ctx, t)
  }
  else if (type === `flame`) {
    draw_scene_flame(ctx, t)
  }
  else if (type === `mines`) {
    draw_scene_mines(ctx, t)
  }
  else if (type === `blade`) {
    draw_scene_blade(ctx, t)
  }
  else if (type === `spores`) {
    draw_scene_spores(ctx, t)
  }
  else if (type === `charge`) {
    draw_scene_charge(ctx, t)
  }
  else if (type === `skull`) {
    draw_scene_skull(ctx, t)
  }
}

// Standard forward-firing bolt volleys (single, double, triple, quad)
function draw_scene_linear(ctx, t, cfg) {
  let ship_x = 84
  let sy = draw_preview_ship(ctx, ship_x, ACTION_Y, 90, t)
  let sprite = App.get_tinted_preview_sprite(`laser_1`, cfg.color)

  for (let i = 0; i < cfg.count; i++) {
    let base_age = (t + (i * cfg.period)) % (cfg.period * cfg.count)

    for (let o of cfg.offsets) {
      let age = base_age - o.delay

      if (age < 0) {
        continue
      }

      let dist = age * cfg.speed
      let rad = (o.angle * Math.PI) / 180
      let sx = ship_x + 22
      let x = sx + (Math.cos(rad) * dist)
      let y = sy + o.dy + (Math.sin(rad) * dist)

      if ((x > (PREVIEW_W + 40)) || (y < -30) || (y > (PREVIEW_H + 30))) {
        continue
      }

      let fade = Math.min(1, Math.max(0, (PREVIEW_W - x + 30) / 80))
      let tail = Math.min(dist, 46)
      draw_streak(ctx, x - (Math.cos(rad) * tail), y - (Math.sin(rad) * tail), x, y, 3, cfg.glow, 0.35 * fade)
      draw_sprite(ctx, sprite, x, y, cfg.size, cfg.size, 90 + o.angle, fade)

      if (age < 0.09) {
        draw_glow(ctx, sx, sy + o.dy, 18, cfg.glow, (1 - (age / 0.09)) * 0.7)
      }
    }
  }
}

// Heavy red warhead with exhaust ribbon and a subtle 2x growth-ring flash downrange
function draw_scene_big(ctx, t) {
  let ship_x = 84
  let sy = draw_preview_ship(ctx, ship_x, ACTION_Y, 90, t)
  let sprite = App.get_tinted_preview_sprite(`big_1`, `red`)
  let period = 1.25

  for (let i = 0; i < 2; i++) {
    let age = (t + (i * period)) % (period * 2)
    let x = ship_x + 26 + (age * 220)

    if (x > (PREVIEW_W + 40)) {
      continue
    }

    let fade = Math.min(1, Math.max(0, (PREVIEW_W - x + 25) / 70))
    draw_streak(ctx, x - 56, sy, x - 8, sy, 6, `#ff8c42`, 0.45 * fade)
    draw_glow(ctx, x - 14, sy, 22, `#ff5c6c`, 0.35 * fade)
    draw_sprite(ctx, sprite, x, sy, 46, 46, 90, fade)

    // Subtle concentric scale rings ripple outward around mid-flight to hint at 2x growth
    let ring_p = (age % 0.7) / 0.7
    ctx.save()
    ctx.strokeStyle = hex_rgba(`#ff5c6c`, (1 - ring_p) * 0.25 * fade)
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.arc(x, sy, 14 + (ring_p * 26), 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }
}

// Dual opposing gentle blooming sinusoidal streams with long silky wakes
function draw_scene_ripple(ctx, t) {
  let ship_x = 84
  let sy = draw_preview_ship(ctx, ship_x, ACTION_Y, 90, t)
  let sprite = App.get_tinted_preview_sprite(`laser_1`, `orange`)
  let start_x = ship_x + 24
  let wave_k = (Math.PI * 2) / 122

  // Gentle, slower, longer blooming double-helix matching the live game's ripple curve
  let wave_at = (dx, mode) => {
    let p = Math.min(1, Math.max(0, dx / 256))
    let ease = p * p * (3 - (2 * p))
    let amp = 7 + (6 * ease)
    return sy + (mode * amp * Math.sin(dx * wave_k))
  }

  // Faint ribbon lines trace both opposing sine waves so the double helix reads instantly
  for (let mode of [-1, 1]) {
    ctx.save()
    ctx.strokeStyle = hex_rgba(`#fb923c`, 0.16)
    ctx.lineWidth = 1.3
    ctx.beginPath()

    for (let dx = 0; dx <= 360; dx += 4) {
      let wy = wave_at(dx, mode)

      if (dx === 0) {
        ctx.moveTo(start_x + dx, wy)
      }
      else {
        ctx.lineTo(start_x + dx, wy)
      }
    }

    ctx.stroke()
    ctx.restore()
  }

  let period = 1.25
  let stagger = [0, 0.183]

  for (let wave = 0; wave < 2; wave++) {
    let base_age = (t + (wave * period)) % (period * 2)

    for (let delay of stagger) {
      let age = base_age - delay

      if (age < 0) {
        continue
      }

      let dx = age * 192

      if (dx > 380) {
        continue
      }

      let fade = Math.min(1, Math.max(0, (380 - dx) / 70))

      for (let mode of [-1, 1]) {
        let wy = wave_at(dx, mode)
        let prev_dx = Math.max(0, dx - 2)
        let slope = (wy - wave_at(prev_dx, mode)) / Math.max(0.001, dx - prev_dx)
        let tilt = (Math.atan(slope) * 180) / Math.PI

        // Long silky orange wake ribbon trailing along the gentle sine curve
        for (let k = 1; k <= 10; k++) {
          let tdx = dx - (k * 6)

          if (tdx < 0) {
            break
          }

          let twy = wave_at(tdx, mode)
          let tf = (1 - (k / 11)) * fade
          draw_glow(ctx, start_x + tdx, twy, 8 * (1 - (k * 0.08)), `#ff8c2b`, 0.28 * tf)
        }

        draw_glow(ctx, start_x + dx, wy, 12, `#fb923c`, 0.34 * fade)
        draw_sprite(ctx, sprite, start_x + dx, wy, 26, 26, 90 + tilt, fade)
      }
    }
  }
}

// Heavy magenta shell that travels across and detonates into an expanding shockwave
function draw_scene_bomb(ctx, t) {
  let ship_x = 84
  let sy = draw_preview_ship(ctx, ship_x, ACTION_Y, 90, t)
  let sprite = App.get_tinted_preview_sprite(`laser_1`, `magenta`)
  let period = 1.8
  let p = (t % period) / period
  let blast_x = 344

  if (p < 0.58) {
    let flight = p / 0.58
    let x = ship_x + 26 + (flight * (blast_x - ship_x - 26))
    let pulse = 1 + (0.08 * Math.sin(t * 24))
    draw_streak(ctx, x - 52, sy, x, sy, 5, `#f064ff`, 0.42)
    draw_glow(ctx, x, sy, 28 * pulse, `#f064ff`, 0.45)
    draw_sprite(ctx, sprite, x, sy, 50 * pulse, 50 * pulse, 90, 1)
  }
  else {
    let bp = (p - 0.58) / 0.42
    let ease = 1 - Math.pow(1 - bp, 3)
    let fade = 1 - bp
    draw_glow(ctx, blast_x, sy, 18 + (ease * 74), `#f064ff`, 0.85 * fade)
    draw_glow(ctx, blast_x, sy, 10 + (ease * 30), `#ffffff`, 0.7 * fade)

    ctx.save()
    ctx.strokeStyle = hex_rgba(`#f064ff`, 0.85 * fade)
    ctx.lineWidth = 2.5 * (1 - (bp * 0.6))
    ctx.beginPath()
    ctx.arc(blast_x, sy, 12 + (ease * 64), 0, Math.PI * 2)
    ctx.stroke()

    ctx.strokeStyle = hex_rgba(`#ffffff`, 0.55 * fade)
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.arc(blast_x, sy, 6 + (ease * 42), 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()

    // Radial plasma sparks flung out from the detonation
    for (let k = 0; k < 10; k++) {
      let ang = (k / 10) * Math.PI * 2 + 0.3
      let r = 10 + (ease * (46 + ((k % 3) * 14)))
      let px = blast_x + (Math.cos(ang) * r)
      let py = sy + (Math.sin(ang) * r)
      ctx.fillStyle = hex_rgba(k % 2 === 0 ? `#ffffff` : `#f064ff`, fade * 0.9)
      ctx.beginPath()
      ctx.arc(px, py, 1.8 * fade + 0.6, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

// Centered ship firing oversized yellow bolts simultaneously forward and backward
function draw_scene_mirror(ctx, t) {
  let ship_x = PREVIEW_W / 2
  let sy = draw_preview_ship(ctx, ship_x, ACTION_Y, 90, t)
  let sprite = App.get_tinted_preview_sprite(`laser_1`, `yellow`)
  let period = 0.82

  for (let i = 0; i < 2; i++) {
    let age = (t + (i * period)) % (period * 2)
    let dist = age * 210

    if (dist > 250) {
      continue
    }

    let fade = Math.min(1, Math.max(0, (250 - dist) / 60))

    for (let dir of [-1, 1]) {
      let x = ship_x + (dir * (24 + dist))
      let angle = dir === 1 ? 90 : 270
      draw_streak(ctx, x - (dir * Math.min(dist, 44)), sy, x, sy, 4, `#fde047`, 0.35 * fade)
      draw_glow(ctx, x, sy, 22, `#fde047`, 0.32 * fade)
      draw_sprite(ctx, sprite, x, sy, 46, 46, angle, fade)
    }

    if (age < 0.1) {
      let flash = (1 - (age / 0.1)) * 0.65
      draw_glow(ctx, ship_x + 24, sy, 18, `#fde047`, flash)
      draw_glow(ctx, ship_x - 24, sy, 18, `#fde047`, flash)
    }
  }
}

// Wide icy cyan bolt with drifting diamond frost crystals in its wake
function draw_scene_freeze(ctx, t) {
  let ship_x = 84
  let sy = draw_preview_ship(ctx, ship_x, ACTION_Y, 90, t)
  let sprite = App.get_tinted_preview_sprite(`laser_1`, `cyan`)
  let period = 0.85

  for (let i = 0; i < 2; i++) {
    let age = (t + (i * period)) % (period * 2)
    let x = ship_x + 26 + (age * 225)

    if (x > (PREVIEW_W + 40)) {
      continue
    }

    let fade = Math.min(1, Math.max(0, (PREVIEW_W - x + 30) / 70))
    draw_streak(ctx, x - 62, sy, x, sy, 5, `#5ee1f5`, 0.42 * fade)
    draw_glow(ctx, x, sy, 28, `#5ee1f5`, 0.4 * fade)
    draw_sprite(ctx, sprite, x, sy, 48, 48, 90, fade)

    // Drifting crystalline frost motes trailing behind the cryo beam
    for (let k = 0; k < 6; k++) {
      let back = 18 + (k * 16)
      let drift_y = Math.sin((t * 4) + (k * 2.1) + i) * (8 + (k * 2.2))
      let fx = x - back
      let fy = sy + drift_y
      let cf = Math.max(0, 1 - (k / 6)) * fade

      if (fx < (ship_x + 18)) {
        continue
      }

      ctx.save()
      ctx.translate(fx, fy)
      ctx.rotate(t * 1.5 + k)
      ctx.fillStyle = hex_rgba(`#a5f3fc`, cf * 0.75)
      ctx.beginPath()
      ctx.moveTo(0, -3.2)
      ctx.lineTo(2.4, 0)
      ctx.lineTo(0, 3.2)
      ctx.lineTo(-2.4, 0)
      ctx.closePath()
      ctx.fill()
      ctx.restore()
    }
  }
}

// Color-cycling RGB bolt (exact 200ms cycle) with wobbling prismatic rings
function draw_scene_confusion(ctx, t) {
  let ship_x = 84
  let sy = draw_preview_ship(ctx, ship_x, ACTION_Y, 90, t)
  let cycle = [`red`, `green`, `blue`]
  let hexes = [`#ff5c6c`, `#4ade80`, `#60a5fa`]
  let step = Math.floor((t * 1000) / CONFUSION_CYCLE_MS) % 3
  let sprite = App.get_tinted_preview_sprite(`laser_1`, cycle[step])
  let glow_hex = hexes[step]
  let period = 0.75

  for (let i = 0; i < 2; i++) {
    let age = (t + (i * period)) % (period * 2)
    let x = ship_x + 26 + (age * 225)

    if (x > (PREVIEW_W + 40)) {
      continue
    }

    let fade = Math.min(1, Math.max(0, (PREVIEW_W - x + 30) / 70))

    // Wobbling prismatic rings behind the bolt hint at scrambled steering
    for (let k = 1; k <= 4; k++) {
      let rx = x - (k * 22)

      if (rx < (ship_x + 20)) {
        continue
      }

      let ry = sy + (Math.sin((t * 7) + (k * 1.5)) * 6)
      let rc = hexes[(step + k) % 3]
      ctx.save()
      ctx.strokeStyle = hex_rgba(rc, (1 - (k / 5)) * 0.55 * fade)
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.ellipse(rx, ry, 5, 11 + (k * 2), 0, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }

    draw_glow(ctx, x, sy, 28, glow_hex, 0.45 * fade)
    draw_sprite(ctx, sprite, x, sy, 48, 48, 90, fade)
  }
}

// Continuous roaring 6-frame flamethrower jet with layered flicker and embers
function draw_scene_flame(ctx, t) {
  let ship_x = 96
  let sy = draw_preview_ship(ctx, ship_x, ACTION_Y, 90, t)
  let frame = (Math.floor(t * FLAME_FPS) % 6) + 1
  let sprite = preview_sprites.get(`flame_${frame}`)

  // Match Laser.prototype.flame_flicker breathing cadence
  let len_f = 0.92 + (0.06 * Math.sin(t * 11)) + (0.04 * Math.sin(t * 27.3))
  let wid_f = 1 + (0.05 * Math.sin(t * 17.1)) + (0.03 * Math.sin(t * 31.7))
  let alpha = 0.88 + (0.08 * Math.sin(t * 23.9)) + (0.04 * Math.sin(t * 41.3))
  let flame_h = 188 * len_f
  let flame_w = 48 * wid_f
  let nose_x = ship_x + 19

  draw_glow(ctx, nose_x + (flame_h * 0.32), sy, 70, `#ff6b1a`, 0.34)
  draw_glow(ctx, nose_x + 12, sy, 24, `#ffd060`, 0.5)
  draw_sprite(ctx, sprite, nose_x + (flame_h / 2), sy, flame_w, flame_h, 90, alpha)

  // Glowing embers streaming off the tip of the jet
  for (let k = 0; k < 14; k++) {
    let ep = ((t * 1.15) + (k / 14)) % 1
    let ex = nose_x + 30 + (ep * 285)
    let spread = Math.sin((k * 4.7) + (ep * 6)) * (6 + (ep * 22))
    let ef = Math.sin(ep * Math.PI)
    ctx.fillStyle = hex_rgba(k % 2 === 0 ? `#ffd060` : `#ff6b1a`, ef * 0.85)
    ctx.beginPath()
    ctx.arc(ex, sy + spread, 1.3 + ((1 - ep) * 1.6), 0, Math.PI * 2)
    ctx.fill()
  }
}

// Deployed field of gently bobbing proximity mines with pulsing danger rings
function draw_scene_mines(ctx, t) {
  let ship_x = 88
  draw_preview_ship(ctx, ship_x, ACTION_Y, 76, t)
  let sprite = preview_sprites.get(`mine`)

  let spots = [
    {x: 192, y: 70, phase: 0.0},
    {x: 266, y: 112, phase: 0.32},
    {x: 340, y: 74, phase: 0.64},
    {x: 406, y: 106, phase: 0.92},
  ]

  for (let spot of spots) {
    let bob_y = spot.y + (Math.sin((t * 2) + (spot.phase * 6)) * 3.5)
    let pulse = (t * 0.75 + spot.phase) % 1
    ctx.save()
    ctx.strokeStyle = hex_rgba(`#f87171`, (1 - pulse) * 0.45)
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.arc(spot.x, bob_y, 16 + (pulse * 22), 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()

    draw_glow(ctx, spot.x, bob_y, 20, `#ff3a2a`, 0.25 + (0.15 * Math.sin((t * 5) + spot.phase * 6)))
    draw_sprite(ctx, sprite, spot.x, bob_y, 34, 34, (t * 14) + (spot.phase * 90), 1)
  }
}

// Centered ship surrounded by the 3-blade spinning triangle and a deflected enemy shot
function draw_scene_blade(ctx, t) {
  let cx = PREVIEW_W / 2
  let cy = ACTION_Y
  let sy = draw_preview_ship(ctx, cx, cy, 90, t)
  let sprite = App.get_tinted_preview_sprite(`laser_1`, `gray`)
  let spin = (t * 240) % 360

  // Subtle deflective shield halo around the spinning triangle
  ctx.save()
  ctx.strokeStyle = hex_rgba(`#cbd5e1`, 0.2)
  ctx.setLineDash([6, 6])
  ctx.lineDashOffset = -t * 36
  ctx.lineWidth = 1.4
  ctx.beginPath()
  ctx.arc(cx, sy, 62, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()

  // Exact equilateral triangle geometry from App.blade_layout
  for (let index = 1; index <= 3; index++) {
    let spot = App.blade_layout
      ? App.blade_layout(cx, sy, 28, spin, index)
      : fallback_blade_spot(cx, sy, 28, spin, index)

    draw_glow(ctx, spot.x, spot.y, 24, `#cbd5e1`, 0.22)
    draw_sprite(ctx, sprite, spot.x, spot.y, 52, 52, spot.rotation, 0.95)
  }

  // Incoming red bolt that bounces cleanly off the spinning shield to illustrate reflection
  let rp = (t % 1.6) / 1.6
  let hit_x = cx + 62
  let hit_y = sy - 10
  let enemy_bolt = preview_sprites.get(`laser_1`)

  if (rp < 0.45) {
    let f = rp / 0.45
    let bx = (PREVIEW_W - 20) - (f * (PREVIEW_W - 20 - hit_x))
    let by = sy - 24 + (f * 14)
    draw_streak(ctx, bx + 28, by - 4, bx, by, 2.5, `#ff6b6b`, 0.4)
    draw_sprite(ctx, enemy_bolt, bx, by, 24, 24, 262, 0.9)
  }
  else {
    let f = (rp - 0.45) / 0.55
    let bx = hit_x + (f * 155)
    let by = hit_y - (f * 78)
    let fade = 1 - f
    draw_streak(ctx, bx - 26, by + 13, bx, by, 2.5, `#5ee1f5`, 0.45 * fade)
    draw_sprite(ctx, enemy_bolt, bx, by, 24, 24, 63, fade)

    if (f < 0.25) {
      draw_glow(ctx, hit_x, hit_y, 24, `#5ee1f5`, (1 - (f / 0.25)) * 0.85)
    }
  }
}

// 3 pulsing bioluminescent spore orbs surging out in smooth curves with bio-mist and pollen motes
function draw_scene_spores(ctx, t) {
  let ship_x = 84
  let sy = draw_preview_ship(ctx, ship_x, ACTION_Y, 90, t)
  let period = 1.25
  let mote_colors = [`#d9f99d`, `#5eead4`, `#7dd3fc`, `#a7f3d0`]
  let orbs = [
    {angle: -18, spin: 280, wob_f: 5.0, wob_a: 10, lead: 0, frame_off: 0, seed: 1.1},
    {angle: 0, spin: -240, wob_f: 4.5, wob_a: 9, lead: 10, frame_off: 2, seed: 3.4},
    {angle: 18, spin: 300, wob_f: 5.5, wob_a: 10, lead: 0, frame_off: 4, seed: 5.8},
  ]

  // Distance traveled with the early launch surge matching App.step_spore
  let travel = (age) => (age * 245) + (38 * (1 - Math.exp(-age * 5.2)))

  for (let volley = 0; volley < 2; volley++) {
    let age = (t + (volley * period)) % (period * 2)

    // Brief bioluminescent nose puff right when each volley launches
    if (age < 0.22) {
      let mf = 1 - (age / 0.22)
      draw_glow(ctx, ship_x + 24, sy, 18 + (age * 60), `#5eead4`, 0.42 * mf)
    }

    for (let s of orbs) {
      let dist = travel(age) + s.lead

      if (dist > 395) {
        continue
      }

      let rad = (s.angle * Math.PI) / 180
      let perp_x = -Math.sin(rad)
      let perp_y = Math.cos(rad)
      let sway = Math.sin((age * s.wob_f) + s.seed) * s.wob_a * Math.min(1, age * 2.5)
      let x = ship_x + 24 + (Math.cos(rad) * dist) + (perp_x * sway)
      let y = sy + (Math.sin(rad) * dist) + (perp_y * sway)
      let fade = Math.min(1, Math.max(0, (395 - dist) / 70))

      // Drifting bioluminescent mist puffs and floating pollen motes behind each orb
      for (let d = 1; d <= 5; d++) {
        let pa = Math.max(0, age - (d * 0.055))
        let pd = travel(pa) + s.lead
        let psway = Math.sin((pa * s.wob_f) + s.seed) * s.wob_a * Math.min(1, pa * 2.5)
        let px = ship_x + 24 + (Math.cos(rad) * pd) + (perp_x * psway)
        let py = sy + (Math.sin(rad) * pd) + (perp_y * psway)
        let trail_fade = (1 - (d / 6)) * fade

        if (d <= 3) {
          draw_glow(ctx, px, py, 14 - (d * 2.2), `#2dd4bf`, 0.24 * trail_fade)
        }

        let spread_ang = (d * 2.3) + s.seed + (age * 1.4)
        let spread_r = 4 + (d * 2.4)
        let mx = px + (Math.cos(spread_ang) * spread_r)
        let my = py + (Math.sin(spread_ang) * spread_r)
        let shimmer = 0.68 + (0.32 * Math.sin((t * 10) + d + s.seed))
        let color = mote_colors[(d + s.frame_off) % mote_colors.length]
        ctx.fillStyle = hex_rgba(color, 0.75 * trail_fade * shimmer)
        ctx.beginPath()
        ctx.arc(mx, my, 2.1 - (d * 0.2), 0, Math.PI * 2)
        ctx.fill()
      }

      // Organic squish-breathe and spawn bloom matching Laser.prototype.spore_pulse
      let bloom = Math.min(1, age / 0.16)
      let grow = 1 - Math.pow(1 - bloom, 3)
      let pop = bloom < 1 ? (0.45 + (0.55 * grow)) * (1 + (0.12 * Math.sin(bloom * Math.PI))) : 1
      let breathe = 1 + (0.045 * Math.sin((t * 5.4) + s.seed))
      let squish = 0.04 * Math.sin((t * 8.7) + s.seed + 1.1)
      let w = 36 * pop * (breathe + squish)
      let h = 36 * pop * (breathe - squish)
      let frame = ((Math.floor(t * SPORE_FPS) + s.frame_off) % 6) + 1
      let sprite = preview_sprites.get(`spore_${frame}`)
      draw_glow(ctx, x, y, 20 * pop, `#2dd4bf`, 0.34 * fade)
      draw_sprite(ctx, sprite, x, y, w, h, (age * s.spin) % 360, fade)
    }
  }
}

// Two-phase charge: gathering energy at the nose, then releasing a blue plasma comet
function draw_scene_charge(ctx, t) {
  let ship_x = 88
  let sy = draw_preview_ship(ctx, ship_x, ACTION_Y, 90, t)
  let sprite = App.get_tinted_preview_sprite(`charge_2`, `blue`)
  let period = 2.2
  let p = (t % period) / period
  let nose_x = ship_x + 26

  if (p < 0.42) {
    let cp = p / 0.42
    draw_glow(ctx, nose_x, sy, 10 + (cp * 32), `#60a5fa`, 0.25 + (cp * 0.65))
    draw_glow(ctx, nose_x, sy, 4 + (cp * 12), `#ffffff`, 0.35 + (cp * 0.6))

    // Converging energy sparks drawn into the nose capacitor
    for (let k = 0; k < 8; k++) {
      let ang = (k / 8) * Math.PI * 2 + (cp * 2.2)
      let dist = (1 - cp) * 44
      let px = nose_x + (Math.cos(ang) * dist)
      let py = sy + (Math.sin(ang) * dist)
      ctx.fillStyle = hex_rgba(`#93c5fd`, 0.25 + (cp * 0.75))
      ctx.beginPath()
      ctx.arc(px, py, 1.8, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  else {
    let fp = (p - 0.42) / 0.58
    let x = nose_x + (fp * 400)
    let fade = Math.min(1, Math.max(0, (1 - fp) / 0.18))
    draw_streak(ctx, x - 90, sy, x, sy, 9, `#60a5fa`, 0.55 * fade)
    draw_streak(ctx, x - 55, sy, x, sy, 4, `#ffffff`, 0.65 * fade)
    draw_glow(ctx, x, sy, 36, `#60a5fa`, 0.55 * fade)
    draw_sprite(ctx, sprite, x, sy, 48, 48, 90, fade)

    if (fp < 0.14) {
      draw_glow(ctx, nose_x, sy, 34, `#93c5fd`, (1 - (fp / 0.14)) * 0.8)
    }
  }
}

// Crimson-aura ship launching the triple fan of incandescent white skull comets
function draw_scene_skull(ctx, t) {
  let ship_x = 84
  let sy = draw_preview_ship(ctx, ship_x, ACTION_Y, 90, t, true)
  let sprite = App.get_tinted_preview_sprite(`charge_2`, `white`)
  let period = 1.0
  let angles = [-15, 0, 15]

  for (let i = 0; i < 2; i++) {
    let age = (t + (i * period)) % (period * 2)
    let dist = age * 235

    if (dist > 410) {
      continue
    }

    let fade = Math.min(1, Math.max(0, (410 - dist) / 70))

    for (let ang of angles) {
      let rad = (ang * Math.PI) / 180
      let sx = ship_x + 24
      let x = sx + (Math.cos(rad) * dist)
      let y = sy + (Math.sin(rad) * dist)
      let tail = Math.min(dist, 58)
      draw_streak(ctx, x - (Math.cos(rad) * tail), y - (Math.sin(rad) * tail), x, y, 5, `#f7869d`, 0.32 * fade)
      draw_streak(ctx, x - (Math.cos(rad) * (tail * 0.6)), y - (Math.sin(rad) * (tail * 0.6)), x, y, 2.5, `#ffffff`, 0.55 * fade)
      draw_glow(ctx, x, y, 26, `#ffffff`, 0.4 * fade)
      draw_sprite(ctx, sprite, x, y, 42, 42, 90 + ang, fade)
    }

    if (age < 0.12) {
      draw_glow(ctx, ship_x + 24, sy, 28, `#f7869d`, (1 - (age / 0.12)) * 0.7)
    }
  }
}

// Fallback triangle layout when running without shared.js loaded
function fallback_blade_spot(cx, cy, width, spin, index) {
  let ang = ((spin + ((index - 1) * 120)) * Math.PI) / 180
  let r = width * 1.4

  return {
    x: cx + (Math.sin(ang) * r),
    y: cy - (Math.cos(ang) * r),
    rotation: (spin + ((index - 1) * 120) + 90) % 360,
  }
}

// Convert a #rrggbb hex string into an rgba() CSS string
function hex_rgba(hex, alpha) {
  let clean = hex.replace(`#`, ``)
  let r = parseInt(clean.slice(0, 2), 16)
  let g = parseInt(clean.slice(2, 4), 16)
  let b = parseInt(clean.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`
}
