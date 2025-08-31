App.on_warped = () => {
  App.warp_sound_effect()
}

App.on_warp_destroyed = (data) => {
  App.chat_msg(`📡 The ${data.key} warp was destroyed by ${data.ship.username}`)
}