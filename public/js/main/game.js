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
    console.log(44)
    App.socket.emit(`ship_update`, {
      up_arrow: App.up_arrow,
      down_arrow: App.down_arrow,
      left_arrow: App.left_arrow,
      right_arrow: App.right_arrow,
      space_press: App.space_press,
      shift_press: App.shift_press,
    })

    App.activity = false
  }
}

App.on_disconnection = (data) => {
  App.chat_msg(`➡️ ${data.username} has left`)
  App.remove_ship(data.username)
}

App.on_game_update = (data) => {
  App.update_ships(data)
  App.update_lasers(data)
  App.refresh_stage()
}

App.on_destroyed = (data) => {
  let kills = ``

  if (data.destroyed_ship.kills >= BIG_KILL) {
    kills += ` (Big Kill)`
  }

  if (data.kills > 1) {
    kills += ` (${data.kills} kills in a row)`
  }

  if (App.my_thing(data.destroyed_ship)) {
    App.stop_stuff()
  }

  let u1 = data.destroyer_ship.username
  let u2 = data.destroyed_ship.username
  App.show_explosion(data.destroyed_ship.x, data.destroyed_ship.y)
  App.chat_msg(`💥 ${u1} destroyed ${u2}${kills}`)
}

App.stop_stuff = () => {
  App.cancel_space_charge()
  App.stop_boost_sound()
}