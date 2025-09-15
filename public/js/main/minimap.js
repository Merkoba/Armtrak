App.update_minimap = () => {
  let minimap = document.getElementById(`minimap`)
  let context = minimap.getContext(`2d`)
  let minimap_width = 400

  // Use the main canvas dimensions to calculate the minimap's internal height
  let main_canvas_width = 1200
  let main_canvas_height = 800
  let minimap_height = Math.round(minimap_width * (main_canvas_height / main_canvas_width))

  // Set the minimap's drawing surface to match the calculated dimensions
  minimap.width = minimap_width
  minimap.height = minimap_height

  // Now, calculate the scale based on the background, but use the
  // minimap's and background's dimensions for the ratios.
  let bg_width = App.vars.bg_width // 2000
  let bg_height = App.vars.bg_height // 2000
  let scaleX = minimap_width / bg_width
  let scaleY = minimap_height / bg_height

  context.clearRect(0, 0, minimap.width, minimap.height)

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
      let dotRadius = 2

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

  // Mouse move function for minimap dragging
  let handle_minimap_move = (e) => {
    if (App.minimap_dragging) {
      // Get minimap coordinates relative to the canvas
      let rect = minimap.getBoundingClientRect()
      let minimap_x = e.clientX - rect.left
      let minimap_y = e.clientY - rect.top

      // Convert minimap coordinates to world coordinates
      let minimap_width = 400
      let main_canvas_width = 1200
      let main_canvas_height = 800
      let minimap_height = Math.round(minimap_width * (main_canvas_height / main_canvas_width))

      let bg_width = App.vars.bg_width
      let bg_height = App.vars.bg_height
      let scaleX = minimap_width / bg_width
      let scaleY = minimap_height / bg_height

      // Convert to world coordinates
      let world_x = minimap_x / scaleX
      let world_y = minimap_y / scaleY

      // Calculate camera position (center the view on the clicked point)
      let camera_x = world_x - (App.stage.canvas.width / 2)
      let camera_y = world_y - (App.stage.canvas.height / 2)

      // Clamp to world bounds
      let world_width = App.vars.bg_width
      let world_height = App.vars.bg_height
      let screen_width = App.stage.canvas.width
      let screen_height = App.stage.canvas.height

      let clamped_camera_x = Math.max(0, Math.min(camera_x, world_width - screen_width))
      let clamped_camera_y = Math.max(0, Math.min(camera_y, world_height - screen_height))

      App.move_stage(clamped_camera_x, clamped_camera_y)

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
      minimap.style.cursor = `grab`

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
      minimap.style.cursor = `grabbing`

      // Add document-level event listeners for dragging
      document.addEventListener(`mousemove`, handle_minimap_move)
      document.addEventListener(`mouseup`, handle_minimap_up)

      e.preventDefault()
    }
  })

  DOM.ev(minimap, `auxclick`, (e) => {
    if (e.button === 1) {
      App.reset_stage()
    }
  })

  DOM.ev(minimap, `wheel`, (e) => {
    let direction = e.deltaY > 0 ? `down` : `up`

    let width = App.stage.canvas.width
    let height = App.stage.canvas.height
    let aspect_ratio = width / height
    let step = ZOOM_STEP

    let new_width

    if (direction === `up`) {
      new_width = Math.max(step, width - step)
    }
    else if (direction === `down`) {
      new_width = width + step
    }

    let new_height = Math.round(new_width / aspect_ratio)

    if ((new_width < 100) || (new_width > 1000)) {
      return
    }

    App.stage.canvas.width = new_width
    App.stage.canvas.height = new_height
  })
}