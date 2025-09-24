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
      let exclude = [`destroyer`]
      let obj = {}

      for (let key in this) {
        if (Object.prototype.hasOwnProperty.call(this, key) &&
        (typeof this[key] !== `function`) && !exclude.includes(key)) {
          obj[key] = this[key]
        }
      }

      return obj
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
      this.deadly = false
      this.coords()
    }

    on_destroy(ship) {
      this.health = 0
      this.active = false
      this.destroyed += 1
      this.destroyer = ship
      this.deadly = [`confusion`].includes(ship.laser_type)

      if (App.is_client) {
        App.on_warp_destroyed({
          type: `warp_destroyed`,
          ship: ship.to_obj(),
          warp: this.to_obj(),
        })
      }

      if (App.warps.every(w => w.health === 0) && App.warps.every(w => w.destroyer === ship)) {
        if (App.is_client) {
          App.all_warps_destroyed({
            type: `all_warps_destroyed`,
            ship: ship.to_obj(),
          })
        }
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
      for (let warp of App.warps) {
        warp.reset()
      }

      App.emit_all(`update`, {
        type: `warps_moved`,
        warps: App.warp_objs(),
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
      let collision = (
        (thing.box.x1 < warp_box.x2) &&
        (thing.box.x2 > warp_box.x1) &&
        (thing.box.y1 < warp_box.y2) &&
        (thing.box.y2 > warp_box.y1)
      )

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
      let socket = App.get_socket_by_username(ship.username)

      if (socket) {
        socket.emit(`update`, {
          type: `warp`,
          x: ship.x,
          y: ship.y,
        })
      }
    }

    warp.warps += 1
    return true
  }

  App.on_warp_hit = (laser, warp) => {
    if (!warp.active) {
      return
    }

    warp.health -= laser.get_dmg()

    if (warp.health <= 0) {
      warp.on_destroy(laser.ship)
    }
    else if (App.is_client) {
      App.on_warp_hit_client({
        ship: laser.ship.to_obj(),
        warps: App.warp_objs(),
        warp,
      })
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
}