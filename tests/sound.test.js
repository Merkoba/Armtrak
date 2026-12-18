// Sound glitch / pop regressions: boost abort, overlapping buffer stops, boom abort, and limiter routing
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const fs = require(`fs`)
const path = require(`path`)
const vm = require(`vm`)
const {root} = require(`./helpers/game`)

// Minimal Web Audio AudioParam model that mirrors the W3C spec's automation timeline
// (including default intrinsic value 1.0, cancelScheduledValues, cancelAndHoldAtTime, and setTargetAtTime)
class FakeAudioParam {
  constructor(default_value = 1, {support_cancel_and_hold = true} = {}) {
    this.value = default_value
    this.events = []

    if (support_cancel_and_hold) {
      this.cancelAndHoldAtTime = (cancel_time) => {
        let held = this.value_at(cancel_time)
        let kept = []

        for (let ev of this.events) {
          if (ev.time >= cancel_time) {
            continue
          }

          // Per W3C spec, an active SetValueCurve is truncated at cancel_time
          if ((ev.type === `curve`) && ((ev.time + ev.duration) > cancel_time)) {
            kept.push({
              ...ev,
              duration: cancel_time - ev.time,
              values: ev.values.slice(0, Math.max(2, Math.ceil(((cancel_time - ev.time) / ev.duration) * ev.values.length))),
            })
            continue
          }

          kept.push(ev)
        }

        this.events = kept
        this.events.push({type: `hold`, time: cancel_time, value: held})
      }
    }
  }

  setValueAtTime(value, time) {
    this.events.push({type: `set`, time, value})
  }

  linearRampToValueAtTime(value, end_time) {
    this.events.push({type: `linear`, time: end_time, value})
  }

  exponentialRampToValueAtTime(value, end_time) {
    this.events.push({type: `exp`, time: end_time, value})
  }

  setTargetAtTime(target, start_time, time_constant) {
    this.events.push({type: `target`, time: start_time, value: target, time_constant})
  }

  setValueCurveAtTime(values, start_time, duration) {
    for (let ev of this.events) {
      if ((ev.time >= start_time) && (ev.time < (start_time + duration))) {
        throw new Error(`NotSupportedError: setValueCurveAtTime overlaps existing event at ${ev.time}`)
      }
    }

    this.events.push({type: `curve`, time: start_time, duration, values: Array.from(values)})
  }

  cancelScheduledValues(cancel_time) {
    this.events = this.events.filter(ev => ev.time < cancel_time)
  }

  // Evaluate the param's output at time `t` according to W3C Web Audio timeline rules
  value_at(t) {
    let val = this.value
    let prev_time = 0

    for (let i = 0; i < this.events.length; i++) {
      let ev = this.events[i]

      if ((ev.type === `set`) || (ev.type === `hold`)) {
        if (t < ev.time) {
          return val
        }

        val = ev.value
        prev_time = ev.time
      }
      else if (ev.type === `linear`) {
        if (t < ev.time) {
          let span = ev.time - prev_time

          if (span <= 0) {
            return ev.value
          }

          let ratio = Math.max(0, (t - prev_time) / span)
          return val + ((ev.value - val) * ratio)
        }

        val = ev.value
        prev_time = ev.time
      }
      else if (ev.type === `exp`) {
        if (t < ev.time) {
          let span = ev.time - prev_time

          if (span <= 0) {
            return ev.value
          }

          let ratio = Math.max(0, (t - prev_time) / span)
          return val * Math.pow(ev.value / val, ratio)
        }

        val = ev.value
        prev_time = ev.time
      }
      else if (ev.type === `target`) {
        if (t < ev.time) {
          return val
        }

        let next = this.events[i + 1]
        let end = next ? Math.min(t, next.time) : t
        val = ev.value + ((val - ev.value) * Math.exp(-(end - ev.time) / ev.time_constant))
        prev_time = end

        if (!next || (t < next.time)) {
          return val
        }
      }
      else if (ev.type === `curve`) {
        if (t < ev.time) {
          return val
        }

        let end = ev.time + ev.duration

        if (t < end) {
          let ratio = (t - ev.time) / ev.duration
          let idx = Math.min(ev.values.length - 1, Math.floor(ratio * (ev.values.length - 1)))
          return ev.values[idx]
        }

        val = ev.values[ev.values.length - 1]
        prev_time = end
      }
    }

    return val
  }
}

