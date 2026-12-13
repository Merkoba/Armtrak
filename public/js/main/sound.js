const MAX_AUDIOS = 5
const NEARBY_DISTANCE = 360
const STOP_FADE_TIME = 0.02
const BOOST_FADE_TIME = 0.25

App.setup_sound = async () => {
  App.audio_context = new (window.AudioContext || window.webkitAudioContext)()
  App.audio_buffers = {}
  App.noise_buffer = null

  // Every effect goes through this gain, the Sound effects slider sets its level.
  // A soft limiter catches overlapping peaks so simultaneous sounds don't clip and pop
  App.fx_gain = App.audio_context.createGain()
  App.fx_limiter = App.audio_context.createDynamicsCompressor()
  App.fx_limiter.threshold.value = -3
  App.fx_limiter.knee.value = 6
  App.fx_limiter.ratio.value = 12
  App.fx_limiter.attack.value = 0.002
  App.fx_limiter.release.value = 0.05
  App.fx_gain.connect(App.fx_limiter)
  App.fx_limiter.connect(App.audio_context.destination)

  // Older configs stored an on/off boolean, carry it over as 0 or 100
  if (App.config.sound_volume === undefined) {
    App.config.sound_volume = App.config.sound === false ? 0 : 100
    delete App.config.sound
    App.save_config()
  }

  App.preload_audios()
  App.after_sound_volume()

  // Browsers start the context suspended until a user gesture
  let resume = () => {
    if (App.audio_context.state === `suspended`) {
      App.audio_context.resume()
    }
  }

  DOM.ev(document, `keydown`, resume)
  DOM.ev(document, `mousedown`, resume)
}

App.set_sound_volume = (value) => {
  App.config.sound_volume = Math.min(100, Math.max(0, value))
  App.save_config()
  App.after_sound_volume()
}

App.after_sound_volume = () => {
  let level = App.config.sound_volume / 100

  if (App.audio_context && (App.audio_context.state === `running`)) {
    App.fx_gain.gain.setTargetAtTime(level, App.audio_context.currentTime, 0.015)
  }
  else if (App.fx_gain) {
    App.fx_gain.gain.value = level
  }

  App.update_sound_value()
}

// At 0 nothing is played at all, so muted effects don't build audio nodes.
// Spectators hear nearby combat where their camera is looking (once the AudioContext resumes),
// except while browsing the board so reading stays quiet.
// Also skip while the AudioContext is suspended so queued sounds don't burst at once on resume
App.sound_on = () => {
  if (!App.joined && App.board_open && App.board_open()) {
    return false
  }

  return Boolean(
    (App.joined || App.started) &&
    (App.config.sound_volume > 0) &&
    App.audio_context &&
    (App.audio_context.state === `running`),
  )
}

// Smoothly decay a GainNode from its current audio-thread value at `now` without
// snapping back to an older event or the default intrinsic gain of 1.0
App.fade_out_gain = (gain_node, now, duration) => {
  let param = gain_node.gain

  if (typeof param.cancelAndHoldAtTime === `function`) {
    param.cancelAndHoldAtTime(now)
  }
  else {
    let current = param.value
    param.cancelScheduledValues(now)
    param.setValueAtTime(current, now)
  }

  // Offset by 0.1ms so setTargetAtTime never collides with a curve truncated at `now`
  param.setTargetAtTime(0, now + 0.0001, duration / 6)
  param.setValueAtTime(0, now + duration)
}

// Reuse a single white noise buffer instead of filling 96k samples on every boost or boom
App.get_noise_buffer = () => {
  if (App.noise_buffer) {
    return App.noise_buffer
  }

  let buffer_size = App.audio_context.sampleRate * 2
  let noise_buffer = App.audio_context.createBuffer(1, buffer_size, App.audio_context.sampleRate)
  let output = noise_buffer.getChannelData(0)

  for (let i = 0; i < buffer_size; i++) {
    output[i] = (Math.random() * 2) - 1
  }

  App.noise_buffer = noise_buffer
  return noise_buffer
}

// Stop a buffer source with a quick fade so cutting mid-waveform doesn't click
App.fade_out_source = (source) => {
  let now = App.audio_context.currentTime
  let stop_time = now + STOP_FADE_TIME

  try {
    if (source.gain_node) {
      App.fade_out_gain(source.gain_node, now, STOP_FADE_TIME)
    }

    source.stop(stop_time)
  }
  catch (err) {
    // Source may have already finished naturally
  }
}

