const DRAG_LOCK = App.SECOND

// Cap the backing-store resolution so huge HiDPI screens don't tank the frame rate
const MAX_PIXEL_RATIO = 2

App.create_stage = () => {
  // Visible world area in world units (zoom changes it). The height follows the canvas aspect ratio
  App.view = {
    width: App.vars.canvas_width,
    height: App.vars.canvas_width / App.canvas_aspect_ratio,
  }

  App.resize_stage()
  App.stage = new createjs.Stage(`canvas`)
  App.apply_view()
  let star_field = new createjs.Shape()
  let star_small_radius_min = 1
  let star_small_radius_var = 2
  App.star_layer = new createjs.Container()
  App.image_layer = new createjs.Container()
  App.zone_layer = new createjs.Container()
  App.warp_layer_image = new createjs.Container()
  App.warp_layer_fill = new createjs.Container()
  App.ship_layer = new createjs.Container()
  App.laser_layer = new createjs.Container()
  App.explosion_layer = new createjs.Container()

  App.stage.addChild(
    App.star_layer,
    App.image_layer,
    App.zone_layer,
    App.warp_layer_fill,
    App.warp_layer_image,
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

    let star = [
      rng.random() * App.vars.bg_width,
      rng.random() * App.vars.bg_height,
      radius,
      5 + Math.round(rng.random() * 2), // number of sides
      0.9, // pointyness
      rng.random() * 360, // rotation of the star
    ]

    if (color_type < star_colors.length) {
      stars_by_color[color_type].push(star)
    }
  }

  // One fill per color instead of one per star, since the whole field is redrawn every frame
  for (let [i, color] of star_colors.entries()) {
    star_field.graphics.beginFill(color)

    for (let star of stars_by_color[i]) {
      star_field.graphics.drawPolyStar(...star)
    }
  }

  App.warp_markers = new createjs.Shape()
  App.warp_layer_fill.addChild(App.warp_markers)
  App.warp_sprites = []

  // Warp art fills the inside of the square status border (warp_size minus the 4px border on each side)
  let warp_scale = (App.vars.warp_size - 8) / App.vars.warp_sprite_size

  for (let n = 1; n <= App.vars.num_warps; n++) {
    let sprite = new createjs.Sprite(App.warp_sheet, `cycle_normal`)
    sprite.scaleX = warp_scale
    sprite.scaleY = warp_scale
    App.warp_sprites.push(sprite)
  }

  for (let key in App.warp_sprites) {
    App.warp_layer_image.addChild(App.warp_sprites[key])
  }

  App.x_offset = App.view.width * 0.2
  App.y_offset = App.view.height * 0.2
  App.stage.regX = 0
  App.stage.regY = 0
  App.add_to_stage(star_field, `star`)
  let opacity = App.get_opacity()
  App.change_images_opacity(opacity)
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
      let dx = e.clientX - App.drag_start_x
      let dy = e.clientY - App.drag_start_y
      let new_reg_x = App.stage.regX - dx
      let new_reg_y = App.stage.regY - dy

      // Clamp to world bounds
      let world_width = App.vars.bg_width
      let world_height = App.vars.bg_height
      let screen_width = App.view.width
      let screen_height = App.view.height

      let clamped_reg_x = Math.max(0, Math.min(new_reg_x, world_width - screen_width))
      let clamped_reg_y = Math.max(0, Math.min(new_reg_y, world_height - screen_height))
      App.move_stage(clamped_reg_x, clamped_reg_y)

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
      App.camera_start_reg_x = App.stage.regX
      App.camera_start_reg_y = App.stage.regY

      // Add document-level event listeners for dragging
      document.addEventListener(`mousemove`, handle_camera_move)
      document.addEventListener(`mouseup`, handle_camera_up)

      e.preventDefault()
    }
  })
}

App.update_stage = () => {
  if (App.config.view === `minimap`) {
    return
  }

  App.stage.update()
}

App.refresh_stage = () => {
  App.update_minimap()
}

App.add_to_stage = (what, layer = ``) => {
  if (layer) {
    App[`${layer}_layer`].addChild(what)

    if (layer === `ship`) {
      App.ship_layer.sortChildren((a, b) => {
        return a.y - b.y
      })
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
  if (!App.ship) {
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
  App.stage.regX = x
  App.stage.regY = y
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
  let cameraX = App.stage.regX
  let cameraY = App.stage.regY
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
  if (!App.ship || !App.ship.visible) {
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
  let chat_picker = DOM.el(`#chat_picker`)
  main.classList.remove(`view_minimap`)
  DOM.el(`#hud`).classList.remove(`full`)
  DOM.el(`#stats`).classList.remove(`full`)
  DOM.show(`#canvas_container`)
  DOM.show(`#sidebar`)

  if (App.config.view === `map`) {
    sidebar.insertBefore(minimap_container, chat_picker)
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
    sidebar.insertBefore(minimap_container, chat_picker)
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
  let height = center.clientHeight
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

  let canvas = App.stage.canvas
  let css_width = canvas.clientWidth
  let css_height = canvas.clientHeight

  // Hidden canvas (minimap view), nothing to size against
  if (!css_width || !css_height) {
    return
  }

  let ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO)
  let pixel_width = Math.round(css_width * ratio)
  let pixel_height = Math.round(css_height * ratio)

  // Assigning canvas dimensions clears it, so only do it when they actually change
  if ((canvas.width !== pixel_width) || (canvas.height !== pixel_height)) {
    canvas.width = pixel_width
    canvas.height = pixel_height
  }

  let scale = pixel_width / App.view.width
  App.stage.scaleX = scale
  App.stage.scaleY = scale
  App.view.height = pixel_height / scale
}

// Change how many world units are visible horizontally (zoom level)
App.set_view_width = (width) => {
  App.view.width = width
  App.view.height = width / App.canvas_aspect_ratio
  App.apply_view()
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

  if (App.ship.speed === 0) {
    App.smooth_camera()
  }
  else {
    App.update_camera()
  }
}

App.smooth_camera = () => {
  if (!App.ship) {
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

  let start_x = App.stage.regX
  let start_y = App.stage.regY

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
  let height = App.view.height
  let step = App.vars.zoom_step

  // Always use the center of the current camera viewport
  let world_x = App.stage.regX + (width / 2)
  let world_y = App.stage.regY + (height / 2)

  let new_width

  if (direction === `up`) {
    new_width = Math.max(step, width - step)
  }
  else if (direction === `down`) {
    new_width = width + step
  }

  if ((new_width < 100) || (new_width > 1000)) {
    return
  }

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