// Destroyed warp bounce ejection and warp placement separation
const {test} = require(`node:test`)
const assert = require(`node:assert/strict`)
const {create_game} = require(`./helpers/game`)

// Build an inactive, non-deadly destroyed warp at (x, y)
function make_destroyed_warp(App, x, y, n = 1) {
  let warp = new App.Warp(n)
  warp.x = x
  warp.y = y
  warp.active = false
  warp.health = 0
  warp.deadly = false
  return warp
}

test(`a ship inside a destroyed warp is ejected cleanly instead of getting trapped`, (t) => {
  for (let [ox, oy, big] of [[0, 0, false], [5, 5, false], [-30, 10, false], [25, -25, true]]) {
    let game = create_game(t)
    let {App} = game
    let [x, y] = game.outside_zone(400)
    let warp = make_destroyed_warp(App, x, y)
    App.warps = [warp]
    let ship = game.add_ship(`pilot`, x + ox, y + oy, 45)

    if (big) {
      ship.grow()
    }

    ship.up_arrow = true
    assert.equal(App.at_warp(ship), warp)
    game.tick(1)
    assert.equal(App.at_warp(ship), null, `ship at (${ox}, ${oy}) big=${big} must be outside after 1 tick`)

    // Keep flying and verify it never re-enters or gets stuck
    for (let i = 0; i < 60; i++) {
      game.tick(1)
      assert.equal(App.at_warp(ship), null)
    }
  }
})

test(`shallow, frozen, and turning hits on a destroyed warp never trap the ship`, (t) => {
  let cases = [
    {angle: 1, offset: -45, turn: 0, frozen: false},
    {angle: 1, offset: -45, turn: 0, frozen: true},
    {angle: 87, offset: 20, turn: 1, frozen: true},
    {angle: 45, offset: 43, turn: -1, frozen: false},
  ]

  for (let c of cases) {
    let game = create_game(t)
    let {App} = game
    let [x, y] = game.outside_zone(400)
    let warp = make_destroyed_warp(App, x, y)
    App.warps = [warp]
    let rad = App.to_radians(c.angle)
    let sx = x + c.offset - (Math.sin(rad) * 80)
    let sy = y + (Math.cos(rad) * 80)
    let ship = game.add_ship(`pilot`, sx, sy, c.angle)

    if (c.frozen) {
      ship.freeze()
    }

    ship.up_arrow = true
    ship.left_arrow = c.turn < 0
    ship.right_arrow = c.turn > 0
    ship.speed = 1.5
    ship.calc_velocities()
    let consecutive = 0

    for (let i = 0; i < 200; i++) {
      game.tick(1)

      if (App.at_warp(ship)) {
        consecutive += 1
        assert.ok(consecutive <= 1, `ship stayed inside warp for ${consecutive} consecutive ticks`)
      }
      else {
        consecutive = 0
      }
    }
  }
})

test(`repeated destroyed warp contacts keep bouncing physically while throttling bounce events`, (t) => {
  let game = create_game(t)
  let {App} = game
  let [x, y] = game.outside_zone(400)
  let warp = make_destroyed_warp(App, x, y)
  App.warps = [warp]
  let ship = game.add_ship(`pilot`, x + 44, y, 270)
  ship.speed = 1.5
  ship.calc_velocities()
  game.tick(1)
  assert.equal(App.at_warp(ship), null)
  assert.equal(game.count_events(`bounce`), 1)

  // Force a second overlap immediately within BOUNCE_LOCK: still ejected, no duplicate event
  game.place(ship, x + 44, y)
  ship.rotation = 270
  ship.calc_velocities()
  game.tick(1)
  assert.equal(App.at_warp(ship), null)
  assert.equal(game.count_events(`bounce`), 1)
})

test(`warp placement and destinations avoid landing on other warps`, (t) => {
  let game = create_game(t)
  let {App} = game
  App.start_warps()

  for (let i = 0; i < 20; i++) {
    for (let warp of App.warps) {
      warp.reset()
      assert.equal(App.near_other_warp(warp.x, warp.y, warp), false)
      assert.equal(App.near_other_warp(warp.rx, warp.ry, warp), false)
    }
  }
})