function create_fake_audio_context({support_cancel_and_hold = true} = {}) {
  let created_gains = []
  let created_sources = []
  let created_oscillators = []
  let created_compressors = []

  class FakeAudioContext {
    constructor() {
      this.currentTime = 10
      this.sampleRate = 48000
      this.state = `running`
      this.destination = {kind: `destination`}
    }

    resume() {
      this.state = `running`
    }

    createGain() {
      let node = {
        kind: `gain`,
        gain: new FakeAudioParam(1, {support_cancel_and_hold}),
        connections: [],
        disconnected: false,
        connect(dest) {
          this.connections.push(dest)
        },
        disconnect() {
          this.disconnected = true
        },
      }

      created_gains.push(node)
      return node
    }

    createDynamicsCompressor() {
      let node = {
        kind: `compressor`,
        threshold: {value: -24},
        knee: {value: 30},
        ratio: {value: 12},
        attack: {value: 0.003},
        release: {value: 0.25},
        connections: [],
        connect(dest) {
          this.connections.push(dest)
        },
      }

      created_compressors.push(node)
      return node
    }

    createOscillator() {
      let node = {
        kind: `oscillator`,
        type: `sine`,
        frequency: new FakeAudioParam(440, {support_cancel_and_hold}),
        started_at: null,
        stopped_at: null,
        connections: [],
        disconnected: false,
        connect(dest) {
          this.connections.push(dest)
        },
        disconnect() {
          this.disconnected = true
        },
        start(when = 0) {
          this.started_at = when
        },
        stop(when) {
          this.stopped_at = when
        },
      }

      created_oscillators.push(node)
      return node
    }

    createBuffer(channels, length, sample_rate) {
      let data = new Float32Array(length)
      return {
        channels,
        length,
        sampleRate: sample_rate,
        getChannelData: () => data,
      }
    }

    createBufferSource() {
      let node = {
        kind: `buffer_source`,
        buffer: null,
        loop: false,
        playbackRate: {value: 1},
        started_at: null,
        stopped_at: null,
        connections: [],
        disconnected: false,
        connect(dest) {
          this.connections.push(dest)
        },
        disconnect() {
          this.disconnected = true
        },
        start(when = 0) {
          this.started_at = when
        },
        stop(when) {
          this.stopped_at = when
        },
      }

      created_sources.push(node)
      return node
    }

    createBiquadFilter() {
      return {
        kind: `filter`,
        type: `lowpass`,
        Q: {value: 1},
        frequency: new FakeAudioParam(350, {support_cancel_and_hold}),
        connections: [],
        disconnected: false,
        connect(dest) {
          this.connections.push(dest)
        },
        disconnect() {
          this.disconnected = true
        },
      }
    }
  }

  return {
    FakeAudioContext,
    created_gains,
    created_sources,
    created_oscillators,
    created_compressors,
  }
}

function load_sound(opts = {}) {
  let audio = create_fake_audio_context(opts)
  let errors = []

  let App = {
    joined: true,
    fx_volume: 1,
    config: {sound_volume: 100},
    vars: {sounds: [], boom_charge: 3},
    save_config() {},
    update_sound_value() {},
  }

  let context = vm.createContext({
    App,
    Float32Array,
    Math,
    window: {AudioContext: audio.FakeAudioContext},
    document: {},
    DOM: {ev() {}},
    console: {error: (err) => errors.push(err)},
  })

  let source = fs.readFileSync(path.join(root, `public/js/main/sound.js`), `utf8`)
  vm.runInContext(source, context)
  App.setup_sound()
  return {App, audio, errors}
}

test(`setup_sound routes fx_gain through a limiter compressor before destination`, () => {
  let {App, audio} = load_sound()
  assert.equal(audio.created_compressors.length, 1)
  assert.equal(App.fx_gain.connections[0], App.fx_limiter)
  assert.equal(App.fx_limiter.connections[0], App.audio_context.destination)
})

