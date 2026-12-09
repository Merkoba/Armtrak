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

// Visual style of the animated frame for each warp state
App.warp_frame_styles = {
  active: {color: `#5b5bff`, glow_color: `#3ddc6a`, speed: 0.8, glow: 0.45, breathe: 3},
  deadly: {color: `#e05050`, glow_color: `#e05050`, speed: 2.2, glow: 0.55, breathe: 4},
  inactive: {color: `#6a6a80`, glow_color: `#6a6a80`, speed: 0, glow: 0, breathe: 0},
}

App.get_warp_state = (warp) => {
  if (warp.active) {
    return `active`
  }
  else if (warp.deadly) {
    return `deadly`
  }

  return `inactive`
}

App.update_warps = () => {
  let size = App.vars.warp_size

  // The fill only sits behind the art, the frame around it is drawn every tick by animate_warps
  let inner_size = size - 8
  let half_inner = inner_size / 2
  let graphics = App.warp_markers
  graphics.clear()

  for (let warp of App.warps) {
    let sprite = App.warp_sprites[warp.number - 1]

    if (warp.active) {
      App.play_animation(sprite, `cycle_normal`)
    }
    else {
      App.play_animation(sprite, `cycle_damaged`)
    }

    graphics
      .rect(warp.x - half_inner, warp.y - half_inner, inner_size, inner_size)
      .fill(`#c76060`)

    sprite.x = warp.x
    sprite.y = warp.y
  }

  App.animate_warps()
  App.update_minimap()
}

// Redraw the warp frames: corner brackets that breathe outward plus a pulsing glow.
// Called every tick, it's only a handful of lines per warp
App.animate_warps = () => {
  let graphics = App.warp_frames

  if (!graphics || !App.warps) {
    return
  }

  graphics.clear()
  let time = performance.now() / 1000
  let half_size = App.vars.warp_size / 2
  let bracket_len = App.vars.warp_size * 0.28
  let bracket_width = 4
  let glow_rings = 3

  for (let warp of App.warps) {
    let style = App.warp_frame_styles[App.get_warp_state(warp)]

    // Offset the phase per warp so they don't all pulse in sync
    let phase = warp.number * 1.7
    let pulse = (Math.sin((time * style.speed * Math.PI * 2) + phase) + 1) / 2

    let x = warp.x
    let y = warp.y

    // Glow: expanding rings that fade with distance and brighten with the pulse
    if (style.glow > 0) {
      for (let i = 1; i <= glow_rings; i++) {
        let spread = half_size + (i * 3) + (pulse * 3)
        let alpha = style.glow * (1 - (i / (glow_rings + 1))) * (0.3 + (0.7 * pulse))

        graphics
          .rect(x - spread, y - spread, spread * 2, spread * 2)
          .stroke({width: 2, color: style.glow_color, alpha})
      }
    }

    // Corner brackets, pushed outward by the breathing pulse
    let edge = half_size - (bracket_width / 2) + (pulse * style.breathe)

    for (let [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      let cx = x + (sx * edge)
      let cy = y + (sy * edge)

      graphics
        .moveTo(cx, cy - (sy * bracket_len))
        .lineTo(cx, cy)
        .lineTo(cx - (sx * bracket_len), cy)
    }

    graphics.stroke({width: bracket_width, color: style.color, cap: `square`, join: `miter`})
  }
}

App.on_warps_moved = (data) => {
  App.warps = data.warps
  App.update_warps()
}

App.all_warps_destroyed = (data) => {
  App.chat_msg({icon: `📡`, msg: `${data.ship.username} destroyed ALL the warps!`})
  App.play_audio(`announce`)
}