const {parentPort} = require(`worker_threads`)
const fs = require(`fs`)
const path = require(`path`)
const http = require(`http`)
const https = require(`https`)
const sharp = require(`sharp`)

const IMAGE_QUALITY = 80
const VALID_IMG = (url) => /(\.jpe?g|\.png|\.gif)(\?.*|&.*)?$/.test(url)
const RENDER_DIR = path.join(__dirname, `../public/images/render`)
const TEMP_DIR = path.join(__dirname, `../public/images/temp`)

const VARS = JSON.parse(fs.readFileSync(`${__dirname}/../vars.json`, `utf8`))
const RENDER_EXT = `png`

if (parentPort) {
  parentPort.on(`message`, async (data) => {
    let url = data.data.url

    if (data.type === `download`) {
      if (url.length > 255) {
        data.data.name = ``
      }

      if (!VALID_IMG(url)) {
        data.data.name = ``
      }
      else {
        data.data.name = await download_image(url)
      }

      parentPort.postMessage({type: `result`, data: data.data})
    }
    else if (data.type === `process`) {
      data.data.name = await process_image(data.data.name)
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

    return await process_image(path.path.basename(temp_path))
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
  render_path = render_path.replace(/\.[^/.]+$/, `.${RENDER_EXT}`)
  let ext = path.extname(temp_path).slice(1).toLowerCase()

  if ([`jpg`, `jpeg`].includes(ext)) {
    ext = `jpg`
  }
  else {
    ext = RENDER_EXT
  }

  try {
    await sharp(temp_path)
      .resize({
        width: VARS.image_width,
        height: VARS.image_height,
        fit: `inside`,
      })
      .toFormat(ext, {quality: IMAGE_QUALITY})
      .toFile(render_path)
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

module.exports = {
  get_temp_path,
}