const MINUTE = 60 * 1000
const WARP_DELAY = 5 * MINUTE
const WARP_HEALTH = 300

module.exports = (io, App) => {
  App.warps = []

  App.Warp = class extends App.Thing {
    constructor(n) {
      super()
      this.name = `Warp ${n}`
      this.number = n
      let coords = App.get_random_coords()
      this.x = coords[0]
      this.y = coords[1]
      this.width = App.vars.warp_size
      this.height = App.vars.warp_size
      this.health = WARP_HEALTH
      this.max_health = WARP_HEALTH
      this.active = true
      this.destroyer = null
      this.destroyer_username = null
      this.deadly = false
      this.destroyed = 0
      this.warps = 0
      this.changed = true
      this.coords()

      let handler = {
        set: (target, property, value) => {
          if (target[property] === value) {
            return true
          }

          target[property] = value

          if (property !== `changed`) {
            target.changed = true
          }

          return true
        },
      }

      return new Proxy(this, handler)
    }

    to_obj() {
      return {
        name: this.name,
        number: this.number,
        x: this.x,
        y: this.y,
        rx: this.rx,
        ry: this.ry,
        width: this.width,
        height: this.height,
        health: this.health,
        max_health: this.max_health,
        active: this.active,
        deadly: this.deadly,
        destroyer_username: this.destroyer_username,
      }
    }

    coords() {
      let [rx, ry] = App.get_far_coords(this, 500, 500)
      this.rx = rx
      this.ry = ry
    }

    reset() {
      let coords = App.get_far_coords(this, 500, App.vars.warp_size)
      this.x = coords[0]
      this.y = coords[1]
      this.health = WARP_HEALTH
      this.active = true
      this.destroyer = null
      this.destroyer_username = null
      this.deadly = false
      this.coords()
    }

    on_destroy(ship) {
      this.health = 0
      this.active = false
      this.destroyed += 1
      this.destroyer = ship
      this.destroyer_username = ship.username
      this.deadly = [`confusion`].includes(ship.laser_type)

      App.emit_all(`update`, {
        type: `warp_destroyed`,
        ship: ship.to_obj(),
        warps: App.warp_objs(),
        warp: this.to_obj(),
      })

      if (App.warps.every(w => w.health === 0) && App.warps.every(w => w.destroyer === ship)) {
        App.emit_all(`update`, {
          type: `all_warps_destroyed`,
          ship: ship.to_obj(),
        })
      }

      let n = App.random_int(1, 100)

      if ((n <= App.vars.laser_picker_chance) && !ship.skull) {
        ship.pick_laser()
      }
      else {
        ship.upgrade()
      }
    }
  }

  App.start_warps = () => {
    for (let n = 1; n <= App.vars.num_warps; n++) {
      App.warps.push(new App.Warp(n))
    }
  }

  App.start_warp_loop = () => {
    function move() {
      App.safe_run(`warp`, () => {
        for (let warp of App.warps) {
          warp.reset()
        }

        App.emit_all(`update`, {
          type: `warps_moved`,
          warps: App.warp_objs(),
        })
      })

      setTimeout(() => {
        move()
      }, WARP_DELAY)
    }

    move()
  }

  App.at_warp = (thing) => {
    // Ensure the thing has a bounding box before checking
    if (!thing.box) {
      return null
    }

    let warp_size = App.vars.warp_size
    let half_size = warp_size / 2

    for (let warp of App.warps) {
      let warp_box = {
        x1: warp.x - half_size,
        x2: warp.x + half_size,
        y1: warp.y - half_size,
        y2: warp.y + half_size,
      }

      if (App.thing_overlaps_box(thing, warp_box)) {
        return warp
      }
    }

    return null
  }

  App.warp = (ship, warp, feedback = true) => {
    if (!warp.active) {
      return false
    }

    ship.x = warp.rx
    ship.y = warp.ry
    ship.rotation = App.random_int(0, 359)
    ship.calc_velocities()
    ship.update_box()

    if (feedback) {
      let socket = ship.get_socket()

      if (socket) {
        App.emit(socket, `update`, {
          type: `warp`,
          x: ship.x,
          y: ship.y,
        })
      }
    }

    warp.warps += 1
    return true
  }

  App.warp_laser = (laser, warp) => {
    if (!warp.active) {
      return false
    }

    laser.x = warp.rx
    laser.y = warp.ry
    laser.course_seq = (laser.course_seq || 0) + 1
    laser.calc_velocities()

    // Refresh a spore's range and launch surge on exit (up to twice) so warp ambushes burst out strong
    if (laser.type === `spores`) {
      laser.warps = (laser.warps || 0) + 1
      laser.seek_turn = 0
      laser.seeking = false

      if (laser.warps <= 2) {
        laser.distance = Math.min(laser.distance, Math.floor((laser.max_distance || 130) * 0.2))
        laser.spore_step = 0
      }
    }

    laser.update_box()
    warp.warps += 1
    return true
  }

  App.on_warp_hit = (laser, warp) => {
    if (!warp.active) {
      return
    }

    warp.health -= laser.get_dmg()

    if (warp.health > 0) {
      App.emit_all(`update`, {
        type: `warp_hit`,
        ship: laser.ship.to_obj(),
        warps: App.warp_objs(),
        warp: warp.to_obj(),
      })
    }
    else {
      warp.on_destroy(laser.ship)
    }
  }

  App.get_nearby_warps = (target_ship, threshold) => {
    let target = {
      x: target_ship.x,
      y: target_ship.y,
      size: target_ship.width,
    }

    return App.warps.filter(warp => {
      let other = {
        x: warp.x,
        y: warp.y,
        size: App.vars.warp_size,
      }

      let distance = App.calc_edge_distance(target, other)
      return distance <= threshold
    })
  }

  App.warp_objs = () => {
    let objs = []

    for (let warp of App.warps) {
      objs.push(warp.to_obj())
    }

    return objs
  }

  // Whether a point is too close to any warp other than the excluded one,
  // so warps don't overlap each other and destinations don't dump ships into another warp
  App.near_other_warp = (x, y, exclude = null) => {
    if (!Array.isArray(App.warps)) {
      return false
    }

    let margin = App.vars.warp_size * 1.5

    for (let warp of App.warps) {
      if ((warp === exclude) || (exclude && (warp.number === exclude.number))) {
        continue
      }

      if ((Math.abs(x - warp.x) < margin) && (Math.abs(y - warp.y) < margin)) {
        return true
      }
    }

    return false
  }

  // Bounce a ship off a destroyed (non-deadly) warp and snap it strictly outside the
  // warp's box along the nearest face, reflecting only velocity components heading into
  // the warp. Without snapping and outward-only reflection, a ship that fails to clear
  // the warp (or gets pushed inside) stayed trapped bouncing inside it forever
  App.warp_bounce = (ship, warp) => {
    let half_x = warp.width / 2
    let half_y = warp.height / 2
    let ship_hx = ship.box ? (ship.box.x2 - ship.box.x1) / 2 : ship.width / 4
    let ship_hy = ship.box ? (ship.box.y2 - ship.box.y1) / 2 : ship.height / 4
    let clear_x = half_x + ship_hx
    let clear_y = half_y + ship_hy
    let push = 2
    let corner_threshold = 5
    let delta_x = ship.x - warp.x
    let delta_y = ship.y - warp.y
    let pen_x = clear_x - Math.abs(delta_x)
    let pen_y = clear_y - Math.abs(delta_y)
    let sx = delta_x !== 0 ? delta_x > 0 ? 1 : -1 : ship.vx < 0 ? 1 : -1
    let sy = delta_y !== 0 ? delta_y > 0 ? 1 : -1 : ship.vy < 0 ? 1 : -1

    // Actual travel direction (reversing flips the heading by 180°)
    let direction = ship.speed < 0 ? App.normalize_angle(ship.rotation + 180) : ship.rotation
    let rad = App.to_radians(direction)
    let tx = Math.sin(rad)
    let ty = -Math.cos(rad)

    let is_corner = (pen_x > 0) && (pen_y > 0) && (pen_x < corner_threshold) && (pen_y < corner_threshold)

    if (is_corner) {
      ship.x = warp.x + (sx * (clear_x + push))
      ship.y = warp.y + (sy * (clear_y + push))

      if ((tx * sx) < 0) {
        tx = -tx
      }

      if ((ty * sy) < 0) {
        ty = -ty
      }
    }
    else if (pen_x <= pen_y) {
      ship.x = warp.x + (sx * (clear_x + push))

      if ((tx * sx) < 0) {
        tx = -tx
      }
    }
    else {
      ship.y = warp.y + (sy * (clear_y + push))

      if ((ty * sy) < 0) {
        ty = -ty
      }
    }

    ship.rotation = App.normalize_angle((Math.atan2(tx, -ty) * 180) / Math.PI)
    ship.speed = Math.max(Math.abs(ship.speed), App.vars.min_max_speed / 2)
    ship.calc_velocities()
    App.wrap_coords(ship)
    ship.update_box()
    ship.check_safe_zone()
  }

  // Reflect a moving laser off a destroyed warp using the shared box math:
  // respects hitbox margins, swept face entry, and outward-only reflection
  App.bounce_from_warp = (warp, laser) => {
    let hx = laser.box ? (laser.box.x2 - laser.box.x1) / 2 : (laser.width || 0) / 4
    let hy = laser.box ? (laser.box.y2 - laser.box.y1) / 2 : (laser.height || 0) / 4
    let drift_vx = laser.type === `spores` ? laser.drift_vx || 0 : 0
    let drift_vy = laser.type === `spores` ? laser.drift_vy || 0 : 0

    let hit = App.reflect_off_box(
      laser.x,
      laser.y,
      laser.vx,
      laser.vy,
      warp.x,
      warp.y,
      warp.width / 2,
      warp.height / 2,
      hx,
      hy,
      laser.prev_x,
      laser.prev_y,
      drift_vx,
      drift_vy,
    )

    if (!hit) {
      return
    }

    laser.x = hit.x
    laser.y = hit.y
    laser.vx = hit.vx
    laser.vy = hit.vy

    if (laser.type === `spores`) {
      laser.drift_vx = hit.drift_vx
      laser.drift_vy = hit.drift_vy
      laser.seek_turn = 0
      laser.seeking = false
    }
    else {
      laser.rotation = hit.rotation
    }

    if (hit.reflected) {
      laser.hits += 1
    }

    laser.course_seq = (laser.course_seq || 0) + 1

    if (laser.type === `ripple`) {
      laser.sync_ripple_wave()
    }

    App.wrap_coords(laser)
    laser.update_box()
    laser.check_safe_zone()
  }
}