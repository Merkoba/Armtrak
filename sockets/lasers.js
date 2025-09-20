const SECOND = 1000
const LASER_CHARGE_THR = 50
const LASER_MIN_DISTANCE = 8
const SMALL_LASER = 28
const MID_LASER = 32
const BIG_LASER = 72
const NORMAL_DISTANCE = 110
const MORE_DISTANCE = 120
const BLADE_SIDE_SCALE = 4.4
const SPEED_1 = 4
const SPEED_2 = 4

module.exports = (io, App) => {
  class Laser extends App.Thing {
    static id = 1
    static group = 1

    static types = {
      charge: {
        lock: 600,
        damage: 100,
        speed: SPEED_1,
        max_distance: MORE_DISTANCE,
        width: MID_LASER,
        height: MID_LASER,
      },
      skull: {
        lock: 600,
        damage: 80,
        speed: SPEED_1,
        max_distance: MORE_DISTANCE,
        width: MID_LASER,
        height: MID_LASER,
      },
      single: {
        lock: 300,
        damage: 12,
        speed: SPEED_1,
        max_distance: NORMAL_DISTANCE,
        width: SMALL_LASER,
        height: SMALL_LASER,
      },
      double: {
        lock: 300,
        damage: 12,
        speed: SPEED_1,
        max_distance: NORMAL_DISTANCE,
        width: SMALL_LASER,
        height: SMALL_LASER,
      },
      triple: {
        lock: 400,
        damage: 12,
        speed: SPEED_2,
        max_distance: NORMAL_DISTANCE,
        width: MID_LASER,
        height: MID_LASER,
      },
      quad: {
        lock: 400,
        damage: 12,
        speed: SPEED_1,
        max_distance: NORMAL_DISTANCE,
        width: SMALL_LASER,
        height: SMALL_LASER,
      },
      big: {
        lock: 500,
        damage: 20,
        speed: SPEED_1,
        max_distance: NORMAL_DISTANCE,
        width: BIG_LASER,
        height: BIG_LASER,
      },
      ripple: {
        lock: 500,
        damage: 12,
        speed: SPEED_1,
        max_distance: NORMAL_DISTANCE,
        width: MID_LASER,
        height: MID_LASER,
      },
      bomb: {
        lock: 600,
        damage: 100,
        speed: SPEED_1,
        max_distance: 80,
        width: BIG_LASER,
        height: BIG_LASER,
      },
      mirror: {
        lock: 400,
        damage: 12,
        speed: SPEED_1,
        max_distance: NORMAL_DISTANCE,
        width: BIG_LASER,
        height: BIG_LASER,
      },
      freeze: {
        lock: 400,
        damage: 12,
        speed: SPEED_1,
        max_distance: NORMAL_DISTANCE,
        width: BIG_LASER,
        height: BIG_LASER,
      },
      confusion: {
        lock: 300,
        damage: 12,
        speed: SPEED_1,
        max_distance: NORMAL_DISTANCE,
        width: BIG_LASER,
        height: BIG_LASER,
      },
      flame: {
        damage: 7,
        width: MID_LASER,
        height: MID_LASER * 4,
        duration: 2.2 * SECOND,
      },
      blade: {
        damage: 7,
        width: BIG_LASER * 1.5,
        height: BIG_LASER * 1.5,
        duration: 1.25 * SECOND,
      },
      spores: {
        lock: 500,
        damage: 14,
        speed: SPEED_2,
        max_distance: MORE_DISTANCE,
        width: BIG_LASER * 1.2,
        height: BIG_LASER * 1.2,
      },
      mines: {
        lock: 600,
        damage: 100,
        width: MID_LASER,
        height: MID_LASER,
        duration: 60 * SECOND,
      },
    }

    static num_types = Object.keys(Laser.types).length

    constructor(type, source, ship, rotation, x, y) {
      let obj = App.get_laser(type)

      let width = obj.width
      let height = obj.height

      if (ship.big) {
        width *= 2
        height *= 2
      }

      super()
      this.id = Laser.id
      this.type = type
      this.speed = obj.speed
      this.max_distance = obj.max_distance
      this.width = width
      this.height = height
      this.duration = obj.duration
      this.damage = obj.damage
      this.source = source
      this.ship = ship
      this.ship_id = ship.id
      this.username = ship.username
      this.boost = 0
      this.rotation = rotation
      this.x = x
      this.y = y
      this.distance = 0
      this.in_safe_zone = false
      this.vx = 0
      this.vy = 0
      this.changed = true
      this.ripple_counter = 0
      this.ripple_amplitude = 1.2
      this.ripple_cycle = 33
      this.hits = 0
      this.slowdown = 0
      this.mode = 1
      this.date = Date.now()
      this.berserk_until = 0
      this.spin_speed = 0
      this.drift_vx = 0
      this.drift_vy = 0
      this.last_tick = this.date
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

    laser_obj() {
      return Laser.types[this.type]
    }

    get_dmg() {
      let obj = this.laser_obj()
      let dmg = obj.damage

      if (this.ship.big) {
        dmg *= 2
      }

      return dmg
    }

    static() {
      return App.is_static(this)
    }

    burns() {
      return [`flame`, `blade`].includes(this.type)
    }

    on_hit(ship) {
      if (ship !== this.ship) {
        this.hits += 1
      }

      if (this.burns()) {
        return false
      }

      let can_reflect = (ship.boost || ship.shielded()) && !this.static() &&
      App.chance(App.vars.reflection_chance)

      if (can_reflect) {
        ship.reflect_laser(this)
        return false
      }

      if ([`bomb`, `mines`].includes(this.type)) {
        if (this.type === `mines`) {
          let now = Date.now()
          if ((ship === this.ship) && ((now - this.date) < 1000)) {
            return false // Don't explode and don't get removed
          }
        }

        this.explode()
      }
      else {
        if (this.type === `freeze`) {
          ship.freeze()
        }
        else if (this.type === `confusion`) {
          ship.confuse()
        }
        else if (this.type === `big`) {
          ship.grow()
        }

        ship.on_hit(this)

        io.sockets.emit(`update`, {
          type: `laser_hit`,
          ship_hit: ship.to_obj(),
          laser: this.to_obj(),
        })

        if (this.burns()) {
          return false
        }
      }

      return true
    }

    explode() {
      let ships = this.get_nearby_ships(App.vars.boom_distance)

      for (let ship of ships) {
        ship.health -= this.get_dmg()

        if (ship.health <= 0) {
          App.destroyed(ship, this.ship, `explosion`)
        }
      }

      if (!ships.length) {
        io.sockets.emit(`update`, {
          type: `explosion`,
          laser: this.to_obj(),
        })
      }
    }

    reposition_flame() {
      if (this.type !== `flame`) {
        return
      }

      if (this.ship && this.ship.visible) {
        let rot = this.ship.rotation
        let rad = App.to_radians(rot)
        let dx = Math.sin(rad)
        let dy = -Math.cos(rad)
        let offset = (this.height || 0) / 2
        this.rotation = rot
        this.x = this.ship.x + dx * offset
        this.y = this.ship.y + dy * offset
      }
    }

    do_move() {
      return App.move_laser(this)
    }
  }

  App.Laser = Laser

  App.move_lasers = () => {
    for (let laser of App.lasers) {
      laser.do_move()
    }
  }

  App.check_lasers = () => {
    for (let laser of App.lasers) {
      laser.update_box()
      laser.check_safe_zone()

      if (laser.in_safe_zone) {
        if (App.on_safe_zone_hit(laser)) {
          if (!laser.static()) {
            App.remove_laser(laser)
          }
        }

        continue
      }

      let laser_hit = App.check_laser_collision(laser)

      if (laser_hit) {
        if (laser_hit.type === `mines`) {
          laser_hit.explode()
          App.remove_laser(laser)
          App.remove_laser(laser_hit)
          continue
        }
      }

      let ship_hit = App.check_ship_collision(laser)

      if (ship_hit) {
        if (laser.burns()) {
          ship_hit.burn(laser)
        }
        else if ((laser.distance >= LASER_MIN_DISTANCE) || laser.static()) {
          if (laser.on_hit(ship_hit)) {
            App.remove_laser(laser)
          }
        }

        continue
      }

      let warp = App.at_warp(laser)

      if (warp) {
        if (warp.health === 0) {
          if (!laser.static()) {
            App.bounce_from_warp(warp, laser)
          }
        }
        else if (laser.type === `spores`) {
          App.warp(laser, warp, false)
        }
        else {
          App.on_warp_hit(laser, warp)

          if (!laser.static()) {
            App.remove_laser(laser)
          }
        }

        continue
      }
    }
  }

  App.check_laser_charges = () => {
    for (let ship of App.ships) {
      if (ship.charge_press) {
        if (ship.in_safe_zone || ship.boost) {
          continue
        }

        let has_static = ship.has_lasers() && [`flame`, `blade`].includes(ship.laser_type)

        if (ship.charge_blocked || ship.charge_unloaded || has_static) {
          ship.laser_charge = 0
          continue
        }

        if (ship.laser_charge < LASER_CHARGE_THR) {
          ship.laser_charge += 1

          if (ship.laser_charge >= LASER_CHARGE_THR) {
            App.fire_laser(ship, `charge`)
            ship.charge_press = false
            ship.laser_charge = 0
            ship.charge_unloaded = true
          }
        }
      }
      else {
        ship.laser_charge = 0
      }
    }
  }

  App.send_lasers = (ship, lasers) => {
    if (!lasers.length) {
      return
    }

    let laser_objs = []

    for (let laser of lasers) {
      laser_objs.push(laser.to_obj())
      ship.lasers_fired += 1
      ship.lasers_fired_total += 1
      laser.group = Laser.group
      App.lasers.push(laser)
      laser.do_move()
    }

    Laser.group += 1
    ship.last_fired = Date.now()
    let lock = lasers[0].laser_obj().lock

    // For static blade which moves the ship for its full duration, lock at least that long
    if (lasers[0].type === `blade`) {
      lock = Math.max(lock || 0, lasers[0].duration || 0)
    }

    ship.laser_lock = ship.last_fired + lock
  }

  App.fire_laser = (ship, laser_type = ``) => {
    if (!ship.visible || ship.in_safe_zone) {
      return false
    }

    if (Date.now() < ship.laser_lock) {
      return false
    }

    if (ship.skull && (laser_type !== `charge`)) {
      laser_type = `skull`
    }

    if (!laser_type) {
      laser_type = ship.laser_type
    }

    let lasers = []
    ship.laser_charge = 0

    let source = `ship`
    let d = App.get_direction(ship)
    d = App.to_radians(d)

    let x = (ship.width / 2 * 0.77) * Math.cos(d)
    let y = (ship.width / 2 * 0.77) * Math.sin(d)

    let x_1 = ship.x
    let y_1 = ship.y
    let x_2 = ship.x + x
    let y_2 = ship.y + y
    let x_3 = ship.x - x
    let y_3 = ship.y - y

    function triple(times) {
      let laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      laser.movetimes(times)
      lasers.push(laser)
    }

    function quad() {
      lasers.push(new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_2,
        y_2,
      ))

      lasers.push(new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_3,
        y_3,
      ))

      lasers.push(new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation + 15,
        x_2,
        y_2,
      ))

      lasers.push(new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation - 15,
        x_3,
        y_3,
      ))
    }

    if (laser_type === `skull`) {
      ship.laser_type = laser_type

      let laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      lasers.push(laser)

      laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation + 15,
        x_1,
        y_1,
      )

      lasers.push(laser)

      laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation - 15,
        x_1,
        y_1,
      )

      lasers.push(laser)
    }
    else if (laser_type === `charge`) {
      lasers.push(new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      ))
    }
    else if (laser_type === `single`) {
      lasers.push(new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      ))
    }
    else if (laser_type === `double`) {
      lasers.push(new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_2,
        y_2,
      ))

      lasers.push(new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_3,
        y_3,
      ))
    }
    else if (laser_type === `triple`) {
      triple(1)
      triple(4)
      triple(8)
    }
    else if (laser_type === `quad`) {
      quad(4, 100)
    }
    else if (laser_type === `big`) {
      lasers.push(new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      ))
    }
    else if (laser_type === `ripple`) {
      // Spawn ripple lasers at the ship center so they start closed and
      // expand outward. Keep the same modes and movetimes to preserve
      // the ripple behavior.
      let laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      lasers.push(laser)

      laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      laser.mode = 2
      lasers.push(laser)

      laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      laser.movetimes(6)
      lasers.push(laser)

      laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      laser.mode = 2
      laser.movetimes(6)
      lasers.push(laser)
    }
    else if (laser_type === `bomb`) {
      let laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      lasers.push(laser)
    }
    else if (laser_type === `mirror`) {
      let laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      lasers.push(laser)

      laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation + 180,
        x_1,
        y_1,
      )

      lasers.push(laser)
    }
    else if (laser_type === `freeze`) {
      let laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      lasers.push(laser)
    }
    else if (laser_type === `confusion`) {
      let laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      lasers.push(laser)
    }
    else if (laser_type === `flame`) {
      let laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      lasers.push(laser)
    }
    else if (laser_type === `mines`) {
      let laser = new App.Laser(
        laser_type,
        source,
        ship,
        ship.rotation,
        x_1,
        y_1,
      )

      lasers.push(laser)
    }
    else if (laser_type === `blade`) {
      // Build an equilateral blade outline around the ship (static, follows ship each tick)
      let d_rad = App.to_radians(ship.rotation)
      let f_x = Math.cos(d_rad)
      let f_y = Math.sin(d_rad)
      let s_x = -Math.sin(d_rad)
      let s_y = Math.cos(d_rad)

      let side = ship.width * BLADE_SIDE_SCALE
      let height = side * Math.sqrt(3) / 2
      let top_dist = (2 / 3) * height
      let base_dist = (1 / 3) * height
      let half_base = side / 2

      let x_top = ship.x + f_x * top_dist
      let y_top = ship.y + f_y * top_dist
      let x_base = ship.x - f_x * base_dist
      let y_base = ship.y - f_y * base_dist
      let x_bl = x_base + s_x * half_base
      let y_bl = y_base + s_y * half_base
      let x_br = x_base - s_x * half_base
      let y_br = y_base - s_y * half_base

      let edge_rotation = (dx, dy) => {
        return (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360
      }

      let e1_mx = (x_top + x_bl) / 2
      let e1_my = (y_top + y_bl) / 2
      let e1_rot = edge_rotation(x_bl - x_top, y_bl - y_top)

      let e2_mx = (x_bl + x_br) / 2
      let e2_my = (y_bl + y_br) / 2
      let e2_rot = edge_rotation(x_br - x_bl, y_br - y_bl)

      let e3_mx = (x_br + x_top) / 2
      let e3_my = (y_br + y_top) / 2
      let e3_rot = edge_rotation(x_top - x_br, y_top - y_br)

      let l1 = new App.Laser(
        laser_type,
        source,
        ship,
        e1_rot,
        e1_mx,
        e1_my,
      )
      l1.blade_index = 1
      lasers.push(l1)

      let l2 = new App.Laser(
        laser_type,
        source,
        ship,
        e2_rot,
        e2_mx,
        e2_my,
      )
      l2.blade_index = 2
      lasers.push(l2)

      let l3 = new App.Laser(
        laser_type,
        source,
        ship,
        e3_rot,
        e3_mx,
        e3_my,
      )
      l3.blade_index = 3
      lasers.push(l3)
    }
    else if (laser_type === `spores`) {
      // Spawn three chaotic shards that autorotate and drift for ~1s
      let base_rot = ship.rotation
      let offsets = [-18, 0, 18]
      for (let k = 0; k < 3; k++) {
        let rot = base_rot + offsets[k]

        let l = new App.Laser(
          laser_type,
          source,
          ship,
          rot,
          x_1,
          y_1,
        )

        // Seed slightly different initial progression so they separate visually
        l.movetimes(k * 2)
        lasers.push(l)
      }
    }

    App.send_lasers(ship, lasers)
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

    // Optional tiny nudge along the new direction for visual separation
    // without relying only on the normal push.
    if (typeof laser.movetimes === `function`) {
      laser.movetimes(1)
    }
  }

  App.get_laser = (type) => {
    return App.Laser.types[type]
  }

  App.pick_laser = (socket, data) => {
    let ship = socket.ak_ship

    if (!ship) {
      return
    }

    let keys = Object.keys(Laser.types)

    if (keys.includes(data.laser)) {
      if ((Date.now() - ship.laser_picker_date) <= App.vars.laser_picker_time) {
        ship.laser_picker_date = 0
        ship.change_laser_type(true, data.laser)
      }
    }
  }

  App.check_laser_collision = (olaser) => {
    for (let laser of App.lasers) {
      if (laser === olaser) {
        continue
      }

      if (
        (olaser.box.x1 < laser.box.x2) &&
        (olaser.box.x2 > laser.box.x1) &&
        (olaser.box.y1 < laser.box.y2) &&
        (olaser.box.y2 > laser.box.y1)
      ) {
        return laser
      }
    }
  }
}