App.load_audio = async (what) => {
  if (App.audio_buffers[what]) {
    return App.audio_buffers[what]
  }

  let response = await fetch(`/audio/${what}`)
  let array_buffer = await response.arrayBuffer()
  let audio_buffer = await App.audio_context.decodeAudioData(array_buffer)
  App.audio_buffers[what] = audio_buffer
  return audio_buffer
}

App.preload_audios = async () => {
  let promises = []

  for (let file_name of App.vars.sounds) {
    let promise = App.load_audio(file_name).then((audio_buffer) => {
      let name = file_name.split(`.`).slice(0, -1).join(`.`)
      App.audio_cache[name] = audio_buffer
    })

    promises.push(promise)
  }

  await Promise.all(promises)
}

App.audios = []
App.audio_cache = {}

App.play_audio = (what) => {
  let audio_buffer = App.audio_cache[what]

  if (!App.sound_on() || !audio_buffer || (App.fx_volume <= 0)) {
    return
  }

  if ([`laser_flame`, `hit`].includes(what)) {
    for (let item of App.audios) {
      if (item.type === what) {
        return
      }
    }
  }
  else {
    App.audios = App.audios.filter((source) => {
      if (source.type === what) {
        App.fade_out_source(source)
        return false
      }

      return true
    })
  }

  if (App.audios.length >= MAX_AUDIOS) {
    return
  }

  let source = App.audio_context.createBufferSource()
  source.buffer = audio_buffer
  source.type = what
  let gain_node = App.audio_context.createGain()
  gain_node.gain.value = App.fx_volume
  source.gain_node = gain_node
  source.connect(gain_node)
  gain_node.connect(App.fx_gain)

  source.onended = () => {
    for (let [i, item] of App.audios.entries()) {
      if (item === source) {
        App.audios.splice(i, 1)
        break
      }
    }

    source.disconnect()
    gain_node.disconnect()
  }

  App.audios.push(source)
  source.start(0)
}

App.stop_audio = (what) => {
  App.audios = App.audios.filter((source) => {
    if (source.type === what) {
      App.fade_out_source(source)
      return false
    }

    return true
  })
}

App.boost_sound = () => {
  if (!App.sound_on() || App.boost_nodes) {
    return
  }

  try {
    let now = App.audio_context.currentTime
    let powerup_duration = 0.6 // Slightly longer for a smoother feel

    // Master gain controls the overall volume and fade-out.
    // Set intrinsic gain to 0 so cancelling scheduled values on the same tick can't snap to 1.0
    let master_gain = App.audio_context.createGain()
    master_gain.gain.value = 0
    master_gain.gain.setValueAtTime(0, now)
    master_gain.gain.linearRampToValueAtTime(0.08, now + 0.1)
    master_gain.connect(App.fx_gain)

    // Main engine tone (the core hum)
    let oscillator = App.audio_context.createOscillator()
    oscillator.type = `sine`
    oscillator.frequency.setValueAtTime(100, now)
    oscillator.frequency.exponentialRampToValueAtTime(400, now + powerup_duration)
    oscillator.connect(master_gain)

    // LFO for a gentle, wave-like pulse
    let lfo = App.audio_context.createOscillator()
    lfo.type = `sine`
    lfo.frequency.setValueAtTime(2, now)
    lfo.frequency.linearRampToValueAtTime(8, now + powerup_duration)
    let lfo_gain = App.audio_context.createGain()
    lfo_gain.gain.setValueAtTime(10, now)
    lfo.connect(lfo_gain)
    lfo_gain.connect(oscillator.frequency)

    // White noise shaped through a lowpass filter for a soft whoosh
    let noise_source = App.audio_context.createBufferSource()
    noise_source.buffer = App.get_noise_buffer()
    noise_source.loop = true
    let noise_filter = App.audio_context.createBiquadFilter()
    noise_filter.type = `lowpass`
    noise_filter.Q.value = 2
    noise_filter.frequency.setValueAtTime(400, now)
    noise_filter.frequency.exponentialRampToValueAtTime(2000, now + powerup_duration)
    noise_source.connect(noise_filter)
    noise_filter.connect(master_gain)

    oscillator.start(now)
    lfo.start(now)
    noise_source.start(now)
    App.boost_nodes = {oscillator, lfo, lfo_gain, noise_source, noise_filter, master_gain}
  }
  catch (err) {
    console.error(err)
  }
}

