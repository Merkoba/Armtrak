App.on_warped = (data) => {
  App.warp_sound_effect()
  App.chat_msg(`🔮 You warped to x: ${data.x}, y: ${data.y}`)
}

App.on_warp_hit = (data) => {
  App.warps = data.warps
  let warp = App.warps[data.key]

  App.nearby_sound(warp.x, warp.y, () => {
    App.play_audio(`hit`)
  })

  App.update_warps()
}

App.on_warp_destroyed = (data) => {
  App.warps = data.warps
  let warp = App.warps[data.key]
  App.chat_msg(`📡 ${warp.name} was DESTROYED by ${data.ship.username}.`)
  App.play_audio(`explosion`)
  App.update_warps()
}

App.on_warp_update = (data) => {
  App.warps = data.warps
  App.update_warps()
}

App.update_warps = () => {
  let size = App.vars.warp_corner
  let border_color_active = `#3939b8`
  let border_color_damaged = `#c45555`
  let border_color_inactive = `#57576a`
  let border_width = 4
  let canvas_width = App.vars.bg_width
  let canvas_height = App.vars.bg_height
  let graphics = App.warp_markers.graphics

  graphics.clear()

  // Define these helpers to adjust for the stroke
  let offset = border_width / 2
  let rect_size = size - border_width

  // Loop through each warp/corner
  for (let key in App.warps) {
    let warp = App.warps[key]
    let damaged = warp.health < (warp.max_health / 2)
    let color

    if (warp.active) {
      if (damaged) {
        color = border_color_damaged
      }
      else {
        color = border_color_active
      }
    }
    else {
      color = border_color_inactive
    }

    graphics.beginFill(`#c76060`) // This fill is likely covered by the sprite
    graphics.beginStroke(color).setStrokeStyle(border_width)

    // Get the correct sprite for the current corner
    let sprite = App.warp_sprites[key]

    if (warp.active) {
      if (damaged) {
        sprite.gotoAndPlay(`cycle_damaged`)
      }
      else {
        sprite.gotoAndPlay(`cycle_normal`)
      }
    }
    else {
      sprite.gotoAndStop(3)
    }

    // Position each sprite within its specific corner's logic block
    if (key === `topleft`) {
      graphics.drawRect(offset, offset, rect_size, rect_size)
      sprite.x = border_width // Position for Top Left
      sprite.y = border_width
    }
    else if (key === `topright`) {
      let x = canvas_width - size
      graphics.drawRect(x + offset, offset, rect_size, rect_size)
      sprite.x = x + border_width // Position for Top Right
      sprite.y = border_width
    }
    else if (key === `bottomleft`) {
      let y = canvas_height - size
      graphics.drawRect(offset, y + offset, rect_size, rect_size)
      sprite.x = border_width // Position for Bottom Left
      sprite.y = y + border_width
    }
    else if (key === `bottomright`) {
      let x = canvas_width - size
      let y = canvas_height - size
      graphics.drawRect(x + offset, y + offset, rect_size, rect_size)
      sprite.x = x + border_width // Position for Bottom Right
      sprite.y = y + border_width
    }
  }
}