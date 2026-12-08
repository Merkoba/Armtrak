const SAFE_ZONE_DELAY = 30 * App.SECOND

App.show_safe_zone = () => {
  // 1. Get predefined dimensions
  let image_width = App.vars.safe_zone_width
  let image_height = App.vars.safe_zone_height
  let stage_centerX = App.vars.bg_width / 2
  let stage_centerY = App.vars.bg_height / 2
  let radius = image_height / 2
  let color = App.get_safe_zone_color()

  // 2. Create the circle
  let circle_radius = radius + App.vars.safe_zone_border

  let circle = new createjs.Shape()

  // The circle's registration point is its center (0, 0)
  circle.graphics.beginFill(color).drawCircle(0, 0, circle_radius)

  // 3. Position the circle's center directly at the stage's center
  circle.x = stage_centerX
  circle.y = stage_centerY
  App.safe_zone_border = circle
  App.safe_zone_border_radius = circle_radius
  App.safe_zone_radius = radius + circle_radius
  App.safe_zone_center = {x: stage_centerX, y: stage_centerY}
  App.add_to_stage(App.safe_zone_border, `zone`)

  // 4. Create the image
  App.safe_zone_num = App.get_safe_zone_day()
  App.safe_zone = new createjs.Bitmap(App.get_safe_zone_src())
  App.preload_safe_zone()

  App.safe_zone.image.onload = () => {
    let scaleX = image_width / App.safe_zone.image.width
    let scaleY = image_height / App.safe_zone.image.height
    App.safe_zone.scaleX = scaleX
    App.safe_zone.scaleY = scaleY

    // 5. Calculate the image's top-left corner to center it on the stage
    // (center point) - (half the image dimension) = top-left coordinate
    App.safe_zone.x = stage_centerX - (image_width / 2)
    App.safe_zone.y = stage_centerY - (image_height / 2)
    App.add_to_stage(App.safe_zone, `zone`)
  }
}

// Each weekday (UTC) has its own safe zone: 1 = Sunday .. 7 = Saturday
App.get_safe_zone_day = () => {
  return new Date().getUTCDay() + 1
}

// Image for the current day and lock state
App.get_safe_zone_src = (locked = App.safe_zone_locked) => {
  let suffix = locked ? `_locked` : ``
  return `img/zones/safe_zone_${App.safe_zone_num}${suffix}.png`
}

// Load both lock variants of today's zone so toggling the lock swaps instantly
App.preload_safe_zone = () => {
  App.safe_zone_preloads = [false, true].map(locked => {
    let img = new Image()
    img.src = App.get_safe_zone_src(locked)
    return img
  })
}

App.update_safe_zone_image = () => {
  if (!App.safe_zone) {
    return
  }

  let src = App.get_safe_zone_src()

  if (!App.safe_zone.image.src.endsWith(src)) {
    App.safe_zone.image.src = src
  }
}

App.change_safe_zone = () => {
  let num = App.get_safe_zone_day()

  if (App.safe_zone_num === num) {
    return
  }

  App.safe_zone_num = num
  App.preload_safe_zone()
  App.update_safe_zone_image()
  App.stage.update()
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
    App.safe_zone_border.graphics.clear()
    let radius = App.safe_zone_border_radius
    App.safe_zone_border.graphics.beginFill(color).drawCircle(0, 0, radius)
    App.stage.update()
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