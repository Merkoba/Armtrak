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

function thing_funcs (App, io) {
  App.Thing = class {
    to_obj() {
      let exclude = [`box`, `last_change`, `ship`, `burner`, `destroyer`]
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

    full_speed() {
      if (!this.speed) {
        return 0
      }

      if (this.slowdown) {
        return (this.speed * this.slowdown) + this.boost
      }

      return this.speed + this.boost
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
    }

    movetimes(num, vels) {
      for (let n = 1; n <= num; n++) {
        this.move(vels)
      }
    }

    get_x() {
      if (App.is_client && (this.server_x !== undefined)) {
        return this.server_x
      }

      return this.x
    }

    get_y() {
      if (App.is_client && (this.server_y !== undefined)) {
        return this.server_y
      }

      return this.y
    }

    check_safe_zone() {
      let dx = this.x - App.safe_zone.centerX
      let dy = this.y - App.safe_zone.centerY
      this.in_safe_zone = ((dx * dx) + (dy * dy)) < App.safe_zone.radius_squared
    }

    coords(coords) {
      this.x = coords[0]
      this.y = coords[1]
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
        if (!ship.visible || (ship.id === this.id)) {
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