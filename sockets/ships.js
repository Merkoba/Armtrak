const BASE_HEALTH = 100
const MIN_VEL = 0.01
const HITBOX_NUM = 4

module.exports = (io, App) => {
  class Ship {
    static id = 1

    constructor(username, model_mode) {
      let coords = App.get_random_coords()
      let now = Date.now()

      this.id = Ship.id
      this.username = username
      this.speed = 0
      this.boost = 0
      this.booster = App.vars.max_booster,
      this.boost_lock = 0
      this.rotation = 0
      this.model_mode = 1
      this.model = 1
      this.visible = true
      this.up_arrow = false
      this.down_arrow = false
      this.left_arrow = false
      this.right_arrow = false
      this.space_press = false
      this.shift_press = false
      this.boom_press = false
      this.health = BASE_HEALTH
      this.max_health = BASE_HEALTH
      this.max_speed = App.vars.min_max_speed
      this.laser_level = App.vars.min_laser_level
      this.in_safe_zone = false
      this.last_fired = now
      this.laser_charge_blocked = false
      this.laser_charge = 0
      this.kills = 0
      this.deaths = 0
      this.vx = 0
      this.vy = 0
      this.width = App.vars.ship_width
      this.height = App.vars.ship_height
      this.upgrades = 0
      this.spawn_time = Date.now()
      this.laser_lock = 0
      this.lasers_fired = 0
      this.lasers_hit = 0
      this.lasers_fired_total = 0
      this.lasers_hit_total = 0
      this.respawn = false
      this.damage_date = Date.now()
      this.self_destructs = 0
      this.crashes = 0
      this.crashes_total = 0
      this.boom_charge = 0
      this.speed_level = 0
      this.changed = true

      this.coords(coords)
      this.calc_velocities()
      this.update_box()
      this.get_speed_level()
      this.set_model_mode(model_mode)
      this.update_model()

      Ship.id += 1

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
      let exclude = [`box`, `last_change`]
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

    update_model() {
      let mode = this.model_mode
      let model

      if (mode === `random`) {
        model = App.get_random_model(this.model)
      }
      else {
        model = mode
      }

      this.model = model
    }

    set_model_mode(model_mode) {
      if (!model_mode) {
        this.model_mode = `random`
      }
      else if (model_mode === `random`) {
        this.model_mode = model_mode
      }
      else {
        this.model_mode = model_mode

        if (isNaN(model_mode)) {
          this.model_mode = `random`
        }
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

    bounce(thing) {
      if (thing === App.safe_zone) {
        App.safe_zone_bounce(this)
      }
      else {
        let deg = App.get_direction(this)
        let new_rotation

        let delta_x = this.x - thing.x
        let delta_y = this.y - thing.y

        let half_width = thing.width / 2
        let overlap_x = half_width - Math.abs(delta_x)
        let overlap_y = half_width - Math.abs(delta_y)

        // A small threshold to define the "corner" area.
        // You may need to tune this value based on your ship's speed.
        let corner_threshold = 5

        if (((overlap_x > 0) && (overlap_y > 0)) && ((overlap_x < corner_threshold) && (overlap_y < corner_threshold))) {
          // CORNER HIT: Both overlaps are small, so reverse direction.
          new_rotation = this.rotation + 180
        }
        else if (overlap_x >= overlap_y) {
          // SIDE HIT (TOP/BOTTOM): Y-axis collision is primary.
          new_rotation = App.reflect_angle_horizontal(deg)
        }
        else {
          // SIDE HIT (LEFT/RIGHT): X-axis collision is primary.
          new_rotation = App.reflect_angle_vertical(deg)
        }

        this.rotation = new_rotation
        this.speed = Math.max(this.speed, App.vars.min_max_speed / 2)
        this.calc_velocities()
        let vx = this.vx * App.vars.bounce_push
        let vy = this.vy * App.vars.bounce_push
        this.move([vx, vy])
        this.check_safe_zone()
      }
    }

    check_safe_zone() {
      let dx = this.x - App.safe_zone.centerX
      let dy = this.y - App.safe_zone.centerY
      this.in_safe_zone = (dx * dx + dy * dy) < App.safe_zone.radius_squared
    }

    get_speed_level() {
      this.speed_level = this.max_speed / App.vars.min_max_speed
    }

    coords(coords) {
      this.x = coords[0]
      this.y = coords[1]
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

    full_speed() {
      if (!this.speed) {
        return 0
      }

      return this.speed + this.boost
    }
  }

  App.Ship = Ship
}