const {parentPort} = require(`worker_threads`)
const fs = require(`fs`)
const path = require(`path`)
const axios = require(`axios`)
const sharp = require(`sharp`)

if (parentPort) {
  parentPort.on(`message`, (data) => {
    if (data.type === `update_simulation`) {
      download_image(data.url)
      parentPort.postMessage({type: `result`, result})
    }
  })
}

async function download_image(url) {
  try {
    let response = await axios({
      url,
      method: 'GET',
      responseType: 'arraybuffer',
    })

    let temp_dir = path.join(__dirname, '../public/images/temp')
    let render_dir = path.join(__dirname, '../public/images/render')

    if (!fs.existsSync(temp_dir)) fs.mkdirSync(temp_dir, {recursive: true})
    if (!fs.existsSync(render_dir)) fs.mkdirSync(render_dir, {recursive: true})

    let temp_file_path = path.join(temp_dir, path.basename(url))
    fs.writeFileSync(temp_file_path, response.data)

    let render_file_path = path.join(render_dir, `${path.parse(url).name}.jpg`)

    await sharp(temp_file_path)
      .jpeg({quality: 75})
      .toFile(render_file_path)

    console.info(`Image processed and saved to: ${render_file_path}`)
  }
  catch (error) {
    console.info(`Failed to download or process image: ${error.message}`)
  }
}