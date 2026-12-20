const DRAG_LOCK = App.SECOND

// A press that moves less than this many CSS pixels is a click, not a camera drag
const CLICK_SLOP = 5

// Cap the backing-store resolution so huge HiDPI screens don't tank the frame rate
const MAX_PIXEL_RATIO = 2

// Zoom limits: how many world units can be visible horizontally
App.min_view_width = 100
App.max_view_width = 1000

App.create_stage = async () => {
  // Visible world area in world units (zoom changes it). The height follows the canvas aspect ratio
  App.view = {
    width: App.vars.canvas_width,
    height: App.vars.canvas_width / App.canvas_aspect_ratio,
  }

  App.resize_stage()

  // Re-fit the canvas when the footer wraps or unwraps (labels change length without a window resize)
  new ResizeObserver(() => {
    App.resize_stage()
  }).observe(DOM.el(`#stats`))

  // WebGL renderer drawing into the existing canvas. Pixel ratio is handled by apply_view,
  // and the canvas stays transparent so its CSS background shows through.
  // Pixi's GC frees textures unused for a minute, so culled images and rare sprites (explosions)
  // got re-uploaded with a hitch when they came back. Everything here is bounded and
  // freed manually (placed images), so keep it all resident instead
  App.renderer = await PIXI.autoDetectRenderer({
    canvas: DOM.el(`#canvas`),
    backgroundAlpha: 0,
    antialias: true,
    resolution: 1,
    autoDensity: false,
    gcActive: false,

    // Input uses DOM events, so Pixi's own pointer handling would only add work
    eventFeatures: {move: false, globalMove: false, click: false, wheel: false},
  })

  App.watch_context()
  App.upload_sheets()

  // The stage is the world container. Its pivot is the camera position, its scale is the zoom
  App.stage = new PIXI.Container()
  App.apply_view()
  let star_field = new PIXI.Graphics()
  let star_small_radius_min = 1
  let star_small_radius_var = 2
  App.star_layer = new PIXI.Container()
  App.image_layer = new PIXI.Container()
  App.badge_layer = new PIXI.Container()
  App.zone_layer = new PIXI.Container()
  App.warp_layer_image = new PIXI.Container()
  App.warp_layer_fill = new PIXI.Container()
  App.trail_layer = new PIXI.Container()
  App.ship_layer = new PIXI.Container()
  App.laser_layer = new PIXI.Container()
  App.explosion_layer = new PIXI.Container()

  App.stage.addChild(
    App.star_layer,
    App.image_layer,
    App.badge_layer,
    App.zone_layer,
    App.warp_layer_fill,
    App.warp_layer_image,
    App.trail_layer,
    App.ship_layer,
    App.laser_layer,
    App.explosion_layer,
  )

  let rng = new App.SeededRNG(App.vars.starseed)
  let star_colors = [`white`, `grey`]
  let stars_by_color = star_colors.map(() => [])

  // Generate every star in the seeded order so the field stays the same.
  // Color type 2 has no color and was never drawn, but still consumes its random values
  for (let i = 0; i < App.vars.num_stars; i++) {
    let radius = star_small_radius_min + (rng.random() * star_small_radius_var)
    let color_type = Math.round(rng.random() * 2)

    let star = {
      x: rng.random() * App.vars.bg_width,
      y: rng.random() * App.vars.bg_height,
      radius,
      points: 5 + Math.round(rng.random() * 2),
      rotation: rng.random() * 360,
    }

    if (color_type < star_colors.length) {
      stars_by_color[color_type].push(star)
    }
  }

  // The field is built into GPU geometry once, one fill per color.
  // Inner radius is 10% of the outer one (the old 0.9 pointyness)
  for (let [i, color] of star_colors.entries()) {
    for (let star of stars_by_color[i]) {
      let rotation = App.to_radians(star.rotation)
      star_field.star(star.x, star.y, star.points, star.radius, star.radius * 0.1, rotation)
    }

    star_field.fill(color)
  }

  App.warp_markers = new PIXI.Graphics()
  App.warp_layer_fill.addChild(App.warp_markers)
  App.warp_frames = new PIXI.Graphics()
  App.warp_layer_image.addChild(App.warp_frames)
  App.warp_sprites = []

  // Warp art fills the inside of the animated frame (warp_size minus 4px on each side)
  let warp_scale = (App.vars.warp_size - 8) / App.warp_sheet.frames[0].width

  for (let n = 1; n <= App.vars.num_warps; n++) {
    let sprite = App.create_animation(App.warp_sheet, `cycle_normal`)
    sprite.scale.set(warp_scale)
    App.warp_sprites.push(sprite)
  }

  for (let key in App.warp_sprites) {
    App.warp_layer_image.addChild(App.warp_sprites[key])
  }

  App.x_offset = App.view.width * 0.2
  App.y_offset = App.view.height * 0.2
  App.stage.pivot.set(0, 0)
  App.add_to_stage(star_field, `star`)
  let brightness = App.get_brightness()
  App.apply_images_brightness(brightness)
  let container = DOM.el(`#canvas_container`)

  DOM.ev(container, `wheel`, (e) => {
    App.stage_zoom(e)
  })

  DOM.ev(container, `auxclick`, (e) => {
    if (e.button === 1) {
      App.reset_stage()
    }
  })

  // Camera drag variables
  App.camera_dragging = false
  App.drag_start_x = 0
  App.drag_start_y = 0
  App.camera_start_reg_x = 0
  App.camera_start_reg_y = 0
  App.last_drag_time = 0
  App.camera_animating = false
  App.camera_animation_id = null

  // Mouse move function for camera dragging
  let handle_camera_move = (e) => {
    if (App.mouse_down) {
      App.camera_dragging = true
      App.pan_stage(e.clientX - App.drag_start_x, e.clientY - App.drag_start_y)

      // Update drag start position for next frame
      App.drag_start_x = e.clientX
      App.drag_start_y = e.clientY

      e.preventDefault()
    }
  }

  // Mouse up function for camera dragging
  let handle_camera_up = (e) => {
    App.mouse_down = false

    if (e.button === 0) {
      document.removeEventListener(`mousemove`, handle_camera_move)
      document.removeEventListener(`mouseup`, handle_camera_up)
      let travel = Math.hypot(e.clientX - App.click_start_x, e.clientY - App.click_start_y)

      // A click that didn't really drag the camera can open an image's thread through its badge
      if (App.click_on_arena && (travel < CLICK_SLOP) && !App.minimap_dragging) {
        App.click_image_badge(e.clientX, e.clientY)
      }

      if (App.camera_dragging || App.minimap_dragging) {
        if (App.camera_dragging) {
          App.camera_dragging = false
        }

        if (App.minimap_dragging) {
          App.minimap_dragging = false
        }

        App.last_drag_time = Date.now()
      }
    }
  }

  // Mouse down event for camera dragging
  DOM.ev(container, `mousedown`, (e) => {
    if (e.button === 0) { // Left mouse button
      App.mouse_down = true
      App.drag_start_x = e.clientX
      App.drag_start_y = e.clientY
      App.click_start_x = e.clientX
      App.click_start_y = e.clientY
      App.click_on_arena = !e.target.closest(`.touch_btn, #leaderboard, #kill_feed`)
      App.camera_start_reg_x = App.stage.pivot.x
      App.camera_start_reg_y = App.stage.pivot.y

      // Add document-level event listeners for dragging
      document.addEventListener(`mousemove`, handle_camera_move)
      document.addEventListener(`mouseup`, handle_camera_up)

      e.preventDefault()
    }
  })
}

