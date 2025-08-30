App.setup_stats = () => {
  let frame_count = 0
  let last_time = createjs.Ticker.getTime()

  function handle_tick(event) {
    frame_count += 1

    let currentTime = createjs.Ticker.getTime()
    let timeElapsed = currentTime - last_time

    if (timeElapsed >= 1000) {
      App.fps = frame_count

      frame_count = 0
      last_time = currentTime
    }
  }

  createjs.Ticker.on(`tick`, handle_tick)
  App.stats_enabled = true
  App.fps = 0

  DOM.ev(`#ship_stats`, `mouseenter`, (e) => {
    let unames = App.ships.map(x => x.username).join(` | `)
    e.target.title = unames
  })
}

App.update_stats = () => {
  if (!App.stats_enabled) {
    return
  }

  let fps = App.padnum(parseInt(App.fps), 3)
  let hit_rate
  let lasers_fired = App.ship.lasers_fired
  let lasers_hit = App.ship.lasers_hit

  if ((lasers_fired === 0) || (lasers_hit === 0)) {
    hit_rate = 0
  }
  else {
    hit_rate = App.padnum(parseInt((lasers_hit / lasers_fired) * 100), 3)
  }

  let num_images = App.images.length
  let num_players = App.ships.length

  DOM.el(`#fps`).textContent = fps
  DOM.el(`#hit_rate`).textContent = `${hit_rate}%`
  DOM.el(`#num_images`).textContent = num_images
  DOM.el(`#num_ships`).textContent = num_players
}