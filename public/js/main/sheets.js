// Pixi's animation speed is measured in frames per 60fps tick
const PIXI_BASE_FPS = 60

// Sprites are SVGs rasterized in the browser. Small sprites get extra detail on HiDPI screens.
// The explosion keeps a fixed size since it has 72 frames to hold in memory
const SPRITE_DETAIL = Math.min(window.devicePixelRatio || 1, 2)

// Each sheet is a list of SVG frames rasterized at `size` pixels and scaled down to their
// in-game size when displayed. Animation fps is how many frames advance per second
App.setup_sheets = async () => {
  let sheets = [
    {
      key: `ship_sheet`,
      urls: App.svg_urls(`ships`, App.range(1, App.vars.num_models).map(n => `ship${n}`)),
      size: 96 * SPRITE_DETAIL,
    },
    {
      key: `laser_sheet`,
      urls: App.svg_urls(`lasers`, [`laser_1`, `laser_2`]),
      size: 96 * SPRITE_DETAIL,
    },
    {
      key: `big_sheet`,
      urls: App.svg_urls(`bigs`, [`big_1`]),
      size: 96 * SPRITE_DETAIL,
    },
    {
      key: `charge_sheet`,
      urls: App.svg_urls(`charges`, [`charge_1`, `charge_2`]),
      size: 96 * SPRITE_DETAIL,
    },
    {
      key: `explosion_sheet`,
      urls: App.svg_urls(`explosions`, App.range(1, 72).map(n => `explosion${n}`)),
      size: 192,
      animations: {
        // One frame per game tick, like the original EaselJS timing
        explode: {frames: App.range(0, 71), fps: App.vars.game_fps, loop: false},
      },
    },
    {
      // Flame frames get stretched 4x tall in game, so they're rasterized a bit larger.
      // The tongues travel toward the tip across the loop, so it reads as flowing fire
      key: `flame_sheet`,
      urls: App.svg_urls(`flames`, App.range(1, 6).map(n => `flame_${n}`)),
      size: 128 * SPRITE_DETAIL,
      animations: {
        burn: {frames: App.range(0, 5), fps: 18, loop: true},
      },
    },
    {
      // Animated bioluminescent spore balls with swaying tendrils and pulsing cores
      key: `spore_sheet`,
      urls: App.svg_urls(`spores`, App.range(1, 6).map(n => `spore_${n}`)),
      size: 128 * SPRITE_DETAIL,
      animations: {
        pulse: {frames: App.range(0, 5), fps: 10, loop: true},
      },
    },
    {
      key: `mine_sheet`,
      urls: App.svg_urls(`mines`, [`mine`]),
      size: 96 * SPRITE_DETAIL,
    },
    {
      key: `warp_sheet`,
      urls: App.svg_urls(`warps`, App.range(1, 7).map(n => `warp${n}`)),
      size: 256 * SPRITE_DETAIL,
      // Frames 0-3: active vortex loop. Frames 4-6: destroyed (cracked, flickering) loop
      animations: {
        cycle_normal: {frames: [0, 1, 2, 3], fps: 2.4, loop: true},
        cycle_damaged: {frames: [4, 5, 6], fps: 0.8, loop: true},
      },
    },
  ]

  try {
    let loading = sheets.map(sheet => App.rasterize_svgs(sheet.urls, sheet.size))
    let loaded = await Promise.all(loading)
    App.sheets = []

    loaded.forEach((canvas, index) => {
      let sheet = sheets[index]
      let texture = PIXI.Texture.from(canvas, true)

      App[sheet.key] = {
        frames: App.slice_sheet(texture, sheet.size, sheet.urls.length),
        animations: sheet.animations || {},
      }

      App.sheets.push(App[sheet.key])
    })
  }
  catch (error) {
    console.error(`💥 Failed to load one or more sprites:`, error)
  }
}

App.svg_urls = (dir, names) => {
  return names.map(name => `/img/${dir}/${name}.svg`)
}

// Inclusive list of integers, used for animation frame lists
App.range = (start, end) => {
  let list = []

  for (let i = start; i <= end; i++) {
    list.push(i)
  }

  return list
}

// Load and decode an image
App.load_image = (url) => {
  return new Promise((resolve, reject) => {
    let img = new Image()

    img.onload = async () => {
      try {
        await img.decode()
      }
      catch (e) {
        // Already usable through onload
      }

      resolve(img)
    }

    img.onerror = () => {
      reject(new Error(`Failed to load ${url}`))
    }

    img.src = url
  })
}

// Rasterize SVGs into one atlas canvas, frames of size x size laid out left to right, top to bottom.
// Drawing an SVG at a given size renders its vectors at that resolution, so it stays crisp.
// One atlas per sheet keeps its frames in a single GPU texture, and the canvas
// doubles as the pixel source for tinting and context restores
App.rasterize_svgs = async (urls, size) => {
  let images = await Promise.all(urls.map(url => App.load_image(url)))
  let columns = Math.ceil(Math.sqrt(images.length))
  let rows = Math.ceil(images.length / columns)
  let canvas = document.createElement(`canvas`)
  canvas.width = columns * size
  canvas.height = rows * size
  let context = canvas.getContext(`2d`)

  for (let [i, img] of images.entries()) {
    let x = (i % columns) * size
    let y = Math.floor(i / columns) * size
    context.drawImage(img, x, y, size, size)
  }

  return canvas
}

// Uncached texture of a single SVG rasterized at size x size
App.load_svg_texture = async (url, size) => {
  let canvas = await App.rasterize_svgs([url], size)
  return PIXI.Texture.from(canvas, true)
}

// Cut a sheet texture into square frame textures that share its GPU source
App.slice_sheet = (texture, size, count) => {
  let columns = Math.max(1, Math.floor(texture.width / size))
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