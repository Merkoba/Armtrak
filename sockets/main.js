const fs = require(`fs`)
const path = require(`path`)

module.exports = (io, App) => {
  App.images = []
  App.youtube_key = ``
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

  let shared_files = [
    `thing.js`,
  ]

  let shared_dir = path.join(__dirname, `../public/js/shared`)

  if (fs.existsSync(shared_dir)) {
    // Load priority shared files first
    shared_files.forEach(file => {
      let file_path = path.join(shared_dir, file)

      if (fs.existsSync(file_path)) {
        require(file_path)(io, App)
      }
    })

    // Then the rest
    fs.readdirSync(shared_dir).forEach(file => {
      if (file.endsWith(`.js`) && !shared_files.includes(file)) {
        let file_path = path.join(shared_dir, file)
        require(file_path)(io, App)
      }
    })
  }

  App.init = () => {
    App.read_file(`images`, `json`, [])
    App.read_file(`youtube`, `json`)
    App.read_file(`nsfw`)
    App.load_image_instances()
    App.load_bans()
    App.init_board()
    App.init_records()
    App.start_control_socket()

    if (!App.nsfw) {
      App.write_file(`nsfw`, `no`)
    }

    App.start_game()
  }

  App.init()
}