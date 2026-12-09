App.start_socket = () => {
  App.socket = io({reconnection: false})

  App.socket.on(`update`, (data) => {
    if (![
      `chat_msg`,
      `local_chat_msg`,
      `game_update`,
      `lasers_fired`,
      `laser_hit`,
      `laser_hit_safe_zone`,
    ].includes(data.type)) {
      console.info(data.type)
    }

    if (data.type === `chat_msg`) {
      App.chat_msg({msg: data.msg, uname: data.username})
    }
    else if (data.type === `local_chat_msg`) {
      App.local_chat_msg({msg: data.msg, uname: data.username})
    }
    else if (data.type === `joined`) {
      App.on_player_join(data.username)
    }
    else if (data.type === `on_join`) {
      App.on_join(data)
    }
    else if (data.type === `youtube_result`) {
      App.youtube = data
      App.play_youtube(true)
    }
    else if (data.type === `search_error`) {
      App.chat_msg({msg: `(Nothing was found)`})
    }
    else if (data.type === `game_update`) {
      App.on_game_update(data)
    }
    else if (data.type === `lasers_fired`) {
      App.on_lasers_fired(data)
    }
    else if (data.type === `laser_hit`) {
      App.on_laser_hit(data)
    }
    else if (data.type === `laser_hit_safe_zone`) {
      App.on_laser_hit_safe_zone(data)
    }
    else if (data.type === `success`) {
      App.chat_msg({msg: data.message})
    }
    else if (data.type === `error`) {
      App.chat_msg({msg: data.message})
    }
    else if (data.type === `destroyed`) {
      App.on_destroyed(data)
    }
    else if (data.type === `self_destroy`) {
      App.on_self_destroy(data)
    }
    else if (data.type === `respawn`) {
      App.on_respawn(data)
    }
    else if (data.type === `bounce`) {
      App.on_bounce(data)
    }
    else if (data.type === `upgrade`) {
      App.on_upgrade(data)
    }
    else if (data.type === `add_image`) {
      App.add_image(data)
    }
    else if (data.type === `connection_lost`) {
      window.location = `/`
    }
    else if (data.type === `disconnection`) {
      App.on_disconnection(data)
    }
    else if (data.type === `kicked`) {
      App.on_kicked()
    }
    else if (data.type === `crash`) {
      App.on_crash(data)
    }
    else if (data.type === `warp`) {
      App.on_warped(data)
    }
    else if (data.type === `warp_hit`) {
      App.on_warp_hit(data)
    }
    else if (data.type === `warp_destroyed`) {
      App.on_warp_destroyed(data)
    }
    else if (data.type === `warp_update`) {
      App.on_warp_update(data)
    }
    else if (data.type === `warps_moved`) {
      App.on_warps_moved(data)
    }
    else if (data.type === `clear_images`) {
      App.clear_images()
    }
    else if (data.type === `remove_images`) {
      App.remove_images(data.names)
    }
    else if (data.type === `admin_status`) {
      App.on_admin_status(data)
    }
    else if (data.type === `stop_youtube`) {
      App.stop_youtube()
    }
    else if (data.type === `name_change`) {
      App.name_change(data)
    }
    else if (data.type === `explosion`) {
      App.laser_explosion(data)
    }
    else if (data.type === `all_warps_destroyed`) {
      App.all_warps_destroyed(data)
    }
    else if (data.type === `afk_on`) {
      App.afk_on()
    }
    else if (data.type === `afk_off`) {
      App.afk_off()
    }
    else if (data.type === `pick_laser`) {
      App.pick_laser()
    }
    else if (data.type === `burning`) {
      App.ship_burning(data)
    }
  })

  App.socket.on(`disconnect`, () => {
    if (!App.started) {
      return
    }

    App.started = false
    DOM.el(`#canvas_container`).classList.add(`disabled`)
    App.chat_msg({icon: `⛓️‍💥`, msg: `You were disconnected. Maybe there's a new version. Try reloading`})
  })
}