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
  App.update_warps()

  App.nearby_sound(warp.x, warp.y, () => {
    App.play_audio(`explosion`)
  })
}

App.on_warp_update = (data) => {
  App.warps = data.warps
  App.update_warps()
}

App.update_warps = () => {
  let size = App.vars.warp_size
  let border_color_active = `#3939b8`
  let border_color_damaged = `#c45555`
  let border_color_inactive = `#57576a`
  let border_width = 4
  let graphics = App.warp_markers.graphics

  graphics.clear()

  let offset = border_width / 2
  let rect_size = size - border_width
  let half_size = size / 2

  for (let key in App.warps) {
    let warp = App.warps[key]
    let damaged = warp.health < (warp.max_health / 2)
    let color

    if (warp.active) {
      color = damaged ? border_color_damaged : border_color_active
    }
    else {
      color = border_color_inactive
    }

    graphics.beginFill(`#c76060`)
    graphics.beginStroke(color).setStrokeStyle(border_width)

    let sprite = App.warp_sprites[key]

    if (warp.active) {
      sprite.gotoAndPlay(damaged ? `cycle_damaged` : `cycle_normal`)
    }
    else {
      sprite.gotoAndStop(3)
    }

    let x = warp.x
    let y = warp.y

    let rect_x = x - half_size + offset
    let rect_y = y - half_size + offset

    graphics.drawRect(rect_x, rect_y, rect_size, rect_size)

    sprite.x = x
    sprite.y = y
  }
}

App.on_warps_moved = (data) => {
  App.warps = data.warps
  App.update_warps()
}