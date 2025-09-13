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

// Check directory permissions and existence
function check_directories() {
  console.log(`[IMAGE WORKER] Checking directories...`)

  console.log(`[IMAGE WORKER] TEMP_DIR exists: ${fs.existsSync(TEMP_DIR)}`)
  console.log(`[IMAGE WORKER] RENDER_DIR exists: ${fs.existsSync(RENDER_DIR)}`)

  try {
    if (fs.existsSync(TEMP_DIR)) {
      const tempStats = fs.statSync(TEMP_DIR)
      console.log(`[IMAGE WORKER] TEMP_DIR stats:`, {
        isDirectory: tempStats.isDirectory(),
        mode: tempStats.mode.toString(8),
        uid: tempStats.uid,
        gid: tempStats.gid
      })
    }

    if (fs.existsSync(RENDER_DIR)) {
      const renderStats = fs.statSync(RENDER_DIR)
      console.log(`[IMAGE WORKER] RENDER_DIR stats:`, {
        isDirectory: renderStats.isDirectory(),
        mode: renderStats.mode.toString(8),
        uid: renderStats.uid,
        gid: renderStats.gid
      })
    }
  } catch (error) {
    console.error(`[IMAGE WORKER] Error checking directory stats:`, error)
  }
}

// Create directories if they don't exist
function ensure_directories() {
  console.log(`[IMAGE WORKER] Ensuring directories exist...`)

  try {
    if (!fs.existsSync(TEMP_DIR)) {
      console.log(`[IMAGE WORKER] Creating TEMP_DIR: ${TEMP_DIR}`)
      fs.mkdirSync(TEMP_DIR, {recursive: true})
      console.log(`[IMAGE WORKER] TEMP_DIR created successfully`)
    }

    if (!fs.existsSync(RENDER_DIR)) {
      console.log(`[IMAGE WORKER] Creating RENDER_DIR: ${RENDER_DIR}`)
      fs.mkdirSync(RENDER_DIR, {recursive: true})
      console.log(`[IMAGE WORKER] RENDER_DIR created successfully`)
    }

    // Check write permissions
    const tempTestFile = path.join(TEMP_DIR, 'test_write.tmp')
    const renderTestFile = path.join(RENDER_DIR, 'test_write.tmp')

    try {
      fs.writeFileSync(tempTestFile, 'test')
      fs.unlinkSync(tempTestFile)
      console.log(`[IMAGE WORKER] TEMP_DIR write test: SUCCESS`)
    } catch (error) {
      console.error(`[IMAGE WORKER] TEMP_DIR write test: FAILED`, error.message)
    }

    try {
      fs.writeFileSync(renderTestFile, 'test')
      fs.unlinkSync(renderTestFile)
      console.log(`[IMAGE WORKER] RENDER_DIR write test: SUCCESS`)
    } catch (error) {
      console.error(`[IMAGE WORKER] RENDER_DIR write test: FAILED`, error.message)
    }

  } catch (error) {
    console.error(`[IMAGE WORKER] Error ensuring directories:`, error)
  }
}

// Initial setup
check_directories()
ensure_directories()

console.log(`[IMAGE WORKER] Worker initialization complete`)
console.log(`[IMAGE WORKER] Process UID: ${process.getuid()}, GID: ${process.getgid()}`)
console.log(`[IMAGE WORKER] Current working directory: ${process.cwd()}`)

if (parentPort) {
  console.log(`[IMAGE WORKER] Parent port available, setting up message handler`)

  parentPort.on(`message`, async (data) => {
    console.log(`[IMAGE WORKER] ===== MESSAGE RECEIVED =====`)
    console.log(`[IMAGE WORKER] Message type: ${data.type}`)
    console.log(`[IMAGE WORKER] Message data:`, JSON.stringify(data.data, null, 2))

    let url = data.data.url

    if (data.type === `download`) {
      console.log(`[IMAGE WORKER] Processing download request for URL: ${url}`)

      if (url.length > 255) {
        console.warn(`[IMAGE WORKER] URL too long (${url.length} chars), truncating name`)
        data.data.name = ``
      }

      const startTime = Date.now()
      data.data.name = await download_image(url)
      const endTime = Date.now()

      console.log(`[IMAGE WORKER] Download completed in ${endTime - startTime}ms`)
      console.log(`[IMAGE WORKER] Result name: "${data.data.name}"`)
      console.log(`[IMAGE WORKER] Sending result back to parent`)

      parentPort.postMessage({type: `result`, data: data.data})
    }
    else if (data.type === `process`) {
      console.log(`[IMAGE WORKER] Processing image processing request for: ${data.data.name}`)

      const startTime = Date.now()
      data.data.name = await process_image(data.data.name)
      const endTime = Date.now()

      console.log(`[IMAGE WORKER] Processing completed in ${endTime - startTime}ms`)
      console.log(`[IMAGE WORKER] Result name: "${data.data.name}"`)
      console.log(`[IMAGE WORKER] Sending result back to parent`)

      parentPort.postMessage({type: `result`, data: data.data})
    } else {
      console.warn(`[IMAGE WORKER] Unknown message type: ${data.type}`)
    }

    console.log(`[IMAGE WORKER] ===== MESSAGE PROCESSED =====`)
  })
} else {
  console.error(`[IMAGE WORKER] No parent port available!`)
}

