App.create_stage = () => {
  App.stage = new createjs.Stage(`canvas`)
  let stars = 3000
  let star_field = new createjs.Shape()
  let star_small_radius_min = 1
  let star_small_radius_var = 2

  App.star_layer = new createjs.Container()
  App.image_layer = new createjs.Container()
  App.zone_layer = new createjs.Container()
  App.ship_layer = new createjs.Container()
  App.laser_layer = new createjs.Container()
  App.explosion_layer = new createjs.Container()

  App.stage.addChild(
    App.star_layer,
    App.image_layer,
    App.zone_layer,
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

  App.x_offset = App.stage.canvas.width * 0.2
  App.y_offset = App.stage.canvas.height * 0.2

  App.stage.regX = 0
  App.stage.regY = 0
  App.add_to_stage(star_field, `star`)
}

App.update_stage = () => {
  App.cull_images()
  App.stage.update()
}

App.refresh_stage = () => {
  App.z_order()
  App.update_minimap()
}

App.add_to_stage = (what, layer = ``) => {
  if (layer) {
    App[`${layer}_layer`].addChild(what)
  }
  else {
    App.stage.addChild(what)
  }
}

App.remove_from_stage = (what) => {
  App.stage.removeChild(what)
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
}

App.move_stage = (x, y) => {
  App.stage.regX = x
  App.stage.regY = y
}

App.z_order = () => {
  return
  // 1. Build an array of all items in the desired final order (bottom to top).
  // This part of the logic remains the same.
  const desiredOrder = [];

  [...App.images]
    .sort((a, b) => a.date - b.date)
    .forEach(image => desiredOrder.push(image.container));

  if (App.safe_zone) {
    desiredOrder.push(App.safe_zone);
  }

  App.ships.forEach(ship => desiredOrder.push(ship.container));

  // 2. Filter this list to only include items that are currently on the stage.
  const itemsToReorder = desiredOrder.filter(item => App.stage.contains(item));

  // If there are no items to reorder, we're done.
  if (itemsToReorder.length === 0) {
    return;
  }

  // 3. CRITICAL STEP: Find the lowest current index of any item in our list.
  // This will be the starting ("base") index for our reordering.
  const currentIndices = itemsToReorder.map(item => App.stage.getChildIndex(item));
  const baseIndex = Math.min(...currentIndices);

  // 4. Loop through our correctly ordered array and set the child index
  // for each item, starting from the calculated baseIndex.
  itemsToReorder.forEach((item, i) => {
    // The new index is the base index plus its position in the sorted list.
    App.stage.setChildIndex(item, baseIndex + i);
  });
};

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