// Drag the camera by a distance given in CSS pixels (mouse or touch drags)
App.pan_stage = (dx, dy) => {
  // Convert to world units so the map follows the pointer at any zoom level or canvas size
  let canvas_width = App.renderer.canvas.clientWidth || App.view.width
  let world_per_px = App.view.width / canvas_width
  let new_reg_x = App.stage.pivot.x - (dx * world_per_px)
  let new_reg_y = App.stage.pivot.y - (dy * world_per_px)

  // Clamp to world bounds
  let world_width = App.vars.bg_width
  let world_height = App.vars.bg_height
  let screen_width = App.view.width
  let screen_height = App.view.height
  let clamped_reg_x = Math.max(0, Math.min(new_reg_x, world_width - screen_width))
  let clamped_reg_y = Math.max(0, Math.min(new_reg_y, world_height - screen_height))
  App.move_stage(clamped_reg_x, clamped_reg_y)
}

App.update_stage = () => {
  if (App.config.view === `minimap`) {
    return
  }

  App.renderer.render(App.stage)
}

App.refresh_stage = () => {
  App.update_minimap()
}

App.add_to_stage = (what, layer = ``) => {
  if (layer) {
    App[`${layer}_layer`].addChild(what)

    // Like before, adding a ship re-sorts all ships by their current y position
    if (layer === `ship`) {
      for (let child of App.ship_layer.children) {
        child.zIndex = child.y
      }
    }
  }
  else {
    App.stage.addChild(what)
  }
}