function get_temp_path(url) {
  console.log(`[IMAGE WORKER] Getting temp path for URL: ${url}`)
  let now = Date.now()
  let ext = path.extname(url).slice(1)
  console.log(`[IMAGE WORKER] Extracted extension: "${ext}"`)

  if (!fs.existsSync(TEMP_DIR)) {
    console.log(`[IMAGE WORKER] TEMP_DIR doesn't exist, creating: ${TEMP_DIR}`)
    fs.mkdirSync(TEMP_DIR, {recursive: true})
  }

  const tempPath = path.join(TEMP_DIR, `${now}.${ext}`)
  console.log(`[IMAGE WORKER] Generated temp path: ${tempPath}`)
  return tempPath
}

async function download_image(url) {
  let temp_path = ``

  try {
    console.log(`[IMAGE WORKER] Starting download for URL: ${url}`)
    temp_path = get_temp_path(url)
    console.log(`[IMAGE WORKER] Temp path: ${temp_path}`)

    await new Promise((resolve, reject) => {
      console.log(`[IMAGE WORKER] Creating write stream to: ${temp_path}`)
      let file = fs.createWriteStream(temp_path)
      let protocol = url.startsWith(`https`) ? https : http
      console.log(`[IMAGE WORKER] Using protocol: ${url.startsWith(`https`) ? 'HTTPS' : 'HTTP'}`)

      console.log(`[IMAGE WORKER] Starting HTTP request...`)
      protocol.get(url, (response) => {
        console.log(`[IMAGE WORKER] HTTP response received - Status: ${response.statusCode}`)
        console.log(`[IMAGE WORKER] Response headers:`, response.headers)

        if (response.statusCode !== 200) {
          console.error(`[IMAGE WORKER] Bad status code: ${response.statusCode}`)
          reject(new Error(`Failed to download image: ${response.statusCode}`))
          return
        }

        console.log(`[IMAGE WORKER] Piping response to file...`)
        response.pipe(file)

        file.on(`finish`, () => {
          console.log(`[IMAGE WORKER] File write finished`)
          file.close(resolve)
        })

        file.on(`error`, (err) => {
          console.error(`[IMAGE WORKER] File write error:`, err)
          reject(err)
        })
      }).on(`error`, (err) => {
        console.error(`[IMAGE WORKER] HTTP request error:`, err)
        fs.unlink(temp_path, () => reject(err))
      })
    })

    console.log(`[IMAGE WORKER] Download complete, checking file stats...`)
    let stats = fs.statSync(temp_path)
    let size_in_mb = stats.size / (1024 * 1024)
    console.log(`[IMAGE WORKER] File size: ${size_in_mb.toFixed(2)}MB (max allowed: ${VARS.max_image_size}MB)`)

    if (size_in_mb > VARS.max_image_size) {
      console.warn(`[IMAGE WORKER] File too large, deleting: ${size_in_mb}MB > ${VARS.max_image_size}MB`)
      unlink_file(temp_path)
      return ``
    }

    console.log(`[IMAGE WORKER] File size OK, proceeding to process image`)
    return await process_image(path.basename(temp_path))
  }
  catch (error) {
    console.error(`[IMAGE WORKER] Download failed:`, error.message)
    console.error(`[IMAGE WORKER] Error stack:`, error.stack)
    unlink_file(temp_path)
  }

  console.log(`[IMAGE WORKER] Download function returning empty string`)
  return ``
}

