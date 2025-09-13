const MIN_VEL = 0.01
const HITBOX_NUM = 6

module.exports = (io, App) => {
  class Thing {
    to_obj() {
      let exclude = [`box`, `last_change`, `ship`]
      let obj = {}

      for (let key in this) {
        if (Object.prototype.hasOwnProperty.call(this, key) && !exclude.includes(key)) {
          obj[key] = this[key]
        }
      }

      return obj
    }

    update_box() {
      let num = HITBOX_NUM
      let nw = this.width / num
      let nh = this.height / num

      this.box = {
        x1: this.x - nw,
        x2: this.x + nw,
        y1: this.y - nh,
        y2: this.y + nh,
      }
    }

    calc_velocities() {
      let velocities = App.get_vector_velocities(this)
      this.vx = velocities[0]
      this.vy = velocities[1]
    }

    moving() {
      return (Math.abs(this.vx) >= MIN_VEL) || (Math.abs(this.vy) >= MIN_VEL)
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

    movetimes(num) {
      for (let n = 1; n <= num; n++) {
        this.move()
      }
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
      else {
        return this.speed + this.boost
      }
    }
  }

  App.Thing = Thing
}