const MAX_AUDIOS = 5

App.audio_context = new (window.AudioContext || window.webkitAudioContext)()
App.audio_buffers = {}

App.toggle_sound = () => {
  App.sound = !App.sound
  let toggle = DOM.el(`#sound_toggle`)

  if (App.sound) {
    toggle.textContent = `Sound: On`
  }
  else {
    toggle.textContent = `Sound: Off`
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