if (typeof module !== `undefined` && module.exports) {
  module.exports = (io, App) => {
    init_app_functions(App)
  }
}
else {
  init_app_functions(App)
}

function init_app_functions(App) {
  App.on_left_arrow = (ship) => {
    if (App.blading(ship)) {
      return
    }

    if (ship.confused) {
      App.turn_right(ship)
    }
    else {
      App.turn_left(ship)
    }
  }

  App.on_right_arrow = (ship) => {
    if (ship.blading()) {
      return
    }

    if (ship.confused) {
      App.turn_left(ship)
    }
    else {
      App.turn_right(ship)
    }
  }

  App.turn_left = (ship) => {
    if (ship.speed) {
      ship.rotation -= App.vars.rotation_step_moving
    }
    else {
      ship.rotation -= App.vars.rotation_step
    }

    ship.calc_velocities()
  }

  App.turn_right = (ship, calc) => {
    if (ship.speed) {
      ship.rotation += App.vars.rotation_step_moving
    }
    else {
      ship.rotation += App.vars.rotation_step
    }

    if (calc) {
      ship.calc_velocities()
    }
  }

  App.blading = (ship) => {
    return ship.blade_controls_locked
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

  App.get_vector_velocities = (thing) => {
    let speed = App.full_speed(thing)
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

  App.to_radians = (degrees) => {
    return degrees * (Math.PI / 180)
  }

  App.full_speed = (thing) => {
    if (!thing.speed) {
      return 0
    }

    if (thing.slowdown) {
      return (thing.speed * thing.slowdown) + thing.boost
    }

    return thing.speed + thing.boost
  }

  App.calc_velocities = (thing) => {
    let velocities = App.get_vector_velocities(thing)
    thing.vx = velocities[0]
    thing.vy = velocities[1]
  }
}