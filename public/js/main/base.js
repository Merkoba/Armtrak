App.left_arrow = false
App.right_arrow = false
App.up_arrow = false
App.down_arrow = false
App.space_press = false
App.lasers = []
App.enemy_lasers = []
App.last_fired = Date.now()
App.enemy_ships = []
App.sound = true
App.music = true
App.images = []
App.max_username_length = 28
App.dot_radius = 45
App.dot_radius_small = 28
App.label_size = 8
App.image_icon = `🖼️`
App.radio_icon = `🔊`
App.max_images = 18
App.big_image_width = 2000
App.big_image_height = 2000
App.activity = false
App.space_press_date = Date.now()
App.audios = []

App.init = () => {
  App.prepare_game()
}