const {parentPort} = require(`worker_threads`)
const crypto = require(`crypto`)
const dns = require(`dns`).promises
const fs = require(`fs`)
const net = require(`net`)
const path = require(`path`)
const http = require(`http`)
const https = require(`https`)
const sharp = require(`sharp`)
const IMAGE_QUALITY = 80
const DOWNLOAD_TIMEOUT = 10000
const DOWNLOAD_DEADLINE = 30000

// Image links from CDNs and search results often carry long query strings,
// the old 255 limit rejected many of them
const MAX_URL_LENGTH = 2048

// Images are shrunk to image_width x image_height anyway. Sharp's default (~268 MP) let a
// small, highly compressed PNG decode to around a gigabyte of native memory, which
// could take down the whole server process, not just this worker
const MAX_INPUT_PIXELS = 50 * 1000 * 1000
const SHARP_OPTIONS = {limitInputPixels: MAX_INPUT_PIXELS}

const RENDER_DIR = path.join(__dirname, `../public/images/render`)

// Raw downloads and uploads keep an extension taken from the user's file name or URL
// (could be .html or .svg), so they wait outside the public folder until processed
const TEMP_DIR = path.join(__dirname, `../data/temp`)
const VARS = JSON.parse(fs.readFileSync(`${__dirname}/../vars.json`, `utf8`))
const MAX_IMAGE_BYTES = VARS.max_image_size * 1024 * 1024

if (parentPort) {
  parentPort.on(`message`, async (data) => {
    let url = data && data.data && data.data.url

    if (data.type === `download`) {
      let result = (typeof url !== `string`) || !url || (url.length > MAX_URL_LENGTH)
        ? null
        : await download_image(url)

      data.data.name = result ? result.name : ``
      data.data.width = result ? result.width : 0
      data.data.height = result ? result.height : 0
      parentPort.postMessage({type: `result`, data: data.data})
    }
    else if (data.type === `process`) {
      let result = await process_image(data.data.name)
      data.data.name = result ? result.name : ``
      data.data.width = result ? result.width : 0
      data.data.height = result ? result.height : 0
      parentPort.postMessage({type: `result`, data: data.data})
    }
  })
}

function get_temp_path(url) {
  let now = Date.now()
  let rand = crypto.randomBytes(6).toString(`hex`)
  let raw_ext

  try {
    let pathname = url.startsWith(`http://`) || url.startsWith(`https://`)
      ? new URL(url).pathname
      : url

    raw_ext = path.extname(pathname).slice(1)
  }
  catch {
    raw_ext = path.extname(url).slice(1)
  }

  let ext = raw_ext.replace(/[^a-zA-Z0-9]/g, ``).slice(0, 10) || `bin`

  if (!fs.existsSync(TEMP_DIR)) {
    fs.mkdirSync(TEMP_DIR, {recursive: true})
  }

  return path.join(TEMP_DIR, `${now}_${rand}.${ext}`)
}

function is_private_ipv4(ip) {
  let parts = ip.split(`.`).map(Number)

  if ((parts.length !== 4) || parts.some(n => Number.isNaN(n) || (n < 0) || (n > 255))) {
    return true
  }

  let [a, b] = parts

  if ((a === 0) || (a === 10) || (a === 127)) {
    return true
  }

  if ((a === 100) && (b >= 64) && (b <= 127)) {
    return true
  }

  if ((a === 169) && (b === 254)) {
    return true
  }

  if ((a === 172) && (b >= 16) && (b <= 31)) {
    return true
  }

  if ((a === 192) && (b === 168)) {
    return true
  }

  if (a >= 224) {
    return true
  }

  return false
}

function is_private_ip(ip) {
  let lower = ip.toLowerCase()

  if (net.isIPv4(lower)) {
    return is_private_ipv4(lower)
  }

  if (net.isIPv6(lower)) {
    if ((lower === `::`) || (lower === `::1`)) {
      return true
    }

    if (lower.startsWith(`::ffff:`)) {
      return is_private_ipv4(lower.slice(7))
    }

    if (lower.startsWith(`fc`) || lower.startsWith(`fd`) || lower.startsWith(`fe8`) ||
      lower.startsWith(`fe9`) || lower.startsWith(`fea`) || lower.startsWith(`feb`) ||
      lower.startsWith(`ff`)) {
      return true
    }

    return false
  }

  return true
}

