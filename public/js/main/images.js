App.setup_image = (image) => {
  let width = image.image.width
  let height = image.image.height

  if (width >= App.big_image_width) {
    let scale = App.big_image_width / width
    image.scaleX = scale
    image.scaleY = scale
  }
  else if (height >= App.big_image_height) {
    let scale = App.big_image_height / height
    image.scaleX = scale
    image.scaleY = scale
  }
}

App.place_image = (url, title) => {
  for (let image of App.images) {
    if (image.image && (image.image.src === url)) {
      return false
    }
  }

  let img = new Image()
  img.src = url

  img.onload = function() {
    let image = new createjs.Bitmap(img)

    if ((img.width > 1000) || (img.height > 1000)) {
      image.x = App.ship.container.x - ((img.width / 3) / 2) + (App.ship.width / 2)
      image.y = App.ship.container.y - ((img.height / 3) / 2) + (App.ship.height / 2)
    }
    else {
      image.x = App.ship.container.x - (img.width / 2) + (App.ship.width / 2)
      image.y = App.ship.container.y - (img.height / 2) + (App.ship.height / 2)
    }

    App.socket.emit(`image_placed`, {url, x: image.x, y: image.y, title})
  }

  img.onerror = function() {
    App.chat_msg(`Failed to load image: ` + url)
  }
}

App.image_placed = (data) => {
  let img_obj = new Image()
  img_obj.src = data.url
  let image = new createjs.Bitmap(img_obj)
  image.x = data.x
  image.y = data.y
  App.setup_image(image)
  App.push_image(image)
  App.add_to_background(image)

  if (!data.silent) {
    App.chat_msg(`${App.image_icon} ${data.title} (${data.username})`)
  }
}

App.push_image = (image) => {
  App.images.push(image)

  if (App.images.length > App.vars.max_images) {
    let excess = App.images.slice(0, App.images.length - App.vars.max_images)

    for (let image of excess) {
        App.remove_from_background(image, false)
    }

    App.images = App.images.slice(-App.vars.max_images)
  }
}

App.on_image_result = (data) => {
  App.place_image(data.image_url, data.title)
}

App.check_img = (msg) => {
  if (msg.startsWith(`img `)) {
    let q = msg.split(`img `)[1].trim()

    if (q !== ``) {
      App.img_search(q)
      return true
    }
  }

  return false
}

App.check_image = (msg) => {
  if (msg.indexOf(` `) === -1) {
    if (/\.(jpe?g|png)$/i.test(msg)) {
      for (let image of App.images) {
        if (image.image.src === msg) {
          return false
        }
      }

      App.place_image(msg)
      return true
    }
  }

  return false
}

App.img_search = (q) => {
  App.socket.emit(`image_search`, {query: q})
}

App.clear_images = () => {
  for (let image of App.images) {
    App.remove_from_background(image, false)
  }

  App.images = []
  App.refresh_background()
}

App.image_is_visible = (image) => {
  let img_bounds = image.getBounds()

  if (!img_bounds) {
    return true
  }

  let bg = App.background
  let vbounds = App.viewport_bounds()
  let tl = image.localToLocal(img_bounds.x, img_bounds.y, bg)
  let br = image.localToLocal(img_bounds.x + img_bounds.width, img_bounds.y + img_bounds.height, bg)

  return (
    (tl.x < vbounds.right) &&
    (br.x > vbounds.left) &&
    (tl.y < vbounds.bottom) &&
    (br.y > vbounds.top)
  )
}

App.cull_images = () => {
  for (let image of App.images) {
    image.visible = App.image_is_visible(image)
  }
}