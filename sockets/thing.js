const MIN_VEL = 0.01
const HITBOX_SCALE_FACTOR = 4

if ((typeof module !== `undefined`) && module.exports) {
  module.exports = (io, App) => {
    thing_funcs(App, io)
  }
}
else {
  thing_funcs(App)
}

function thing_funcs(App, io) {
  // Whether a thing's hit area overlaps an axis-aligned box. Things with an oriented
  // box (flames) pass the bounding box check first, then a separating axis test
  // along their own length and width, so their empty corners don't count
  App.thing_overlaps_box = (thing, box) => {
    let a = thing.box

    if (!((a.x1 < box.x2) && (a.x2 > box.x1) && (a.y1 < box.y2) && (a.y2 > box.y1))) {
      return false
    }

    let obb = thing.obb

    if (!obb) {
      return true
    }

    let bx = (box.x2 - box.x1) / 2
    let by = (box.y2 - box.y1) / 2
    let dx = ((box.x1 + box.x2) / 2) - obb.x
    let dy = ((box.y1 + box.y2) / 2) - obb.y
    let aux = Math.abs(obb.ux)
    let auy = Math.abs(obb.uy)

    // Along the length axis (ux, uy), then the width axis (-uy, ux)
    let along = Math.abs((dx * obb.ux) + (dy * obb.uy))
    let across = Math.abs((dy * obb.ux) - (dx * obb.uy))

    return (along < (obb.hl + (bx * aux) + (by * auy))) &&
      (across < (obb.hw + (bx * auy) + (by * aux)))
  }

  App.Thing = class {
    to_obj() {
      let exclude = [`box`, `ship`, `burner`, `destroyer`]
      let obj = {}

      for (let key in this) {
        if (Object.prototype.hasOwnProperty.call(this, key) &&
        (typeof this[key] !== `function`) && !exclude.includes(key)) {
          obj[key] = this[key]
        }
      }

      return obj
    }

    update_box() {
      let nw = this.width / HITBOX_SCALE_FACTOR
      let nh = this.height / HITBOX_SCALE_FACTOR

      this.box = {
        x1: this.x - nw,
        x2: this.x + nw,
        y1: this.y - nh,
        y2: this.y + nh,
      }
    }

    get_direction() {
      let direction = ((this.rotation / 360) % 1) * 360

      if (direction < 0) {
        direction = 360 - Math.abs(direction)
      }

      if (direction >= 360) {
        direction = 0
      }

      return direction
    }

    get_vector_velocities() {
      let speed = this.full_speed()
      let direction = this.get_direction()
      let angle
      let x, y

      if (direction === 0) {
        x = 0
        y = -speed
        return [x, y]
      }

      if (direction === 90) {
        x = speed
        y = 0
        return [x, y]
      }

      if (direction === 180) {
        x = 0
        y = speed
        return [x, y]
      }

      if (direction === 270) {
        x = -speed
        y = 0
        return [x, y]
      }

      if ((direction > 0) && (direction < 90)) {
        angle = App.to_radians(90 - direction)
        x = Math.cos(angle) * speed
        y = - Math.sin(angle) * speed
        return [x, y]
      }

      if ((direction > 90) && (direction < 180)) {
        angle = App.to_radians(direction - 90)
        x = Math.cos(angle) * speed
        y = Math.sin(angle) * speed
        return [x, y]
      }

      if ((direction > 180) && (direction < 270)) {
        angle = App.to_radians(270 - direction)
        x = - Math.cos(angle) * speed
        y = Math.sin(angle) * speed
        return [x, y]
      }

      if ((direction > 270) && (direction < 360)) {
        angle = App.to_radians(direction - 270)
        x = - Math.cos(angle) * speed
        y = - Math.sin(angle) * speed
        return [x, y]
      }
    }

    calc_velocities() {
      let velocities = this.get_vector_velocities()
      this.vx = velocities[0]
      this.vy = velocities[1]
    }

    move(vels) {
      if (vels) {
        this.x += vels[0]
        this.y += vels[1]
      }
      else {
        this.x += this.vx
        this.y += this.vy
      }

      this.update_box()
    }

    movetimes(num, vels) {
      for (let n = 1; n <= num; n++) {
        this.move(vels)
      }
    }

    check_safe_zone() {
      let dx = this.x - App.safe_zone.centerX
      let dy = this.y - App.safe_zone.centerY
      this.in_safe_zone = ((dx * dx) + (dy * dy)) < App.safe_zone.radius_squared
    }

    // Distance from center to the thing's hitbox edge for safe-zone rim contact
    safe_zone_margin() {
      return Math.min(this.width || 0, this.height || 0) / HITBOX_SCALE_FACTOR
    }

    // Whether this thing's outer body edge is crossing into the safe zone
    hits_safe_zone_edge() {
      let dx = this.x - App.safe_zone.centerX
      let dy = this.y - App.safe_zone.centerY
      let dist_sq = (dx * dx) + (dy * dy)

      if (dist_sq < App.safe_zone.radius_squared) {
        return true
      }

      let reach = App.safe_zone.radius + this.safe_zone_margin()

      if (dist_sq >= (reach * reach)) {
        return false
      }

      // Only count the outer contact shell while heading inward so ships leaving a
      // locked zone or firing outward near the rim aren't bounced or absorbed
      return ((dx * this.vx) + (dy * this.vy)) < 0
    }

    coords(coords) {
      this.x = coords[0]
      this.y = coords[1]
      this.update_box()
    }

    full_speed() {
      if (!this.speed) {
        return 0
      }

      if (this.slowdown) {
        return (this.speed * this.slowdown) + this.boost
      }

      return this.speed + this.boost
    }

    moving() {
      return (Math.abs(this.vx) >= MIN_VEL) || (Math.abs(this.vy) >= MIN_VEL)
    }

    get_nearby_ships(threshold) {
      let target = {
        x: this.x,
        y: this.y,
        size: this.width,
      }

      return App.ships.filter(ship => {
        let is_self = (this instanceof App.Ship) && (ship.id === this.id)

        if (!ship.visible || is_self) {
          return false
        }

        let other = {
          x: ship.x,
          y: ship.y,
          size: ship.width,
        }

        let distance = App.calc_edge_distance(target, other)
        return distance <= threshold
      })
    }
  }
}