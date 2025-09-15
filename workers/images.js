const {parentPort} = require(`worker_threads`)
const fs = require(`fs`)
const path = require(`path`)
const http = require(`http`)
const https = require(`https`)
const sharp = require(`sharp`)

const IMAGE_QUALITY = 80
const RENDER_DIR = path.join(__dirname, `../public/images/render`)
const TEMP_DIR = path.join(__dirname, `../public/images/temp`)
const VARS = JSON.parse(fs.readFileSync(`${__dirname}/../vars.json`, `utf8`))

if (parentPort) {
  parentPort.on(`message`, async (data) => {
    let url = data.data.url

    if (data.type === `download`) {
      if (url.length > 255) {
        data.data.name = ``
      }

      data.data.name = await download_image(url)

      // Compute predominant color if we have a processed image name
      if (data.data.name) {
        let render_path = path.join(RENDER_DIR, data.data.name)
        data.data.color = await get_predominant_rgb(render_path)
        console.log(data.data.color)
      }

      parentPort.postMessage({type: `result`, data: data.data})
    }
    else if (data.type === `process`) {
      data.data.name = await process_image(data.data.name)

      if (data.data.name) {
        let render_path = path.join(RENDER_DIR, data.data.name)
        data.data.color = await get_predominant_rgb(render_path)
      }

      parentPort.postMessage({type: `result`, data: data.data})
    }
  })
}

function get_temp_path(url) {
  let now = Date.now()
  let ext = path.extname(url).slice(1)
  if (!fs.existsSync(TEMP_DIR)) {fs.mkdirSync(TEMP_DIR, {recursive: true})}

  return path.join(TEMP_DIR, `${now}.${ext}`)
}

async function download_image(url) {
  let temp_path = ``

  try {
    temp_path = get_temp_path(url)

    await new Promise((resolve, reject) => {
      let file = fs.createWriteStream(temp_path)
      let protocol = url.startsWith(`https`) ? https : http

      protocol.get(url, (response) => {
        if (response.statusCode !== 200) {
          reject(new Error(`Failed to download image: ${response.statusCode}`))
          return
        }

        response.pipe(file)

        file.on(`finish`, () => {
          file.close(resolve)
        })
      }).on(`error`, (err) => {
        fs.unlink(temp_path, () => reject(err))
      })
    })

    let stats = fs.statSync(temp_path)
    let size_in_mb = stats.size / (1024 * 1024)

    if (size_in_mb > VARS.max_image_size) {
      unlink_file(temp_path)
      return ``
    }

    return await process_image(path.basename(temp_path))
  }
  catch (error) {
    unlink_file(temp_path)
    console.info(`Failed to download or process image: ${error.message}`)
  }

  return ``
}

async function process_image(name) {
  let temp_path = path.join(TEMP_DIR, name)
  let render_path = path.join(RENDER_DIR, name)
  let ext = `jpg`

  try {
    let metadata = await sharp(temp_path).metadata()
    ext = metadata.has_alpha ? `png` : ext
    render_path = render_path.replace(/\.[^/.]+$/, `.${ext}`)

    if ((metadata.width > VARS.image_width) || (metadata.height > VARS.image_height)) {
      await sharp(temp_path)
        .resize({
          width: VARS.image_width,
          height: VARS.image_height,
          fit: `inside`,
        })
        .toFormat(ext, {quality: IMAGE_QUALITY})
        .toFile(render_path)
    }
    else {
      await sharp(temp_path)
        .toFormat(ext, {quality: IMAGE_QUALITY})
        .toFile(render_path)
    }
  }
  catch (error) {
    unlink_file(temp_path)
    console.error(error)
    return ``
  }

  unlink_file(temp_path)
  let fname = path.basename(render_path)
  console.info(`Image processed: ${fname}`)
  return fname
}

function unlink_file(file_path) {
  if (fs.existsSync(file_path)) {
    fs.unlinkSync(file_path)
  }
}

async function get_predominant_rgb(path) {
  try {
    // Downsample for speed while preserving overall color balance
    let sample_size = 64
    let image = sharp(path).ensureAlpha()
    let meta = await image.metadata()

    // If extremely small, skip resize to avoid upscaling bias
    let needs_resize = ((meta.width || 0) > sample_size) || ((meta.height || 0) > sample_size)

    let pipeline = needs_resize
      ? image.resize({width: sample_size, height: sample_size, fit: `inside`})
      : image

    let {data, info} = await pipeline.raw().toBuffer({resolveWithObject: true})
    // info.channels should be 4 due to ensureAlpha()
    let channels = info.channels || 4
    let has_alpha = channels === 4
    let rSum = 0
    let gSum = 0
    let bSum = 0

    if (has_alpha) {
      for (let i = 0; i < data.length; i += 4) {
        let r = data[i]
        let g = data[i + 1]
        let b = data[i + 2]
        let a = data[i + 3] / 255
        rSum += r * a
        gSum += g * a
        bSum += b * a
      }
    }
    else if (channels >= 3) {
      for (let i = 0; i < data.length; i += channels) {
        rSum += data[i]
        gSum += data[i + 1]
        bSum += data[i + 2]
      }
    }
    else if (channels === 1) {
      // Grayscale: all equal
      return null
    }

    if ((rSum >= gSum) && (rSum >= bSum)) {
      return `red`
    }

    if ((gSum >= rSum) && (gSum >= bSum)) {
      return `green`
    }

    if ((bSum >= rSum) && (bSum >= gSum)) {
      return `blue`
    }

    return null
  }
  catch (err) {
    console.warn(`get_predominant_rgb failed for ${path}: ${err.message}`)
    return null
  }
}

module.exports = {
  get_temp_path,
  get_predominant_rgb,
}