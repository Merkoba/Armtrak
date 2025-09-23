const SECOND = 1000
const MINUTE = 60 * SECOND
const WARP_DELAY = 5 * MINUTE
const WARP_HEALTH = 300

module.exports = (io, App) => {
  class Warp {
    constructor(n) {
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
      this.coords()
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

      io.sockets.emit(`update`, {
        type: `warp_destroyed`,
        ship: ship.to_obj(),
        warps: App.warp_objs(),
        warp: this.to_obj(),
      })

      if (App.warps.every(w => w.health === 0) && App.warps.every(w => w.destroyer === ship)) {
        io.sockets.emit(`update`, {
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
    App.warps = []

    for (let n = 1; n <= App.vars.num_warps; n++) {
      App.warps.push(new Warp(n))
    }
  }

  App.start_warp_loop = () => {
    function move() {
      for (let warp of App.warps) {
        warp.reset()
      }

      io.sockets.emit(`update`, {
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
    // A thing must have dimensions to perform a box collision check
    if (!thing.width || !thing.height) {
      return null
    }

    let thing_half_width = thing.width / 2
    let thing_half_height = thing.height / 2

    // Define the bounding box for the thing (e.g., the laser)
    let thing_x1 = thing.x - thing_half_width
    let thing_x2 = thing.x + thing_half_width
    let thing_y1 = thing.y - thing_half_height
    let thing_y2 = thing.y + thing_half_height

    let warp_size = App.vars.warp_size
    let warp_half_size = warp_size / 2

    for (let warp of App.warps) {
      // Define the bounding box for the warp
      let warp_x1 = warp.x - warp_half_size
      let warp_x2 = warp.x + warp_half_size
      let warp_y1 = warp.y - warp_half_size
      let warp_y2 = warp.y + warp_half_size

      // Check for overlap between the two bounding boxes
      let collision = (thing_x1 < warp_x2) &&
      (thing_x2 > warp_x1) &&
      (thing_y1 < warp_y2) &&
      (thing_y2 > warp_y1)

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
    else {
      io.sockets.emit(`update`, {
        type: `warp_hit`,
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

  App.Warp = Warp
}