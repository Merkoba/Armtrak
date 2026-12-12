App.volume_step = 5

// How long a freshly loaded video may sit "unstarted" before it is treated as autoplay-blocked
const YT_BLOCKED_CHECK_DELAY = 4 * 1000

// YouTube command configuration
const YT_CMD_BASES = [`yt`]
const YT_CMD_PREFIXES = [``, `.`, `/`]
const YT_CMD_TOKENS = []

for (let p of YT_CMD_PREFIXES) {
  for (let c of YT_CMD_BASES) {
    YT_CMD_TOKENS.push(`${p}${c} `)
  }
}

App.setup_music = () => {
  if (App.config.music === undefined) {
    App.config.music = true
    App.save_config()
  }

  // Leftover list of every played song id from the old startup autoplay
  if (App.config.played) {
    delete App.config.played
    App.save_config()
  }

  // Songs picked by others start without a user gesture, so retry blocked ones on the next one
  DOM.ev(document, `keydown`, App.resume_blocked_yt)
  DOM.ev(document, `mousedown`, App.resume_blocked_yt)
  App.check_music()
}

App.volume_up = () => {
  App.config.volume += App.volume_step

  if (App.config.volume > 100) {
    App.config.volume = 100
  }

  App.after_volume()
}

App.volume_down = () => {
  App.config.volume -= App.volume_step

  if (App.config.volume < 0) {
    App.config.volume = 0
  }

  App.after_volume()
}

App.after_volume = () => {
  App.set_youtube_volume()
  DOM.el(`#volume_value`).textContent = `${App.config.volume}%`
  App.save_config()
}

App.set_youtube_volume = () => {
  if (App.config.volume === undefined) {
    App.config.volume = 100
    App.save_config()
  }

  if (App.yt_player && App.yt_player.setVolume) {
    App.yt_player.setVolume(App.config.volume)
  }
}

window.onYouTubeIframeAPIReady = () => {
  App.yt_player = new YT.Player(`yt_player`, {
    height: 390,
    width: 640,
    playerVars: {
      controls: 1,
      showinfo: 0,
    },
    events: {
      onReady: () => {
        console.info(`YouTube player ready.`)
        App.yt_ready = true

        if (App.youtube_to_play) {
          let id = App.youtube_to_play
          App.youtube_to_play = null
          App.play_yt(id)
        }
      },
      onStateChange: (e) => {
        if (e.data === YT.PlayerState.PLAYING) {
          App.yt_blocked = false
        }
      },
      onAutoplayBlocked: () => {
        App.on_yt_blocked()
      },
    },
  })
}

// The browser refused to start the video with sound, wait for a gesture to retry
App.on_yt_blocked = () => {
  if (App.yt_blocked || !App.config.music) {
    return
  }

  App.yt_blocked = true
  App.chat_msg({icon: App.radio_icon, msg: `Music was blocked by the browser, click or press a key to play it`})
}

// Called on any key or click, restarts a video the browser blocked
App.resume_blocked_yt = () => {
  if (!App.yt_blocked) {
    return
  }

  App.yt_blocked = false

  if (App.config.music && App.yt_ready && App.loaded_youtube) {
    App.yt_player.playVideo()
  }
}

App.volume_wheel = (e) => {
  let direction = e.deltaY < 0 ? `up` : `down`

  if (direction === `up`) {
    App.volume_up()
  }
  else if (direction === `down`) {
    App.volume_down()
  }
}

App.toggle_music = () => {
  App.config.music = !App.config.music

  if (App.config.music) {
    App.play_youtube()
  }
  else {
    App.loaded_youtube = null
    App.youtube_to_play = null
    App.yt_blocked = false
    App.stop_yt_player()
  }

  App.save_config()
  App.check_music()
}

App.check_music = () => {
  let toggle = DOM.el(`#music_toggle`)

  if (App.config.music) {
    toggle.textContent = `Music: On`
  }
  else {
    toggle.textContent = `Music: Off`
  }
}

App.play_yt = (id) => {
  if (!App.config.music) {
    return
  }

  // Until the player is ready only the latest requested id is kept, onReady plays it
  if (!App.yt_ready) {
    App.youtube_to_play = id
    App.load_youtube()
    return
  }

  if (App.loaded_youtube === id) {
    return
  }

  App.loaded_youtube = id
  App.yt_blocked = false
  App.set_youtube_volume()
  App.yt_player.loadVideoById(id)

  // Fallback for when onAutoplayBlocked doesn't fire, a blocked video stays "unstarted"
  setTimeout(() => {
    if (App.loaded_youtube !== id) {
      return
    }

    if (App.yt_player.getPlayerState() === YT.PlayerState.UNSTARTED) {
      App.on_yt_blocked()
    }
  }, YT_BLOCKED_CHECK_DELAY)
}

App.youtube_msg = () => {
  let data = App.youtube
  let msg = [`${data.title} (`, {uname: data.username}, `)`]

  // Otherwise the line suggests the song is playing for this player too
  if (!App.config.music) {
    msg.push(` (Music is off)`)
  }

  App.chat_msg({icon: App.radio_icon, msg})
}

App.play_youtube = (msg = false) => {
  let data = App.youtube

  if (!data) {
    return
  }

  App.play_yt(data.id)

  if (msg) {
    App.youtube_msg()
  }
}

App.stop_youtube = () => {
  App.youtube = undefined
  App.loaded_youtube = undefined
  App.youtube_to_play = null
  App.yt_blocked = false
  App.stop_yt_player()
}

App.stop_yt_player = () => {
  if (App.yt_player && App.yt_player.stopVideo) {
    App.yt_player.stopVideo()
  }
}

App.check_yt_command = (msg) => {
  let token = YT_CMD_TOKENS.find(t => msg.startsWith(t))

  if (token) {
    let q = msg.slice(token.length).trim()

    if ((q !== ``) && App.check_media_lock()) {
      return true
    }

    // Links play right away, searches open the picker so a bad first result isn't shared
    if (App.is_youtube_url(q)) {
      App.yt_search(q)
      return true
    }

    if (q !== ``) {
      App.show_song_prompt(q)
      return true
    }
  }

  return false
}

// Search YouTube (or play a YouTube URL) for everyone
App.yt_search = (q) => {
  App.emit(App.socket, `youtube_search`, {query: q})
  App.searching()
}

App.load_youtube = () => {
  if (window.YT || App.youtube_loading) {
    return
  }

  let script = document.createElement(`script`)
  script.src = `https://www.youtube.com/iframe_api`

  // If it's blocked or the network fails, allow a later song to try loading it again
  script.onerror = () => {
    console.error(`Failed to load the YouTube API`)
    script.remove()
    App.youtube_loading = false
  }

  document.head.appendChild(script)
  App.youtube_loading = true
}