const OVERLAP_DELAY = 500
const OVERLAP_MIN = 0.15

class PlacedImage {
  static id = 1

  constructor(data) {
    this.id = PlacedImage.id
    this.url = data.url
    this.date = data.date
    this.username = data.username
    this.title = data.title
    this.loaded = false
    this.bitmap = null
    this.width = 0
    this.height = 0
    this.x = data.x
    this.y = data.y
    this.box = null
    this.visible = false
    this.removed = false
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
  }, OVERLAP_DELAY)

  if (App.config.images === undefined) {
    App.config.images = true
    App.save_config()
  }

  App.check_images()
  let t = DOM.el(`#image_viewer_template`)

  App.msg_image_viewer = Msg.factory({
    class: `black`,
  })

  App.msg_image_viewer.set(t.innerHTML)

  DOM.ev(`#image_viewer_prev`, `click`, () => {
    App.image_viewer_prev()
  })

  DOM.ev(`#image_viewer_next`, `click`, () => {
    App.image_viewer_next()
  })

  DOM.ev(`#images_stats`, `click`, () => {
    App.show_image_viewer()
  })

  DOM.ev(`#image_viewer_text`, `click`, () => {
    if (confirm(`Clear images?`)) {
      App.clear_images()
      App.hide_image_viewer()
    }
  })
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
  App.stage_image(image)

  img_obj.onload = () => {
    image.width = img_obj.width
    image.height = img_obj.height
    image.update_coords()
    image.update_box()
    App.push_image(image)
    App.last_image = image

    if (!data.silent) {
      App.chat_msg(`${App.image_icon} ${data.title || `Image`} (${data.username})`)
    }

    App.remove_overlaps_debouncer.call()
  }
}

App.remove_overlaps = () => {
  let images = [...App.images].sort((a, b) => b.date - a.date)

  for (let image of images) {
    if (image.overlap || image.removed) {
      continue
    }

    for (let other of images) {
      if ((image === other) || other.removed) {
        continue
      }

      if (App.images_overlap(image, other, OVERLAP_MIN)) {
        App.remove_image(other.id)
        other.removed = true
      }
    }
  }

  App.update_minimap()
}

App.remove_image = (id) => {
  App.images = App.images.filter(img => {
    if (img.id === id) {
      App.remove_from_stage(img.bitmap, `image`)
      return false
    }

    return true
  })
}

App.stage_image = (image) => {
  App.add_to_stage(image.bitmap, `image`)
}

App.images_overlap = (img_a, img_b, amount) => {
  let a = img_a.box
  let b = img_b.box

  // 1. Calculate the coordinates of the intersection rectangle
  let x_overlap = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
  let y_overlap = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))

  // 2. Calculate the area of the intersection
  let intersection = x_overlap * y_overlap

  // If there is no intersection, we can stop early
  if (intersection === 0) {
    return false
  }

  // 3. Calculate the areas of the individual boxes
  let area_a = a.width * a.height
  let area_b = b.width * b.height

  // Avoid division by zero for boxes with no area
  if ((area_a <= 0) || (area_b <= 0)) {
    return false
  }

  // 4. Check if the intersection area is at least `amount` of either box's area
  let ratio_a = intersection / area_a
  let ratio_b = intersection / area_b

  return (ratio_a >= amount) || (ratio_b >= amount)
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
  if (msg.startsWith(`img `) || msg.startsWith(`.img `)) {
    let q = msg.split(/img |\.img /)[1].trim()

    if (q !== ``) {
      App.img_search(q)
      return true
    }
  }

  return false
}

App.check_image_url = (msg) => {
  if (msg.indexOf(` `) === -1) {
    if (/\.(jpe?g|png|gif|webp)$/i.test(msg)) {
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
  let a = image.box
  let b = App.camera_box

  return !(
    (a.x > (b.x + b.width)) ||
    ((a.x + a.width) < b.x) ||
    (a.y > (b.y + b.height)) ||
    ((a.y + a.height) < b.y)
  )
}

App.cull_images = () => {
  if (!App.config.images) {
    return
  }

  for (let image of App.images) {
    image.visible = App.image_is_visible(image)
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

App.show_image_viewer = () => {
  if (!App.images.length) {
    return
  }

  App.msg_image_viewer.show()
  App.image_viewer_image = 0
  App.load_image_viewer()
}

App.load_image_viewer = () => {
  let images = [...App.images].sort((a, b) => b.date - a.date)
  let i = App.image_viewer_image
  let l = images.length
  let url = images[i].url
  let image = DOM.el(`#image_viewer_image`)
  image.src = url
  image.title = `${images[i].title} - ${images[i].username}`
  DOM.el(`#image_viewer_text`).textContent = `Images (${i + 1}/${l})`
}

App.image_viewer_prev = () => {
  if (App.image_viewer_image === 0) {
    App.image_viewer_image = App.images.length - 1
  }
  else {
    App.image_viewer_image -= 1
  }

  App.load_image_viewer()
}

App.image_viewer_next = () => {
  if (App.image_viewer_image >= App.images.length - 1) {
    App.image_viewer_image = 0
  }
  else {
    App.image_viewer_image += 1
  }

  App.load_image_viewer()
}

App.hide_image_viewer = () => {
  App.msg_image_viewer.close()
}