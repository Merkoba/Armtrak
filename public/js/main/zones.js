App.show_safe_zone = () => {
  let image = new Image()
  image.src = `img/safe_zone.png`
  App.safe_zone = new createjs.Bitmap(image)
  App.add_to_stage(App.safe_zone, `zone`)

  image.onload = function() {
    App.safe_zone.x = (App.vars.bg_width / 2) - (image.width / 2)
    App.safe_zone.y = (App.vars.bg_height / 2) - (image.height / 2)
    App.safe_zone_radius = image.height / 2
  }
}