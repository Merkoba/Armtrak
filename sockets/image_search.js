const fs = require(`fs`)
const path = require(`path`)
const IMAGE_SEARCH_TIMEOUT = 8000

// Total time budget across all configured instances so dead ones can't stack timeouts
const IMAGE_SEARCH_TOTAL_TIMEOUT = 14000

// After an instance fails it moves to the back of the line for this long,
// so a dead instance doesn't cost every search a full timeout
const INSTANCE_RETRY_DELAY = 5 * 60 * 1000

// Query used to check that an instance works
const TEST_QUERY = `cat`

// Image scrapers that common 4get instances offer. Not a hard rule, each instance
// can differ, so unknown names are only warned about
const KNOWN_SCRAPERS = [
  `ddg`, `brave`, `google`, `yandex`, `startpage`, `qwant`, `yep`, `imgur`, `pinterest`,
]

const INSTANCES_FILE = path.join(__dirname, `../data/image_instances.txt`)
const LEGACY_INSTANCE_FILE = path.join(__dirname, `../data/image_instance.txt`)

module.exports = (io, App) => {
  App.image_instances = []
  App.image_scraper = ``

  // Instance URL -> date of its last failure
  App.instance_failures = new Map()

  // Turn user input into a clean instance base URL, or `` if it isn't a usable URL.
  // Adds https:// when no scheme is given, keeps http:// (for local instances),
  // and drops query, hash and trailing slashes so API paths join cleanly
  App.normalize_instance_url = (value) => {
    let s = String(value).trim()

    // A bare number is a list position typed in the wrong place, not a host
    // (URL parsing would happily turn "2" into 0.0.0.2)
    if (!s || /^\d+$/.test(s)) {
      return ``
    }

    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
      s = `https://${s}`
    }

    let url

    try {
      url = new URL(s)
    }
    catch {
      return ``
    }

    if (![`http:`, `https:`].includes(url.protocol) || !url.hostname) {
      return ``
    }

    return `${url.origin}${url.pathname}`.replace(/\/+$/, ``)
  }

  // Load the instance list (one URL per line). When the list file doesn't exist yet,
  // it starts from the old single-instance file, which is left untouched. Once the
  // list file exists it's the only source, so emptying it can't revive the old one
  App.load_image_instances = () => {
    let first_run = !fs.existsSync(INSTANCES_FILE)
    App.read_file(`image_instances`)
    let list = App.image_instances_text_to_list(App.image_instances)

    if (first_run && fs.existsSync(LEGACY_INSTANCE_FILE)) {
      let legacy = App.normalize_instance_url(fs.readFileSync(LEGACY_INSTANCE_FILE, `utf8`))

      if (legacy) {
        list = [legacy]
        App.save_image_instances(list)
      }
    }

    App.image_instances = list
    return list
  }

  // Parse the instances file into normalized, deduplicated URLs
  App.image_instances_text_to_list = (text) => {
    let lines = String(text || ``).split(`\n`)
    let list = lines.map(line => App.normalize_instance_url(line)).filter(Boolean)
    return [...new Set(list)]
  }

  App.save_image_instances = (list) => {
    App.write_file(`image_instances`, list.join(`\n`), false)
    App.image_instances = list
  }

  App.is_known_scraper = (name) => {
    return KNOWN_SCRAPERS.includes(name)
  }

  App.known_scrapers = () => {
    return KNOWN_SCRAPERS.join(`, `)
  }

  // Ask one instance for images. Returns {ok, images, ms} or {ok: false, error, ms}.
  // A valid response with no results is still ok (images is empty),
  // so a query with no matches doesn't count against the instance
  App.query_image_instance = async (instance, query, scraper, timeout = IMAGE_SEARCH_TIMEOUT) => {
    let start = Date.now()

    let params = new URLSearchParams({
      s: query,
      scraper,
      nsfw: App.nsfw || `no`,
    })

    let fail = (error) => {
      return {ok: false, error, ms: Date.now() - start}
    }

    let res

    try {
      res = await fetch(`${instance}/api/v1/images?${params}`, {
        signal: AbortSignal.timeout(timeout),
      })
    }
    catch (error) {
      if (error.name === `TimeoutError`) {
        return fail(`timed out after ${Math.round(timeout / 1000)}s`)
      }

      // fetch only says "fetch failed", the useful reason (ECONNREFUSED, ENOTFOUND...)
      // is in its cause, which can itself wrap several errors
      let cause = error.cause
      return fail(cause?.code || cause?.errors?.[0]?.code || cause?.message || error.message)
    }

    if (!res.ok) {
      return fail(`HTTP ${res.status}`)
    }

    let response

    try {
      response = JSON.parse(await res.text())
    }
    catch {
      return fail(`response isn't JSON (captcha page, or not a 4get instance?)`)
    }

    // 4get reports scraper errors (unknown scraper, upstream blocked) in `status`
    if (response && response.status && (response.status !== `ok`)) {
      return fail(String(response.status).slice(0, 200))
    }

    let items = Array.isArray(response?.image) ? response.image : []
    let images = []

    // 4get lists each image's sources from full size down to a small thumbnail
    for (let item of items) {
      let sources = Array.isArray(item?.source) ? item.source : []
      let url = sources[0]?.url

      if (!url) {
        continue
      }

      let thumb = sources.at(-1)?.url || url
      images.push({url, thumb, title: item.title || `Image`})
    }

    return {ok: true, images, ms: Date.now() - start}
  }

  // Instances that haven't failed recently go first, the rest keep their order after them
  App.ordered_image_instances = () => {
    let now = Date.now()

    let cooling = (instance) => {
      return (now - (App.instance_failures.get(instance) || 0)) < INSTANCE_RETRY_DELAY
    }

    let healthy = App.image_instances.filter(instance => !cooling(instance))
    let failed = App.image_instances.filter(instance => cooling(instance))
    return [...healthy, ...failed]
  }

  // Search the configured instances in order until one answers.
  // Returns {success, url, thumb, title} for the first result, or undefined if nothing was found
  App.perform_image_search = async (query) => {
    let images = await App.search_images(query)

    if (images && images.length) {
      return {success: true, ...images[0]}
    }
  }

  // Search the configured instances in order until one answers.
  // Returns the list of {url, thumb, title} (empty when nothing matched),
  // or undefined when search isn't configured or every instance failed
  App.search_images = async (query) => {
    App.load_image_instances()
    App.read_file(`image_scraper`)

    if (!App.image_instances.length || !App.image_scraper) {
      console.warn(`Image search skipped: no 4get instance or scraper set`)
      return
    }

    let deadline = Date.now() + IMAGE_SEARCH_TOTAL_TIMEOUT

    for (let instance of App.ordered_image_instances()) {
      let remaining = deadline - Date.now()

      if (remaining <= 0) {
        break
      }

      let timeout = Math.min(IMAGE_SEARCH_TIMEOUT, remaining)
      let result = await App.query_image_instance(instance, query, App.image_scraper, timeout)

      if (result.ok) {
        App.instance_failures.delete(instance)
        return result.images
      }

      App.instance_failures.set(instance, Date.now())
      console.error(`Image search failed on ${instance}: ${result.error}`)
    }
  }

  // Run a test search on an instance and describe the outcome in one line
  App.test_image_instance = async (instance) => {
    App.read_file(`image_scraper`)

    if (!App.image_scraper) {
      return `${instance}: no scraper set (use "scraper <name>")`
    }

    let result = await App.query_image_instance(instance, TEST_QUERY, App.image_scraper)

    if (!result.ok) {
      App.instance_failures.set(instance, Date.now())
      return `${instance}: FAILED (${result.error})`
    }

    App.instance_failures.delete(instance)
    let note = result.images.length ? `` : `, but no results`
    return `${instance}: OK (${result.ms}ms${note})`
  }
}
