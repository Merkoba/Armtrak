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

      // Standard AABB overlap check
      let collision =
        (thing.box.x1 < warp_box.x2) &&
        (thing.box.x2 > warp_box.x1) &&
        (thing.box.y1 < warp_box.y2) &&
        (thing.box.y2 > warp_box.y1)

      if (collision) {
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
    laser.calc_velocities()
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

  App.bounce_from_warp = (warp, laser) => {
    laser.hits += 1

    // Axis-aligned bounce off a square warp (centered at warp.x/warp.y)
    // Reflect velocity against the nearest face and push the laser just
    // outside so it won't remain inside on the next tick.
    let half = warp.width / 2
    let xMin = warp.x - half
    let xMax = warp.x + half
    let yMin = warp.y - half
    let yMax = warp.y + half

    // Distances to each face from current laser position
    let dLeft = Math.abs(laser.x - xMin)
    let dRight = Math.abs(xMax - laser.x)
    let dTop = Math.abs(laser.y - yMin)
    let dBottom = Math.abs(yMax - laser.y)

    let minD = Math.min(dLeft, dRight, dTop, dBottom)
    let tol = 0.0001 // tiny tolerance for corner ties
    let push = 2 // how far to push outside the face

    let flipX = false
    let flipY = false

    // Determine which face we hit (nearest penetration). If it's a corner
    // tie within tolerance, flip both components.
    let near_vertical = (Math.abs(dLeft - minD) <= tol) || (Math.abs(dRight - minD) <= tol)
    let near_horizontal = (Math.abs(dTop - minD) <= tol) || (Math.abs(dBottom - minD) <= tol)

    if (near_vertical && near_horizontal) {
      // Corner bounce: flip both and snap outside diagonally
      flipX = true
      flipY = true
      laser.x = laser.x < warp.x ? xMin - push : xMax + push
      laser.y = laser.y < warp.y ? yMin - push : yMax + push
    }
    else if (near_vertical) {
      // Left or right face
      flipX = true
      if (Math.abs(dLeft - minD) <= tol) {
        laser.x = xMin - push
      }
      else {
        laser.x = xMax + push
      }
    }
    else {
      // Top or bottom face
      flipY = true
      if (Math.abs(dTop - minD) <= tol) {
        laser.y = yMin - push
      }
      else {
        laser.y = yMax + push
      }
    }

    // Reflect velocity components
    if (flipX) {
      laser.vx = -laser.vx
    }

    if (flipY) {
      laser.vy = -laser.vy
    }

    // Update rotation to match new velocity vector, with 0°=north, 90°=east
    // Map (vx, vy) to this compass-style angle (y+ is down):
    let angle_deg = (Math.atan2(laser.vx, -laser.vy) * 180 / Math.PI + 360) % 360
    laser.rotation = angle_deg

    laser.movetimes(App.vars.bounce_times)
  }
}