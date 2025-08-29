const fs = require(`fs`)
const path = require(`path`)

module.exports = (io, App) => {
  App.images = []
  App.youtube_key = ``
  App.image_instance = ``
  App.image_scraper = ``
  App.scores = []
  App.max_username_length = 28

  let sockets_dir = path.join(__dirname, `../sockets`)

  fs.readdirSync(sockets_dir).forEach(file => {
    if ((file !== `main.js`) && file.endsWith(`.js`)) {
      require(path.join(sockets_dir, file))(io, App)
    }
  })

  App.init = () => {
    App.read_file(`images`, `json`, [])
    App.read_file(`youtube`, `json`)
    App.read_file(`nsfw`)
    App.safe_zone_color = App.get_random_color()

    if (!App.nsfw) {
      App.write_file(`nsfw`, `no`)
    }

    App.start_game()
  }

  App.init()
}