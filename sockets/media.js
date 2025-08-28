const fs = require(`fs`)
const path = require(`path`)

module.exports = (io, App) => {
  App.on_image_placed = (data) => {
    let url = `images/render/${data.name}`

    if (data.username !== undefined) {
      let obj = {
        type: `image_placed`,
        url,
        x: data.x,
        y: data.y,
        title: data.title,
        username: data.username,
        date: Date.now(),
        name: data.name,
      }

      App.add_image(obj)
      io.sockets.emit(`update`, obj)
    }
  }

  App.do_youtube_search = (socket, data) => {
    App.perform_youtube_search(data.query, (result) => {
      if (result.success) {
        let obj = {
          type: `youtube_result`,
          video_id: result.video_id,
          title: result.title,
          username: socket.ak_username,
        }

        io.sockets.emit(`update`, obj)
        App.write_file(`youtube`, JSON.stringify(obj), false)
        App.youtube = obj
      }
      else {
        App.search_error(socket)
      }
    })
  }

  App.perform_image_search = (socket, query, callback) => {
    App.read_file(`image_instance`)
    App.read_file(`image_scraper`)

    if (!App.image_instance || !App.image_scraper) {
      callback({
        success: false,
        message: `Image search configuration not properly set`,
      })

      App.search_error(socket)
      return
    }

    let https = require(`https`)
    let encoded_query = encodeURIComponent(query)
    let url = `${App.image_instance}/api/v1/images?s=${encoded_query}&scraper=${App.image_scraper}&nsfw=${App.nsfw}`

    https.get(url, (res) => {
      let data = ``

      res.on(`data`, (chunk) => {
        data += chunk
      })

      res.on(`end`, () => {
        try {
          let response = JSON.parse(data)

          if (response && response.image && (response.image.length > 0)) {
            let first_image = response.image[0]

            if (first_image.source && (first_image.source.length > 0) && first_image.source[0].url) {
              callback({
                success: true,
                imageUrl: first_image.source[0].url,
                title: first_image.title || `Image`,
              })
            }
            else {
              callback({
                success: false,
                message: `No valid image URL found`,
              })

              App.search_error(socket)
            }
          }
          else {
            callback({
              success: false,
              message: `No image results found`,
            })

            App.search_error(socket)
          }
        }
        catch (error) {
          callback({
            success: false,
            message: `Failed to parse image search response`,
          })

          App.search_error(socket)
        }
      })
    })
      .on(`error`, (error) => {
        callback({
          success: false,
          message: `Image search request failed`,
        })

        App.search_error(socket)
      })
  }

  App.perform_youtube_search = (query, callback) => {
    App.read_file(`youtube_key`)

    if (!App.youtube_key) {
      callback({
        success: false,
        message: `YouTube API key not configured`,
      })

      return
    }

    let https = require(`https`)
    let query_string = require(`querystring`)

    let params = query_string.stringify({
      part: `snippet`,
      type: `video`,
      q: query,
      key: App.youtube_key,
      maxResults: 1,
    })

    let url = `https://www.googleapis.com/youtube/v3/search?${params}`

    https.get(url, (res) => {
      let data = ``

      res.on(`data`, (chunk) => {
        data += chunk
      })

      res.on(`end`, () => {
        try {
          let response = JSON.parse(data)

          if (response && response.items && (response.items.length > 0)) {
            let video = response.items[0]

            if (video.id && video.id.videoId) {
              callback({
                success: true,
                video_id: video.id.videoId,
                title: video.snippet.title,
              })
            }
            else {
              callback({
                success: false,
                message: `No valid video found`,
              })
            }
          }
          else {
            callback({
              success: false,
              message: `No search results found`,
            })
          }
        }
        catch (error) {
          console.error(`YouTube API response parsing error:`, error)
          callback({
            success: false,
            message: `Failed to parse YouTube response`,
          })
        }
      })
    })
      .on(`error`, (error) => {
        console.error(`YouTube API request error:`, error)
        callback({
          success: false,
          message: `YouTube search request failed`,
        })
      })
  }

  App.add_image = (data) => {
    App.images.push(data)

    if (App.images.length > App.vars.max_images) {
      App.images = App.images.slice(-App.vars.max_images)
    }

    App.write_file(`images`, JSON.stringify(App.images), false)
    App.clean_unused_images()
  }

  App.clean_unused_images = () => {
    let render_dir = path.join(__dirname, `../public/images/render`)

    fs.readdir(render_dir, (err, files) => {
      if (err) {
        console.error(`Failed to read render directory:`, err)
        return
      }

      let valid_names = new Set(App.images.map(image => image.name))

      files.forEach(file => {
        let name = path.basename(file)

        if (name.startsWith(`.`)) {
          return
        }

        if (!valid_names.has(name)) {
          let file_path = path.join(render_dir, file)

          fs.unlink(file_path, (err) => {
            if (err) {
              console.error(`Failed to delete file ${file}:`, err)
            }
            else {
              console.info(`Deleted unused image: ${file}`)
            }
          })
        }
      })
    })
  }

  App.clear_images = () => {
    App.write_file(`images`, ``, false)
    App.images = []

    io.sockets.emit(`update`, {
      type: `clear_images`,
    })

    App.clean_unused_images()
  }

  App.enable_nsfw = () => {
    App.write_file(`nsfw`, `yes`)
  }

  App.disable_nsfw = () => {
    App.write_file(`nsfw`, `no`)
  }

  App.stop_youtube = () => {
    App.write_file(`youtube`, ``, false)
    App.youtube = undefined

    io.sockets.emit(`update`, {
      type: `stop_youtube`,
    })
  }

  App.search_error = (socket) => {
    socket.emit(`update`, {
      type: `search_error`,
    })
  }
}