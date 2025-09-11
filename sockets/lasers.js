const MIN_VEL = 0.01
const HITBOX_NUM = 4

module.exports = (io, App) => {
  class Laser {
    static id = 1

    constructor(kind, source, ship, speed, max_distance, rotation, x, y, w, h) {
      this.id = Laser.id
      this.kind = kind
      this.source = source
      this.ship = ship
      this.username = ship.username
      this.speed = speed
      this.boost = 0
      this.max_distance = max_distance
      this.rotation = rotation
      this.x = x
      this.y = y
      this.distance = 0
      this.in_safe_zone = false
      this.vx = 0
      this.vy = 0
      this.width = w
      this.height = h
      this.changed = true
      this.type = `normal`
      this.move_x = 0
      this.move_y = 0
      this.calc_velocities()
      this.update_box()

      Laser.id += 1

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
      let exclude = [`ship`]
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

    get_dmg() {
      if (this.kind === `normal`) {
        return App.vars.laser_hit
      }

      if (this.kind === `charge`) {
        return App.vars.laser_hit_charge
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

    check_safe_zone() {
      let dx = this.x - App.safe_zone.centerX
      let dy = this.y - App.safe_zone.centerY
      this.in_safe_zone = ((dx * dx) + (dy * dy)) < App.safe_zone.radius_squared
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

    full_speed() {
      if (!this.speed) {
        return 0
      }

      return this.speed + this.boost
    }
  }

  App.Laser = Laser
}