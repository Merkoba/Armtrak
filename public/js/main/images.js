const OVERLAP_DELAY = 500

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
    this.overlap = false
    this.added = false
    this.visible = false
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
  App.clean_images_debouncer = App.create_debouncer(() => {
    App.clean_images()
  }, OVERLAP_DELAY)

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

    if (!data.silent) {
      App.chat_msg(`${App.image_icon} ${data.title || `Image`} (${data.username})`)
    }

    App.clean_images_debouncer.call()
  }
}

App.flag_overlaps = () => {
  let images = App.images

  // 1. Reset all flags.
  for (let image of images) {
    image.overlap = false
  }

  let visited = new Set() // Keep track of images already processed.

  for (let image of images) {
    // 2. If we've already handled this image, skip it.
    if (visited.has(image.id)) {
      continue
    }

    let full_group = []
    let to_check = [image]
    visited.add(image.id)

    // 3. Find the ENTIRE group of connected images.
    while (to_check.length > 0) {
      let current = to_check.pop()
      full_group.push(current)

      for (let other of images) {
        if (!visited.has(other.id) && App.images_overlap(current, other)) {
          visited.add(other.id)
          to_check.push(other)
        }
      }
    }

    // 4. From that group, get just the VISIBLE members.
    let visible_members = full_group.filter(img => img.visible)

    // 5. If there's no conflict among visible images, there's nothing to do.
    if (visible_members.length <= 1) {
      continue
    }

    let image_to_keep = null

    // 6. From the visible group, find which ones are inside the viewport.
    let in_viewport_members = visible_members.filter(img => App.image_is_visible(img))

    // 7. Only if there are candidates in the viewport, select the newest one to keep.
    // The 'else' block has been removed. If no images are in the viewport,
    // 'image_to_keep' will remain null.
    if (in_viewport_members.length > 0) {
      image_to_keep = in_viewport_members.reduce((newest, current) => {
        return current.date > newest.date ? current : newest
      }, in_viewport_members[0])
    }

    // 8. Flag every visible image that was NOT chosen to be kept.
    // If 'image_to_keep' is null (because the whole group was off-screen),
    // this will flag ALL images in the visible_members group.
    for (let img of visible_members) {
      if (!image_to_keep || (img.id !== image_to_keep.id)) {
        img.overlap = true
      }
    }
  }
}

App.clean_images = () => {
  if (App.no_clean_images) {
    return
  }

  App.flag_overlaps()

  for (let image of App.images) {
    if (image.overlap || !image.visible) {
      App.unstage_image(image)
    }
    else if (!image.overlap && image.visible) {
      App.stage_image(image)
    }
  }

  App.update_minimap()
}

App.unstage_image = (image) => {
  if (image.added) {
    App.remove_from_stage(image.bitmap, `image`)
    console.info(`Image unstaged: ${image.id}`)
    image.added = false
    return true
  }

  return false
}

App.stage_image = (image) => {
  if (!image.added) {
    App.add_to_stage(image.bitmap, `image`)
    console.info(`Image staged: ${image.id}`)
    image.added = true
    App.clean_images_debouncer.call()
    return true
  }

  return false
}

App.images_overlap = (img_a, img_b) => {
  let a = img_a.box
  let b = img_b.box

  return !(
    (a.x > (b.x + b.width)) ||
    ((a.x + a.width) < b.x) ||
    (a.y > (b.y + b.height)) ||
    ((a.y + a.height) < b.y)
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

  let changed = false

  for (let image of App.images) {
    let og_visible = image.visible
    image.visible = App.image_is_visible(image)

    if (image.visible) {
      console.log(image.x, image.y)
    }

    if (og_visible !== image.visible) {
      changed = true
    }
  }

  if (changed) {
    App.clean_images_debouncer.call()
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