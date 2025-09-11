const SECOND = 1000
const MINUTE = 60 * SECOND
const tps = (t) => 1000 / t

const SIMULATION_DELAY = tps(60)
const REGEN_DELAY = tps(1)
const BOOST_DELAY = tps(2)
const BOOM_DELAY = tps(1)
const WARP_DELAY = 5 * MINUTE

const MIN_MAX_HEALTH = 100
const MAX_MAX_HEALTH = 200
const HEALTH_UPGRADE_STEP = 10
const REGEN_STEP = 3
const REGEN_STEP_EXTRA = 6
const REGEN_COOLDOWN = 2 * SECOND
const REGEN_KILLS_LIMIT = 5

const MIN_MAX_SPEED = 1.5
const MAX_MAX_SPEED = 1.8
const SPEED_UPGRADE_STEP = 0.05
const SPEED_STEP = 0.05
const SPEED_STEP_REDUCE = 0.038

const BOOST_INC = 0.5
const BOOSTER_DEC = 7
const BOOSTER_INC = 5
const BOOST_LOCK = 5
const MAX_BOOSTER = 100

const MAX_LASER_LEVEL = 8
const MIN_LASER_LEVEL = 1
const LASER_UPGRADE_STEP = 1
const LASER_HIT = 12
const LASER_HIT_CHARGE = 100
const LASER_CHARGE_THR = 50
const LASER_STEP = 1
const LASER_LOCK_NORMAL = 300
const LASER_LOCK_CHARGE = 600

const ROTATION_STEP = 3
const RESPAWN_TIME = 5 * SECOND
const INV_TIME = 5 * SECOND

const WARP_HEALTH = 300
const BASE_HEALTH = 100
const SAFE_ZONE_LOCK = 250
const CRASH_DAMAGE = 25
const RESPAWN_REST = 2 * SECOND

const BOOM_ATTACK = 100
const BOOM_DISTANCE = 50

