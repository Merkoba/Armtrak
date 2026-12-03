App.on_warped = (data) => {
  App.warp_sound_effect()
  App.chat_msg({icon: `🔮`, msg: `You warped to x: ${data.x}, y: ${data.y}`})
}

App.on_warp_hit = (data) => {
  App.warps = data.warps

  App.nearby_sound(data.warp.x, data.warp.y, () => {
    App.play_audio(`hit`)
  })

  App.update_warps()
}

App.on_warp_destroyed = (data) => {
  App.warps = data.warps
  App.chat_msg({icon: `📡`, msg: `${data.warp.name} was DESTROYED by ${data.ship.username}`})
  App.update_warps()

  App.nearby_sound(data.warp.x, data.warp.y, () => {
    App.play_audio(`explosion`)
  })
}

App.on_warp_update = (data) => {
  App.warps = data.warps
  App.update_warps()
}

App.refresh_warps = (data) => {
  if (!App.warps) {
    return
  }

  let any_changed = false

  for (let warp of data.warps) {
    for (let w of App.warps) {
      if (warp.number === w.number) {
        let changed = App.copy_obj(warp, w)

        if (changed.length) {
          any_changed = true
        }
      }
    }
  }

  if (any_changed) {
    App.update_warps()
  }
}

App.update_warps = () => {
  let size = App.vars.warp_size
  let border_color_active = `#3939b8`
  let border_color_inactive = `#57576a`
  let border_color_deadly = `#c45555`
  let border_width = 4
  let graphics = App.warp_markers.graphics

  graphics.clear()

  let offset = border_width / 2
  let rect_size = size - border_width
  let half_size = size / 2

  for (let warp of App.warps) {
    let color

    if (warp.active) {
      color = border_color_active
    }
    else if (warp.deadly) {
      color = border_color_deadly
    }
    else {
      color = border_color_inactive
    }

    graphics.beginFill(`#c76060`)
    graphics.beginStroke(color).setStrokeStyle(border_width)

    let sprite = App.warp_sprites[warp.number - 1]

    if (warp.active) {
      sprite.gotoAndPlay(`cycle_normal`)
    }
    else {
      sprite.gotoAndPlay(`cycle_damaged`)
    }

    let x = warp.x
    let y = warp.y

    let rect_x = x - half_size + offset
    let rect_y = y - half_size + offset

    graphics.drawRect(rect_x, rect_y, rect_size, rect_size)

    sprite.x = x
    sprite.y = y
  }

  App.update_minimap()
}

App.on_warps_moved = (data) => {
  App.warps = data.warps
  App.update_warps()
}

App.all_warps_destroyed = (data) => {
  App.chat_msg({icon: `📡`, msg: `${data.ship.username} destroyed ALL the warps!`})
  App.play_audio(`announce`)
}