App.remove_from_stage = (what, layer = ``) => {
  if (layer) {
    App[`${layer}_layer`].removeChild(what)
  }
  else {
    App.stage.removeChild(what)
  }
}

App.refresh_camera = () => {
  App.update_camera()
  App.cull_images()
}

App.update_camera = () => {
  if (!App.ship_ready()) {
    return
  }

  if (App.camera_animating) {
    if (App.camera_animation_id) {
      cancelAnimationFrame(App.camera_animation_id)
    }

    App.camera_animating = false
    App.camera_animation_id = null
  }

  // Don't update camera if currently dragging or if drag happened recently
  if (App.camera_dragging || App.minimap_dragging) {
    return
  }

  let time_since_drag = Date.now() - App.last_drag_time

  if (time_since_drag < DRAG_LOCK) {
    return
  }

  let targetX = App.ship.container.x - (App.view.width / 2)
  let targetY = App.ship.container.y - (App.view.height / 2)
  let world_width = App.vars.bg_width
  let world_height = App.vars.bg_height
  let screen_width = App.view.width
  let screen_height = App.view.height
  targetX = Math.max(0, Math.min(targetX, world_width - screen_width))
  targetY = Math.max(0, Math.min(targetY, world_height - screen_height))
  App.move_stage(targetX, targetY)
  let vb = App.viewport_bounds()

  App.camera_box = {
    x: vb.left,
    width: vb.right - vb.left,
    y: vb.top,
    height: vb.bottom - vb.top,
  }
}

App.move_stage = (x, y) => {
  App.stage.pivot.set(x, y)
  let vb = App.viewport_bounds()

  App.camera_box = {
    x: vb.left,
    width: vb.right - vb.left,
    y: vb.top,
    height: vb.bottom - vb.top,
  }

  App.cull_images()
  App.update_minimap()
}

App.viewport_bounds = () => {
  let cameraX = App.stage.pivot.x
  let cameraY = App.stage.pivot.y
  let vwidth = App.view.width
  let vheight = App.view.height

  return {
    left: cameraX,
    top: cameraY,
    right: cameraX + vwidth,
    bottom: cameraY + vheight,
  }
}

App.is_ship_visible = () => {
  if (!App.ship_ready() || !App.ship.visible) {
    return false
  }

  let vb = App.viewport_bounds()
  let ship_x = App.ship.container.x
  let ship_y = App.ship.container.y

  return (ship_x >= vb.left) && (ship_x <= vb.right) &&
         (ship_y >= vb.top) && (ship_y <= vb.bottom)
}

App.set_view = () => {
  let main = DOM.el(`#main`)
  let center = DOM.el(`#center`)
  let stats = DOM.el(`#stats`)
  let sidebar = DOM.el(`#sidebar`)
  let minimap_container = DOM.el(`#minimap_container`)
  let minimap = DOM.el(`#minimap`)
  main.classList.remove(`view_minimap`)
  DOM.el(`#hud`).classList.remove(`full`)
  DOM.el(`#stats`).classList.remove(`full`)
  DOM.show(`#canvas_container`)
  DOM.show(`#sidebar`)

  if (App.config.view === `map`) {
    sidebar.prepend(minimap_container)
    minimap.style.width = ``
    minimap.style.height = ``
    DOM.hide(`#sidebar`)
  }
  else if (App.config.view === `minimap`) {
    main.classList.add(`view_minimap`)
    DOM.hide(`#canvas_container`)
    center.insertBefore(minimap_container, stats)
    DOM.el(`#hud`).classList.add(`full`)
    DOM.el(`#stats`).classList.add(`full`)
  }
  else {
    sidebar.prepend(minimap_container)
    minimap.style.width = ``
    minimap.style.height = ``
  }

  App.resize_stage()
  App.update_minimap()
}

App.focus_canvas = () => {
  DOM.el(`#canvas_container`).focus()
}

