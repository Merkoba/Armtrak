const MAX_AUDIOS = 5
const NEARBY_DISTANCE = 360

App.setup_sound = async () => {
  App.audio_context = new (window.AudioContext || window.webkitAudioContext)()
  App.audio_buffers = {}

  // Every effect goes through this gain, the Sound effects slider sets its level
  App.fx_gain = App.audio_context.createGain()
  App.fx_gain.connect(App.audio_context.destination)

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
  App.fx_gain.gain.value = App.config.sound_volume / 100
  App.update_sound_value()
}

// At 0 nothing is played at all, so muted effects don't build audio nodes.
// The game runs behind the name prompt too, so stay quiet until joined
// instead of playing far-off lasers and explosions around the map's corner
App.sound_on = () => {
  return App.joined && (App.config.sound_volume > 0)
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

  if (!App.sound_on() || !audio_buffer) {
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
        source.stop()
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
  source.connect(gain_node)
  gain_node.connect(App.fx_gain)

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

App.boost_sound = () => {
  if (!App.sound_on() || App.boost_nodes) {
    return
  }

  try {
    let now = App.audio_context.currentTime
    let powerup_duration = 0.6 // Slightly longer for a smoother feel

    // --- Master Gain (controls the overall volume and fade-out) ---
    let master_gain = App.audio_context.createGain()
    master_gain.gain.setValueAtTime(0, now)

    // Slightly higher volume for a fuller, but still subtle, sound
    master_gain.gain.linearRampToValueAtTime(0.08, now + 0.1)
    master_gain.connect(App.fx_gain)

    // --- Main Engine Tone (the core hum) ---
    let oscillator = App.audio_context.createOscillator()
    oscillator.type = `sine` // ✅ Switched to a sine wave for a pure, smooth tone

    // Lower frequency range to feel more like a deep hum than a whine
    oscillator.frequency.setValueAtTime(100, now)
    oscillator.frequency.exponentialRampToValueAtTime(400, now + powerup_duration)
    oscillator.connect(master_gain)

    // --- LFO for a gentle, wave-like pulse ---
    let lfo = App.audio_context.createOscillator()
    lfo.type = `sine`

    // ✅ Drastically slowed down the LFO for a pulsing "wave" effect
    lfo.frequency.setValueAtTime(2, now)
    lfo.frequency.linearRampToValueAtTime(8, now + powerup_duration)

    let lfo_gain = App.audio_context.createGain()

    // ✅ Greatly reduced the LFO depth for a subtle pitch modulation
    lfo_gain.gain.setValueAtTime(10, now)

    lfo.connect(lfo_gain)
    lfo_gain.connect(oscillator.frequency) // LFO modulates the main oscillator's frequency

    // --- White Noise for a soft "Whoosh" Effect ---
    let buffer_size = App.audio_context.sampleRate * 2
    let noise_buffer = App.audio_context.createBuffer(1, buffer_size, App.audio_context.sampleRate)
    let output = noise_buffer.getChannelData(0)

    for (let i = 0; i < buffer_size; i++) {
      output[i] = Math.random() * 2 - 1
    }

    let noise_source = App.audio_context.createBufferSource()
    noise_source.buffer = noise_buffer
    noise_source.loop = true

    // --- Filter to shape the noise into a "wind" sound ---
    let noise_filter = App.audio_context.createBiquadFilter()

    // ✅ Switched to a lowpass filter for a breathy "shhh" sound instead of a whistle
    noise_filter.type = `lowpass`

    // ✅ Lowered Q value for a much less resonant and softer sound
    noise_filter.Q.value = 2

    // Sweep the filter cutoff up to make the whoosh sound "open up"
    noise_filter.frequency.setValueAtTime(400, now)
    noise_filter.frequency.exponentialRampToValueAtTime(2000, now + powerup_duration)

    noise_source.connect(noise_filter)
    noise_filter.connect(master_gain)

    // --- Start all sound sources ---
    oscillator.start(now)
    lfo.start(now)
    noise_source.start(now)

    // Store references to all created nodes in a single object for easy cleanup
    App.boost_nodes = {oscillator, lfo, noise_source, master_gain}
  }
  catch (err) {
    console.error(err)
  }
}

App.stop_boost_sound = () => {
  if (!App.boost_nodes) {
    return
  }

  try {
    let now = App.audio_context.currentTime
    let fade_out_durations = 0.25

    // --- Smoothly fade out the volume ---
    let {master_gain, oscillator, lfo, noise_source} = App.boost_nodes
    master_gain.gain.cancelScheduledValues(now) // Clear any previous volume changes
    master_gain.gain.linearRampToValueAtTime(0, now + fade_out_durations)

    // --- Stop the sources AFTER the fade-out is complete ---
    oscillator.stop(now + fade_out_durations)
    lfo.stop(now + fade_out_durations)
    noise_source.stop(now + fade_out_durations)

    // Clean up references to allow the sound to be played again
    App.boost_nodes = null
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
    // If the AudioContext is not running (e.g., due to browser autoplay policies), resume it.
    if (App.audio_context.state === `suspended`) {
      App.audio_context.resume()
    }

    let duration = 0.6
    let now = App.audio_context.currentTime

    // --- 1. Create the Oscillator (Sound Source) ---
    let oscillator = App.audio_context.createOscillator()
    oscillator.type = `sawtooth`

    // --- 2. Create the Pitch Sweep ---
    // Start at a low frequency
    oscillator.frequency.setValueAtTime(100, now)

    // Sweep up to a high frequency exponentially for a "whoosh" effect
    oscillator.frequency.exponentialRampToValueAtTime(3300, now + duration)

    // --- 3. Create the Gain Node (Volume Control) ---
    let gain_node = App.audio_context.createGain()

    // --- 4. Create the Volume Envelope ---
    // Start silent
    gain_node.gain.setValueAtTime(0, now)

    // Quickly ramp up to 40% volume to prevent clipping
    gain_node.gain.linearRampToValueAtTime(0.4, now + 0.05)

    // Fade out exponentially to near silence over the duration
    gain_node.gain.exponentialRampToValueAtTime(0.001, now + duration)

    // --- 5. Connect the audio graph ---
    // Oscillator -> Gain -> Speakers
    oscillator.connect(gain_node)
    gain_node.connect(App.fx_gain)

    // --- 6. Schedule the sound to play and stop ---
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

  // If the AudioContext is not running, resume it.
  if (App.audio_context.state === `suspended`) {
    App.audio_context.resume()
  }

  let duration = 0.2 // Shorter duration for a punchier effect 💥
  let now = App.audio_context.currentTime

  // --- 1. Create the Oscillator (Sound Source) ---
  let oscillator = App.audio_context.createOscillator()
  oscillator.type = `sawtooth` // Changed for a more "digital" or "buzzy" texture

  // --- 2. Create the Pitch Envelope for a "Bounce" ---
  // This is the key change: the pitch goes up and then quickly down.
  let peak_time = now + 0.05

  // Start at a medium pitch
  oscillator.frequency.setValueAtTime(200, now)

  // Quickly sweep up to a high pitch for the "impact"
  oscillator.frequency.exponentialRampToValueAtTime(800, peak_time)

  // Then sweep down for the "rebound" effect
  oscillator.frequency.exponentialRampToValueAtTime(50, now + duration)

  // --- 3. Create the Gain Node (Volume Control) ---
  let gain_node = App.audio_context.createGain()

  // --- 4. Create a Punchy Volume Envelope ---
  // Start silent
  gain_node.gain.setValueAtTime(0, now)

  // Very quick attack to a higher peak to make it pop
  gain_node.gain.linearRampToValueAtTime(0.5, now + 0.02)

  // Decay quickly to silence
  gain_node.gain.exponentialRampToValueAtTime(0.001, now + duration)

  // --- 5. Connect the audio graph ---
  oscillator.connect(gain_node)
  gain_node.connect(App.fx_gain)

  // --- 6. Schedule the sound to play and stop ---
  oscillator.start(now)
  oscillator.stop(now + duration)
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

  if (App.audio_context.state === `suspended`) {
    App.audio_context.resume()
  }

  // Helper function to generate a custom acceleration curve
  // The 'factor' controls the steepness. Higher numbers = faster acceleration.
  let create_curve = (start_value, end_value, factor) => {
    let steps = 128 // Number of points in the curve, 128 is plenty.
    let curve = new Float32Array(steps)
    let range = end_value - start_value

    for (let i = 0; i < steps; i++) {
      let t = i / (steps - 1) // Time normalized from 0 to 1

      // Using Math.pow creates a curve that accelerates more steeply
      let value = start_value + range * Math.pow(t, factor)
      curve[i] = value
    }

    return curve
  }

  let now = App.audio_context.currentTime
  let duration = App.vars.boom_charge - 0.2

  // --- Create the custom acceleration curves ---
  // A factor of 3 provides a strong, noticeable acceleration.
  let gain_curve = create_curve(0.0001, 0.3, 2)

  // Using a higher factor for pitch makes it feel like it's rising even faster.
  let osc1_freq_curve = create_curve(100, 500, 4)
  let osc2_freq_curve = create_curve(102, 505, 4)
  let filter_freq_curve = create_curve(400, 4000, 3)

  // 2. Master Gain for the Crescendo
  let master_gain = App.audio_context.createGain()

  // Set the initial value, then apply the custom curve over the duration.
  master_gain.gain.setValueAtTime(0.0001, now)
  master_gain.gain.setValueCurveAtTime(gain_curve, now, duration)
  master_gain.connect(App.fx_gain)

  // 3. Layer 1: The Unstable Core (Detuned Sawtooth Waves)
  let osc1 = App.audio_context.createOscillator()
  osc1.type = `sawtooth`
  osc1.frequency.setValueAtTime(100, now)
  osc1.frequency.setValueCurveAtTime(osc1_freq_curve, now, duration)
  osc1.connect(master_gain)

  let osc2 = App.audio_context.createOscillator()
  osc2.type = `sawtooth`
  osc2.frequency.setValueAtTime(102, now)
  osc2.frequency.setValueCurveAtTime(osc2_freq_curve, now, duration)
  osc2.connect(master_gain)

  // 4. Layer 2: The Rising Hiss (Filtered White Noise)
  let buffer_size = App.audio_context.sampleRate * 2
  let noise_buffer = App.audio_context.createBuffer(1, buffer_size, App.audio_context.sampleRate)
  let output = noise_buffer.getChannelData(0)

  for (let i = 0; i < buffer_size; i++) {
    output[i] = Math.random() * 2 - 1
  }

  let noise_source = App.audio_context.createBufferSource()
  noise_source.buffer = noise_buffer
  noise_source.loop = true
  let noise_filter = App.audio_context.createBiquadFilter()
  noise_filter.type = `lowpass`
  noise_filter.Q.value = 1
  noise_filter.frequency.setValueAtTime(400, now)
  noise_filter.frequency.setValueCurveAtTime(filter_freq_curve, now, duration)
  noise_source.connect(noise_filter)
  noise_filter.connect(master_gain)

  // 5. Start and Stop Timing
  osc1.start(now)
  osc2.start(now)
  noise_source.start(now)

  osc1.stop(now + duration)
  osc2.stop(now + duration)
  noise_source.stop(now + duration)
  App.destruction_nodes = {osc1, osc2, noise_source, master_gain}
}

App.stop_boom_sound = () => {
  let nodes_to_stop = App.destruction_nodes
  App.destruction_nodes = null

  if (!nodes_to_stop) {
    return
  }

  try {
    let {master_gain, osc1, osc2, noise_source} = nodes_to_stop

    // 1. Stop the sound sources immediately.
    osc1.stop()
    osc2.stop()
    noise_source.stop()

    // 2. Disconnect everything to completely remove it from the audio graph.
    osc1.disconnect()
    osc2.disconnect()
    noise_source.disconnect()
    master_gain.disconnect()
  }
  catch (err) {
    console.error(`Failed to hard-stop sound:`, err)
  }
}