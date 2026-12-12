App.volume_step = 5

// How long a freshly loaded video may sit "unstarted" before it is treated as autoplay-blocked
const YT_BLOCKED_CHECK_DELAY = 4 * 1000

// How often the top bar player refreshes its progress bar and time
const PLAYER_TICK_DELAY = 500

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
  App.setup_player()
  App.check_music()
}

// Music player in the top bar: play/pause for this player only, the current song,
// music on/off, volume, and the button to pick a song for everyone
App.setup_player = () => {
  DOM.ev(`#player_toggle`, `click`, () => {
    App.toggle_song()
  })

  DOM.ev(`#player_music`, `click`, () => {
    App.toggle_music()
  })

  DOM.ev(`#player_title`, `click`, () => {
    App.show_video()
  })

  DOM.ev(`#video_close`, `click`, () => {
    App.hide_video()
  })

  // Clicking the dark backdrop (not the video box) closes it
  DOM.ev(`#video_modal`, `click`, (e) => {
    if (e.target.id === `video_modal`) {
      App.hide_video()
    }
  })

  // Escape closes the video before the game's own Escape handling sees it
  DOM.ev(document, `keydown`, (e) => {
    if ((e.key === `Escape`) && App.video_open()) {
      e.stopPropagation()
      App.hide_video()
    }
  }, true)

  let slider = DOM.el(`#volume_slider`)
  slider.step = App.volume_step

  DOM.ev(slider, `input`, () => {
    App.set_volume(parseInt(slider.value))
  })

  // Mouse only: cancel the slider's own key handling so arrows keep steering the ship
  // (the game's document listener still gets them), and hand focus back once released
  DOM.ev(slider, `keydown`, (e) => {
    e.preventDefault()
  })

  DOM.evs(slider, [`change`, `pointerup`], () => {
    App.focus_canvas()
  })

  // Mousewheel anywhere on the player nudges the volume
  DOM.ev(`#music_player`, `wheel`, (e) => {
    e.preventDefault()
    let step = e.deltaY < 0 ? App.volume_step : -App.volume_step
    App.set_volume(App.config.volume + step)
  })

  setInterval(App.update_player_progress, PLAYER_TICK_DELAY)
  App.update_player()
}

App.set_volume = (value) => {
  App.config.volume = Math.min(100, Math.max(0, value))
  App.after_volume()
}

App.yt_state = () => {
  if (!App.yt_ready || !App.yt_player?.getPlayerState) {
    return
  }

  return App.yt_player.getPlayerState()
}

App.song_is_playing = () => {
  let state = App.yt_state()

  // Also guards the YT global, which only exists once the API has loaded
  if (state === undefined) {
    return false
  }

  return (state === YT.PlayerState.PLAYING) || (state === YT.PlayerState.BUFFERING)
}

// Play/pause only affects this player, the next song someone picks still plays.
// With music off it turns music back on, which starts the current song
App.toggle_song = () => {
  let data = App.youtube

  if (!data) {
    App.show_song_prompt()
    return
  }

  if (!App.config.music) {
    App.toggle_music()
    return
  }

  if (App.song_is_playing()) {
    App.yt_player.pauseVideo()
  }
  else if (App.yt_ready && (App.loaded_youtube === data.id)) {
    App.yt_player.playVideo()
  }
  else {
    App.play_yt(data.id)
  }

  App.update_player()
}

// Show the current song's video in a modal. The YouTube iframe always lives in it,
// so opening and closing never reloads or interrupts the song
App.show_video = () => {
  let data = App.youtube

  if (!data) {
    return
  }

  // Start the song if it isn't loaded yet (music off, joined late, or paused before loading)
  if (!App.config.music) {
    App.toggle_music()
  }
  else if (App.loaded_youtube !== data.id) {
    App.play_yt(data.id)
  }

  App.update_video_info()
  DOM.show(`#video_modal`)
}

App.hide_video = () => {
  DOM.hide(`#video_modal`)
  App.focus_canvas()
}

App.video_open = () => {
  return !DOM.is_hidden(DOM.el(`#video_modal`))
}

App.update_video_info = () => {
  let data = App.youtube

  if (!data) {
    return
  }

  DOM.el(`#video_title`).textContent = `${data.title} (${data.username})`
  DOM.el(`#video_link`).href = `https://www.youtube.com/watch?v=${data.id}`
}

// Title, buttons and state classes, called whenever the song or the YouTube state changes
App.update_player = () => {
  let data = App.youtube
  let player = DOM.el(`#music_player`)
  let title = DOM.el(`#player_title`)
  player.classList.toggle(`has_song`, Boolean(data))
  player.classList.toggle(`music_off`, !App.config.music)
  player.classList.toggle(`playing`, Boolean(data) && App.config.music && App.song_is_playing())

  if (data) {
    title.textContent = data.title
    title.title = `${data.title}\nPicked by ${data.username} (click to watch the video)`
  }
  else {
    title.textContent = App.config.music ? `No song playing` : `Music is off`
    title.title = ``
  }

  let toggle = DOM.el(`#player_toggle`)

  if (!data) {
    toggle.title = `Nothing is playing, click to pick a song for everyone`
  }
  else if (!App.config.music) {
    toggle.title = `Turn music on and play this song`
  }
  else {
    toggle.title = `Play / pause this song (only for you)`
  }

  App.update_player_progress()
}

App.update_player_progress = () => {
  let data = App.youtube
  let fill = DOM.el(`#player_progress_fill`)
  let time = DOM.el(`#player_time`)

  if (!data || !App.config.music || !App.yt_ready || (App.loaded_youtube !== data.id) ||
    !App.yt_player?.getDuration) {
    fill.style.width = `0%`
    time.textContent = ``
    return
  }

  let current = App.yt_player.getCurrentTime() || 0
  let duration = App.yt_player.getDuration() || 0
  fill.style.width = duration ? `${Math.min(100, (current / duration) * 100)}%` : `0%`
  time.textContent = duration ? `${App.format_song_time(current)} / ${App.format_song_time(duration)}` : ``
}

// Seconds to m:ss
App.format_song_time = (seconds) => {
  let total = Math.floor(seconds)
  let mins = Math.floor(total / 60)
  let secs = String(total % 60).padStart(2, `0`)
  return `${mins}:${secs}`
}

App.after_volume = () => {
  App.set_youtube_volume()
  let slider = DOM.el(`#volume_slider`)
  slider.value = App.config.volume
  slider.title = `Music volume: ${App.config.volume}%`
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

        App.update_player()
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
App.resume_blocked_yt = (e) => {
  if (!App.yt_blocked) {
    return
  }

  // The play button starts it itself, resuming here first would make its click pause it again
  if (e?.target?.closest?.(`#player_toggle`)) {
    return
  }

  App.yt_blocked = false

  if (App.config.music && App.yt_ready && App.loaded_youtube) {
    App.yt_player.playVideo()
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
  App.update_player()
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
  App.update_player()
  App.update_video_info()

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
  App.update_player()

  if (App.video_open()) {
    App.hide_video()
  }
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

    if ((q !== ``) && App.check_youtube_lock()) {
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