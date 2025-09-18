const STATS_DELAY = 2 * App.SECOND

App.setup_stats = () => {
  let frame_count = 0
  let last_time = createjs.Ticker.getTime()

  function handle_tick() {
    frame_count += 1

    let current_time = createjs.Ticker.getTime()
    let time_elapsed = current_time - last_time

    if (time_elapsed >= App.SECOND) {
      App.fps = frame_count

      frame_count = 0
      last_time = current_time
    }
  }

  createjs.Ticker.on(`tick`, handle_tick)
  App.fps = 0
  let stats = DOM.el(`#ship_stats`)

  DOM.ev(stats, `mouseenter`, (e) => {
    let unames = App.ships.map(x => x.username).join(` | `)
    e.target.title = unames
  })

  DOM.ev(stats, `click`, () => {
    App.show_ship_stats()
  })

  DOM.ev(`#hit_rate_stats`, `click`, () => {
    App.show_ship_stats()
  })

  App.msg_ship_stats = Msg.factory({
    class: `red`,
  })

  let c = DOM.create(`div`, undefined, `ship_stats_container`)
  App.msg_ship_stats.set(c)

  setInterval(() => {
    if (App.stats_open() && App.new_stats) {
      App.show_ship_stats()
      App.new_stats = false
    }
  }, STATS_DELAY)
}

App.get_hit_rate = (ship, pad = true) => {
  let hit_rate
  let lasers_fired = ship.lasers_fired
  let lasers_hit = ship.lasers_hit
  let n

  if ((lasers_fired === 0) || (lasers_hit === 0)) {
    n = 0
  }
  else {
    n = parseInt((lasers_hit / lasers_fired) * 100)
  }

  if (pad) {
    hit_rate = App.padnum(n, 3)
  }
  else {
    hit_rate = n
  }

  return hit_rate
}

App.show_ship_stats = (uname) => {
  if (!App.ships.length) {
    return
  }

  let c = DOM.el(`#ship_stats_container`)
  c.innerHTML = ``

  for (let ship of App.ships) {
    if (uname) {
      if (ship.username !== uname) {
        continue
      }
    }

    let item = DOM.create(`div`, `ship_stats_item`, `ship`)
    let icon

    if (ship.skull) {
      icon = `💀`
    }
    else {
      icon = `🚀`
    }

    let uname_el = DOM.create(`div`, `ship_stats_uname`)
    uname_el.textContent = `${icon} ${ship.username}`

    let info_el = DOM.create(`div`, `ship_stats_info`)
    let hit_rate = App.get_hit_rate(ship, false)
    let infos = []

    infos.push(`Health: ${ship.max_health}`)
    infos.push(`Speed: ${ship.max_speed.toFixed(2)}`)
    infos.push(`Laser: ${ship.laser_type}`)
    infos.push(`Kills: ${ship.kills}`)
    infos.push(`Deaths: ${ship.deaths}`)
    infos.push(`Lasers Fired: ${ship.lasers_fired}`)
    infos.push(`Lasers Hit: ${ship.lasers_hit}`)
    infos.push(`Hit Rate: ${hit_rate}%`)
    infos.push(`Self-Destructs: ${ship.self_destructs}`)
    infos.push(`Crashes: ${ship.crashes}`)

    for (let info of infos) {
      let el = DOM.create(`div`)
      el.textContent = info
      info_el.append(el)
    }

    item.append(uname_el)
    item.append(info_el)
    c.appendChild(item)
  }

  App.msg_ship_stats.show()
}

App.stats_open = () => {
  return App.msg_ship_stats.is_open()
}

App.update_stats = () => {
  if (!App.started) {
    return
  }

  let fps = App.padnum(parseInt(App.fps), 3)
  let hit_rate = App.get_hit_rate(App.ship)
  let num_images = App.images.length
  let num_players = App.ships.length

  DOM.el(`#fps`).textContent = fps
  DOM.el(`#hit_rate`).textContent = `${hit_rate}%`
  DOM.el(`#num_images`).textContent = num_images
  DOM.el(`#num_ships`).textContent = num_players
}