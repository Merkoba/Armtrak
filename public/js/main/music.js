App.volume_step = 5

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
  let vol = App.padnum(App.config.volume, 3)
  DOM.el(`#volume_value`).textContent = `${vol}%`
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

        if (App.youtube_to_play) {
          App.play_yt(App.youtube_to_play)
          App.youtube_to_play = null
        }
      },
    },
  })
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

  if (!App.youtube_loaded) {
    App.youtube_to_play = id
    App.load_youtube()
    return
  }

  if (App.loaded_youtube === id) {
    return
  }

  App.loaded_youtube = id

  if (App.yt_player && App.yt_player.loadVideoById) {
    App.set_youtube_volume()
    App.yt_player.loadVideoById(id)
  }
  else {
    console.error(`YouTube Player is not initialized`)
  }
}

App.youtube_msg = () => {
  let data = App.youtube
  App.chat_msg({icon: App.radio_icon, msg: `${data.title} (${data.username})`})
}

App.autoplay_youtube = () => {
  if (!App.youtube) {
    return
  }

  let played = App.config.played

  if (played) {
    if (played.includes(App.youtube.id)) {
      return
    }
  }

  App.play_youtube()
}

App.play_youtube = (msg = false) => {
  let data = App.youtube

  if (!data) {
    return
  }

  if (!App.config.played) {
    App.config.played = []
  }

  if (!App.config.played.includes(data.id)) {
    App.config.played.push(data.id)
  }

  App.save_config()
  App.play_yt(data.id)

  if (msg) {
    App.youtube_msg()
  }
}

App.stop_youtube = () => {
  App.youtube = undefined
  App.loaded_youtube = undefined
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

    if (q !== ``) {
      App.emit(App.socket, `youtube_search`, {query: q})
      App.searching()
      return true
    }
  }

  return false
}

App.load_youtube = () => {
  if (!window.YT) {
    let script = document.createElement(`script`)
    script.src = `https://www.youtube.com/iframe_api`
    document.head.appendChild(script)
    App.youtube_loaded = true
  }
}