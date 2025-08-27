const {parentPort} = require(`worker_threads`)
const fs = require(`fs`)
const path = require(`path`)
const https = require(`https`)
const sharp = require(`sharp`)

if (parentPort) {
  parentPort.on(`message`, async (data) => {
    if (data.type === `download`) {
      if (data.data.url.length > 255) {
        data.data.name = ``
      }
      else {
        data.data.name = await download_image(data.data.url)
      }

      parentPort.postMessage({type: `result`, data: data.data})
    }
  })
}

async function download_image(url) {
  let render_file_path = ``

  try {
    let temp_dir = path.join(__dirname, `../public/images/temp`)
    let render_dir = path.join(__dirname, `../public/images/render`)

    if (!fs.existsSync(temp_dir)) {fs.mkdirSync(temp_dir, {recursive: true})}

    if (!fs.existsSync(render_dir)) {fs.mkdirSync(render_dir, {recursive: true})}

    let temp_file_path = path.join(temp_dir, path.basename(url))

    await new Promise((resolve, reject) => {
      let file = fs.createWriteStream(temp_file_path)

      https.get(url, (response) => {
        if (response.statusCode !== 200) {
          reject(new Error(`Failed to download image: ${response.statusCode}`))
          return
        }

        response.pipe(file)

        file.on(`finish`, () => {
          file.close(resolve)
        })
      }).on(`error`, (err) => {
        fs.unlink(temp_file_path, () => reject(err))
      })
    })

    render_file_path = path.join(render_dir, `${Date.now()}.jpg`)

    await sharp(temp_file_path)
      .jpeg({quality: 75})
      .toFile(render_file_path)

    console.info(`Image processed and saved to: ${render_file_path}`)
  }
  catch (error) {
    console.info(`Failed to download or process image: ${error.message}`)
  }

  return path.basename(render_file_path)
}