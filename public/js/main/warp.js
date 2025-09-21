App.on_warped = (data) => {
  App.warp_sound_effect()
  App.chat_msg({icon: `🔮`, msg: `You warped to x: ${data.x}, y: ${data.y}`})
}

App.on_warp_hit_client = (data) => {
  App.nearby_sound(data.warp.x, data.warp.y, () => {
    App.play_audio(`hit`)
  })

  App.update_warps()
}

App.on_warp_destroyed = (data) => {
  App.refresh_warps(data.warps)
  App.chat_msg({icon: `📡`, msg: `${data.warp.name} was DESTROYED by ${data.ship.username}`})
  App.update_warps()

  App.nearby_sound(data.warp.x, data.warp.y, () => {
    App.play_audio(`explosion`)
  })
}

App.refresh_warps = (warps) => {
  if (!warps || !warps.length) {
    return
  }

  let empty = !App.warps.length

  for (let warp of warps) {
    let w = new App.Warp(warp.number)

    if (empty) {
      App.warps.push(w)
    }
    else {
      for (let w of App.warps) {
        if (warp.number === w.number) {
          App.copy_obj(warp, w)
        }
      }
    }
  }

  App.update_warps()
}

App.on_warp_update = (data) => {
  App.refresh_warps()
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
}

App.on_warps_moved = (data) => {
  App.refresh_warps(data.warps)
  App.update_warps()
}

App.all_warps_destroyed = (data) => {
  App.chat_msg({icon: `📡`, msg: `${data.ship.username} destroyed ALL the warps!`})
  App.play_audio(`announce`)
}