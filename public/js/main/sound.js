const MAX_AUDIOS = 8
const NEARBY_DISTANCE = 360

// How many copies of the same sound may overlap before the oldest is cut
const MAX_VOICES_PER_SOUND = 3

// A repeat of the same sound within this window (seconds) is dropped unless it's clearly louder
const RETRIGGER_GAP = 0.07
const RETRIGGER_LOUDER = 1.25

// Random playback rate spread so overlapping copies don't phase into a flange
const PITCH_SPREAD = 0.06

// Sounds that never stack: a new one is skipped while one is already playing
const SINGLE_SOUNDS = [`laser_flame`, `hit`]

// Sounds that restart from the beginning when played again (our own charge-up)
const RESTART_SOUNDS = [`charge`]

// Sounds that keep their natural pitch
const FIXED_PITCH_SOUNDS = [`charge`, `announce`]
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

// Arena combat SFX stay silent while suspended inside a warp rift so the rift stays peaceful
App.arena_sound_on = () => {
  if (App.rift_open && App.rift_open()) {
    return false
  }

  return App.sound_on()
}

// Smoothly fade out all active arena combat sound effects when slipping into a warp rift
App.stop_all_arena_sounds = () => {
  for (let source of App.audios) {
    App.fade_out_source(source)
  }

  App.audios = []
  App.stop_boost_sound()
  App.stop_boom_sound()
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
App.sound_last_starts = {}

// Decide whether a sound that can overlap itself should play now, making room if needed.
// Bursts of the same sound (e.g. several bots firing on one tick) collapse into one hit
// unless the newer one is clearly louder (closer to the camera)
App.make_room_for_voice = (what, now, volume) => {
  let last = App.sound_last_starts[what]

  if (last && ((now - last.time) < RETRIGGER_GAP) && (volume < (last.volume * RETRIGGER_LOUDER))) {
    return false
  }

  let voices = App.audios.filter(source => source.type === what)

  if (voices.length >= MAX_VOICES_PER_SOUND) {
    let oldest = voices[0]
    App.fade_out_source(oldest)
    App.audios = App.audios.filter(source => source !== oldest)
  }

  return true
}

App.play_audio = (what) => {
  let audio_buffer = App.audio_cache[what]

  if (!App.arena_sound_on() || !audio_buffer || (App.fx_volume <= 0)) {
    return
  }

  let now = App.audio_context.currentTime
  let volume = App.fx_volume

  if (SINGLE_SOUNDS.includes(what)) {
    if (App.audios.some(source => source.type === what)) {
      return
    }
  }
  else if (RESTART_SOUNDS.includes(what)) {
    App.stop_audio(what)
  }
  else if (!App.make_room_for_voice(what, now, volume)) {
    return
  }

  if (App.audios.length >= MAX_AUDIOS) {
    return
  }

  App.sound_last_starts[what] = {time: now, volume}
  let source = App.audio_context.createBufferSource()
  source.buffer = audio_buffer
  source.type = what

  if (!FIXED_PITCH_SOUNDS.includes(what)) {
    source.playbackRate.value = 1 + (((Math.random() * 2) - 1) * PITCH_SPREAD)
  }

  let gain_node = App.audio_context.createGain()
  gain_node.gain.value = volume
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
  if (!App.arena_sound_on() || App.boost_nodes) {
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
  if (!App.arena_sound_on()) {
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
  if (!App.arena_sound_on()) {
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
  if (!App.arena_sound_on()) {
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
  if (!App.arena_sound_on() || App.destruction_nodes) {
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

// Start a subtle, sleek sci-fi harmonic pad while suspended inside a warp rift
App.start_rift_drone = () => {
  if (!App.sound_on() || App.rift_drone_nodes) {
    return
  }

  try {
    let ctx = App.audio_context
    let now = ctx.currentTime
    let master = ctx.createGain()
    master.gain.setValueAtTime(0.0001, now)
    master.gain.exponentialRampToValueAtTime(0.065, now + 0.5)

    let filter = ctx.createBiquadFilter()
    filter.type = `lowpass`
    filter.frequency.setValueAtTime(420, now)
    filter.Q.value = 1.2
    filter.connect(master)
    master.connect(App.fx_gain)

    // Clean warm sci-fi fifth pad (A2 + E3 + B3) with gentle stereo-like shimmer
    let osc1 = ctx.createOscillator()
    osc1.type = `sine`
    osc1.frequency.setValueAtTime(110, now)
    let osc2 = ctx.createOscillator()
    osc2.type = `triangle`
    osc2.frequency.setValueAtTime(164.8, now)
    let osc3 = ctx.createOscillator()
    osc3.type = `sine`
    osc3.frequency.setValueAtTime(220.6, now)

    let osc2_gain = ctx.createGain()
    osc2_gain.gain.setValueAtTime(0.4, now)
    let osc3_gain = ctx.createGain()
    osc3_gain.gain.setValueAtTime(0.22, now)
    osc1.connect(filter)
    osc2.connect(osc2_gain)
    osc2_gain.connect(filter)
    osc3.connect(osc3_gain)
    osc3_gain.connect(filter)

    osc1.start(now)
    osc2.start(now)
    osc3.start(now)

    let nodes = {master, filter, osc1, osc2, osc3, osc2_gain, osc3_gain}
    App.rift_drone_nodes = nodes

    osc1.onended = () => {
      if (App.rift_drone_nodes === nodes) {
        App.rift_drone_nodes = null
      }

      osc1.disconnect()
      osc2.disconnect()
      osc3.disconnect()
      osc2_gain.disconnect()
      osc3_gain.disconnect()
      filter.disconnect()
      master.disconnect()
    }
  }
  catch (err) {
    console.error(`Failed to start rift drone:`, err)
  }
}

// Smoothly fade out and tear down the warp rift ambient pad
App.stop_rift_drone = (fade_sec = 0.3) => {
  let nodes = App.rift_drone_nodes
  App.rift_drone_nodes = null

  if (!nodes) {
    return
  }

  try {
    let now = App.audio_context.currentTime
    let dur = Math.max(0.04, fade_sec)
    let stop_time = now + dur
    App.fade_out_gain(nodes.master, now, dur)
    nodes.osc1.stop(stop_time)
    nodes.osc2.stop(stop_time)
    nodes.osc3.stop(stop_time)
  }
  catch (err) {
    console.error(`Failed to stop rift drone:`, err)
  }
}

// Play crisp neon arcade synth cues for warp rift pattern minigames and transitions
App.rift_tone = (kind) => {
  if (!App.sound_on()) {
    return
  }

  try {
    let ctx = App.audio_context
    let now = ctx.currentTime

    let play_note = (freq, end_freq, duration, type = `sine`, peak = 0.14, delay = 0) => {
      let start = now + delay
      let osc = ctx.createOscillator()
      let gain = ctx.createGain()
      osc.type = type
      osc.frequency.setValueAtTime(freq, start)

      if (end_freq && (end_freq !== freq)) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, end_freq), start + duration)
      }

      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.linearRampToValueAtTime(peak, start + 0.012)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
      osc.connect(gain)
      gain.connect(App.fx_gain)

      osc.onended = () => {
        osc.disconnect()
        gain.disconnect()
      }

      osc.start(start)
      osc.stop(start + duration + 0.02)
    }

    // Distinct musical pentatonic pitches for the 4 arrow directions
    if (kind === `dir_up`) {
      play_note(523.25, 523.25, 0.18, `triangle`, 0.12)
    }
    else if (kind === `dir_right`) {
      play_note(659.25, 659.25, 0.18, `triangle`, 0.12)
    }
    else if (kind === `dir_down`) {
      play_note(440, 440, 0.18, `triangle`, 0.12)
    }
    else if (kind === `dir_left`) {
      play_note(587.33, 587.33, 0.18, `triangle`, 0.12)
    }
    else if (kind === `step`) {
      play_note(660, 784, 0.09, `triangle`, 0.1)
    }
    else if (kind === `lock`) {
      play_note(440, 440, 0.22, `triangle`, 0.11)
      play_note(659.25, 659.25, 0.28, `sine`, 0.1, 0.05)
      play_note(880, 880, 0.34, `sine`, 0.08, 0.1)
    }
    else if (kind === `miss`) {
      play_note(190, 130, 0.18, `sawtooth`, 0.09)
      play_note(145, 105, 0.2, `triangle`, 0.08, 0.04)
    }
    else if (kind === `win`) {
      play_note(523.25, 523.25, 0.28, `triangle`, 0.12)
      play_note(659.25, 659.25, 0.32, `triangle`, 0.12, 0.07)
      play_note(783.99, 783.99, 0.38, `sine`, 0.12, 0.14)
      play_note(1046.5, 1046.5, 0.52, `sine`, 0.11, 0.21)
    }
    else if (kind === `fail`) {
      play_note(260, 118, 0.48, `sawtooth`, 0.09)
      play_note(196, 92, 0.56, `sine`, 0.11, 0.06)
    }
    else if (kind === `materialize`) {
      play_note(220, 587.33, 0.45, `sine`, 0.12)
      play_note(440, 880, 0.52, `triangle`, 0.08, 0.08)
      play_note(110, 68, 0.34, `sine`, 0.1, 0.32)
    }
  }
  catch (err) {
    console.error(`Failed to play rift tone:`, err)
  }
}