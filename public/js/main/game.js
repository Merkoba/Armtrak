const UPDATE_GAME_FPS = 30
const UPDATE_STAGE_FPS = 33
const BIG_KILL = 10

App.prepare_game = () => {
  App.create_stage()
  App.setup_images()
  App.scroll_to_bottom()
  App.start_socket()
  App.get_username()
}

App.do_game_update = () => {
  if (!App.started) {
    return
  }

  App.send_activity()
  App.update_stats()

  setTimeout(() => {
    App.do_game_update()
  }, 1000 / UPDATE_GAME_FPS)
}

App.do_stage_update = () => {
  App.update_stage()
  setTimeout(() => {
    App.do_stage_update()
  }, 1000 / UPDATE_STAGE_FPS)
}

App.send_activity = () => {
  if (App.activity) {
    App.socket.emit(`ship_update`, {
      up_arrow: App.up_arrow,
      down_arrow: App.down_arrow,
      left_arrow: App.left_arrow,
      right_arrow: App.right_arrow,
      space_press: App.space_press,
      shift_press: App.shift_press,
      enter_press: App.enter_press,
    })

    App.activity = false
  }
}

App.on_player_join = (username) => {
  App.chat_msg(`🚀 ${username} has joined`)
}

App.on_disconnection = (data) => {
  App.chat_msg(`➡️ ${data.username} has left`)
  App.remove_ship(data.username)
}

App.on_game_update = (data) => {
  App.update_ships(data)
  App.update_lasers(data)
  App.warps = data.warps
  App.refresh_stage()
}

App.on_destroyed = (data) => {
  let d = data.destroyer_ship
  let dd = data.destroyed_ship
  let kills = ``

  if (dd.kills >= BIG_KILL) {
    kills += ` (Big Kill)`
  }

  if (data.kills > 1) {
    kills += ` (${data.kills} kills in a row)`
  }

  if (App.my_thing(dd)) {
    App.stop_stuff()
  }

  let u1 = d.username
  let u2 = dd.username
  App.show_explosion(dd.x, dd.y)

  if (data.mode === `laser`) {
    App.chat_msg(`💥 ${u1} destroyed ${u2}${kills}`)
  }
  else if (data.mode === `explosion`) {
    App.chat_msg(`❤️‍🔥 ${u1} OBLITERATED ${u2}${kills}`)
  }
  else if (data.mode === `crash`) {
    App.chat_msg(`🚛 ${u1} SMASHED ${u2}${kills}`)
  }
}

App.on_self_destroy = (data) => {
  App.stop_stuff()
  App.show_explosion(data.ship.x, data.ship.y)
  App.chat_msg(`🤪 ${data.ship.username} went crazy`)
}

App.stop_stuff = () => {
  App.cancel_space_charge()
  App.stop_boost_sound()
  App.stop_charge_sound()
  App.stop_boom_sound()
}

App.on_crash = (data) => {
  App.nearby_sound(data.target.x, data.target.y, () => {
    App.play_audio(`hit`)
  })
}