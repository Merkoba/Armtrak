self.onmessage = async (event) => {
  try {
    await fetch(event.data, {mode: `no-cors`})
  }
  catch (e) {
    console.info(`Failed to load: ${event.data}`)
  }
}