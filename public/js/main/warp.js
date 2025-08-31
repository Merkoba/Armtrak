App.on_warped = () => {
  App.warp_sound_effect()
}

App.on_warp_destroyed = (data) => {
  App.chat_msg(`📡 The ${data.key} warp was destroyed by ${data.ship.username}.`)
  App.warps = data.warps
  App.update_warps()
}

App.on_warp_activated = (data) => {
  App.chat_msg(`📡 The ${data.key} warp is active again.`)
  App.warps = data.warps
  App.update_warps()
}

App.update_warps = () => {
  let size = App.vars.warp_corner
  let fill_color = `#504f73`
  let border_color_active = `#3939b8`
  let border_color_inactive = `#c76060`
  let border_width = 4
  let canvas_width = App.vars.bg_width
  let canvas_height = App.vars.bg_height
  let graphics = App.corner_markers.graphics

  graphics.clear()
    .beginFill(fill_color)

  for (let key in App.warps) {
    let warp = App.warps[key]
    let color = warp.active ? border_color_active : border_color_inactive
    graphics.beginStroke(color).setStrokeStyle(border_width)

    if (key === `topleft`) {
      graphics.drawRect(0, 0, size, size)
    }
    else if (key === `topright`) {
      graphics.drawRect(canvas_width - size, 0, size, size)
    }
    else if (key === `bottomleft`) {
      graphics.drawRect(0, canvas_height - size, size, size)
    }
    else if (key === `bottomright`) {
      graphics.drawRect(canvas_width - size, canvas_height - size, size, size)
    }
  }
}