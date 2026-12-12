// In-game feedback overlays: hit flash, floating upgrade text, kill feed and leaderboard

const FEED_MAX = 5
const FEED_LIFETIME = 6 * App.SECOND
const FEED_FADE = 600
const FLOAT_TEXT_DURATION = 1.4
const FLOAT_TEXT_RISE = 30
const FLOAT_TEXT_STACK = 9
const LEADERBOARD_MAX = 5

App.float_texts = []

// Flash the screen edges red, restarting the animation if it's already running
App.hit_flash = () => {
  let el = DOM.el(`#hit_flash`)
  el.classList.remove(`flash`)

  // Reading layout forces a reflow, so re-adding the class restarts the animation
  void el.offsetWidth

  el.classList.add(`flash`)

  // Drop the class when done, or it would keep overriding the low health pulse
  el.addEventListener(`animationend`, () => {
    el.classList.remove(`flash`)
  }, {once: true})
}

// Show a short text over a ship that rises and fades out (world space, so it follows the camera)
App.float_text = (ship, text, color = `#ffffff`) => {
  if (!ship || !ship.container || !App.explosion_layer) {
    return
  }

  let label = new PIXI.Text({
    text,
    resolution: App.label_resolution,
    style: {
      fontFamily: `Arial`,
      fontSize: 10,
      fontWeight: `bold`,
      fill: color,
      padding: 5,
      dropShadow: {color: `#000000`, alpha: 1, blur: 4, distance: 0},
    },
  })

  label.anchor.set(0.5, 1)

  // Several upgrades can arrive at once (Skull kills), stack them instead of overlapping
  let recent = App.float_texts.filter(item => item.elapsed < 0.4).length
  let offset = recent * FLOAT_TEXT_STACK
  App.explosion_layer.addChild(label)

  App.float_texts.push({
    label,
    ship,
    offset,
    elapsed: 0,
  })

  App.position_float_text(App.float_texts.at(-1))
}

App.position_float_text = (item) => {
  let t = item.elapsed / FLOAT_TEXT_DURATION
  let ease = 1 - Math.pow(1 - t, 2)
  item.label.x = item.ship.container.x
  item.label.y = item.ship.container.y - (item.ship.height / 2) - 6 - item.offset - (ease * FLOAT_TEXT_RISE)
  item.label.alpha = t < 0.6 ? 1 : 1 - ((t - 0.6) / 0.4)
}

// Advance the floating texts, called every frame
App.update_float_texts = (delta) => {
  if (!App.float_texts.length) {
    return
  }

  App.float_texts = App.float_texts.filter(item => {
    item.elapsed += delta

    // A destroyed container (ship left) has no position to read anymore
    let container = item.ship.container

    if ((item.elapsed >= FLOAT_TEXT_DURATION) || !container || container.destroyed) {
      item.label.destroy()
      return false
    }

    App.position_float_text(item)
    return true
  })
}

// Add a line to the kill feed in the canvas corner. `mine` highlights events involving you.
// `parts` is a list of plain strings and {uname} objects, names get their player tint
App.feed = (icon, parts, mine = false) => {
  let feed = DOM.el(`#kill_feed`)
  let item = DOM.create(`div`, `feed_item`)
  item.append(`${icon} `)

  for (let part of parts) {
    if (typeof part === `string`) {
      item.append(part)
      continue
    }

    let name = DOM.create(`span`, `feed_name`)
    name.textContent = part.uname
    name.style.color = App.get_player_color(part.uname)
    item.append(name)
  }

  if (mine) {
    item.classList.add(`mine`)
  }

  feed.append(item)

  while (feed.children.length > FEED_MAX) {
    feed.firstElementChild.remove()
  }

  setTimeout(() => {
    item.classList.add(`fade`)

    setTimeout(() => {
      item.remove()
    }, FEED_FADE)
  }, FEED_LIFETIME)
}

// Top ships by current kill streak, hidden while nobody has kills
App.update_leaderboard = () => {
  let board = DOM.el(`#leaderboard`)

  let top = App.ships
    .filter(ship => ship.kills > 0)
    .sort((a, b) => (b.kills - a.kills) || (a.deaths - b.deaths))
    .slice(0, LEADERBOARD_MAX)

  if (!top.length) {
    board.classList.add(`hidden`)
    return
  }

  let title = DOM.create(`div`, `leaderboard_title`)
  title.textContent = `Streaks`
  let rows = [title]

  for (let ship of top) {
    let row = DOM.create(`div`, `leaderboard_row`)
    let name = DOM.create(`span`, `leaderboard_name`)
    let prefix = `${ship.skull ? `💀 ` : ``}${ship.is_bot ? `🤖 ` : ``}`
    name.textContent = `${prefix}${ship.username}`
    name.style.color = App.get_player_color(ship.username)
    let kills = DOM.create(`span`)
    kills.textContent = ship.kills

    if (ship === App.ship) {
      row.classList.add(`mine`)
    }

    row.append(name, kills)
    rows.push(row)
  }

  board.replaceChildren(...rows)
  board.classList.remove(`hidden`)
}