App.resize_stage = () => {
  let center = DOM.el(`#center`)
  let width = center.clientWidth

  // The footer shares the column and can wrap onto a second row on narrow windows;
  // expose its current height so bottom-right overlays stay docked just above it
  let stats_height = DOM.el(`#stats`).offsetHeight

  if (stats_height > 0) {
    center.style.setProperty(`--stats_height`, `${stats_height}px`)
  }

  let height = center.clientHeight - stats_height
  let canvas = DOM.el(`#canvas`)

  let aspect_ratio = App.canvas_aspect_ratio

  if (App.config && (App.config.view === `minimap`)) {
    let container = DOM.el(`#minimap_container`)
    let minimap = DOM.el(`#minimap`)

    if (container && minimap) {
      let style = window.getComputedStyle(container)
      let pad_x = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
      let pad_y = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom)
      let avail_w = Math.max(200, container.clientWidth - pad_x)
      let avail_h = Math.max(134, container.clientHeight - pad_y)
      let map_w = avail_w
      let map_h = map_w / aspect_ratio

      if (map_h > avail_h) {
        map_h = avail_h
        map_w = map_h * aspect_ratio
      }

      minimap.style.width = `${Math.floor(map_w)}px`
      minimap.style.height = `${Math.floor(map_h)}px`
      App.update_minimap()
    }

    return
  }

  let canvas_width = width
  let canvas_height = width / aspect_ratio

  // If height would be too tall, scale based on height instead
  if (canvas_height > height) {
    canvas_height = height
    canvas_width = height * aspect_ratio
  }

  // Set CSS dimensions for display
  canvas.style.width = `${canvas_width}px`
  canvas.style.height = `${canvas_height}px`
  App.apply_view()
}

// Render the canvas at its real on-screen resolution instead of stretching a small canvas with CSS.
// The backing store matches the displayed size (times devicePixelRatio) and the stage is scaled so
// App.view.width world units fill it. All game logic keeps working in world units
App.apply_view = () => {
  if (!App.stage || !App.view) {
    return
  }

  let canvas = App.renderer.canvas
  let css_width = canvas.clientWidth
  let css_height = canvas.clientHeight

  // Hidden canvas (minimap view), nothing to size against
  if (!css_width || !css_height) {
    return
  }

  let ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO)
  let pixel_width = Math.round(css_width * ratio)
  let pixel_height = Math.round(css_height * ratio)

  // Resizing reallocates the drawing buffer, so only do it when the size actually changes
  if ((canvas.width !== pixel_width) || (canvas.height !== pixel_height)) {
    App.renderer.resize(pixel_width, pixel_height)
  }

  let scale = pixel_width / App.view.width
  App.stage.scale.set(scale)
  App.view.height = pixel_height / scale
  App.update_label_resolution(scale)
}

// Change how many world units are visible horizontally (zoom level)
App.set_view_width = (width) => {
  App.view.width = width
  App.view.height = width / App.canvas_aspect_ratio
  App.apply_view()
}

// Center the camera on the Safe Zone (used when entering spectator mode or resetting while spectating)
App.center_camera_on = (x, y) => {
  if (!App.stage || !App.view || !Number.isFinite(x) || !Number.isFinite(y)) {
    return
  }

  // Cancel any in-progress smooth camera glide so it doesn't pull away from the target
  if (App.camera_animating) {
    if (App.camera_animation_id) {
      cancelAnimationFrame(App.camera_animation_id)
    }

    App.camera_animating = false
    App.camera_animation_id = null
  }

  let world_width = App.vars.bg_width
  let world_height = App.vars.bg_height
  let screen_width = App.view.width
  let screen_height = App.view.height
  let target_x = x - (screen_width / 2)
  let target_y = y - (screen_height / 2)
  target_x = Math.max(0, Math.min(target_x, world_width - screen_width))
  target_y = Math.max(0, Math.min(target_y, world_height - screen_height))
  App.move_stage(target_x, target_y)
}

App.center_camera_on_safe_zone = () => {
  if (!App.stage || !App.view) {
    return
  }

  App.center_camera_on(App.vars.bg_width / 2, App.vars.bg_height / 2)
}

App.reset_stage = () => {
  if (App.view.width !== App.vars.canvas_width) {
    App.set_view_width(App.vars.canvas_width)
    App.update_minimap()
    return
  }

  App.camera_dragging = false
  App.minimap_dragging = false
  App.last_drag_time = 0

  if (!App.joined || !App.ship_ready()) {
    App.center_camera_on_safe_zone()
    return
  }

  if (App.ship.speed === 0) {
    App.smooth_camera()
  }
  else {
    App.update_camera()
  }
}

