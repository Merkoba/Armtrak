const fs = require(`fs`)
const path = require(`path`)
const IMAGE_SEARCH_TIMEOUT = 8000
const MEDIA_LEVEL_DELAY = 3 * 1000

module.exports = (io, App) => {
  App.max_media_level = 3
  App.media_level = 0

  setInterval(() => {
    if (App.media_level > 0) {
      App.media_level -= 1
    }
  }, MEDIA_LEVEL_DELAY)

  App.on_image_processed = (data) => {
    console.log(`[ON_IMAGE_PROCESSED] Received data:`, data)
    console.log(`[ON_IMAGE_PROCESSED] Username:`, data.username)
    console.log(`[ON_IMAGE_PROCESSED] Username type:`, typeof data.username)
    console.log(`[ON_IMAGE_PROCESSED] Username undefined check:`, data.username !== undefined)

    App.media_level += 1
    let url = `images/render/${data.name}`

    if (data.username !== undefined) {
      console.log(`[ON_IMAGE_PROCESSED] Username is defined, proceeding with socket emit`)
      let obj = {
        type: `add_image`,
        url,
        x: parseInt(data.x),
        y: parseInt(data.y),
        title: data.title,
        username: data.username,
        date: Date.now(),
        name: data.name,
      }

      console.log(`[ON_IMAGE_PROCESSED] Emitting object:`, obj)
      App.add_image(obj)
      io.sockets.emit(`update`, obj)
      console.log(`[ON_IMAGE_PROCESSED] Socket emit completed`)
    } else {
      console.log(`[ON_IMAGE_PROCESSED] Username is undefined, skipping socket emit`)
    }
  }

  App.on_image_error = (data) => {
    let socket = App.get_socket_by_username(data.username)

    if (socket) {
      App.search_error(socket)
    }
  }

  App.do_youtube_search = (socket, data) => {
    if (App.media_level >= App.max_media_level) {
      return
    }

    App.media_level += 1

    App.perform_youtube_search(data.query, (result) => {
      if (result.success) {
        let obj = {
          type: `youtube_result`,
          id: result.id,
          title: result.title,
          username: socket.ak_ship.username,
          date: Date.now(),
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

  App.do_image_search = async (socket, data) => {
    if (App.media_level >= App.max_media_level) {
      return
    }

    App.media_level += 1
    let ans = await App.perform_image_search(data.query)

    if (ans) {
      data.url = ans.url
      data.title = ans.title
      data.username = socket.ak_ship.username
      App.image_worker.postMessage({type: `download`, data})
    }
    else {
      App.search_error(socket)
    }
  }

  App.perform_image_search = async (query) => {
    App.read_file(`image_instance`)
    App.read_file(`image_scraper`)

    let ans

    if (!App.image_instance || !App.image_scraper) {
      return ans
    }

    let https = require(`https`)
    let encoded_query = encodeURIComponent(query)
    let url = `${App.image_instance}/api/v1/images?s=${encoded_query}&scraper=${App.image_scraper}&nsfw=${App.nsfw}`

    try {
      let data = await new Promise((resolve, reject) => {
        let req = https.get(url, (res) => {
          let data = ``

          res.on(`data`, (chunk) => {
            data += chunk
          })

          res.on(`end`, () => resolve(data))
          res.on(`error`, (error) => reject(error))
        }).on(`error`, (error) => reject(error))

        req.setTimeout(IMAGE_SEARCH_TIMEOUT, () => {
          req.destroy(new Error(`Request timed out`))
        })
      })

      let response = JSON.parse(data)

      if (response && response.image && (response.image.length > 0)) {
        let first_image = response.image[0]

        if (first_image.source && (first_image.source.length > 0) && first_image.source[0].url) {
          ans = {
            success: true,
            url: first_image.source[0].url,
            title: first_image.title || `Image`,
          }
        }
      }
    }
    catch (error) {
      //
    }

    return ans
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
                id: video.id.videoId,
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