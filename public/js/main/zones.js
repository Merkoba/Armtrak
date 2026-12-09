const SAFE_ZONE_DELAY = 30 * App.SECOND

// Raster size of the safe zone SVGs (shown at safe_zone_width world units)
const SAFE_ZONE_RASTER = 768

App.show_safe_zone = () => {
  // 1. Get predefined dimensions
  let image_height = App.vars.safe_zone_height
  let stage_centerX = App.vars.bg_width / 2
  let stage_centerY = App.vars.bg_height / 2
  let radius = image_height / 2
  let color = App.get_safe_zone_color()

  // 2. Create the circle
  let circle_radius = radius + App.vars.safe_zone_border

  let circle = new PIXI.Graphics()

  // The circle's registration point is its center (0, 0)
  circle.circle(0, 0, circle_radius).fill(color)

  // 3. Position the circle's center directly at the stage's center
  circle.x = stage_centerX
  circle.y = stage_centerY
  App.safe_zone_border = circle
  App.safe_zone_border_radius = circle_radius
  App.safe_zone_radius = radius + circle_radius
  App.safe_zone_center = {x: stage_centerX, y: stage_centerY}
  App.add_to_stage(App.safe_zone_border, `zone`)

  // 4. Create the image, centered on the stage. It stays empty until its texture loads
  App.safe_zone_num = App.get_safe_zone_day()
  App.safe_zone = new PIXI.Sprite()
  App.safe_zone.anchor.set(0.5)
  App.safe_zone.x = stage_centerX
  App.safe_zone.y = stage_centerY
  App.add_to_stage(App.safe_zone, `zone`)
  App.preload_safe_zone()
  App.update_safe_zone_image()
}

// Each weekday (UTC) has its own safe zone: 1 = Sunday .. 7 = Saturday
App.get_safe_zone_day = () => {
  return new Date().getUTCDay() + 1
}

// Image for the current day and lock state
App.get_safe_zone_src = (locked = App.safe_zone_locked) => {
  let suffix = locked ? `_locked` : ``
  return `/img/zones/safe_zone_${App.safe_zone_num}${suffix}.svg`
}

// Texture loads by image path, shared by every request for the same image
App.safe_zone_textures = {}

App.get_safe_zone_texture = (src) => {
  if (!App.safe_zone_textures[src]) {
    App.safe_zone_textures[src] = App.load_svg_texture(src, SAFE_ZONE_RASTER)
  }

  return App.safe_zone_textures[src]
}

// Load both lock variants of today's zone so toggling the lock swaps instantly
App.preload_safe_zone = () => {
  for (let locked of [false, true]) {
    App.get_safe_zone_texture(App.get_safe_zone_src(locked)).catch(() => {
      // Reported when it's actually displayed
    })
  }
}

// Show the image for the current day and lock state
App.update_safe_zone_image = async () => {
  if (!App.safe_zone) {
    return
  }

  let src = App.get_safe_zone_src()
  let texture

  try {
    texture = await App.get_safe_zone_texture(src)
  }
  catch (error) {
    console.error(`💥 Failed to load the safe zone image:`, error)
    return
  }

  // The day or lock state changed while loading, a newer call handles it
  if (src !== App.get_safe_zone_src()) {
    return
  }

  App.safe_zone.texture = texture
  App.safe_zone.width = App.vars.safe_zone_width
  App.safe_zone.height = App.vars.safe_zone_height
}

App.change_safe_zone = () => {
  let num = App.get_safe_zone_day()

  if (App.safe_zone_num === num) {
    return
  }

  App.safe_zone_num = num
  App.preload_safe_zone()
  App.update_safe_zone_image()
}

App.on_laser_hit_safe_zone = (data) => {
  // Flames and blades stay alive on the server, removing them here
  // made them flicker and replay their fire sound on the next update
  if (![`flame`, `blade`].includes(data.laser.type)) {
    App.remove_laser(data.laser.id)
  }

  App.safe_zone_locked = data.locked
  App.update_safe_zone_color()
}

App.update_safe_zone_color = () => {
  let color = App.get_safe_zone_color()

  if (App.safe_zone_border) {
    let radius = App.safe_zone_border_radius
    App.safe_zone_border.clear().circle(0, 0, radius).fill(color)
  }

  App.update_safe_zone_image()
}

App.get_safe_zone_color = () => {
  let color

  if (App.safe_zone_locked) {
    color = `#FF6666`
  }
  else {
    color = `#66FF66`
  }

  return color
}

App.start_safe_zone_loop = () => {
  App.change_safe_zone()

  setInterval(() => {
    App.change_safe_zone()
  }, SAFE_ZONE_DELAY)
}