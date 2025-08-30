class PlacedImage {
  static id = 1

  constructor(data) {
    this.id = PlacedImage.id
    this.url = data.url
    this.date = data.date
    this.loaded = false
    this.bitmap = null
    this.width = 0
    this.height = 0
    this.x = data.x
    this.y = data.y
    this.box = null
    PlacedImage.id += 1
  }

  update_box() {
    this.box = {
      x: this.bitmap.x, y: this.bitmap.y,
      width: this.width, height: this.height,
    }
  }

  update_coords() {
    this.bitmap.x = this.x - (this.width / 2)
    this.bitmap.y = this.y - (this.height / 2)

    let x = this.bitmap.x + this.width
    let y = this.bitmap.y + this.height

    if (x > App.vars.bg_width) {
      this.bitmap.x = this.bitmap.x - (x - App.vars.bg_width)
    }
    else if (this.bitmap.x < 0) {
      this.bitmap.x = 0
    }

    if (y > App.vars.bg_height) {
      this.bitmap.y = this.bitmap.y - (y - App.vars.bg_height)
    }
    else if (this.bitmap.y < 0) {
      this.bitmap.y = 0
    }
  }
}

App.setup_images = () => {
  App.remove_overlaps_debouncer = App.create_debouncer(() => {
    App.remove_overlaps()
  }, 1000)

  if (App.config.images === undefined) {
    App.config.images = true
    App.save_config()
  }

  App.check_images()
}

App.get_unloaded_image = () => {
  let unloaded = App.images.filter(x => !x.loaded)

  if (!unloaded.length) {
    return
  }

  let shuffled = App.shuffle_array(unloaded)
  return shuffled[0]
}

App.add_image = (data) => {
  data.x = parseInt(data.x)
  data.y = parseInt(data.y)
  let image = new PlacedImage(data)
  let img_obj = new Image()
  img_obj.src = data.url
  image.bitmap = new createjs.Bitmap(img_obj)

  img_obj.onload = () => {
    image.width = img_obj.width
    image.height = img_obj.height
    image.update_coords()
    image.update_box()
    App.push_image(image)
    App.last_image = image
    App.add_to_stage(image.bitmap, `image`)

    if (!data.silent) {
      App.chat_msg(`${App.image_icon} ${data.title || `Image`} (${data.username})`)
    }

    App.remove_overlaps_debouncer.call()
  }
}

App.remove_overlaps = () => {
  let removed = false

  for (let n = 1; n < 20; n ++) {
    for (let image of App.images) {
      let overlaps = [image]

      for (let other of App.images) {
        if (image === other) {
          continue
        }

        if (App.images_overlap(image, other)) {
          overlaps.push(other)
        }
      }

      if (overlaps.length > 1) {
        let sorted = App.get_sorted_images(overlaps)
        App.remove_image(sorted[0])
        removed = true
      }
    }

    if (!removed) {
      break
    }
  }

  App.update_minimap()
}

App.remove_image = (image) => {
  App.images = App.images.filter(img => {
    if (img.id === image.id) {
      App.remove_from_stage(img.bitmap, `image`)
      console.info(`Removed image.`)
      return false
    }

    return true
  })
}

App.images_overlap = (a, b) => {
  return !(
    (a.bitmap.x > (b.bitmap.x + b.width)) ||
    ((a.bitmap.x + a.width) < b.bitmap.x) ||
    (a.bitmap.y > (b.bitmap.y + b.height)) ||
    ((a.bitmap.y + a.height) < b.bitmap.y)
  )
}

App.beyond_edge = (image) => {
  let x = (image.x + image.width) > App.vars.bg_width
  let y = (image.y + image.height) > App.vars.bg_height
  return {x, y}
}

App.push_image = (image) => {
  App.images.push(image)

  if (App.images.length > App.vars.max_images) {
    let excess = App.images.slice(0, App.images.length - App.vars.max_images)

    for (let image of excess) {
      App.remove_from_stage(image.bitmap, `image`)
    }

    App.images = App.images.slice(-App.vars.max_images)
  }
}

App.check_img_command = (msg) => {
  if (msg.startsWith(`img `)) {
    let q = msg.split(`img `)[1].trim()

    if (q !== ``) {
      App.img_search(q)
      return true
    }
  }

  return false
}

App.check_image_url = (msg) => {
  if (msg.indexOf(` `) === -1) {
    if (/\.(jpe?g|png|gif)$/i.test(msg)) {
      for (let image of App.images) {
        if (image.url === msg) {
          return false
        }
      }

      let [x, y] = App.get_ship_coords()
      App.socket.emit(`image_url`, {url: msg, x, y})
      App.uploading()
      return true
    }
  }

  return false
}

App.img_search = (q) => {
  let [x, y] = App.get_ship_coords()
  App.socket.emit(`image_search`, {query: q, x, y})
  App.searching()
}

App.clear_images = () => {
  for (let image of App.images) {
    App.remove_from_stage(image.bitmap, `image`)
  }

  App.images = []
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
  if (!App.config.images) {
    return
  }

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

      App.uploading()
    }
    else {
      console.warn(`Dropped file is not an image`)
    }
  }
}

App.toggle_images = () => {
  App.config.images = !App.config.images
  App.save_config()
  App.check_images()
}

App.check_images = () => {
  let toggle = DOM.el(`#images_toggle`)

  if (App.config.images) {
    toggle.textContent = `Images: On`
    App.image_layer.visible = true
  }
  else {
    toggle.textContent = `Images: Off`
    App.image_layer.visible = false
  }
}

App.get_sorted_images = (images = App.images) => {
  return [...images]
    .sort((a, b) => a.date - b.date)
}