const fs = require(`fs`)
const path = require(`path`)

module.exports = (io, App) => {
  App.images = []
  App.youtube_key = ``
  App.image_instance = ``
  App.image_scraper = ``
  App.scores = []

  let sockets_dir = path.join(__dirname, `../sockets`)
  let priority = [`thing.js`]

  // Load priority files first
  priority.forEach(file => {
    let file_path = path.join(sockets_dir, file)
    if (fs.existsSync(file_path)) {
      require(file_path)(io, App)
    }
  })

  // Most files
  fs.readdirSync(sockets_dir).forEach(file => {
    if ((file !== `main.js`) && file.endsWith(`.js`) && !priority.includes(file)) {
      require(path.join(sockets_dir, file))(io, App)
    }
  })

  // Shared util file
  let utils_path = path.join(__dirname, `../public/js/main/shared.js`)

  if (fs.existsSync(utils_path)) {
    require(utils_path)(io, App)
  }

  App.init = () => {
    App.read_file(`images`, `json`, [])
    App.read_file(`youtube`, `json`)
    App.read_file(`nsfw`)

    if (!App.nsfw) {
      App.write_file(`nsfw`, `no`)
    }

    App.start_game()
  }

  App.init()
}