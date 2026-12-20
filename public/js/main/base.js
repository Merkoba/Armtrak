App.ship = {}
App.ls_config = `config_v1`
App.SECOND = 1000
App.left_arrow = false
App.right_arrow = false
App.up_arrow = false
App.down_arrow = false
App.charge_press = false
App.shift_press = false
App.fire_press = false
App.lasers = []
App.enemy_lasers = []
App.last_fired = Date.now()
App.ships = []
App.images = []
App.loading_images = new Set()
App.is_admin = false
App.dot_radius = 45
App.dot_radius_small = 28
App.label_size = 8

// Rasterization scale of ship labels, updated with the zoom
App.label_resolution = 2

// Displayed game canvas aspect ratio (3:2)
App.canvas_aspect_ratio = 1200 / 800

App.image_icon = `🖼️`
App.radio_icon = `🔊`
App.activity = false
App.charge_press_date = Date.now()
App.audios = []
App.volume = 100
App.hit_rate = 0
App.joined = false
App.started = false
App.safe_zone_locked = false
App.last_msg = ``
App.msg_counter = 0
App.new_stats = false
App.fx_volume = 1.0
App.chat_mode = `global`

// Log incoming socket events to the console, enabled with ?debug in the URL
App.debug = new URLSearchParams(window.location.search).has(`debug`)

App.init = async () => {
  App.setup_context()
  App.get_config()
  App.setup_settings()
  App.set_view()
  App.after_volume()
  App.setup_sound()
  App.setup_music()
  App.start_chat()
  App.setup_cursor()
  App.activate_key_detection()
  App.setup_touch()
  App.setup_clicks()
  App.setup_focus()
  App.setup_upload()
  App.setup_media()
  App.setup_name_change()
  App.setup_about()
  App.setup_laser_info()
  App.setup_board()
  App.setup_records()
  App.setup_selects()
  App.setup_chat()
  await App.setup_sheets()
  await App.prepare_game()
}