async function resolve_safe_url(raw_url) {
  let parsed = new URL(raw_url)

  if ((parsed.protocol !== `http:`) && (parsed.protocol !== `https:`)) {
    throw new Error(`Unsupported protocol`)
  }

  let hostname = parsed.hostname.replace(/^\[|\]$/g, ``)

  if (!hostname || (hostname.toLowerCase() === `localhost`)) {
    throw new Error(`Blocked host`)
  }

  if (net.isIP(hostname)) {
    if (is_private_ip(hostname)) {
      throw new Error(`Blocked IP address`)
    }

    return {
      parsed,
      address: hostname,
      family: net.isIPv6(hostname) ? 6 : 4,
    }
  }

  let records = await dns.lookup(hostname, {all: true})

  if (!records || !records.length) {
    throw new Error(`Failed to resolve host`)
  }

  for (let record of records) {
    if (is_private_ip(record.address)) {
      throw new Error(`Blocked private IP`)
    }
  }

  return {
    parsed,
    address: records[0].address,
    family: records[0].family,
  }
}

async function download_image(url) {
  let temp_path = ``

  try {
    let {parsed, address, family} = await resolve_safe_url(url)
    temp_path = get_temp_path(parsed.href)

    await new Promise((resolve, reject) => {
      let settled = false
      let file = fs.createWriteStream(temp_path)
      let protocol = parsed.protocol === `https:` ? https : http

      function fail(err) {
        if (settled) {
          return
        }

        settled = true
        file.destroy()
        reject(err)
      }

      let req = protocol.get(parsed, {
        // Pin the connection to the address already checked above, so DNS can't
        // switch to a private IP between the check and the request. Newer Node asks
        // for every address at once (all: true, for autoSelectFamily) and then
        // expects an array, a single address there fails with "Invalid IP address"
        lookup: (host, opts, cb) => {
          if (opts && opts.all) {
            cb(null, [{address, family}])
          }
          else {
            cb(null, address, family)
          }
        },
      }, (response) => {
        if (response.statusCode !== 200) {
          response.resume()
          fail(new Error(`Failed to download image: ${response.statusCode}`))
          return
        }

        let content_length = parseInt(response.headers[`content-length`] || `0`, 10)

        if (content_length > MAX_IMAGE_BYTES) {
          response.destroy()
          fail(new Error(`Image exceeds size limit`))
          return
        }

        let received_bytes = 0

        response.on(`data`, (chunk) => {
          received_bytes += chunk.length

          if (received_bytes > MAX_IMAGE_BYTES) {
            response.destroy()
            req.destroy()
            fail(new Error(`Image exceeds size limit`))
          }
        })

        response.on(`error`, fail)
        response.pipe(file)

        file.on(`finish`, () => {
          if (settled) {
            return
          }

          settled = true
          file.close(resolve)
        })
      })

      file.on(`error`, fail)
      req.on(`error`, fail)

      req.setTimeout(DOWNLOAD_TIMEOUT, () => {
        req.destroy(new Error(`Download timed out`))
      })

      // The timeout above only fires after a stretch of silence, so a server dripping
      // a byte every few seconds could keep the download open for hours
      let deadline = setTimeout(() => {
        req.destroy(new Error(`Download took too long`))
      }, DOWNLOAD_DEADLINE)

      req.on(`close`, () => {
        clearTimeout(deadline)
      })
    })

    let stats = fs.statSync(temp_path)

    if (stats.size > MAX_IMAGE_BYTES) {
      unlink_file(temp_path)
      return null
    }

    return await process_image(path.basename(temp_path))
  }
  catch (error) {
    unlink_file(temp_path)
    console.info(`Failed to download or process image: ${error.message}`)
  }

  return null
}

// Optimize an uploaded/downloaded temp image into public/images/render and return its file name and final dimensions
async function process_image(name) {
  let temp_path = path.join(TEMP_DIR, name)
  let base_name = path.parse(name).name
  let ext = `jpg`
  let render_path
  let info

  try {
    if (!fs.existsSync(RENDER_DIR)) {
      fs.mkdirSync(RENDER_DIR, {recursive: true})
    }

    let metadata = await sharp(temp_path, SHARP_OPTIONS).metadata()
    ext = metadata.hasAlpha ? `png` : ext
    render_path = path.join(RENDER_DIR, `${base_name}.${ext}`)

    if ((metadata.width > VARS.image_width) || (metadata.height > VARS.image_height)) {
      info = await sharp(temp_path, SHARP_OPTIONS)
        .resize({
          width: VARS.image_width,
          height: VARS.image_height,
          fit: `inside`,
        })
        .toFormat(ext, {quality: IMAGE_QUALITY})
        .toFile(render_path)
    }
    else {
      info = await sharp(temp_path, SHARP_OPTIONS)
        .toFormat(ext, {quality: IMAGE_QUALITY})
        .toFile(render_path)
    }
  }
  catch (error) {
    unlink_file(temp_path)
    console.error(error)
    return null
  }

  unlink_file(temp_path)
  let fname = path.basename(render_path)

  return {
    name: fname,
    width: info?.width || 0,
    height: info?.height || 0,
  }
}

function unlink_file(file_path) {
  if (fs.existsSync(file_path)) {
    fs.unlinkSync(file_path)
  }
}

module.exports = {
  get_temp_path,
}