test(`aborting boost on the exact same audio tick never snaps gain to 1.0`, () => {
  let {App, errors} = load_sound()
  App.audio_context.currentTime = 10
  App.boost_sound()
  let master_gain = App.boost_nodes.master_gain

  // Stop at the exact same currentTime (same 2.67ms audio quantum)
  App.stop_boost_sound()
  assert.equal(errors.length, 0)
  assert.equal(App.boost_nodes, null)

  // Sample across the entire fade window: gain must stay at 0 (never 1.0!)
  for (let dt of [0, 0.001, 0.01, 0.05, 0.1, 0.25]) {
    let g = master_gain.gain.value_at(10 + dt)
    assert.ok(g <= 0.0001, `expected silent gain at t+${dt}, got ${g}`)
  }
})

test(`aborting boost mid-ramp smoothly decays from the current ramped level`, () => {
  let {App} = load_sound()
  App.audio_context.currentTime = 10
  App.boost_sound()
  let master_gain = App.boost_nodes.master_gain

  // Abort halfway through the 0.1s ramp-up (gain should be ~0.04)
  App.audio_context.currentTime = 10.05
  App.stop_boost_sound()

  let right_after = master_gain.gain.value_at(10.05)
  let midway = master_gain.gain.value_at(10.10)
  let at_end = master_gain.gain.value_at(10.30)

  assert.ok(Math.abs(right_after - 0.04) < 0.005, `expected ~0.04 at abort time, got ${right_after}`)
  assert.ok((midway > 0.005) && (midway < right_after), `expected smooth decay at +50ms, got ${midway}`)
  assert.equal(at_end, 0)
})

test(`stopping boost after holding it decays smoothly from 0.08 instead of dropping instantly`, () => {
  let {App} = load_sound()
  App.audio_context.currentTime = 10
  App.boost_sound()
  let master_gain = App.boost_nodes.master_gain

  // Hold boost for 3 seconds, then stop
  App.audio_context.currentTime = 13
  App.stop_boost_sound()

  let at_stop = master_gain.gain.value_at(13)
  let soon_after = master_gain.gain.value_at(13.02)
  let at_end = master_gain.gain.value_at(13.25)

  assert.ok(Math.abs(at_stop - 0.08) < 0.001, `expected 0.08 at stop, got ${at_stop}`)
  assert.ok(soon_after > 0.04, `expected gradual fade instead of hard drop, got ${soon_after}`)
  assert.equal(at_end, 0)
})

test(`boost abort fallback without cancelAndHoldAtTime never jumps to 1.0`, () => {
  let {App} = load_sound({support_cancel_and_hold: false})
  App.audio_context.currentTime = 10
  App.boost_sound()
  let master_gain = App.boost_nodes.master_gain

  App.stop_boost_sound()

  for (let dt of [0, 0.01, 0.1, 0.25]) {
    let g = master_gain.gain.value_at(10 + dt)
    assert.ok(g <= 0.08, `fallback gain jumped to ${g}`)
  }
})

test(`replacing or stopping a playing buffer sound fades it out instead of hard stopping`, () => {
  let {App} = load_sound()
  App.audio_cache.charge = {fake: true}
  App.audio_context.currentTime = 5

  App.play_audio(`charge`)
  let first = App.audios[0]
  assert.ok(first.gain_node)

  // Restart the charge sound right away: first should fade out before stopping
  App.audio_context.currentTime = 5.05
  App.play_audio(`charge`)

  assert.ok(first.stopped_at > 5.05, `expected scheduled fade-out stop, got ${first.stopped_at}`)
  assert.equal(first.gain_node.gain.value_at(first.stopped_at), 0)

  // Stopping explicitly also fades out instead of hard-stopping at currentTime
  let second = App.audios[0]
  App.audio_context.currentTime = 5.10
  App.stop_audio(`charge`)

  assert.ok(second.stopped_at > 5.10, `expected scheduled fade-out stop, got ${second.stopped_at}`)
  assert.equal(second.gain_node.gain.value_at(second.stopped_at), 0)
})

