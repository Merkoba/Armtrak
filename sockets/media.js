const fs = require(`fs`)
const path = require(`path`)
const YOUTUBE_SEARCH_TIMEOUT = 8000
const MEDIA_LEVEL_DELAY = 3 * 1000
const YOUTUBE_CACHE_TTL = 10 * 60 * 1000
const YOUTUBE_CACHE_MAX = 100

// How many results the pickers get
const IMAGE_RESULTS = 12
const YOUTUBE_RESULTS = 8

module.exports = (io, App) => {
  App.max_media_level = 3
  App.media_level = 0

  // YouTube search key -> {date, videos}
  App.youtube_cache = new Map()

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

    let ship = App.get_image_owner(data)

    if (!ship) {
      return
    }

    let obj = {
      type: `add_image`,
      url,
      x: parseInt(data.x),
      y: parseInt(data.y),
      title: data.title,
      username: ship.username,
      date: Date.now(),
      name: data.name,
    }

    App.add_image(obj)
    App.emit_all(`update`, obj)
  }

  // The ship that queued an image job, if it's still connected. Found by id: by name,
  // a rename while the image downloaded dropped it, and a player who left could have
  // their name taken by someone else who then got the credit
  App.get_image_owner = (data) => {
    let ship = App.ships.find(s => s.id === data.ship_id)

    if (!ship || !ship.get_socket()) {
      return null
    }

    return ship
  }

  // The download or processing failed, the image itself was found (or uploaded) fine
  App.on_image_error = (data) => {
    let ship = App.get_image_owner(data)
    let socket = ship ? ship.get_socket() : null

    if (socket) {
      App.emit(socket, `update`, {
        type: `error`,
        message: `Couldn't load that image, try another one`,
      })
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
          ship_id: ship.id,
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
          ship_id: ship.id,
        },
      })
    }
    else {
      App.search_error(socket)
    }
  }

  // Call a YouTube Data API endpoint. Resolves with the parsed JSON, throws on any failure
  App.youtube_api = async (endpoint, params) => {
    App.read_file(`youtube_key`)

    if (!App.youtube_key) {
      throw new Error(`YouTube API key not configured`)
    }

    let query = new URLSearchParams({...params, key: App.youtube_key})

    // Without a timeout a stalled request would never resolve
    let res = await fetch(`https://www.googleapis.com/youtube/v3/${endpoint}?${query}`, {
      signal: AbortSignal.timeout(YOUTUBE_SEARCH_TIMEOUT),
    })

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`)
    }

    return await res.json()
  }

  // Search titles come HTML-escaped (like &#39;), and the client shows them as plain text
  App.decode_entities = (s) => {
    let map = {"&amp;": `&`, "&quot;": `"`, "&#39;": `'`, "&lt;": `<`, "&gt;": `>`}
    return String(s).replace(/&(amp|quot|#39|lt|gt);/g, (m) => map[m])
  }

  // Search YouTube, resolves with up to `max` videos as {id, title, channel, thumb}.
  // A search costs 100 of the daily 10k API quota units, so recent queries are cached
  App.youtube_search_list = async (query, max) => {
    let key = `${max}:${query.toLowerCase()}`
    let cached = App.youtube_cache.get(key)

    if (cached && ((Date.now() - cached.date) < YOUTUBE_CACHE_TTL)) {
      return cached.videos
    }

    let response = await App.youtube_api(`search`, {
      part: `snippet`,
      type: `video`,
      q: query,
      maxResults: max,
    })

    let items = Array.isArray(response?.items) ? response.items : []
    let videos = []

    for (let item of items) {
      let id = item?.id?.videoId

      if (!id || !item.snippet) {
        continue
      }

      let thumbs = item.snippet.thumbnails || {}

      videos.push({
        id,
        title: App.decode_entities(item.snippet.title || `YouTube Video`),
        channel: App.decode_entities(item.snippet.channelTitle || ``),
        thumb: (thumbs.medium || thumbs.default || {}).url || ``,
      })
    }

    App.youtube_cache.delete(key)
    App.youtube_cache.set(key, {date: Date.now(), videos})

    // Maps keep insertion order, so the first key is the oldest
    if (App.youtube_cache.size > YOUTUBE_CACHE_MAX) {
      App.youtube_cache.delete(App.youtube_cache.keys().next().value)
    }

    return videos
  }

  // Find one video by text query or by {id}, and call back with {success, id, title} or {success: false, message}
  App.perform_youtube_search = (opts, callback) => {
    let is_id_lookup = (typeof opts === `object`) && opts && opts.id

    let run = async () => {
      if (is_id_lookup) {
        let response = await App.youtube_api(`videos`, {part: `snippet`, id: opts.id, maxResults: 1})
        let video = response?.items?.[0]

        if (video && video.id && video.snippet && video.snippet.title) {
          return {success: true, id: video.id, title: video.snippet.title}
        }

        return {success: false, message: `No video found for ID`}
      }

      let videos = await App.youtube_search_list(opts, 1)

      if (videos.length) {
        return {success: true, id: videos[0].id, title: videos[0].title}
      }

      return {success: false, message: `No search results found`}
    }

    // catch before then, so an error thrown by the callback itself can't make it run twice
    run()
      .catch((error) => {
        console.error(`YouTube API request failed:`, error.message)
        return {success: false, message: `YouTube search request failed`}
      })
      .then(callback)
  }

  // Reply to a media_results request with an error so the popup unlocks right away
  App.emit_media_error = (socket, data, error) => {
    if (!socket || !data || ![`image`, `youtube`].includes(data.kind)) {
      return
    }

    let query = typeof data.query === `string` ? data.query.trim().slice(0, 200).trim() : ``
    let id = Number.isInteger(data.id) ? data.id : undefined

    App.emit(socket, `update`, {
      type: `media_results`,
      kind: data.kind,
      query,
      id,
      results: [],
      error,
    })
  }

  // Search images or YouTube and send the results back to the searcher only, to pick from.
  // Nothing is shared until they pick one (image_url / youtube_search with a video_id)
  App.do_media_results = async (socket, kind, query, id) => {
    let results
    let error

    if (kind === `image`) {
      results = await App.search_images(query)

      if (results) {
        results = results.slice(0, IMAGE_RESULTS)
      }
      else {
        error = `Image search isn't available right now`
      }
    }
    else {
      try {
        results = await App.youtube_search_list(query, YOUTUBE_RESULTS)
      }
      catch (e) {
        console.error(`YouTube search failed:`, e.message)
        error = `YouTube search isn't available right now`
      }
    }

    App.emit(socket, `update`, {
      type: `media_results`,
      kind,
      query,
      id,
      results: results || [],
      error,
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