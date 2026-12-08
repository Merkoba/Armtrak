// Called from many places, often several times per frame,
// so coalesce the redraws into at most one per animation frame
App.update_minimap = () => {
  if (App.minimap_pending) {
    return
  }

  App.minimap_pending = true

  requestAnimationFrame(() => {
    App.minimap_pending = false
    App.draw_minimap()
  })
}

App.draw_minimap = () => {
  if (!App.stage) {
    return
  }

  let minimap = document.getElementById(`minimap`)

  if (!minimap) {
    return
  }

  let context = minimap.getContext(`2d`)
  let is_minimap_view = App.config && (App.config.view === `minimap`)
  let minimap_width = 400

  if (is_minimap_view) {
    let rect = minimap.getBoundingClientRect()

    if (rect.width > 0) {
      minimap_width = Math.max(400, Math.round(rect.width))
    }
  }

  // Use the main canvas dimensions to calculate the minimap's internal height
  let main_canvas_width = 1200
  let main_canvas_height = 800
  let minimap_height = Math.round(minimap_width * (main_canvas_height / main_canvas_width))

  // Only resize the minimap backing buffer when dimensions actually change
  if ((minimap.width !== minimap_width) || (minimap.height !== minimap_height)) {
    minimap.width = minimap_width
    minimap.height = minimap_height
  }

  // Now, calculate the scale based on the background, but use the
  // minimap's and background's dimensions for the ratios.
  let bg_width = App.vars.bg_width
  let bg_height = App.vars.bg_height
  let scaleX = minimap_width / bg_width
  let scaleY = minimap_height / bg_height

  context.clearRect(0, 0, minimap.width, minimap.height)

  // Draw a subtle radar grid in dedicated Minimap view
  if (is_minimap_view) {
    let grid_divisions = 6
    context.beginPath()
    context.strokeStyle = `rgba(255, 255, 255, 0.05)`
    context.lineWidth = 1

    for (let i = 1; i < grid_divisions; i++) {
      let gx = Math.round((minimap.width / grid_divisions) * i) + 0.5
      let gy = Math.round((minimap.height / grid_divisions) * i) + 0.5
      context.moveTo(gx, 0)
      context.lineTo(gx, minimap.height)
      context.moveTo(0, gy)
      context.lineTo(minimap.width, gy)
    }

    context.stroke()
  }

  // Draw the main canvas's visible area on the minimap
  // This rectangle will show what part of the world is currently visible
  let visibleX = App.stage.regX * scaleX
  let visibleY = App.stage.regY * scaleY
  let visible_width = App.stage.canvas.width * scaleX
  let visible_height = App.stage.canvas.height * scaleY

  // Draw a barely visible viewport indicator
  context.beginPath()
  context.rect(visibleX, visibleY, visible_width, visible_height)
  context.strokeStyle = `rgba(255, 255, 255, 0.15)`
  context.lineWidth = 1
  context.stroke()

  // Add a subtle fill to make it even more barely visible
  context.fillStyle = `rgba(255, 255, 255, 0.05)`
  context.fill()

  // Ship dots
  for (let ship of App.ships) {
    let c = ship.container

    if (!c.visible) {
      continue
    }

    let x = c.x * scaleX
    let y = c.y * scaleY
    let radius = App.dot_radius * scaleX
    context.beginPath()
    context.arc(x, y, radius, 0, 2 * Math.PI, false)
    context.lineWidth = 1

    // Own ship
    if (App.ship && App.my_thing(ship)) {
      context.fillStyle = `#3399FF`
    }
    // Enemy ship
    else if (ship.skull) {
      context.fillStyle = `#9966FF`
    }
    else {
      context.fillStyle = `#FF6666`
    }

    context.fill()
    context.strokeStyle = `#003300`
    context.stroke()

    if (ship.rotation !== undefined) {
      let angle = (ship.rotation - 90) * (Math.PI / 180)
      let dotOffsetX = x + radius * Math.cos(angle)
      let dotOffsetY = y + radius * Math.sin(angle)
      let dotRadius = Math.max(2, minimap_width / 200)

      context.beginPath()
      context.arc(dotOffsetX, dotOffsetY, dotRadius, 0, 2 * Math.PI, false)
      context.fillStyle = `white`
      context.fill()
    }
  }

  // Placed images
  for (let image of App.images) {
    let x = (image.bitmap.x + (image.width / 2)) * scaleX
    let y = (image.bitmap.y + (image.height / 2)) * scaleY
    let radius = App.dot_radius_small * scaleX

    context.beginPath()
    context.arc(x, y, radius, 0, 2 * Math.PI, false)
    context.fillStyle = `#66FF66`
    context.fill()
    context.lineWidth = 1
    context.strokeStyle = `#003300`
    context.stroke()
  }

  // Placed warps
  for (let key in App.warps) {
    let warp = App.warps[key]
    let x = (warp.x + (App.vars.warp_size / 4)) * scaleX
    let y = (warp.y + (App.vars.warp_size / 4)) * scaleY
    let radius = App.dot_radius_small * scaleX

    context.beginPath()
    context.arc(x, y, radius, 0, 2 * Math.PI, false)
    context.fillStyle = `#E6E6FA`
    context.fill()
    context.lineWidth = 1
    context.strokeStyle = `#003300`
    context.stroke()
  }

  // Safe Zone
  if (App.safe_zone_center) {
    let x = App.safe_zone_center.x * scaleX
    let y = App.safe_zone_center.y * scaleY
    let radius = App.dot_radius_small * scaleX

    context.beginPath()
    context.arc(x, y, radius, 0, 2 * Math.PI, false)
    context.fillStyle = `#c299c4`
    context.fill()
    context.lineWidth = 1
    context.strokeStyle = `#003300`
    context.stroke()
  }
}