test(`boom sound starts without overlapping curve events and fades out on abort`, () => {
  let {App, errors} = load_sound()
  App.audio_context.currentTime = 20
  App.start_boom_sound()

  assert.equal(errors.length, 0)
  let nodes = App.destruction_nodes
  assert.ok(nodes)
  assert.equal(nodes.master_gain.gain.value, 0)

  // Abort mid-charge: must fade out rather than hard-stopping/disconnecting immediately
  App.audio_context.currentTime = 21
  App.stop_boom_sound()

  assert.equal(App.destruction_nodes, null)
  assert.equal(nodes.master_gain.disconnected, false)
  assert.ok(nodes.osc1.stopped_at > 21, `expected fade-out stop time, got ${nodes.osc1.stopped_at}`)
  assert.equal(nodes.master_gain.gain.value_at(nodes.osc1.stopped_at), 0)
})

test(`sound_on returns false while AudioContext is suspended`, () => {
  let {App} = load_sound()
  App.audio_context.state = `suspended`
  assert.equal(App.sound_on(), false)

  App.audio_context.state = `running`
  assert.equal(App.sound_on(), true)
})

test(`arena sound effects stay silent inside a warp rift while rift synth cues still play`, () => {
  let {App, audio} = load_sound()
  App.audio_cache.laser = {fake: true}
  App.audio_context.currentTime = 10

  // Start an arena laser, then enter a warp rift -> existing SFX fade out and new ones are muted
  App.play_audio(`laser`)
  assert.equal(App.audios.length, 1)
  let active = App.audios[0]

  App.rift_open = () => true
  App.stop_all_arena_sounds()
  assert.equal(App.audios.length, 0)
  assert.ok(active.stopped_at > 10)

  App.play_audio(`laser`)
  App.boost_sound()
  App.start_boom_sound()
  assert.equal(App.audios.length, 0)
  assert.equal(App.boost_nodes, null)
  assert.equal(App.destruction_nodes, null)

  // Rift's own harmonic pad and cues still play cleanly
  let before_oscs = audio.created_oscillators.length
  App.start_rift_drone()
  App.rift_tone(`dir_up`)
  assert.ok(App.rift_drone_nodes)
  assert.ok(audio.created_oscillators.length > before_oscs)
})

test(`same-tick bursts of one sound collapse into a single voice unless a later one is clearly louder`, () => {
  let {App} = load_sound()
  App.audio_cache.laser = {fake: true}
  App.audio_context.currentTime = 5

  // Several bots fire on the same tick at similar distances: only one laser plays
  App.fx_volume = 0.5
  App.play_audio(`laser`)
  App.play_audio(`laser`)
  App.fx_volume = 0.55
  App.play_audio(`laser`)
  assert.equal(App.audios.length, 1)

  // A much closer shot within the gap still gets through, layered on top
  App.audio_context.currentTime = 5.03
  App.fx_volume = 0.9
  App.play_audio(`laser`)
  assert.equal(App.audios.length, 2)
  assert.equal(App.audios[0].stopped_at, null)
})

test(`repeated sounds overlap up to the per-sound voice limit, then the oldest fades out`, () => {
  let {App} = load_sound()
  App.audio_cache.laser = {fake: true}
  let started = []

  for (let i = 0; i < 4; i++) {
    App.audio_context.currentTime = 5 + (i * 0.1)
    App.play_audio(`laser`)
    started.push(App.audios[App.audios.length - 1])
  }

  let lasers = App.audios.filter(source => source.type === `laser`)
  assert.equal(lasers.length, 3)
  assert.ok(!lasers.includes(started[0]))
  assert.ok(started[0].stopped_at > 5.3, `expected the oldest voice to fade out, got ${started[0].stopped_at}`)
  assert.equal(started[1].stopped_at, null)
})

test(`combat sounds get a small random pitch spread while the charge-up keeps its pitch`, () => {
  let {App, audio} = load_sound()
  App.audio_cache.laser = {fake: true}
  App.audio_cache.charge = {fake: true}
  let rates = []

  for (let i = 0; i < 20; i++) {
    App.audio_context.currentTime = 5 + i
    App.play_audio(`laser`)
    rates.push(audio.created_sources[audio.created_sources.length - 1].playbackRate.value)
  }

  assert.ok(rates.every(rate => (rate >= 0.94) && (rate <= 1.06)), `rate out of range: ${rates}`)
  assert.ok(new Set(rates).size > 1, `expected varied playback rates`)

  App.play_audio(`charge`)
  assert.equal(audio.created_sources[audio.created_sources.length - 1].playbackRate.value, 1)
})