App.smooth_camera = () => {
  if (!App.ship_ready()) {
    return
  }

  // Simple smooth follow to ship's current position (no prediction)
  let world_width = App.vars.bg_width
  let world_height = App.vars.bg_height
  let screen_width = App.view.width
  let screen_height = App.view.height

  let duration = 1400 // ms, a bit longer
  let start_time = Date.now()
  App.camera_animating = true
  App.camera_animation_id = null

  // Compute static target once
  let target_x = App.ship.container.x - (screen_width / 2)
  let target_y = App.ship.container.y - (screen_height / 2)

  // Clamp to world bounds
  target_x = Math.max(0, Math.min(target_x, world_width - screen_width))
  target_y = Math.max(0, Math.min(target_y, world_height - screen_height))

  let start_x = App.stage.pivot.x
  let start_y = App.stage.pivot.y

  let animate_camera = () => {
    // Stop immediately if animation was cancelled externally
    if (!App.camera_animating) {
      App.camera_animation_id = null
      return
    }

    // Abort if user starts dragging
    if (App.camera_dragging || App.minimap_dragging) {
      App.camera_animating = false
      App.camera_animation_id = null
      return
    }

    let now = Date.now()
    let elapsed = now - start_time
    let progress = Math.min(elapsed / duration, 1)
    let eased_progress = 1 - Math.pow(1 - progress, 3) // ease-out cubic

    // Interpolate from start to target
    let new_x = start_x + ((target_x - start_x) * eased_progress)
    let new_y = start_y + ((target_y - start_y) * eased_progress)

    App.move_stage(new_x, new_y)

    // Stop when close enough after animation window
    let close_enough = (Math.abs(target_x - new_x) < 0.5) && (Math.abs(target_y - new_y) < 0.5)

    if ((progress >= 1) || close_enough) {
      App.move_stage(target_x, target_y)
      App.camera_animating = false
      App.camera_animation_id = null
      App.update_camera() // Final alignment and camera box update
      return
    }

    App.camera_animation_id = requestAnimationFrame(animate_camera)
  }

  App.camera_animation_id = requestAnimationFrame(animate_camera)
}

App.stage_zoom = (e) => {
  let direction = e.deltaY > 0 ? `down` : `up`
  let width = App.view.width
  let step = App.vars.zoom_step
  let new_width

  if (direction === `up`) {
    new_width = Math.max(step, width - step)
  }
  else if (direction === `down`) {
    new_width = width + step
  }

  App.zoom_stage(new_width)
}

// Zoom so the view is this many world units wide (mousewheel steps or a touch pinch),
// keeping the center of the current camera viewport in place
App.zoom_stage = (new_width) => {
  if ((new_width < App.min_view_width) || (new_width > App.max_view_width)) {
    return
  }

  let world_x = App.stage.pivot.x + (App.view.width / 2)
  let world_y = App.stage.pivot.y + (App.view.height / 2)
  App.set_view_width(new_width)
  let new_height = App.view.height

  // Calculate new camera position to keep the same world coordinate centered
  let new_reg_x = world_x - (new_width / 2)
  let new_reg_y = world_y - (new_height / 2)

  // Clamp to world bounds
  let world_width = App.vars.bg_width
  let world_height = App.vars.bg_height
  new_reg_x = Math.max(0, Math.min(new_reg_x, world_width - new_width))
  new_reg_y = Math.max(0, Math.min(new_reg_y, world_height - new_height))

  App.move_stage(new_reg_x, new_reg_y)
}

App.check_smooth = () => {
  if (App.is_ship_visible() && (App.ship.speed === 0)) {
    App.smooth_camera()
  }
}

// Upload a texture to the GPU now, instead of on the first frame that draws it
App.upload_texture = (texture) => {
  App.renderer.texture.initSource(texture.source)
}

// Sheets are loaded before the renderer exists, so upload them once it does
App.upload_sheets = () => {
  for (let sheet of App.sheets) {
    App.upload_texture(sheet.frames[0])
  }
}

// Log real context losses of the game canvas (Pixi's startup WebGL check also logs a
// harmless one for its throwaway test canvas). Pixi restores and re-uploads on its own
App.watch_context = () => {
  let canvas = App.renderer.canvas

  DOM.ev(canvas, `webglcontextlost`, () => {
    console.warn(`⚠️ Game canvas WebGL context lost (${App.images.length} images, ${App.lasers.length} lasers)`)
  })

  DOM.ev(canvas, `webglcontextrestored`, () => {
    console.info(`✅ Game canvas WebGL context restored`)
  })
}
