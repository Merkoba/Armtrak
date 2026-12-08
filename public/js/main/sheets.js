// Pixi's animation speed is measured in frames per 60fps tick
const PIXI_BASE_FPS = 60

// Ship and weapon frames are drawn at sprite_size and scaled down to their in-game size when displayed.
// Frames are laid out left to right, top to bottom. Animation fps is how many frames advance per second
App.setup_sheets = async () => {
  let sheets = [
    {
      key: `ship_sheet`,
      url: `/img/ships/sheet.png`,
      size: App.vars.sprite_size,
      count: App.vars.num_models,
    },
    {
      key: `laser_sheet`,
      url: `/img/lasers/sheet.png`,
      size: App.vars.sprite_size,
      count: 2,
    },
    {
      key: `big_sheet`,
      url: `/img/bigs/sheet.png`,
      size: App.vars.sprite_size,
      count: 1,
    },
    {
      key: `charge_sheet`,
      url: `/img/charges/sheet.png`,
      size: App.vars.sprite_size,
      count: 2,
    },
    {
      key: `explosion_sheet`,
      url: `/img/explosions/sheet.png`,
      size: App.vars.explosion_sprite_size,
      count: 72,
      animations: {
        // One frame per game tick, like the original EaselJS timing
        explode: {frames: App.range(0, 71), fps: App.vars.game_fps, loop: false},
      },
    },
    {
      key: `mine_sheet`,
      url: `/img/mines/sheet.png`,
      size: App.vars.sprite_size,
      count: 1,
    },
    {
      key: `warp_sheet`,
      url: `/img/warps/sheet.png`,
      size: App.vars.warp_sprite_size,
      count: 7,
      // Frames 0-3: active vortex loop. Frames 4-6: destroyed (cracked, flickering) loop
      animations: {
        cycle_normal: {frames: [0, 1, 2, 3], fps: 2.4, loop: true},
        cycle_damaged: {frames: [4, 5, 6], fps: 0.8, loop: true},
      },
    },
  ]

  try {
    let loading = sheets.map(sheet => App.load_texture(sheet.url))
    let loaded = await Promise.all(loading)

    App.sheets = []

    loaded.forEach((texture, index) => {
      let sheet = sheets[index]

      App[sheet.key] = {
        frames: App.slice_sheet(texture, sheet.size, sheet.count),
        animations: sheet.animations || {},
      }

      App.sheets.push(App[sheet.key])
    })
  }
  catch (error) {
    console.error(`💥 Failed to load one or more spritesheets:`, error)
  }
}

// Inclusive list of integers, used for animation frame lists
App.range = (start, end) => {
  let list = []

  for (let i = start; i <= end; i++) {
    list.push(i)
  }

  return list
}

// Load an image into a fresh, uncached texture.
// A plain <img> is used as the resource so its pixels can be read back for tinting
App.load_texture = (url) => {
  return new Promise((resolve, reject) => {
    let img = new Image()

    img.onload = async () => {
      try {
        await img.decode()
      }
      catch (e) {
        // Already usable through onload
      }

      resolve(PIXI.Texture.from(img, true))
    }

    img.onerror = () => {
      reject(new Error(`Failed to load ${url}`))
    }

    img.src = url
  })
}

// Cut a sheet texture into square frame textures that share its GPU source.
// Without a count, every full frame in the image is used
App.slice_sheet = (texture, size, count) => {
  let columns = Math.max(1, Math.floor(texture.width / size))

  if (!count) {
    count = columns * Math.floor(texture.height / size)
  }

  let frames = []

  for (let i = 0; i < count; i++) {
    let x = (i % columns) * size
    let y = Math.floor(i / columns) * size

    frames.push(new PIXI.Texture({
      source: texture.source,
      frame: new PIXI.Rectangle(x, y, size, size),
    }))
  }

  return frames
}

// Static sprite showing one frame of a sheet, centered on its position
App.create_sprite = (sheet, frame = 0) => {
  let sprite = new PIXI.Sprite()
  sprite.anchor.set(0.5)
  sprite.sheet = sheet
  App.set_sprite_frame(sprite, frame)
  return sprite
}

// Show another frame of the sprite's sheet, keeping any colorization
App.set_sprite_frame = (sprite, frame) => {
  sprite.plain_texture = sprite.sheet.frames[frame]
  App.apply_sprite_texture(sprite)
}

// Pick the plain or tinted version of the sprite's current frame
App.apply_sprite_texture = (sprite) => {
  if (sprite.rgb_color) {
    sprite.texture = App.tinted_texture(sprite.plain_texture, sprite.rgb_color)
  }
  else {
    sprite.texture = sprite.plain_texture
  }
}

// Animated sprite playing one of the sheet's named animations, centered on its position
App.create_animation = (sheet, name) => {
  let sprite = new PIXI.AnimatedSprite([sheet.frames[0]])
  sprite.anchor.set(0.5)
  sprite.sheet = sheet
  App.play_animation(sprite, name)
  return sprite
}

// Switch an animated sprite to a named animation, unless it's already playing it
App.play_animation = (sprite, name) => {
  if (sprite.animation_name === name) {
    return
  }

  let animation = sprite.sheet.animations[name]
  sprite.animation_name = name
  sprite.textures = animation.frames.map(index => sprite.sheet.frames[index])
  sprite.animationSpeed = animation.fps / PIXI_BASE_FPS
  sprite.loop = animation.loop
  sprite.gotoAndPlay(0)
}

// Bake a colorized copy of a frame once, then reuse it.
// Swapping textures keeps sprites batched on the GPU, unlike a filter per sprite.
// The color is applied to the frame's luminance, so it reads the same on any base color
App.tinted_texture = (texture, rgb_color) => {
  if (!texture.tinted) {
    texture.tinted = new Map()
  }

  let cached = texture.tinted.get(rgb_color)

  if (cached) {
    return cached
  }

  let frame = texture.frame
  let canvas = document.createElement(`canvas`)
  canvas.width = frame.width
  canvas.height = frame.height
  let context = canvas.getContext(`2d`, {willReadFrequently: true})

  context.drawImage(
    texture.source.resource,
    frame.x,
    frame.y,
    frame.width,
    frame.height,
    0,
    0,
    frame.width,
    frame.height,
  )

  let pixels = context.getImageData(0, 0, frame.width, frame.height)
  let data = pixels.data
  let [r, g, b] = rgb_color

  for (let i = 0; i < data.length; i += 4) {
    let lum = (data[i] * 0.299) + (data[i + 1] * 0.587) + (data[i + 2] * 0.114)
    data[i] = Math.min(255, r * lum)
    data[i + 1] = Math.min(255, g * lum)
    data[i + 2] = Math.min(255, b * lum)
  }

  context.putImageData(pixels, 0, 0)
  let tinted = PIXI.Texture.from(canvas, true)
  texture.tinted.set(rgb_color, tinted)
  return tinted
}