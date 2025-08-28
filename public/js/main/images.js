class PlacedImage {
  constructor(data) {
    this.url = data.url
    this.date = data.date
    this.loaded = false
    this.bitmap = null
    this.width = 0
    this.height = 0
    this.x = data.x
    this.y = data.y
  }
}

const imageWorker = new Worker(`image_worker.js`)

App.setup_images = () => {
  App.max_image_bytes = App.vars.max_image_size * 1024 * 1024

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
  let scale = 1
  let original_width = image.width
  let original_height = image.height

  if (original_width >= App.vars.image_width) {
    scale = App.vars.image_width / original_width
  }
  else if (original_height >= App.vars.image_height) {
    scale = App.vars.image_height / original_height
  }

  image.bitmap.scaleX = scale
  image.bitmap.scaleY = scale

  let scaled_width = original_width * scale
  let scaled_height = original_height * scale

  image.bitmap.x = image.x - (scaled_width / 2)
  image.bitmap.y = image.y - (scaled_height / 2)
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
    let x = App.ship.container.x + (App.ship.width / 2)
    let y = App.ship.container.y + (App.ship.height / 2)
    App.socket.emit(`image_placed`, {url, x, y, title})
  }

  img.onerror = function() {
    App.chat_msg(`(Failed to load image)`)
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
      App.remove_from_stage(image.bitmap)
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
    if (/\.(jpe?g|png|gif)$/i.test(msg)) {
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
  App.searching()
}

App.clear_images = () => {
  for (let image of App.images) {
    App.remove_from_stage(image.bitmap)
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

App.upload_image = (files) => {
  if (files.length > 0) {
    let file = files[0]

    if (file.size > App.max_image_bytes) {
      console.info(`Image is too big.`)
      return
    }

    if (file.type.startsWith(`image/`)) {
      let form_data = new FormData()
      form_data.append(`image`, file)
      form_data.append(`x`, App.ship.x)
      form_data.append(`y`, App.ship.y)

      fetch(`/upload`, {
        method: `POST`,
        body: form_data,
      })
        .then((response) => {
          if (response.ok) {
            console.info(`File uploaded successfully`)
          }
          else {
            console.error(`Failed to upload file`)
          }
        })
        .catch((error) => {
          console.error(`Error uploading file:`, error)
        })

      App.chat_msg(`📤 Uploading...`)
    }
    else {
      console.warn(`Dropped file is not an image`)
    }
  }
}