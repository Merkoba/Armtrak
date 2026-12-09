const fs = require(`fs`)
const path = require(`path`)
const IMAGE_SEARCH_TIMEOUT = 8000
const MEDIA_LEVEL_DELAY = 3 * 1000

module.exports = (io, App) => {
  App.max_media_level = 3
  App.media_level = 0

  App.get_youtube_id = (url) => {
    // Handle youtu.be URLs
    if (url.includes(`youtu.be/`)) {
      const match = url.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/)
      return match ? match[1] : null
    }

    // Handle youtube.com URLs
    if (url.includes(`youtube.com/watch`)) {
      const match = url.match(/[?&]v=([a-zA-Z0-9_-]{11})/)
      return match ? match[1] : null
    }

    // Handle youtube.com/embed URLs
    if (url.includes(`youtube.com/embed/`)) {
      const match = url.match(/embed\/([a-zA-Z0-9_-]{11})/)
      return match ? match[1] : null
    }

    // Handle youtube.com/shorts URLs
    if (url.includes(`youtube.com/shorts/`)) {
      const match = url.match(/shorts\/([a-zA-Z0-9_-]{11})/)
      return match ? match[1] : null
    }

    return null
  }

  setInterval(() => {
    if (App.media_level > App.max_media_level) {
      App.media_level = App.max_media_level
    }

    if (App.media_level > 0) {
      App.media_level -= 1
    }
  }, MEDIA_LEVEL_DELAY)

  App.on_image_processed = (data) => {
    let url = `images/render/${data.name}`

    if (data.username !== undefined) {
      let socket = App.get_socket_by_username(data.username)

      if (!socket) {
        return
      }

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

      let ship = socket.ak_ship

      if (!ship) {
        return
      }

      App.add_image(obj)
      App.emit_all(`update`, obj)
    }
  }

  App.on_image_error = (data) => {
    let socket = App.get_socket_by_username(data.username)

    if (socket) {
      App.search_error(socket)
    }
  }

  App.do_youtube_search = (socket, data) => {
    let ship = socket ? socket.ak_ship : null
    let username = ship ? ship.username : data && data.username

    if (!data || !username) {
      return
    }

    if (socket && (App.media_level >= App.max_media_level)) {
      return
    }

    function use_obj(obj) {
      App.emit_all(`update`, obj)
      App.write_file(`youtube`, JSON.stringify(obj), false)
      App.youtube = obj
    }

    function handle_error() {
      if (socket) {
        App.search_error(socket)
      }
      else {
        console.error(`YouTube search failed`)
      }
    }

    if (socket) {
      App.media_level += 1
    }

    // If video_id provided directly, prefer that
    if ((typeof data.video_id === `string`) && data.video_id) {
      App.perform_youtube_search({id: data.video_id}, (result) => {
        if (result.success) {
          use_obj({
            type: `youtube_result`,
            id: result.id,
            title: result.title,
            username,
            date: Date.now(),
          })
        }
        else {
          handle_error()
        }
      })

      return
    }

    if ((typeof data.query !== `string`) || !data.query.trim()) {
      return
    }

    if (data.query.includes(`youtube`) || data.query.includes(`youtu.be`)) {
      let video_id = App.get_youtube_id(data.query)

      if (video_id) {
        // If we have an ID, try to fetch the title via API
        App.perform_youtube_search({id: video_id}, (result) => {
          if (result.success) {
            use_obj({
              type: `youtube_result`,
              id: video_id,
              title: result.title,
              username,
              date: Date.now(),
            })
          }
          else {
            // Fallback to default title if API lookup fails
            use_obj({
              type: `youtube_result`,
              id: video_id,
              title: `YouTube Video`,
              username,
              date: Date.now(),
            })
          }
        })

        return
      }
    }

    App.perform_youtube_search(data.query, (result) => {
      if (socket && !socket.ak_ship) {
        return
      }

      if (result.success) {
        let obj = {
          type: `youtube_result`,
          id: result.id,
          title: result.title,
          username,
          date: Date.now(),
        }

        use_obj(obj)
      }
      else {
        handle_error()
      }
    })
  }

  App.do_image_search = async (socket, data) => {
    let ship = socket.ak_ship

    if (!ship) {
      return
    }

    if (App.media_level >= App.max_media_level) {
      return
    }

    App.media_level += 1
    let query = (data.query || ``).trim()
    let x = Number.isFinite(Number(data.x)) ? Number(data.x) : ship.x
    let y = Number.isFinite(Number(data.y)) ? Number(data.y) : ship.y

    // Client controlled, it could be any type
    let def_title = ((typeof data.title === `string`) && data.title.slice(0, 100)) || `Image`

    // If the query is a URL, bypass search and directly download it
    if (query.startsWith(`http://`) || query.startsWith(`https://`)) {
      let title

      try {
        let u = new URL(query)

        // Use filename from URL as title if present; otherwise default
        let last = u.pathname.split(`/`).pop()
        title = last && (last.length > 0) ? decodeURIComponent(last).slice(0, 100) : def_title
      }
      catch (e) {
        // Fallbacks if URL parsing fails
        title = def_title
      }

      App.image_worker.postMessage({
        type: `download`,
        data: {
          url: query,
          title,
          x,
          y,
          username: ship.username,
        },
      })

      return
    }

    let ans = await App.perform_image_search(query)

    if (ans) {
      App.image_worker.postMessage({
        type: `download`,
        data: {
          url: ans.url,
          title: ans.title,
          x,
          y,
          username: ship.username,
        },
      })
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

  App.perform_youtube_search = (opts, callback) => {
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

    // Support both text query and lookup by specific video ID
    let is_id_lookup = (typeof opts === `object`) && opts && opts.id

    let url

    if (is_id_lookup) {
      // Use Videos API to fetch snippet (title) by ID
      let params = query_string.stringify({
        part: `snippet`,
        id: opts.id,
        key: App.youtube_key,
        maxResults: 1,
      })

      url = `https://www.googleapis.com/youtube/v3/videos?${params}`
    }
    else {
      let params = query_string.stringify({
        part: `snippet`,
        type: `video`,
        q: opts,
        key: App.youtube_key,
        maxResults: 1,
      })

      url = `https://www.googleapis.com/youtube/v3/search?${params}`
    }

    let done = false

    // Make sure the callback runs exactly once
    let finish = (result) => {
      if (done) {
        return
      }

      done = true
      callback(result)
    }

    let req = https.get(url, (res) => {
      let data = ``

      res.on(`data`, (chunk) => {
        data += chunk
      })

      res.on(`end`, () => {
        try {
          let response = JSON.parse(data)

          if (response && response.items && (response.items.length > 0)) {
            let video = response.items[0]

            if (is_id_lookup) {
              // videos.list returns items with id as the string id and snippet
              if (video.id && video.snippet && video.snippet.title) {
                finish({
                  success: true,
                  id: typeof video.id === `string` ? video.id : video.id.videoId || opts.id,
                  title: video.snippet.title,
                })
              }
              else {
                finish({
                  success: false,
                  message: `No video found for ID`,
                })
              }
            }
            else if (video.id && video.id.videoId) {
              finish({
                success: true,
                id: video.id.videoId,
                title: video.snippet.title,
              })
            }
            else {
              finish({
                success: false,
                message: `No valid video found`,
              })
            }
          }
          else {
            finish({
              success: false,
              message: `No search results found`,
            })
          }
        }
        catch (error) {
          console.error(`YouTube API response parsing error:`, error)

          finish({
            success: false,
            message: `Failed to parse YouTube response`,
          })
        }
      })
    })
      .on(`error`, (error) => {
        console.error(`YouTube API request error:`, error)

        finish({
          success: false,
          message: `YouTube search request failed`,
        })
      })

    // Without a timeout a stalled request would never call back
    req.setTimeout(IMAGE_SEARCH_TIMEOUT, () => {
      req.destroy(new Error(`Request timed out`))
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

          fs.stat(file_path, (err, stats) => {
            if (err) {
              return
            }

            // Don't delete files younger than 60 seconds
            if ((Date.now() - stats.mtimeMs) < 60000) {
              return
            }

            fs.unlink(file_path, (err) => {
              if (err) {
                console.error(`Failed to delete file ${file}:`, err)
              }
            })
          })
        }
      })
    })
  }

  // Removes the placed images matching `filter`, for everyone. Their files are deleted
  // right away (not left to clean_unused_images) since this is used to take down bad content.
  // Returns the removed images.
  App.remove_images = (filter) => {
    let removed = App.images.filter(filter)

    if (!removed.length) {
      return removed
    }

    App.images = App.images.filter(image => !removed.includes(image))
    App.write_file(`images`, JSON.stringify(App.images), false)
    let render_dir = path.join(__dirname, `../public/images/render`)

    for (let image of removed) {
      fs.unlink(path.join(render_dir, path.basename(image.name)), (err) => {
        if (err && (err.code !== `ENOENT`)) {
          console.error(`Failed to delete image ${image.name}:`, err)
        }
      })
    }

    App.emit_all(`update`, {
      type: `remove_images`,
      names: removed.map(image => image.name),
    })

    return removed
  }

  App.clear_images = () => {
    App.write_file(`images`, ``, false)
    App.images = []

    App.emit_all(`update`, {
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

    App.emit_all(`update`, {
      type: `stop_youtube`,
    })
  }

  App.search_error = (socket) => {
    App.emit(socket, `update`, {
      type: `search_error`,
    })
  }
}