async function process_image(name) {
  let temp_path = path.join(TEMP_DIR, name)
  let render_path = path.join(RENDER_DIR, name)
  let ext = `jpg`

  console.log(`[IMAGE WORKER] ===== PROCESSING IMAGE =====`)
  console.log(`[IMAGE WORKER] Processing image: ${name}`)
  console.log(`[IMAGE WORKER] Temp path: ${temp_path}`)
  console.log(`[IMAGE WORKER] Initial render path: ${render_path}`)

  try {
    console.log(`[IMAGE WORKER] Checking if temp file exists...`)
    if (!fs.existsSync(temp_path)) {
      console.error(`[IMAGE WORKER] Temp file does not exist: ${temp_path}`)
      return ``
    }
    console.log(`[IMAGE WORKER] Temp file exists, getting stats...`)

    const tempStats = fs.statSync(temp_path)
    console.log(`[IMAGE WORKER] Temp file stats:`, {
      size: tempStats.size,
      isFile: tempStats.isFile(),
      mode: tempStats.mode.toString(8)
    })

    console.log(`[IMAGE WORKER] Getting image metadata with Sharp...`)
    let metadata = await sharp(temp_path).metadata()
    console.log(`[IMAGE WORKER] Image metadata:`, {
      width: metadata.width,
      height: metadata.height,
      format: metadata.format,
      hasAlpha: metadata.hasAlpha,
      channels: metadata.channels,
      density: metadata.density
    })

    ext = metadata.hasAlpha ? `png` : ext
    render_path = render_path.replace(/\.[^/.]+$/, `.${ext}`)
    console.log(`[IMAGE WORKER] Final render path: ${render_path}`)
    console.log(`[IMAGE WORKER] Using extension: ${ext}`)

    console.log(`[IMAGE WORKER] Checking if resizing is needed...`)
    console.log(`[IMAGE WORKER] Image size: ${metadata.width}x${metadata.height}`)
    console.log(`[IMAGE WORKER] Max allowed: ${VARS.image_width}x${VARS.image_height}`)

    if ((metadata.width > VARS.image_width) || (metadata.height > VARS.image_height)) {
      console.log(`[IMAGE WORKER] Resizing and converting image...`)
      await sharp(temp_path)
        .resize({
          width: VARS.image_width,
          height: VARS.image_height,
          fit: `inside`,
        })
        .toFormat(ext, {quality: IMAGE_QUALITY})
        .toFile(render_path)
      console.log(`[IMAGE WORKER] Resize and conversion completed`)
    }
    else {
      console.log(`[IMAGE WORKER] Converting image format only...`)
      await sharp(temp_path)
        .toFormat(ext, {quality: IMAGE_QUALITY})
        .toFile(render_path)
      console.log(`[IMAGE WORKER] Format conversion completed`)
    }

    console.log(`[IMAGE WORKER] Checking if render file was created...`)
    if (fs.existsSync(render_path)) {
      const renderStats = fs.statSync(render_path)
      console.log(`[IMAGE WORKER] Render file created successfully:`, {
        path: render_path,
        size: renderStats.size,
        isFile: renderStats.isFile()
      })
    } else {
      console.error(`[IMAGE WORKER] Render file was NOT created: ${render_path}`)
      unlink_file(temp_path)
      return ``
    }
  }
  catch (error) {
    console.error(`[IMAGE WORKER] Image processing error:`, error.message)
    console.error(`[IMAGE WORKER] Error stack:`, error.stack)
    unlink_file(temp_path)
    return ``
  }

  console.log(`[IMAGE WORKER] Cleaning up temp file...`)
  unlink_file(temp_path)
  let fname = path.basename(render_path)
  console.log(`[IMAGE WORKER] Image processed successfully: ${fname}`)
  console.log(`[IMAGE WORKER] ===== PROCESSING COMPLETE =====`)
  return fname
}

function unlink_file(file_path) {
  console.log(`[IMAGE WORKER] Attempting to delete file: ${file_path}`)
  try {
    if (fs.existsSync(file_path)) {
      fs.unlinkSync(file_path)
      console.log(`[IMAGE WORKER] File deleted successfully: ${file_path}`)
    } else {
      console.log(`[IMAGE WORKER] File does not exist (no need to delete): ${file_path}`)
    }
  } catch (error) {
    console.error(`[IMAGE WORKER] Failed to delete file ${file_path}:`, error.message)
  }
}

module.exports = {
  get_temp_path,
}