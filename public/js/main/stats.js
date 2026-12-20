const STATS_DELAY = 500
const MAX_SPEED_CAP = 2.2

const STATS_SORTS = [
  {key: `name`, label: `Name`},
  {key: `kills`, label: `Kills`},
  {key: `hit_rate`, label: `Hit Rate`},
  {key: `speed`, label: `Speed`},
  {key: `health`, label: `HP`},
]

App.ship_stats_sort = `name`
App.ship_stats_filter = ``

// Wire bottom-bar triggers, build the Fleet Roster modal, and refresh it while open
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
    class: `blue`,
    window_x: `floating_right`,
    disable_content_padding: true,
    window_max_width: `92vw`,
    window_max_height: `88vh`,
    after_show: () => {
      // Let desktop pilots type right away to filter without clicking the box first
      let coarse = window.matchMedia && window.matchMedia(`(pointer: coarse)`).matches

      if (!App.ship_stats_uname && !coarse) {
        let input = DOM.el(`#ship_stats_filter`, App.ship_stats_el)

        if (input) {
          input.focus()
        }
      }
    },
    after_close: () => {
      App.clear_ship_stats_filter(false)
    },
  })

  App.msg_ship_stats.set(App.make_ship_stats())

  setInterval(() => {
    if (App.stats_open() && App.new_stats) {
      // Refresh the same view, a single player's window used to turn into everyone's.
      // If that player left, it falls back to everyone (see App.show_ship_stats)
      App.show_ship_stats(App.ship_stats_uname, true)
    }
  }, STATS_DELAY)
}

// Build the reusable Fleet Roster modal shell once so header controls keep focus across refreshes
App.make_ship_stats = () => {
  let c = DOM.create(`div`, ``, `ship_stats_container`)
  let header = DOM.create(`div`, ``, `ship_stats_header`)
  let left = DOM.create(`div`, ``, `ship_stats_title_group`)
  let back = DOM.create(`button`, `hidden`, `ship_stats_back`)
  back.type = `button`
  back.textContent = `← All Ships`

  DOM.ev(back, `click`, () => {
    App.show_ship_stats()
  })

  let title = DOM.create(`div`, ``, `ship_stats_title`)
  title.textContent = `Fleet Roster`
  let summary = DOM.create(`div`, ``, `ship_stats_summary`)

  // The roster shows who is flying now, the Hall of Fame shows the best lives ever flown
  let records = DOM.create(`button`, ``, `ship_stats_records`)
  records.type = `button`
  records.textContent = `🏆 Records`
  records.title = `Hall of Fame: all-time and daily records`

  DOM.ev(records, `click`, () => {
    App.show_records()
  })

  left.append(back, title, summary, records)
  let controls = DOM.create(`div`, ``, `ship_stats_controls`)

  // Live search box to filter by pilot name, laser, hull model, or tag (bot/skull/afk)
  let filter_wrap = DOM.create(`div`, ``, `ship_stats_filter_wrap`)
  let filter_icon = DOM.create(`span`, `stats_filter_icon`)
  filter_icon.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>`
  let filter_input = DOM.create(`input`, ``, `ship_stats_filter`)
  filter_input.type = `text`
  filter_input.placeholder = `Filter ships…`
  filter_input.autocomplete = `off`
  filter_input.spellcheck = false
  filter_input.setAttribute(`aria-label`, `Filter ships`)
  let filter_clear = DOM.create(`button`, `hidden`, `ship_stats_filter_clear`)
  filter_clear.type = `button`
  filter_clear.textContent = `×`
  filter_clear.title = `Clear filter`
  filter_clear.setAttribute(`aria-label`, `Clear filter`)

  DOM.ev(filter_input, `input`, () => {
    App.ship_stats_filter = filter_input.value
    filter_clear.classList.toggle(`hidden`, !filter_input.value)
    App.show_ship_stats(App.ship_stats_uname, true)
  })

  // Keep keystrokes out of game shortcuts; Esc clears a non-empty filter before closing the modal
  DOM.ev(filter_input, `keydown`, (e) => {
    e.stopPropagation()

    if (e.key === `Escape`) {
      e.preventDefault()

      if (filter_input.value) {
        App.clear_ship_stats_filter(true)
      }
      else if (App.msg_ship_stats) {
        App.msg_ship_stats.close()
      }
    }
  })

  DOM.ev(filter_clear, `click`, () => {
    App.clear_ship_stats_filter(true)
    filter_input.focus()
  })

  filter_wrap.append(filter_icon, filter_input, filter_clear)
  let sort = DOM.create(`div`, ``, `ship_stats_sort`)

  for (let item of STATS_SORTS) {
    let btn = DOM.create(`button`, `stats_sort_btn`)
    btn.type = `button`
    btn.textContent = item.label
    btn.dataset.sort = item.key
    sort.append(btn)
  }

  DOM.ev(sort, `click`, (e) => {
    let btn = e.target.closest(`.stats_sort_btn`)

    if (!btn) {
      return
    }

    App.ship_stats_sort = btn.dataset.sort
    App.show_ship_stats(App.ship_stats_uname, true)
  })

  controls.append(filter_wrap, sort)
  header.append(left, controls)
  let grid = DOM.create(`div`, ``, `ship_stats_grid`)

  // Clicking any ship's laser pill opens the Laser Details modal; empty-state button clears the filter
  DOM.ev(grid, `click`, (e) => {
    let clear_btn = e.target.closest(`.ship_stats_empty_clear`)

    if (clear_btn) {
      App.clear_ship_stats_filter(true)
      filter_input.focus()
      return
    }

    let laser_btn = e.target.closest(`.ship_card_laser`)

    if (laser_btn && App.show_laser_info) {
      App.show_laser_info(laser_btn.dataset.laser)
    }
  })

  c.append(header, grid)
  App.ship_stats_el = c
  return c
}

// Clear the Fleet Roster filter text and optionally re-render the list right away
App.clear_ship_stats_filter = (refresh = true) => {
  App.ship_stats_filter = ``
  let c = App.ship_stats_el

  if (c) {
    let input = DOM.el(`#ship_stats_filter`, c)
    let clear = DOM.el(`#ship_stats_filter_clear`, c)

    if (input) {
      input.value = ``
    }

    if (clear) {
      clear.classList.add(`hidden`)
    }
  }

  if (refresh && App.stats_open()) {
    App.show_ship_stats(App.ship_stats_uname, true)
  }
}

