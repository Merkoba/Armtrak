class PlacedImage {
  constructor(data) {
    this.url = data.url
    this.date = data.date
    this.loaded = false
    this.bitmap = null
    this.width = 0
    this.height = 0
  }
}

const imageWorker = new Worker(`image_worker.js`)

App.setup_images = () => {
  setInterval(() => {
    let image = App.get_unloaded_image()

    if (!image) {
      return
    }

    image.loaded = true
    imageWorker.postMessage(image.url)
    console.info(`Loading: ${image.url}`)
  }, 5 * 1000)
}

App.get_unloaded_image = () => {
  let unloaded = App.images.filter(x => !x.loaded)

  if (!unloaded.length) {
    return
  }

  let shuffled = App.shuffle_array(unloaded)
  return shuffled[0]
}

App.setup_image = (image) => {
  if (image.width >= App.big_image_width) {
    let scale = App.big_image_width / image.width
    image.bitmap.scaleX = scale
    image.bitmap.scaleY = scale
  }
  else if (image.height >= App.big_image_height) {
    let scale = App.big_image_height / image.height
    image.bitmap.scaleX = scale
    image.bitmap.scaleY = scale
  }
}

App.place_image = (url, title) => {
  for (let image of App.images) {
    if (image.url === url) {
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
  let image = new PlacedImage(data)
  let img_obj = new Image()
  img_obj.src = data.url
  image.bitmap = new createjs.Bitmap(img_obj)
  image.bitmap.x = data.x
  image.bitmap.y = data.y

  img_obj.onload = () => {
    image.width = img_obj.width
    image.height = img_obj.height
    App.setup_image(image)
    App.push_image(image)
    App.add_to_stage(image.bitmap)

    if (!data.silent) {
      App.chat_msg(`${App.image_icon} ${data.title || `Image`} (${data.username})`)
    }

    App.update_stage()
    App.refresh_stage()
  }
}

App.push_image = (image) => {
  App.images.push(image)

  if (App.images.length > App.vars.max_images) {
    let excess = App.images.slice(0, App.images.length - App.vars.max_images)

    for (let image of excess) {
      App.remove_from_stage(image.bitmap, false)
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
        if (image.url === msg) {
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
    App.remove_from_stage(image.bitmap, false)
  }

  App.images = []
  App.update_stage()
  App.refresh_stage()
}

App.image_is_visible = (image) => {
  let img_bounds = image.bitmap.getBounds()

  if (!img_bounds) {
    return true
  }

  let bg = App.stage
  let vbounds = App.viewport_bounds()
  let tl = image.bitmap.localToLocal(img_bounds.x, img_bounds.y, bg)
  let br = image.bitmap.localToLocal(img_bounds.x + img_bounds.width, img_bounds.y + img_bounds.height, bg)

  return (
    (tl.x < vbounds.right) &&
    (br.x > vbounds.left) &&
    (tl.y < vbounds.bottom) &&
    (br.y > vbounds.top)
  )
}

App.cull_images = () => {
  for (let image of App.images) {
    image.bitmap.visible = App.image_is_visible(image)
  }
}