App.setup_minimap_drag = () => {
  let minimap = document.getElementById(`minimap`)

  if (!minimap) {
    return
  }

  // Minimap drag variables
  App.minimap_dragging = false
  App.minimap_drag_start_x = 0
  App.minimap_drag_start_y = 0

  // Helper function to move camera based on minimap coordinates
  let move_camera_to_minimap_position = (e) => {
    // Get minimap coordinates relative to the displayed canvas
    let rect = minimap.getBoundingClientRect()

    if (!rect.width || !rect.height) {
      return
    }

    let minimap_x = Math.max(0, Math.min(e.clientX - rect.left, rect.width))
    let minimap_y = Math.max(0, Math.min(e.clientY - rect.top, rect.height))

    let bg_width = App.vars.bg_width
    let bg_height = App.vars.bg_height

    // Convert displayed CSS coordinates to world coordinates
    let world_x = (minimap_x / rect.width) * bg_width
    let world_y = (minimap_y / rect.height) * bg_height

    // Calculate camera position (center the view on the clicked point)
    let screen_width = App.stage.canvas.width
    let screen_height = App.stage.canvas.height
    let camera_x = world_x - (screen_width / 2)
    let camera_y = world_y - (screen_height / 2)

    // Clamp to world bounds
    let clamped_camera_x = Math.max(0, Math.min(camera_x, bg_width - screen_width))
    let clamped_camera_y = Math.max(0, Math.min(camera_y, bg_height - screen_height))

    App.move_stage(clamped_camera_x, clamped_camera_y)
    App.cull_images()
  }

  // Mouse move function for minimap dragging
  let handle_minimap_move = (e) => {
    if (App.minimap_dragging) {
      move_camera_to_minimap_position(e)

      // Update drag start position for next frame
      App.minimap_drag_start_x = e.clientX
      App.minimap_drag_start_y = e.clientY

      e.preventDefault()
    }
  }

  // Mouse up function for minimap dragging
  let handle_minimap_up = (e) => {
    if (App.minimap_dragging) {
      App.minimap_dragging = false

      // Remove document-level event listeners
      document.removeEventListener(`mousemove`, handle_minimap_move)
      document.removeEventListener(`mouseup`, handle_minimap_up)

      // Set the last drag time to prevent camera updates
      App.last_drag_time = Date.now()

      e.preventDefault()
    }
  }

  // Mouse down event for minimap dragging
  DOM.ev(minimap, `mousedown`, (e) => {
    if (e.button === 0) { // Left mouse button
      App.minimap_dragging = true
      App.minimap_drag_start_x = e.clientX
      App.minimap_drag_start_y = e.clientY
      move_camera_to_minimap_position(e)

      // Add document-level event listeners for dragging
      document.addEventListener(`mousemove`, handle_minimap_move)
      document.addEventListener(`mouseup`, handle_minimap_up)

      e.preventDefault()
    }
  })

  DOM.ev(minimap, `click`, (e) => {
    move_camera_to_minimap_position(e)

    // Set the last drag time to prevent camera updates
    App.last_drag_time = Date.now()

    e.preventDefault()
  })

  DOM.ev(minimap, `auxclick`, (e) => {
    if (e.button === 1) {
      App.reset_stage()
    }
  })

  DOM.ev(minimap, `wheel`, (e) => {
    App.stage_zoom(e)
  })
}