const BOUNCE_PUSH = 8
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
      this.booster = MAX_BOOSTER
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
      this.enter_press = false
      this.health = BASE_HEALTH
      this.max_health = BASE_HEALTH
      this.max_speed = MIN_MAX_SPEED
      this.laser_level = MIN_LASER_LEVEL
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
        this.speed = Math.max(this.speed, MIN_MAX_SPEED / 2)
        this.calc_velocities()
        let vx = this.vx * BOUNCE_PUSH
        let vy = this.vy * BOUNCE_PUSH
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
      this.speed_level = this.max_speed / MIN_MAX_SPEED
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
  }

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
        return LASER_HIT
      }

      if (this.kind === `charge`) {
        return LASER_HIT_CHARGE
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
  }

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
      this.destroyed = 0
      this.warps = 0
      this.coords()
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
      this.coords()
    }
  }

  App.ships = []
  App.lasers = []

  App.start_warps = () => {
    App.warps = []

    for (let n = 1; n <= App.vars.num_warps; n++) {
      App.warps.push(new Warp(n))
    }
  }

  App.create_ship = (socket, data) => {
    socket.ak_ship = new Ship(data.username, data.model)
    App.ships.push(socket.ak_ship)
  }

  App.start_game = () => {
    App.setup_safe_zone()
    App.start_warps()
    App.start_game_loop()
    App.start_regen_loop()
    App.start_boost_loop()
    App.start_warp_loop()
    App.start_boom_loop()
  }

  App.start_game_loop = () => {
    let network_delay = tps(App.vars.update_fps)

    let game_loop = () => {
      App.update_simulation()
      setTimeout(game_loop, SIMULATION_DELAY)
    }

    let network_loop = () => {
      App.emit_game_state()
      setTimeout(network_loop, network_delay)
    }

    game_loop()
    network_loop()
  }

  App.update_simulation = () => {
    App.move_ships()
    App.move_lasers()
    App.check_lasers()
    App.check_laser_charges()
  }

  App.emit_game_state = (force = false) => {
    let ships = []

    for (let ship of App.ships) {
      if (ship.changed || force) {
        ships.push(ship.to_obj())
        ship.changed = false
      }
    }

    let lasers = []

    for (let laser_group of App.lasers) {
      let group = []

      for (let laser of laser_group) {
        if (laser.changed || force) {
          group.push(laser.to_obj())
          laser.changed = false
        }
      }

      lasers.push(group)
    }

    io.sockets.emit(`update`, {
      type: `game_update`,
      ships,
      lasers,
      warps: App.warps,
    })
  }

  App.start_regen_loop = () => {
    function regen() {
      for (let ship of App.ships) {
        if (!ship.visible) {
          continue
        }

        if ((Date.now() - ship.damage_date) < REGEN_COOLDOWN) {
          continue
        }

        let step

        if (ship.health < ship.max_health) {
          if (ship.in_safe_zone) {
            step = REGEN_STEP_EXTRA
          }
          else {
            step = REGEN_STEP
          }

          if (ship.kills >= REGEN_KILLS_LIMIT) {
            step = parseInt(step / 2)
          }

          ship.health += step

          if (ship.health > ship.max_health) {
            ship.health = ship.max_health
          }
        }
      }

      setTimeout(() => {
        regen()
      }, REGEN_DELAY)
    }

    regen()
  }

  App.start_boost_loop = () => {
    function boost() {
      for (let ship of App.ships) {
        if (!ship.visible) {
          continue
        }

        if (ship.boost_lock) {
          ship.boost_lock -= 1
          continue
        }

        let og_boost = ship.boost

        if (ship.shift_press) {
          let booster = ship.booster - BOOSTER_DEC

          if (booster <= 0) {
            booster = 0
            ship.boost_lock = BOOST_LOCK
            ship.boost = 0
          }
          else {
            ship.boost = BOOST_INC
          }

          ship.booster = booster
        }
        else {
          if (ship.boost) {
            ship.boost_lock = BOOST_LOCK
          }

          ship.boost = 0

          if (ship.booster < MAX_BOOSTER) {
            ship.booster += BOOSTER_INC

            if (ship.booster > MAX_BOOSTER) {
              ship.booster = MAX_BOOSTER
            }
          }
        }

        if (ship.boost !== og_boost) {
          ship.calc_velocities()
        }
      }

      setTimeout(() => {
        boost()
      }, BOOST_DELAY)
    }

    boost()
  }

  App.start_warp_loop = () => {
    function move() {
      for (let warp of App.warps) {
        warp.reset()
      }

      io.sockets.emit(`update`, {
        type: `warps_moved`,
        warps: App.warps,
      })

      setTimeout(() => {
        move()
      }, WARP_DELAY)
    }

    move()
  }

  App.start_boom_loop = () => {
    function charge() {
      for (let ship of App.ships) {
        if (!ship.visible) {
          continue
        }

        if (ship.enter_press) {
          if (ship.health <= App.vars.low_health) {
            ship.boom_charge += 1

            if (ship.boom_charge >= App.vars.boom_charge) {
              App.self_destruct(ship)
            }
          }
        }
        else if (ship.boom_charge > 0) {
          ship.boom_charge -= 1
        }
      }

      setTimeout(() => {
        charge()
      }, BOOM_DELAY)
    }

    charge()
  }

  App.move_ships = () => {
    for (let ship of App.ships) {
      if (ship.respawn) {
        if (ship.up_arrow || ship.down_arrow || ship.left_arrow || ship.right_arrow) {
          if ((Date.now() - ship.killed_time) > RESPAWN_REST) {
            App.respawn(ship)
          }

          continue
        }
      }

      if (!ship.visible) {
        continue
      }

      App.move_ship(ship)

      if (ship.up_arrow) {
        App.increase_speed(ship)
      }
      else {
        App.decrease_speed(ship, ship.down_arrow)
      }

      if (ship.left_arrow && ship.right_arrow) {
        // Rest in this line of code
      }
      else if (ship.left_arrow) {
        App.turn_left(ship)
      }
      else if (ship.right_arrow) {
        App.turn_right(ship)
      }
    }
  }

  App.move_ship = (ship) => {
    let warp = App.at_warp(ship)

    if (warp) {
      if (App.warp(ship, warp)) {
        return
      }

      App.bounce_ship(ship, warp)
      return
    }

    if (!ship.moving()) {
      return
    }

    let vx = ship.vx
    let vy = ship.vy
    let outside = !ship.in_safe_zone

    if (outside) {
      let crash = App.check_ship_collision(ship)

      if (crash) {
        let n = App.random_int(1, 5)

        if (n === 1) {
          App.ship_crash(ship, crash)
          App.bounce_ship(ship, crash)
          return
        }
        else if (n === 3) {
          App.bounce_ship(ship, crash)
          return
        }
      }
    }

    ship.move([vx, vy])

    let mh = App.vars.bg_height
    let mw = App.vars.bg_width

    if (ship.x <= 0) {
      ship.x = mw
    }
    else if (ship.x >= mw) {
      ship.x = 0
    }
    else if (ship.y <= 0) {
      ship.y = mh
    }
    else if (ship.y >= mh) {
      ship.y = 0
    }

    ship.vx = vx
    ship.vy = vy
    ship.update_box()
    ship.check_safe_zone()

    if (ship.in_safe_zone && outside) {
      if (App.safe_zone.locked || (ship.kills >= App.vars.big_whale)) {
        App.bounce_ship(ship, App.safe_zone)
        return
      }
    }
  }

  App.check_lasers = () => {
    for (let [i, laser_group] of App.lasers.entries()) {
      for (let [ii, laser] of laser_group.entries()) {
        laser.update_box()
        laser.check_safe_zone()

        if (laser.in_safe_zone) {
          if (App.on_safe_zone_hit(laser)) {
            [i, ii] = App.remove_laser(i, ii)
          }

          continue
        }

        let ship_hit = App.check_ship_collision(laser)

        if (ship_hit) {
          let can_reflect = (ship_hit.boost > 0) && (App.random_int(1, 2) === 2)

          if (can_reflect) {
            App.reflect_laser(ship_hit, laser)
          }
          else {
            App.ship_hit(ship_hit, laser)

            io.sockets.emit(`update`, {
              type: `laser_hit`,
              ship_hit: ship_hit.to_obj(),
              laser: laser.to_obj(),
            });

            [i, ii] = App.remove_laser(i, ii)
          }

          continue
        }

        let warp = App.at_warp(laser)

        if (warp) {
          App.on_warp_hit(laser, warp);
          [i, ii] = App.remove_laser(i, ii)
          continue
        }
      }
    }
  }

  App.check_laser_charges = () => {
    for (let ship of App.ships) {
      if (ship.space_press) {
        if (ship.in_safe_zone || ship.boost) {
          continue
        }

        if (ship.laser_charge_blocked) {
          ship.laser_charge = 0
          continue
        }

        if (ship.laser_charge < LASER_CHARGE_THR) {
          ship.laser_charge += 1

          if (ship.laser_charge >= LASER_CHARGE_THR) {
            App.fire_laser_charge(ship)
          }
        }
      }
      else {
        ship.laser_charge = 0
      }
    }
  }

  App.move_lasers = () => {
    for (let [i, laser_group] of App.lasers.entries()) {
      for (let [ii, laser] of laser_group.entries()) {
        if (laser.distance < laser.max_distance) {
          let vx = laser.vx
          let vy = laser.vy
          laser.move([vx, vy])
          laser.distance += LASER_STEP

          if (laser.x <= 0) {
            laser.x = App.vars.bg_width
          }
          else if (laser.x >= App.vars.bg_width) {
            laser.x = 0
          }
          else if (laser.y <= 0) {
            laser.y = App.vars.bg_height
          }
          else if (laser.y >= App.vars.bg_height) {
            laser.y = 0
          }
        }
        else {
          [i, ii] = App.remove_laser(i, ii)
        }
      }
    }
  }

  App.ship_hit = (ship, laser) => {
    if (ship.visible) {
      ship.health -= laser.get_dmg()
      ship.damage_date = Date.now()

      if (ship.health < 0) {
        ship.health = 0
      }

      if (ship.health <= 0) {
        App.destroyed(ship, laser.ship, `laser`)
      }

      laser.ship.lasers_hit += 1
      laser.ship.lasers_hit_total += 1
    }
  }

  App.ship_crash = (attacker, target) => {
    if (target.visible) {
      target.health -= CRASH_DAMAGE
      target.damage_date = Date.now()

      if (target.health < 0) {
        target.health = 0
      }

      if (target.health <= 0) {
        App.destroyed(target, attacker, `crash`)
      }

      attacker.crashes += 1
      attacker.crashes_total += 1
      target.crashes += 1
      target.crashes_total += 1

      io.sockets.emit(`update`, {
        type: `crash`,
        attacker: attacker.to_obj(),
        target: target.to_obj(),
      })
    }
  }

  App.destroyed = (destroyed_ship, destroyer_ship, mode) => {
    if (mode === `laser`) {
      destroyer_ship.health += LASER_HIT

      if (destroyer_ship.health > destroyer_ship.max_health) {
        destroyer_ship.health = destroyer_ship.max_health
      }
    }

    let sudoku = destroyer_ship === destroyed_ship

    destroyed_ship.visible = false
    destroyed_ship.deaths += 1
    destroyed_ship.health = 0
    destroyer_ship.kills += 1

    io.sockets.emit(`update`, {
      type: `destroyed`,
      date: Date.now(),
      destroyer_ship: destroyer_ship.to_obj(),
      destroyed_ship: destroyed_ship.to_obj(),
      mode,
    })

    if ((mode !== `explosion`) && !sudoku) {
      App.upgrade(destroyer_ship)
    }

    App.reset_ship(destroyed_ship)
  }

  App.get_random_coords = () => {
    let x = App.random_int(10, App.vars.bg_width - 10)
    let y = App.random_int(10, App.vars.bg_height - 10)
    return [x, y]
  }

  App.get_far_coords = (thing, min_distance, padding) => {
    let x, y
    let distance_squared

    // We compare squared distances to avoid the expensive Math.sqrt() calculation inside the loop.
    let min_distance_squared = min_distance * min_distance

    do {
      // 1. Generate a random candidate point within the padded boundaries.
      // The range for the random number now respects the padding.
      x = App.random_int(padding, App.vars.bg_width - padding)
      y = App.random_int(padding, App.vars.bg_height - padding)

      // 2. Calculate the squared distance from the thing to the new point.
      let dx = x - thing.x
      let dy = y - thing.y
      distance_squared = dx * dx + dy * dy

      // 3. If the point is too close, the loop will repeat and try again.
    } while (distance_squared < min_distance_squared)

    // 4. Return the coordinates once a suitable point is found.
    return [x, y]
  }

  App.respawn = (ship) => {
    ship.respawn = false
    let delay = RESPAWN_TIME - (Date.now() - ship.killed_time)

    if (delay < 0) {
      delay = 0
    }

    setTimeout(function() {
      ship.coords(App.get_random_coords())
      ship.update_box()
      ship.update_model()
      ship.visible = true
      ship.spawn_time = Date.now()
    }, delay)
  }

  App.ship_update = (socket, data) => {
    let ship = socket.ak_ship
    ship.up_arrow = data.up_arrow
    ship.down_arrow = data.down_arrow
    ship.left_arrow = data.left_arrow
    ship.right_arrow = data.right_arrow
    ship.space_press = data.space_press
    ship.shift_press = data.shift_press
    ship.enter_press = data.enter_press

    if (ship.laser_charge_blocked) {
      if (!ship.space_press) {
        ship.laser_charge_blocked = false
      }
    }
  }

  App.decrease_speed = (ship, reverse = false) => {
    let og_speed = ship.speed
    let speed = og_speed

    if (reverse) {
      speed -= ship.max_speed * SPEED_STEP_REDUCE

      if (speed < -ship.max_speed) {
        speed = -ship.max_speed
      }
    }
    else if (speed < 0) {
      speed += SPEED_STEP_REDUCE

      if (speed > 0) {
        speed = 0
      }
    }
    else {
      speed -= SPEED_STEP_REDUCE

      if (speed < 0) {
        speed = 0
      }
    }

    if (speed !== og_speed) {
      ship.speed = speed
      ship.calc_velocities()
    }
  }

  App.increase_speed = (ship) => {
    if (ship.speed < ship.max_speed) {
      ship.speed += ship.max_speed * SPEED_STEP
      ship.calc_velocities()
    }
  }

  App.upgrade = (ship) => {
    let nums = []

    if (ship.laser_level < MAX_LASER_LEVEL) {
      nums.push(1)
    }

    if (ship.max_health < MAX_MAX_HEALTH) {
      nums.push(2)
    }

    if (ship.max_speed < MAX_MAX_SPEED) {
      nums.push(3)
    }

    if (nums.length === 0) {
      return false
    }

    let num = nums.sort(function(){return 0.5 - Math.random()})[0]
    let what

    if (num === 1) {
      App.increase_laser_level(ship)
    }
    else if (num === 2) {
      App.increase_max_health(ship)
    }
    else if (num === 3) {
      App.increase_max_speed(ship)
    }

    return true
  }

  App.on_upgrade = (ship, what) => {
    ship.upgrades += 1
    let socket = App.get_socket_by_username(ship.username)

    if (socket) {
      socket.emit(`update`, {
        type: `upgrade`,
        ship: ship.to_obj(),
        what,
      })
    }
  }

  App.increase_max_health = (ship) => {
    if (ship.max_health >= MAX_MAX_HEALTH) {
      return
    }

    ship.max_health += HEALTH_UPGRADE_STEP
    App.on_upgrade(ship, `health`)
  }

  App.increase_max_speed = (ship) => {
    if (ship.max_speed >= MAX_MAX_SPEED) {
      return
    }

    ship.max_speed += SPEED_UPGRADE_STEP
    ship.get_speed_level()
    App.on_upgrade(ship, `speed`)
  }

  App.increase_laser_level = (ship) => {
    if (ship.laser_level >= MAX_LASER_LEVEL) {
      return
    }

    ship.laser_level += LASER_UPGRADE_STEP
    App.on_upgrade(ship, `laser`)
  }

  App.at_warp = (thing) => {
    let warp_size = App.vars.warp_size
    let half_size = warp_size / 2

    for (let warp of App.warps) {
      let x_min = warp.x - half_size
      let x_max = warp.x + half_size
      let y_min = warp.y - half_size
      let y_max = warp.y + half_size

      if (
        (thing.x >= x_min) && (thing.x <= x_max) &&
        (thing.y >= y_min) && (thing.y <= y_max)
      ) {
        return warp
      }
    }

    return null
  }

  App.warp = (ship, warp) => {
    if (!warp.active) {
      return false
    }

    ship.x = warp.rx
    ship.y = warp.ry
    ship.rotation = App.random_int(0, 359)
    ship.calc_velocities()

    let socket = App.get_socket_by_username(ship.username)

    if (socket) {
      socket.emit(`update`, {
        type: `warp`,
        x: ship.x,
        y: ship.y,
      })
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
      App.warp_destroyed(warp, laser.ship)
    }
    else {
      io.sockets.emit(`update`, {
        type: `warp_hit`,
        ship: laser.ship.to_obj(),
        warps: App.warps,
        warp,
      })
    }
  }

  App.setup_safe_zone = () => {
    let height = App.vars.safe_zone_height + (App.vars.safe_zone_border * 2)

    App.safe_zone = {}
    App.safe_zone.width = height
    App.safe_zone.height = height
    App.safe_zone.x = (App.vars.bg_width / 2) - (height / 2)
    App.safe_zone.y = (App.vars.bg_height / 2) - (height / 2)
    App.safe_zone.radius = height / 2
    App.safe_zone.centerX = App.vars.bg_width / 2
    App.safe_zone.centerY = App.vars.bg_height / 2
    App.safe_zone.radius_squared = Math.pow(height / 2, 2)
    App.safe_zone.hit_date = Date.now()
    App.safe_zone.locked = false
  }

  App.check_ship_collision = (thing) => {
    let now = Date.now()

    for (let ship of App.ships) {
      if (thing.ship && (thing.ship === ship)) {
        if (thing.source !== `zone`) {
          continue
        }
      }
      else if (thing === ship) {
        continue
      }

      if (!ship.box || !thing.box) {
        continue
      }

      if (!ship.visible) {
        continue
      }

      if ((now - ship.spawn_time) < INV_TIME) {
        continue
      }

      if (
        (thing.box.x1 < ship.box.x2) &&
        (thing.box.x2 > ship.box.x1) &&
        (thing.box.y1 < ship.box.y2) &&
        (thing.box.y2 > ship.box.y1)
      ) {
        return ship
      }
    }

    return null
  }

  App.fire_laser = (ship) => {
    if (!ship.visible || ship.in_safe_zone) {
      return false
    }

    if (Date.now() < ship.laser_lock) {
      return false
    }

    let lasers = []
    ship.laser_charge = 0

    let kind = `normal`
    let source = `ship`
    let d = App.get_direction(ship)
    d = App.to_radians(d)

    let x = (ship.width / 2 * 0.6) * Math.cos(d)
    let y = (ship.width / 2 * 0.6) * Math.sin(d)

    let x_1 = ship.x
    let y_1 = ship.y
    let x_2 = ship.x + x
    let y_2 = ship.y + y
    let x_3 = ship.x - x
    let y_3 = ship.y - y

    let w = App.vars.laser_width
    let h = App.vars.laser_height

    let ww = App.vars.big_laser_width
    let hh = App.vars.big_laser_height

    function level_three(speed, max_distance, times, w, h) {
      let laser = new Laser(
        kind,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation,
        x_1,
        y_1,
        w,
        h,
      )

      laser.movetimes(times)
      lasers.push(laser)
    }

    function level_four(speed, max_distance, w, h) {
      lasers.push(new Laser(
        kind,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation,
        x_2,
        y_2,
        w,
        h,
      ))

      lasers.push(new Laser(
        kind,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation,
        x_3,
        y_3,
        w,
        h,
      ))

      lasers.push(new Laser(
        kind,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation + 15,
        x_2,
        y_2,
        w,
        h,
      ))

      lasers.push(new Laser(
        kind,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation - 15,
        x_3,
        y_3,
        w,
        h,
      ))
    }

    if (ship.laser_level === 1) {
      let speed = 4
      let max_distance = 100

      lasers.push(new Laser(
        kind,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation,
        x_1,
        y_1,
        w,
        h,
      ))
    }
    else if (ship.laser_level === 2) {
      let speed = 4
      let max_distance = 100

      lasers.push(new Laser(
        kind,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation,
        x_2,
        y_2,
        w,
        h,
      ))

      lasers.push(new Laser(
        kind,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation,
        x_3,
        y_3,
        w,
        h,
      ))
    }
    else if (ship.laser_level === 3) {
      let speed = 4
      let max_distance = 100

      level_three(speed, max_distance, 1, w, h)
      level_three(speed, max_distance, 4, w, h)
      level_three(speed, max_distance, 8, w, h)
    }
    else if (ship.laser_level === 4) {
      level_four(4, 100, w, h)
    }
    else if (ship.laser_level === 5) {
      let speed = 4
      let max_distance = 100

      lasers.push(new Laser(
        kind,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation,
        x_1,
        y_1,
        ww,
        hh,
      ))
    }
    else if (ship.laser_level === 6) {
      let speed = 4
      let max_distance = 100

      lasers.push(new Laser(
        kind,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation,
        x_2,
        y_2,
        ww,
        hh,
      ))

      lasers.push(new Laser(
        kind,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation,
        x_3,
        y_3,
        ww,
        hh,
      ))
    }
    else if (ship.laser_level === 7) {
      let speed = 4
      let max_distance = 100

      level_three(speed, max_distance, 1, ww, hh)
      level_three(speed, max_distance, 4, ww, hh)
      level_three(speed, max_distance, 8, ww, hh)
    }
    else if (ship.laser_level === 8) {
      level_four(4, 100, ww, hh)
    }

    App.send_lasers(ship, lasers)
  }

  App.fire_laser_charge = (ship) => {
    ship.laser_charge = 0
    ship.laser_charge_blocked = true

    if (!ship.visible || ship.in_safe_zone || ship.boost) {
      return false
    }

    if (Date.now() < ship.laser_lock) {
      return false
    }

    let lasers = []
    ship.laser_charge = 0

    let kind = `charge`
    let source = `ship`
    let d = App.get_direction(ship)
    d = App.to_radians(d)
    let w = App.vars.laser_width
    let h = App.vars.laser_height

    if (ship.laser_level >= 1) {
      let speed = 4
      let max_distance = 100

      lasers.push(new Laser(
        kind,
        source,
        ship,
        speed,
        max_distance,
        ship.rotation,
        ship.x,
        ship.y,
        w,
        h,
      ))
    }

    App.send_lasers(ship, lasers)
  }

  App.send_lasers = (ship, lasers) => {
    let laser_objs = []
    let charged = false

    for (let laser of lasers) {
      if (laser.kind === `charge`) {
        laser.max_distance *= 2
      }

      if (laser.kind === `charge`) {
        charged = true
      }

      laser_objs.push(laser.to_obj())
      ship.lasers_fired += 1
      ship.lasers_fired_total += 1
    }

    ship.last_fired = Date.now()

    let lock

    if (charged) {
      lock = LASER_LOCK_CHARGE
    }
    else {
      lock = LASER_LOCK_NORMAL
    }

    ship.laser_lock = ship.last_fired + lock
    App.lasers.push(lasers)
  }

  App.get_vector_velocities = (thing) => {
    let speed = thing.speed + thing.boost
    let direction = App.get_direction(thing)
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

  App.get_direction = (thing) => {
    let direction = ((thing.rotation / 360) % 1) * 360

    if (direction < 0) {
      direction = 360 - Math.abs(direction)
    }

    if (direction >= 360) {
      direction = 0
    }

    return direction
  }

  App.turn_left = (ship) => {
    ship.rotation -= ROTATION_STEP
    ship.calc_velocities()
  }

  App.turn_right = (ship) => {
    ship.rotation += ROTATION_STEP
    ship.calc_velocities()
  }

  App.get_random_model = (model) => {
    return App.random_number({min: 1, max: App.vars.num_models, exclude: [model]})
  }

  App.model_change = (socket, data) => {
    socket.ak_ship.model_mode = data.model
    socket.ak_ship.update_model()
  }

  App.remove_laser = (i, ii) => {
    let laser_group = App.lasers[i]
    laser_group.splice(ii, 1)
    ii -= 1

    if (!laser_group.length) {
      App.lasers.splice(i, 1)
      i -= 1
    }

    return [i, ii]
  }

  App.reflect_laser = (ship, laser) => {
    if (laser.y < ship.y) {
      if (laser.x < ship.x) {
        laser.rotation = App.random_int(180, 270)
      }
      else {
        laser.rotation = App.random_int(90, 180)
      }
    }
    else if (laser.x < ship.x) {
      laser.rotation = App.random_int(270, 360)
    }
    else {
      laser.rotation = App.random_int(0, 90)
    }

    let velocities = App.get_vector_velocities(laser)
    laser.vx = velocities[0]
    laser.vy = velocities[1]
  }

  App.on_safe_zone_hit = (laser) => {
    if ((Date.now() - App.safe_zone.hit_date) > SAFE_ZONE_LOCK) {
      App.safe_zone.hit_date = Date.now()
      App.safe_zone.locked = !App.safe_zone.locked

      io.sockets.emit(`update`, {
        type: `laser_hit_safe_zone`,
        laser: laser.to_obj(),
        locked: App.safe_zone.locked,
      })
    }

    if (laser.kind === `charge`) {
      App.safe_zone_reflect(laser)
      return false
    }

    return true
  }

  App.get_safe_zone_coords = (num) => {
    let coords = []
    let {centerX, centerY, radius} = App.safe_zone
    let angle_step = (2 * Math.PI) / num

    for (let i = 0; i < num; i++) {
      let current_angle = (i * angle_step) - (Math.PI / 2)
      let x = centerX + radius * Math.cos(current_angle)
      let y = centerY + radius * Math.sin(current_angle)
      coords.push({x, y})
    }

    return coords
  }

  App.safe_zone_reflect = (laser) => {
    App.safe_zone_bounce(laser)
    laser.source = `zone`
  }

  App.safe_zone_bounce = (thing) => {
    // Get the collision point and circle center
    let collision_point = {x: thing.x, y: thing.y}
    let center = {x: App.safe_zone.centerX, y: App.safe_zone.centerY}

    // Calculate the normal vector at the collision point
    let normal_x = collision_point.x - center.x
    let normal_y = collision_point.y - center.y

    // Normalize the normal vector
    let normal_length = Math.sqrt((normal_x * normal_x) + (normal_y * normal_y))
    normal_x /= normal_length
    normal_y /= normal_length

    // Get current velocity components
    let vel_x = thing.vx
    let vel_y = thing.vy

    // Reflect velocity: v' = v - 2(v·n)n
    let dot_product = (vel_x * normal_x) + (vel_y * normal_y)
    let reflected_vx = vel_x - (2 * dot_product * normal_x)
    let reflected_vy = vel_y - (2 * dot_product * normal_y)

    // The reflection formula preserves speed, so re-normalization isn't strictly
    // necessary, but it can correct for floating-point inaccuracies.
    let speed = Math.sqrt((thing.vx * thing.vx) + (thing.vy * thing.vy))
    let reflected_length = Math.sqrt((reflected_vx * reflected_vx) + (reflected_vy * reflected_vy))

    // Directly assign the new velocities
    thing.vx = (reflected_vx / reflected_length) * speed
    thing.vy = (reflected_vy / reflected_length) * speed

    // Convert velocity vector to a rotation in degrees
    let new_rotation = (Math.atan2(thing.vy, thing.vx) * (180 / Math.PI)) + 90

    // Normalize the angle to be between 0 and 360
    thing.rotation = (new_rotation + 360) % 360

    // Push thing outside the circle to prevent it from getting stuck
    let vx = normal_x * BOUNCE_PUSH
    let vy = normal_y * BOUNCE_PUSH
    thing.move([vx, vy])
    thing.check_safe_zone()
  }

  App.bounce_ship = (ship, thing) => {
    ship.bounce(thing)
    let socket = App.get_socket_by_username(ship.username)

    if (socket) {
      io.sockets.emit(`update`, {
        type: `bounce`,
        ship: ship.to_obj(),
      })
    }
  }

  App.self_destruct = (ship) => {
    if (!ship.visible) {
      return
    }

    ship.health = 0
    ship.visible = false
    ship.deaths += 1
    ship.self_destructs += 1
    ship.boom_charge = 0

    io.sockets.emit(`update`, {
      type: `self_destroy`,
      date: Date.now(),
      ship: ship.to_obj(),
    })

    let ships = App.get_nearby_ships(ship, BOOM_DISTANCE)

    for (let p of ships) {
      if (p.in_safe_zone) {
        continue
      }

      p.health -= BOOM_ATTACK

      if (p.health <= 0) {
        App.destroyed(p, ship, `explosion`)
      }
    }

    let warps = App.get_nearby_warps(ship, BOOM_DISTANCE)

    for (let w of warps) {
      w.health -= BOOM_ATTACK

      if (w.health <= 0) {
        App.warp_destroyed(w, ship)
      }
    }

    App.reset_ship(ship)
  }

  App.reset_ship = (ship) => {
    ship.lasers_fired = 0
    ship.lasers_hit = 0
    ship.crashes = 0
    ship.upgrades = 0
    ship.max_health = MIN_MAX_HEALTH
    ship.health = ship.max_health
    ship.max_speed = MIN_MAX_SPEED
    ship.laser_level = MIN_LASER_LEVEL
    ship.speed = 0
    ship.booster = MAX_BOOSTER
    ship.kills = 0
    ship.killed_time = Date.now()
    ship.respawn = true
    ship.get_speed_level()
  }

  App.calc_edge_distance = (obj1, obj2) => {
    let dx = Math.abs(obj1.x - obj2.x)
    let dy = Math.abs(obj1.y - obj2.y)
    let combined_half_sizes = (obj1.size / 2) + (obj2.size / 2)
    let gap_x = dx - combined_half_sizes
    let gap_y = dy - combined_half_sizes
    let distance_x = Math.max(0, gap_x)
    let distance_y = Math.max(0, gap_y)
    return Math.sqrt(distance_x * distance_x + distance_y * distance_y)
  }

  App.get_nearby_ships = (target_ship, threshold) => {
    let target = {
      x: target_ship.x,
      y: target_ship.y,
      size: App.vars.ship_width,
    }

    return App.ships.filter(ship => {
      if (!ship.visible || (ship.id === target_ship.id)) {
        return false
      }

      let other = {
        x: ship.x,
        y: ship.y,
        size: App.vars.ship_width,
      }

      let distance = App.calc_edge_distance(target, other)
      return distance <= threshold
    })
  }

  App.get_nearby_warps = (target_ship, threshold) => {
    let target = {
      x: target_ship.x,
      y: target_ship.y,
      size: App.vars.ship_width,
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

  App.warp_destroyed = (warp, ship) => {
    warp.health = 0
    warp.active = false
    warp.destroyed += 1

    io.sockets.emit(`update`, {
      type: `warp_destroyed`,
      ship: ship.to_obj(),
      warps: App.warps,
      warp,
    })

    App.upgrade(ship)
  }

  App.reflect_angle_horizontal = (heading) => {
    let reflected = 360 - heading
    return (reflected + 180) % 360
  }

  App.reflect_angle_vertical = (heading) => {
    let reflected = 360 - heading
    return reflected % 360
  }

  App.remove_ship = (uname) => {
    for (let [i, ship] of App.ships.entries()) {
      if (ship.username === uname) {
        App.ships.splice(i, 1)
        return
      }
    }
  }
}