App.create_stage = () => {
  App.stage = new createjs.Stage(`canvas`)
  let stars = 3000
  let star_field = new createjs.Shape()
  let star_small_radius_min = 1
  let star_small_radius_var = 2

  App.star_layer = new createjs.Container()
  App.image_layer = new createjs.Container()
  App.zone_layer = new createjs.Container()
  App.corner_layer = new createjs.Container()
  App.ship_layer = new createjs.Container()
  App.laser_layer = new createjs.Container()
  App.explosion_layer = new createjs.Container()

  App.stage.addChild(
    App.star_layer,
    App.image_layer,
    App.zone_layer,
    App.corner_layer,
    App.ship_layer,
    App.laser_layer,
    App.explosion_layer,
  )

  for (let i = 0; i < stars; i++) {
    let radius
    radius = star_small_radius_min + (Math.random() * star_small_radius_var)
    let color, color_type = Math.round(Math.random() * 2)

    switch (color_type) {
    case 0:
      color = `white`
      break
    case 1:
      color = `grey`
      break
    }

    star_field.graphics.beginFill(color)
      .drawPolyStar(
        Math.random() * App.vars.bg_width,
        Math.random() * App.vars.bg_height,
        radius,
        5 + Math.round(Math.random() * 2), // number of sides
        0.9, // pointyness
        Math.random() * 360, // rotation of the star
      )
  }

  App.stage.canvas.width = 400
  App.stage.canvas.height = 300

  // Corners
  let corner_markers = new createjs.Shape()
  let corner_size = App.vars.warp_corner
  let corner_color = `#504f73`
  let w = App.vars.bg_width
  let h = App.vars.bg_height
  let clength = (corner_size * Math.sqrt(2)) + App.vars.ship_height
  let border_width = 4
  let border_color = `#3939b8`

  // 1. Draw the FILLED triangles first, without any border
  corner_markers.graphics.beginFill(corner_color)
  corner_markers.graphics.moveTo(0, 0).lineTo(clength, 0).lineTo(0, clength).closePath()
  corner_markers.graphics.moveTo(w, 0).lineTo(w - clength, 0).lineTo(w, clength).closePath()
  corner_markers.graphics.moveTo(0, h).lineTo(0, h - clength).lineTo(clength, h).closePath()
  corner_markers.graphics.moveTo(w, h).lineTo(w, h - clength).lineTo(w - clength, h).closePath()
  corner_markers.graphics.endFill()

  // 2. Now, draw ONLY the baselines with the desired border
  corner_markers.graphics.setStrokeStyle(border_width).beginStroke(border_color)
  corner_markers.graphics.moveTo(clength, 0).lineTo(0, clength) // Top-left baseline
  corner_markers.graphics.moveTo(w - clength, 0).lineTo(w, clength) // Top-right baseline
  corner_markers.graphics.moveTo(0, h - clength).lineTo(clength, h) // Bottom-left baseline
  corner_markers.graphics.moveTo(w, h - clength).lineTo(w - clength, h) // Bottom-right baseline (FIXED)
  corner_markers.graphics.endStroke()

  App.corner_layer.addChild(corner_markers)

  App.x_offset = App.stage.canvas.width * 0.2
  App.y_offset = App.stage.canvas.height * 0.2

  App.stage.regX = 0
  App.stage.regY = 0

  App.add_to_stage(star_field, `star`)
}

App.update_stage = () => {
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

App.update_camera = () => {
  if (!App.ship) {
    return
  }

  let targetX = App.ship.container.x - (App.stage.canvas.width / 2)
  let targetY = App.ship.container.y - (App.stage.canvas.height / 2)
  let world_width = App.vars.bg_width
  let world_height = App.vars.bg_height
  let screen_width = App.stage.canvas.width
  let screen_height = App.stage.canvas.height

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
}

App.viewport_bounds = () => {
  let cameraX = App.stage.regX
  let cameraY = App.stage.regY
  let vwidth = App.stage.canvas.width
  let vheight = App.stage.canvas.height

  return {
    left: cameraX,
    top: cameraY,
    right: cameraX + vwidth,
    bottom: cameraY + vheight,
  }
}

App.set_view = () => {
  DOM.el(`#hud`).classList.remove(`full`)
  DOM.el(`#stats`).classList.remove(`full`)
  DOM.show(`#canvas_container`)
  DOM.show(`#sidebar`)

  if (App.config.view === `map`) {
    DOM.hide(`#sidebar`)
  }
  else if (App.config.view === `minimap`) {
    DOM.hide(`#canvas_container`)
    DOM.el(`#hud`).classList.add(`full`)
    DOM.el(`#stats`).classList.add(`full`)
  }
}