App.stop_boost_sound = () => {
  let nodes = App.boost_nodes
  App.boost_nodes = null

  if (!nodes) {
    return
  }

  try {
    let now = App.audio_context.currentTime
    let stop_time = now + BOOST_FADE_TIME
    let {master_gain, oscillator, lfo, lfo_gain, noise_source, noise_filter} = nodes
    App.fade_out_gain(master_gain, now, BOOST_FADE_TIME)
    oscillator.stop(stop_time)
    lfo.stop(stop_time)
    noise_source.stop(stop_time)

    oscillator.onended = () => {
      oscillator.disconnect()
      lfo.disconnect()
      lfo_gain.disconnect()
      noise_source.disconnect()
      noise_filter.disconnect()
      master_gain.disconnect()
    }
  }
  catch (err) {
    console.error(err)
  }
}

App.warp_sound_effect = () => {
  if (!App.sound_on()) {
    return
  }

  try {
    let duration = 0.6
    let now = App.audio_context.currentTime

    // Pitch sweep from low to high for a whoosh effect
    let oscillator = App.audio_context.createOscillator()
    oscillator.type = `sawtooth`
    oscillator.frequency.setValueAtTime(100, now)
    oscillator.frequency.exponentialRampToValueAtTime(3300, now + duration)

    // Volume envelope with intrinsic gain 0 to prevent any startup spike
    let gain_node = App.audio_context.createGain()
    gain_node.gain.value = 0
    gain_node.gain.setValueAtTime(0, now)
    gain_node.gain.linearRampToValueAtTime(0.4, now + 0.05)
    gain_node.gain.exponentialRampToValueAtTime(0.001, now + duration - 0.01)
    gain_node.gain.linearRampToValueAtTime(0, now + duration)

    oscillator.connect(gain_node)
    gain_node.connect(App.fx_gain)

    oscillator.onended = () => {
      oscillator.disconnect()
      gain_node.disconnect()
    }

    oscillator.start(now)
    oscillator.stop(now + duration)
  }
  catch (err) {
    console.error(err)
  }
}

App.bounce_sound_effect = () => {
  if (!App.sound_on()) {
    return
  }

  let peak = 0.5 * App.fx_volume

  if (peak <= 0.001) {
    return
  }

  try {
    let duration = 0.2
    let now = App.audio_context.currentTime
    let peak_time = now + 0.05

    // Pitch sweeps up for the impact then down for the rebound
    let oscillator = App.audio_context.createOscillator()
    oscillator.type = `sawtooth`
    oscillator.frequency.setValueAtTime(200, now)
    oscillator.frequency.exponentialRampToValueAtTime(800, peak_time)
    oscillator.frequency.exponentialRampToValueAtTime(50, now + duration)

    // Punchy volume envelope with intrinsic gain 0 to prevent any startup spike
    let gain_node = App.audio_context.createGain()
    gain_node.gain.value = 0
    gain_node.gain.setValueAtTime(0, now)
    gain_node.gain.linearRampToValueAtTime(peak, now + 0.02)
    gain_node.gain.exponentialRampToValueAtTime(0.001, now + duration - 0.01)
    gain_node.gain.linearRampToValueAtTime(0, now + duration)

    oscillator.connect(gain_node)
    gain_node.connect(App.fx_gain)

    oscillator.onended = () => {
      oscillator.disconnect()
      gain_node.disconnect()
    }

    oscillator.start(now)
    oscillator.stop(now + duration)
  }
  catch (err) {
    console.error(err)
  }
}

App.nearby_sound = (x, y, callback) => {
  if (!App.sound_on()) {
    return
  }

  let camera_center_x = App.stage.pivot.x + (App.view.width / 2)
  let camera_center_y = App.stage.pivot.y + (App.view.height / 2)
  let dx = x - camera_center_x
  let dy = y - camera_center_y
  let distance = Math.sqrt((dx * dx) + (dy * dy))
  let n = NEARBY_DISTANCE

  if (distance <= (n * 3)) {
    let max_distance = n * 3
    let volume_percentage = Math.max(0, (max_distance - distance) / max_distance)
    App.fx_volume = volume_percentage

    try {
      callback()
    }
    catch (err) {
      // Warp 3 is a lie
    }

    // Reset so sounds played directly (not through here) use full volume
    App.fx_volume = 1
  }
}

