const MAX_AUDIOS = 5

App.audio_context = new (window.AudioContext || window.webkitAudioContext)()
App.audio_buffers = {}

App.play_yt = (id) => {
  if (App.music) {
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
}

App.youtube_msg = () => {
  let data = App.youtube
  App.chat_msg(`${App.radio_icon} ${data.title} (${data.username})`)
}

App.play_youtube = (msg = false) => {
  let data = App.youtube

  if (!data) {
    return
  }

  App.play_yt(data.video_id)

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

App.check_yt = (msg) => {
  if (msg.startsWith(`yt `)) {
    let q = msg.split(`yt `)[1].trim()

    if (q !== ``) {
      App.socket.emit(`youtube_search`, {query: q})
      App.searching()
      return true
    }
  }
  else {
    let expr = /(youtu\.be\/|[?&]v=)([^&]+)/
    let result = msg.match(expr)

    if (result) {
      App.play_yt(result[2])
      return true
    }
  }

  return false
}

App.toggle_sound = () => {
  App.sound = !App.sound
  let toggle = DOM.el(`#sound_toggle`)

  if (App.sound) {
    toggle.textContent = `Turn Off Sound`
  }
  else {
    toggle.textContent = `Turn On Sound`
  }
}

App.toggle_music = () => {
  App.music = !App.music
  let toggle = DOM.el(`#music_toggle`)

  if (App.music) {
    toggle.textContent = `Turn Off Music`
    App.play_youtube()
  }
  else {
    toggle.textContent = `Turn On Music`
    App.loaded_youtube = null
    App.stop_yt_player()
  }
}

App.load_audio = async (what) => {
  if (App.audio_buffers[what]) {
    return App.audio_buffers[what]
  }

  let ext = `mp3`
  let response = await fetch(`/audio/${what}.${ext}`)
  let array_buffer = await response.arrayBuffer()
  let audio_buffer = await App.audio_context.decodeAudioData(array_buffer)

  App.audio_buffers[what] = audio_buffer
  return audio_buffer
}

App.audios = []

App.play_audio = async (what) => {
  if (!App.sound) {
    return
  }

  App.audios = App.audios.filter((source) => {
    if (source.type === what) {
      source.stop()
      return false
    }

    return true
  })

  if (App.audios.length >= MAX_AUDIOS) {
    return
  }

  let audio_buffer = await App.load_audio(what)
  let source = App.audio_context.createBufferSource()
  source.buffer = audio_buffer
  source.type = what

  let gain_node = App.audio_context.createGain()
  source.connect(gain_node)
  gain_node.connect(App.audio_context.destination)

  source.onended = () => {
    for (let [i, item] of App.audios.entries()) {
      if (item === source) {
        App.audios.splice(i, 1)
        break
      }
    }
  }

  App.audios.push(source)
  source.start(0)
}

App.stop_audio = (what) => {
  App.audios = App.audios.filter((source) => {
    if (source.type === what) {
      source.stop()
      return false
    }

    return true
  })
}

App.volume_step = 5

App.volume_up = () => {
  App.volume += App.volume_step

  if (App.volume > 100) {
    App.volume = 100
  }

  App.after_volume()
}

App.volume_down = () => {
  App.volume -= App.volume_step

  if (App.volume < 0) {
    App.volume = 0
  }

  App.after_volume()
}

App.after_volume = () => {
  App.set_youtube_volume()
  let vol = App.padnum(App.volume, 3)
  DOM.el(`#volume_value`).textContent = `${vol}%`
}

App.set_youtube_volume = () => {
  if (App.yt_player && App.yt_player.setVolume) {
    App.yt_player.setVolume(App.volume)
  }
}

function onYouTubeIframeAPIReady() {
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