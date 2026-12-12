const STATS_DELAY = 500

App.setup_stats = () => {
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
      // Refresh the same view, a single player's window used to turn into everyone's.
      // If that player left, fall back to everyone
      let uname = App.ship_stats_uname

      if (uname && !App.get_ship_by_username(uname)) {
        uname = undefined
      }

      App.show_ship_stats(uname, true)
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

App.show_ship_stats = (uname, refresh = false) => {
  // Created on join, names in chat can be clicked before that
  if (!App.msg_ship_stats || !App.ships.length) {
    return
  }

  // A name from an old chat line may belong to a player that left, which opened an empty window
  if (uname && !App.get_ship_by_username(uname)) {
    App.chat_msg({icon: `🚀`, msg: [{uname}, ` is not here anymore`]})
    return
  }

  let was_open = App.stats_open()
  let keep_scroll = was_open && refresh && (uname === App.ship_stats_uname)
  let scroller = App.msg_ship_stats.content_container
  let scroll_top = keep_scroll && scroller ? scroller.scrollTop : 0
  App.ship_stats_uname = uname
  let c = DOM.el(`#ship_stats_container`)
  let items = []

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
    else if (ship.is_bot) {
      icon = `🤖`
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
    infos.push(`Laser: ${App.laser_name(ship.laser_type)}`)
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
    items.push(item)
  }

  // Swap items in one step so the modal doesn't collapse and jump on live refreshes
  c.replaceChildren(...items)
  App.new_stats = false

  if (!was_open) {
    App.msg_ship_stats.show()
  }
  else if (scroller) {
    scroller.scrollTop = keep_scroll ? scroll_top : 0
  }
}

App.stats_open = () => {
  return App.msg_ship_stats.is_open()
}

App.update_stats = () => {
  if (!App.started) {
    return
  }

  let fps = Math.round(App.measure_fps())
  let hit_rate = App.get_hit_rate(App.ship, false)
  let num_images = App.images.length
  let num_players = App.ships.length
  DOM.el(`#fps`).textContent = fps
  DOM.el(`#hit_rate`).textContent = `${hit_rate}%`
  DOM.el(`#num_images`).textContent = num_images
  DOM.el(`#num_ships`).textContent = num_players
  App.update_leaderboard()
}