App.stop_charge_sound = () => {
  App.stop_audio(`charge`)
}

App.start_boom_sound = () => {
  if (!App.sound_on() || App.destruction_nodes) {
    return
  }

  try {
    // Generate an accelerating curve where higher factor means steeper rise
    let create_curve = (start_value, end_value, factor) => {
      let steps = 128
      let curve = new Float32Array(steps)
      let range = end_value - start_value

      for (let i = 0; i < steps; i++) {
        let t = i / (steps - 1)
        curve[i] = start_value + (range * Math.pow(t, factor))
      }

      return curve
    }

    let now = App.audio_context.currentTime
    let duration = Math.max(0.1, App.vars.boom_charge - 0.2)
    let end_time = now + duration + STOP_FADE_TIME
    let gain_curve = create_curve(0.0001, 0.3, 2)
    let osc1_freq_curve = create_curve(100, 500, 4)
    let osc2_freq_curve = create_curve(102, 505, 4)
    let filter_freq_curve = create_curve(400, 4000, 3)

    // Master gain for the crescendo; initialize value to 0 and avoid overlapping setValueAtTime
    let master_gain = App.audio_context.createGain()
    master_gain.gain.value = 0
    master_gain.gain.setValueCurveAtTime(gain_curve, now, duration)
    master_gain.gain.setTargetAtTime(0, now + duration + 0.0001, STOP_FADE_TIME / 6)
    master_gain.gain.setValueAtTime(0, end_time)
    master_gain.connect(App.fx_gain)

    // Layer 1: detuned sawtooth waves
    let osc1 = App.audio_context.createOscillator()
    osc1.type = `sawtooth`
    osc1.frequency.value = 100
    osc1.frequency.setValueCurveAtTime(osc1_freq_curve, now, duration)
    osc1.connect(master_gain)
    let osc2 = App.audio_context.createOscillator()
    osc2.type = `sawtooth`
    osc2.frequency.value = 102
    osc2.frequency.setValueCurveAtTime(osc2_freq_curve, now, duration)
    osc2.connect(master_gain)

    // Layer 2: filtered white noise hiss
    let noise_source = App.audio_context.createBufferSource()
    noise_source.buffer = App.get_noise_buffer()
    noise_source.loop = true
    let noise_filter = App.audio_context.createBiquadFilter()
    noise_filter.type = `lowpass`
    noise_filter.Q.value = 1
    noise_filter.frequency.value = 400
    noise_filter.frequency.setValueCurveAtTime(filter_freq_curve, now, duration)
    noise_source.connect(noise_filter)
    noise_filter.connect(master_gain)

    let nodes = {osc1, osc2, noise_source, noise_filter, master_gain}
    App.destruction_nodes = nodes

    osc1.onended = () => {
      if (App.destruction_nodes === nodes) {
        App.destruction_nodes = null
      }

      osc1.disconnect()
      osc2.disconnect()
      noise_source.disconnect()
      noise_filter.disconnect()
      master_gain.disconnect()
    }

    osc1.start(now)
    osc2.start(now)
    noise_source.start(now)
    osc1.stop(end_time)
    osc2.stop(end_time)
    noise_source.stop(end_time)
  }
  catch (err) {
    console.error(err)
  }
}

App.stop_boom_sound = () => {
  let nodes_to_stop = App.destruction_nodes
  App.destruction_nodes = null

  if (!nodes_to_stop) {
    return
  }

  try {
    let now = App.audio_context.currentTime
    let stop_time = now + STOP_FADE_TIME
    let {master_gain, osc1, osc2, noise_source} = nodes_to_stop
    App.fade_out_gain(master_gain, now, STOP_FADE_TIME)
    osc1.stop(stop_time)
    osc2.stop(stop_time)
    noise_source.stop(stop_time)
  }
  catch (err) {
    console.error(`Failed to stop boom sound:`, err)
  }
}