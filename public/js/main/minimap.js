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
  let visibleX = App.stage.canvas.x * scaleX
  let visibleY = App.stage.canvas.y * scaleY
  let visible_width = main_canvas_width * scaleX
  let visible_height = main_canvas_height * scaleY

  context.beginPath()
  context.rect(visibleX, visibleY, visible_width, visible_height)
  context.strokeStyle = `#FFFFFF`
  context.lineWidth = 2
  context.stroke()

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
    else {
      if (ship.skull) {
        context.fillStyle = `#9966FF`
      }
      else {
        context.fillStyle = `#FF6666`
      }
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