// Filter ships by space-separated terms matching username, laser, hull model, or tags
App.filter_stats_ships = (ships, query = App.ship_stats_filter) => {
  let clean = String(query || ``).trim().toLowerCase()

  if (!clean) {
    return ships
  }

  let terms = clean.split(/\s+/)

  return ships.filter(ship => {
    let model = parseInt(ship.model) || 1
    let model_name = App.ship_model_name ? App.ship_model_name(model) : `Ship ${model}`
    let laser_type = ship.laser_type || ``
    let laser_label = App.laser_name(laser_type)

    let haystack = [
      ship.username || ``,
      laser_type,
      laser_label,
      model_name,
      ship.is_bot ? `bot` : ``,
      ship.skull ? `skull` : ``,
      ship.afk ? `afk` : ``,
    ].join(` `).toLowerCase()

    return terms.every(term => haystack.includes(term))
  })
}

// Return a ship's laser hit rate percentage (0-100), optionally zero-padded
App.get_hit_rate = (ship, pad = true) => {
  let hit_rate
  let lasers_fired = ship.lasers_fired || 0
  let lasers_hit = ship.lasers_hit || 0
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

// Current displayed HP for a ship (0 while respawning)
App.effective_hp = (ship) => {
  let max_hp = ship.max_health || 100
  return ship.destroyed ? 0 : Math.max(0, Math.round(ship.health ?? max_hp))
}

// Sort a copy of the ship list according to the selected fleet sort key
App.sort_stats_ships = (ships, sort_key = App.ship_stats_sort) => {
  let list = ships.slice()

  list.sort((a, b) => {
    let by_name = () => String(a.username || ``).localeCompare(String(b.username || ``), undefined, {sensitivity: `base`})
    let by_kills = () => ((b.kills || 0) - (a.kills || 0)) || ((a.deaths || 0) - (b.deaths || 0))

    if (sort_key === `name`) {
      return by_name()
    }

    if (sort_key === `hit_rate`) {
      return (App.get_hit_rate(b, false) - App.get_hit_rate(a, false)) ||
        ((b.lasers_hit || 0) - (a.lasers_hit || 0)) ||
        by_kills() ||
        by_name()
    }

    if (sort_key === `speed`) {
      return (Number(b.max_speed || 0) - Number(a.max_speed || 0)) || by_kills() || by_name()
    }

    if (sort_key === `health`) {
      return (App.effective_hp(b) - App.effective_hp(a)) ||
        ((b.max_health || 0) - (a.max_health || 0)) ||
        by_kills() ||
        by_name()
    }

    return by_kills() ||
      (App.get_hit_rate(b, false) - App.get_hit_rate(a, false)) ||
      by_name()
  })

  return list
}

// Stable identity badges kept on a single line so cards never grow or jump during live updates
App.ship_status_badges = (ship) => {
  let badges = []

  if (ship === App.ship) {
    badges.push({text: `You`, cls: `mine`})
  }

  if (ship.skull) {
    badges.push({text: `💀 Skull`, cls: `skull`})
  }

  if (ship.is_bot) {
    badges.push({text: `🤖 Bot`, cls: `bot`})
  }

  return badges
}

// Snapshot of the fields actually displayed in the roster, so pure ship movement skips DOM rebuilds
App.stats_signature = (list, all_ships, uname, sort_key, filter_query = ``) => {
  let rows = list.map(s => [
    s.id, s.username, s.model, App.effective_hp(s), s.max_health,
    Number(s.max_speed ?? 0).toFixed(2), s.laser_type, s.kills, s.deaths,
    s.lasers_fired, s.lasers_hit, s.self_destructs, s.crashes,
    s.skull ? 1 : 0, s.is_bot ? 1 : 0, s.afk ? 1 : 0, s.in_rift ? 1 : 0, s.destroyed ? 1 : 0,
    s.in_safe_zone ? 1 : 0,
  ].join(`,`))

  let bots = all_ships.filter(s => s.is_bot).length
  let skulls = all_ships.filter(s => s.skull).length
  return `${uname || ``}|${sort_key}|${filter_query}|${all_ships.length}:${bots}:${skulls}|${rows.join(`;`)}`
}

// Build a single ship card element for the Fleet Roster / Pilot Dossier
App.make_ship_card = (ship, rank, show_rank) => {
  let card = DOM.create(`div`, `ship_card`)
  let is_mine = ship === App.ship
  let player_color = App.get_player_color ? App.get_player_color(ship.username) : `#5ee1f5`
  card.style.setProperty(`--ship_color`, player_color)

  if (is_mine) {
    card.classList.add(`mine`)
  }

  if (ship.skull) {
    card.classList.add(`skull`)
  }

  if (ship.afk || ship.in_rift || ship.destroyed) {
    card.classList.add(`dimmed`)
  }

  // Header: ship emblem + pilot name, hull model, and stable identity badges
  let head = DOM.create(`div`, `ship_card_head`)
  let emblem = DOM.create(`div`, `ship_card_emblem`)
  let model = parseInt(ship.model) || 1
  let img = DOM.create(`img`, `ship_card_sprite`)
  img.src = `/img/ships/ship${model}.svg`
  img.alt = ``
  img.draggable = false
  emblem.append(img)

  // Transient states live inside the fixed-size emblem so cards never change height
  if (ship.destroyed) {
    emblem.classList.add(`respawning`)
    emblem.title = `Respawning`
  }
  else if (ship.in_rift) {
    emblem.classList.add(`afk`)
    emblem.title = `Between warps`
    let tag = DOM.create(`span`, `ship_emblem_tag`)
    tag.textContent = `RIFT`
    emblem.append(tag)
  }
  else if (ship.afk) {
    emblem.classList.add(`afk`)
    emblem.title = `AFK`
    let tag = DOM.create(`span`, `ship_emblem_tag`)
    tag.textContent = `AFK`
    emblem.append(tag)
  }
  else if (ship.in_safe_zone) {
    emblem.classList.add(`safe`)
    emblem.title = `In Safe Zone`
  }

  let ident = DOM.create(`div`, `ship_card_ident`)
  let name_row = DOM.create(`div`, `ship_card_name_row`)

  if (show_rank) {
    let rank_el = DOM.create(`span`, `ship_card_rank`)

    if ((App.ship_stats_sort === `kills`) && ((ship.kills || 0) > 0) && (rank <= 3)) {
      rank_el.classList.add(`top_${rank}`)
    }

    rank_el.textContent = `#${rank}`
    name_row.append(rank_el)
  }

  let uname_el = DOM.create(`div`, `ship_card_name`)
  uname_el.textContent = ship.username
  uname_el.title = ship.username
  name_row.append(uname_el)

  let meta_row = DOM.create(`div`, `ship_card_meta`)
  let model_el = DOM.create(`span`, `ship_card_model`)
  model_el.textContent = App.ship_model_name ? App.ship_model_name(model) : `Ship ${model}`
  meta_row.append(model_el)

  for (let badge of App.ship_status_badges(ship)) {
    let pill = DOM.create(`span`, `ship_badge ${badge.cls}`)
    pill.textContent = badge.text
    meta_row.append(pill)
  }

  ident.append(name_row, meta_row)
  head.append(emblem, ident)

  // Vitals: live HP bar + Speed & clickable Laser pill
  let vitals = DOM.create(`div`, `ship_card_vitals`)
  let max_hp = ship.max_health || 100
  let hp = App.effective_hp(ship)
  let hp_ratio = Math.min(1, Math.max(0, hp / max_hp))
  let low_hp = hp <= (App.vars?.low_health || 30)
  let hp_row = DOM.create(`div`, `ship_hp_row`)

  if (low_hp) {
    hp_row.classList.add(`bad`)
  }
  else if (hp_ratio < 0.6) {
    hp_row.classList.add(`warn`)
  }

  let hp_label = DOM.create(`span`, `ship_vital_label`)
  hp_label.textContent = `HP`
  let hp_bar = DOM.create(`div`, `ship_bar`)
  let hp_fill = DOM.create(`div`, `ship_bar_fill`)
  hp_fill.style.width = `${hp_ratio * 100}%`
  hp_bar.append(hp_fill)
  let hp_val = DOM.create(`span`, `ship_hp_val`)
  hp_val.textContent = `${hp}/${max_hp}`
  hp_row.append(hp_label, hp_bar, hp_val)

  let gear = DOM.create(`div`, `ship_card_gear`)
  let speed_val = Number(ship.max_speed ?? 0)
  let speed_ratio = Math.min(1, Math.max(0, speed_val / MAX_SPEED_CAP))
  let speed_box = DOM.create(`div`, `ship_speed_box`)
  let speed_top = DOM.create(`div`, `ship_speed_top`)
  let speed_lbl = DOM.create(`span`, `ship_vital_label`)
  speed_lbl.textContent = `Speed`
  let speed_num = DOM.create(`span`, `ship_speed_val`)
  speed_num.textContent = speed_val.toFixed(2)
  speed_top.append(speed_lbl, speed_num)
  let speed_bar = DOM.create(`div`, `ship_bar`)
  let speed_fill = DOM.create(`div`, `ship_bar_fill speed`)
  speed_fill.style.width = `${speed_ratio * 100}%`
  speed_bar.append(speed_fill)
  speed_box.append(speed_top, speed_bar)

  let laser_type = ship.laser_type || `single`
  let laser_label = App.laser_name(laser_type)
  let laser_color = App.laser_info?.[laser_type]?.color || `#5ee1f5`
  let laser_btn = DOM.create(`button`, `ship_card_laser`)
  laser_btn.type = `button`
  laser_btn.dataset.laser = laser_type
  laser_btn.title = `Click for ${laser_label} laser details`
  laser_btn.style.setProperty(`--laser_color`, laser_color)
  let laser_dot = DOM.create(`span`, `ship_laser_dot`)
  let laser_text = DOM.create(`span`, `ship_laser_name`)
  laser_text.textContent = laser_label
  laser_btn.append(laser_dot, laser_text)

  gear.append(speed_box, laser_btn)
  vitals.append(hp_row, gear)

  // Combat metrics: Kills, Deaths, and Hit Rate with hits/fired breakdown
  let metrics = DOM.create(`div`, `ship_card_metrics`)
  let hit_rate = App.get_hit_rate(ship, false)
  let kills = ship.kills || 0
  let deaths = ship.deaths || 0
  let fired = ship.lasers_fired || 0
  let hit = ship.lasers_hit || 0

  let kills_cls = ``

  if (ship.skull) {
    kills_cls = `danger`
  }
  else if (kills > 0) {
    kills_cls = `accent`
  }

  let metric_items = [
    {label: `Kills`, value: String(kills), cls: kills_cls},
    {label: `Deaths`, value: String(deaths), cls: ``},
    {label: `Hit Rate`, value: `${hit_rate}%`, sub: `${hit}/${fired}`, cls: hit_rate >= 40 ? `good` : ``},
  ]

  for (let m of metric_items) {
    let tile = DOM.create(`div`, `ship_metric`)
    let val = DOM.create(`div`, `ship_metric_val${m.cls ? ` ${m.cls}` : ``}`)
    val.textContent = m.value
    let lbl = DOM.create(`div`, `ship_metric_lbl`)
    lbl.textContent = m.label
    tile.append(val, lbl)

    if (m.sub) {
      let sub = DOM.create(`div`, `ship_metric_sub`)
      sub.textContent = m.sub
      tile.append(sub)
    }

    metrics.append(tile)
  }

  // Secondary counters kept cleanly in a quiet footer line
  let foot = DOM.create(`div`, `ship_card_foot`)
  let sd = DOM.create(`span`)
  sd.textContent = `Self-Destructs: ${ship.self_destructs || 0}`
  let crashes = DOM.create(`span`)
  crashes.textContent = `Crashes: ${ship.crashes || 0}`
  foot.append(sd, crashes)

  card.append(head, vitals, metrics, foot)
  return card
}

// Refresh the Fleet Roster summary pills (online count, filter match count, human/bot split, skulls)
App.update_ship_stats_header = (c, single, ships, matched_count) => {
  DOM.el(`#ship_stats_back`, c).classList.toggle(`hidden`, !single)
  DOM.el(`#ship_stats_controls`, c).classList.toggle(`hidden`, single)
  DOM.el(`#ship_stats_title`, c).textContent = single ? `Pilot Dossier` : `Fleet Roster`
  let summary = DOM.el(`#ship_stats_summary`, c)

  if (single) {
    summary.replaceChildren()
    return
  }

  let total = ships.length
  let filtered = Boolean(String(App.ship_stats_filter || ``).trim())
  let bots = ships.filter(s => s.is_bot).length
  let pilots = total - bots
  let skulls = ships.filter(s => s.skull).length
  let pills = []

  let online = DOM.create(`span`, `stats_pill live`)
  let dot = DOM.create(`span`, `stats_live_dot`)
  online.append(dot, filtered ? `${matched_count} / ${total} Shown` : `${total} Online`)
  pills.push(online)

  if (!filtered && (bots > 0)) {
    let split = DOM.create(`span`, `stats_pill`)
    split.textContent = `${pilots} ${pilots === 1 ? `Pilot` : `Pilots`} · ${bots} ${bots === 1 ? `Bot` : `Bots`}`
    pills.push(split)
  }

  if (skulls > 0) {
    let skull_pill = DOM.create(`span`, `stats_pill skull`)
    skull_pill.textContent = `💀 ${skulls} ${skulls === 1 ? `Skull` : `Skulls`}`
    pills.push(skull_pill)
  }

  summary.replaceChildren(...pills)

  for (let btn of DOM.els(`.stats_sort_btn`, c)) {
    btn.classList.toggle(`selected`, btn.dataset.sort === App.ship_stats_sort)
  }
}

// Open or live-refresh the Fleet Roster (or a single pilot's dossier when `uname` is given)
App.show_ship_stats = (uname, refresh = false) => {
  // Created on join, names in chat can be clicked before that
  if (!App.msg_ship_stats || !App.ships.length) {
    return
  }

  // A refresh of the open dossier follows its pilot by ship id. By name, a rename
  // looked like the pilot had left and the window turned into everyone's
  if (refresh && uname && (uname === App.ship_stats_uname) && (App.ship_stats_id !== undefined)) {
    let shown = App.ships.find(s => s.id === App.ship_stats_id)
    uname = shown ? shown.username : undefined
  }

  let selected = uname ? App.get_ship_by_username(uname) : undefined

  // A name from an old chat line may belong to a player that left, which opened an empty window
  if (uname && !selected) {
    App.chat_msg({icon: `🚀`, msg: [{uname}, ` is not here anymore`]})
    return
  }

  let was_open = App.stats_open()
  let keep_scroll = was_open && refresh && (uname === App.ship_stats_uname)
  let scroller = App.msg_ship_stats.content_container
  let scroll_top = keep_scroll && scroller ? scroller.scrollTop : 0
  App.ship_stats_uname = uname
  App.ship_stats_id = selected ? selected.id : undefined
  let c = App.ship_stats_el || DOM.el(`#ship_stats_container`)
  let single = Boolean(uname)
  let filter_query = single ? `` : String(App.ship_stats_filter || ``).trim()

  let list = single
    ? App.ships.filter(s => s.username === uname)
    : App.sort_stats_ships(App.filter_stats_ships(App.ships, filter_query))

  let sig = App.stats_signature(list, App.ships, uname, App.ship_stats_sort, filter_query)

  // Skip DOM rebuilds on 500ms ticks when only ship positions changed
  if (was_open && refresh && (sig === App.ship_stats_sig)) {
    App.new_stats = false
    return
  }

  App.ship_stats_sig = sig
  c.classList.toggle(`single`, single)
  App.update_ship_stats_header(c, single, App.ships, list.length)
  let grid = DOM.el(`#ship_stats_grid`, c)
  let show_rank = !single && (App.ship_stats_sort !== `name`)

  if (!list.length && filter_query) {
    let empty = DOM.create(`div`, `ship_stats_empty`)
    let msg = DOM.create(`div`, `ship_stats_empty_text`)
    msg.textContent = `No ships match "${filter_query}"`
    let btn = DOM.create(`button`, `ship_stats_empty_clear`)
    btn.type = `button`
    btn.textContent = `Clear filter`
    empty.append(msg, btn)
    grid.replaceChildren(empty)
  }
  else {
    let cards = list.map((ship, idx) => App.make_ship_card(ship, idx + 1, show_rank))

    // Swap cards in one step so the modal doesn't collapse and jump on live refreshes
    grid.replaceChildren(...cards)
  }

  App.new_stats = false

  if (!was_open) {
    App.msg_ship_stats.show()
  }
  else if (scroller) {
    scroller.scrollTop = keep_scroll ? scroll_top : 0
  }
}

App.stats_open = () => {
  return Boolean(App.msg_ship_stats && App.msg_ship_stats.is_open())
}

App.update_stats = () => {
  if (!App.started) {
    return
  }

  let fps = Math.round(App.measure_fps())
  let hit_rate = App.joined ? App.get_hit_rate(App.ship, false) : 0
  let num_images = App.images.length
  let num_players = App.ships.length
  DOM.el(`#fps`).textContent = fps
  DOM.el(`#hit_rate`).textContent = `${hit_rate}%`
  DOM.el(`#num_images`).textContent = num_images
  DOM.el(`#num_ships`).textContent = num_players
  App.update_leaderboard()
}
