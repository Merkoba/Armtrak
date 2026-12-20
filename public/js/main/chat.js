App.send_to_chat = () => {
  if (!App.joined) {
    return
  }

  App.close_mention_menu()
  let input = DOM.el(`#chat_input`)
  let msg = App.clean_string(input.value)
  input.value = ``
  App.add_to_input_history(msg)
  input.focus()
  App.check_chat(msg)
}

const MAX_INPUT_HISTORY = 100

App.input_history = []
App.input_history_index = -1
App.input_history_draft = ``

// Remember sent messages/commands so Up/Down can recall them
App.add_to_input_history = (msg) => {
  App.input_history_index = -1
  App.input_history_draft = ``

  if (!msg) {
    return
  }

  // Skip consecutive duplicates
  if (App.input_history.at(-1) !== msg) {
    App.input_history.push(msg)
  }

  if (App.input_history.length > MAX_INPUT_HISTORY) {
    App.input_history.shift()
  }
}

// Move through the input history, dir = -1 is older (Up), 1 is newer (Down).
// Index -1 means "not browsing", which restores whatever was being typed
App.cycle_input_history = (dir) => {
  let history = App.input_history

  if (!history.length) {
    return
  }

  App.close_mention_menu()
  let input = DOM.el(`#chat_input`)
  let index = App.input_history_index

  if (index === -1) {
    if (dir > 0) {
      return
    }

    App.input_history_draft = input.value
    index = history.length - 1
  }
  else {
    index += dir

    if (index < 0) {
      index = 0
    }
    else if (index >= history.length) {
      index = -1
    }
  }

  App.input_history_index = index

  if (index === -1) {
    input.value = App.input_history_draft
  }
  else {
    input.value = history[index]
  }

  // Put the caret at the end
  let end = input.value.length
  input.setSelectionRange(end, end)
}

App.check_chat = (msg) => {
  App.chat_command_checks = [
    App.check_img_command,
    App.check_yt_command,
    App.check_afk_cmd,
    App.check_board_cmd,
    App.check_records_cmd,
    App.check_help_cmd,
    App.check_about_cmd,
  ]

  let is_command = false

  for (let fn of App.chat_command_checks) {
    if (fn(msg)) {
      is_command = true
      break
    }
  }

  if (is_command) {
    App.prev_cmd = msg
  }
  else if (App.check_prev_cmd(msg)) {
    App.check_chat(App.prev_cmd)
  }
  else if (App.msg_is_ok(msg)) {
    App.prev_cmd = msg
    App.emit(App.socket, `sendchat`, {msg, mode: App.chat_mode})
  }
}

const MAX_CHAT_MESSAGES = 500

// Keep the chat DOM from growing forever in long sessions
App.trim_chat = (area) => {
  while (area.children.length > MAX_CHAT_MESSAGES) {
    area.firstElementChild.remove()
  }
}

App.goto_bottom = () => {
  DOM.el(`#chat_area`).scrollTop = DOM.el(`#chat_area`).scrollHeight
  DOM.el(`#local_chat_area`).scrollTop = DOM.el(`#local_chat_area`).scrollHeight
}

App.focus_chat = () => {
  DOM.el(`#chat_input`).focus()
  App.stopper()
}

App.start_chat = () => {
  App.goto_bottom()
}

// File extensions that look like TLDs, so "photo.jpg" isn't linked as a domain
const FILE_EXTENSIONS = `jpe?g|png|gif|webp|avif|bmp|svg|txt|pdf|mp3|mp4|webm`
const FILE_EXT_REGEX = new RegExp(`\\.(?:${FILE_EXTENSIONS})$`, `i`)

// Matches, in order of priority: a bare image file name (like the names listed by the
// "images" admin command), a URL with a scheme, or a bare domain with an optional path
const URLIZE_REGEX = new RegExp([
  `(?<!\\S)[\\w-]+\\.(?:jpe?g|png|gif|webp|avif)(?![\\w-])`,
  `https?:\\/\\/[^\\s"'<>]+`,
  `(?<!\\S)(?:[a-zA-Z0-9-]+\\.)+[a-zA-Z]{2,}(?:\\/[^\\s"'<>]*)?`,
].join(`|`), `g`)

// Link for a placed image's name, opens it in the viewer (or a new tab with ctrl/middle click)
App.image_name_link = (image, text) => {
  let link = DOM.create(`a`, `chat`)
  link.href = image.url
  link.target = `_blank`
  link.rel = `noopener noreferrer`
  link.textContent = text

  DOM.ev(link, `click`, (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      return
    }

    e.preventDefault()
    App.show_image_viewer(image)
  })

  return link
}

// Characters that count as part of a word around an @mention boundary
const MENTION_WORD_CHAR = /[a-zA-Z0-9_]/

// Collect unique online players (plus self) available for @mention matching and autocomplete
App.get_mention_players = () => {
  let players = []
  let seen = new Set()
  let self_name = App.ship?.username || ``

  if (Array.isArray(App.ships)) {
    for (let ship of App.ships) {
      let uname = ship?.username

      if (!uname || seen.has(uname)) {
        continue
      }

      seen.add(uname)

      players.push({
        username: uname,
        is_self: Boolean(self_name && (uname === self_name)),
        is_bot: Boolean(ship.is_bot),
      })
    }
  }

  if (self_name && !seen.has(self_name)) {
    players.push({
      username: self_name,
      is_self: true,
      is_bot: false,
    })
  }

  return players
}

// Return sorted candidate names (longest first) so multi-word and suffixed names match before prefixes
function get_mention_candidates() {
  return App.get_mention_players()
    .map(p => ({name: p.username, lower: p.username.toLowerCase()}))
    .sort((a, b) => b.name.length - a.name.length)
}

// Match the longest candidate starting at text[at + 1], preferring exact case on equal-length ties
function match_mention_at(text, at, candidates) {
  let best = null

  for (let cand of candidates) {
    if (best && (cand.lower.length < best.lower.length)) {
      break
    }

    let end = at + 1 + cand.lower.length

    if (end > text.length) {
      continue
    }

    let slice = text.slice(at + 1, end)

    if (slice.toLowerCase() !== cand.lower) {
      continue
    }

    // Require a non-word boundary after the username so @Al doesn't match inside @Alice
    if ((end < text.length) && MENTION_WORD_CHAR.test(text[end])) {
      continue
    }

    let exact = slice === cand.name

    if (!best || exact) {
      best = {name: cand.name, lower: cand.lower, end}

      if (exact) {
        break
      }
    }
  }

  return best
}

// Append a plain chat text segment, turning valid @player mentions into styled clickable chips
function append_chat_text(container, text, options = {}) {
  if (!text) {
    return
  }

  if (!options.mentions || !text.includes(`@`)) {
    container.append(document.createTextNode(text))
    return
  }

  let candidates = get_mention_candidates()

  if (!candidates.length) {
    container.append(document.createTextNode(text))
    return
  }

  let self_name = App.ship?.username || ``
  let last_index = 0
  let i = 0

  while (i < text.length) {
    let at = text.indexOf(`@`, i)

    if (at === -1) {
      break
    }

    // Ignore @ inside words or email addresses (e.g. "foo@Alice")
    if ((at > 0) && MENTION_WORD_CHAR.test(text[at - 1])) {
      i = at + 1
      continue
    }

    let matched = match_mention_at(text, at, candidates)

    if (!matched) {
      i = at + 1
      continue
    }

    if (at > last_index) {
      container.append(document.createTextNode(text.slice(last_index, at)))
    }

    let is_self = Boolean(self_name && (matched.name === self_name))
    let cls = is_self ? `chat_mention chat_mention_self` : `chat_mention`
    let span = DOM.create(`span`, cls)
    span.textContent = text.slice(at, matched.end)
    let color = App.get_player_color(matched.name)
    span.style.color = color
    span.style.setProperty?.(`--mention_color`, color)

    DOM.ev(span, `click`, (e) => {
      e.stopPropagation()
      App.show_ship_stats(matched.name)
    })

    if (is_self) {
      options.mentioned_self = true
    }

    container.append(span)
    last_index = matched.end
    i = matched.end
  }

  if (last_index < text.length) {
    container.append(document.createTextNode(text.slice(last_index)))
  }
}

// Walk a message with the exact same URL/image splitting as chat_urlize, calling callbacks per segment
function scan_chat_segments(msg, on_text, on_image, on_link) {
  let last_index = 0
  let match
  URLIZE_REGEX.lastIndex = 0

  while ((match = URLIZE_REGEX.exec(msg)) !== null) {
    if (match.index > last_index) {
      on_text(msg.slice(last_index, match.index))
    }

    let raw = match[0]
    last_index = URLIZE_REGEX.lastIndex
    let has_scheme = raw.startsWith(`http://`) || raw.startsWith(`https://`)

    // An image on the map, by its file name
    let image = has_scheme ? null : App.images.find(img => img.name === raw)

    if (image) {
      on_image(image, raw)
      continue
    }

    // Other file names aren't domains, keep them as text
    if (!has_scheme && FILE_EXT_REGEX.test(raw.split(`/`)[0])) {
      on_text(raw)
      continue
    }

    let href = has_scheme ? raw : `https://${raw}`
    let safe_url = null

    try {
      let parsed = new URL(href)

      if ((parsed.protocol === `http:`) || (parsed.protocol === `https:`)) {
        safe_url = parsed.href
      }
    }
    catch {
      safe_url = null
    }

    if (safe_url) {
      on_link(safe_url, raw)
    }
    else {
      on_text(raw)
    }
  }

  if (last_index < msg.length) {
    on_text(msg.slice(last_index))
  }
}

// Check whether a player chat string contains an @mention targeting the current player
App.msg_mentions_self = (msg) => {
  let self_name = App.ship?.username

  if (!self_name || (typeof msg !== `string`) || !msg.includes(`@`)) {
    return false
  }

  let clean = App.clean_string(msg)
  let candidates = get_mention_candidates()
  let found = false

  let check_slice = (slice) => {
    if (found || !slice.includes(`@`)) {
      return
    }

    let i = 0

    while (i < slice.length) {
      let at = slice.indexOf(`@`, i)

      if (at === -1) {
        return
      }

      if ((at > 0) && MENTION_WORD_CHAR.test(slice[at - 1])) {
        i = at + 1
        continue
      }

      let matched = match_mention_at(slice, at, candidates)

      if (!matched) {
        i = at + 1
        continue
      }

      if (matched.name === self_name) {
        found = true
        return
      }

      i = matched.end
    }
  }

  scan_chat_segments(clean, check_slice, () => {}, () => {})
  return found
}

App.chat_urlize = (container, msg, options = {}) => {
  scan_chat_segments(
    msg,
    (text) => {
      append_chat_text(container, text, options)
    },
    (image, raw) => {
      container.append(App.image_name_link(image, raw))
    },
    (safe_url, raw) => {
      let link = DOM.create(`a`, `chat`)
      link.target = `_blank`
      link.rel = `noopener noreferrer`
      link.href = safe_url
      link.textContent = raw
      container.append(link)
    },
  )
}

App.local_chat_msg = (args = {}) => {
  let def_args = {
    uname: ``,
  }

  App.def_args(def_args, args)
  let id_msg = `${App.msg_text(args.msg)} - ${args.uname}`

  if (App.last_local_msg === id_msg) {
    App.local_msg_counter += 1
    App.local_last_counter.textContent = ` (${App.local_msg_counter})`
    return
  }

  let fmt = App.format_msg(args)
  App.local_last_counter = DOM.el(`.chat_counter`, fmt)
  fmt.title = App.get_time()

  if (args.onclick) {
    let msg_el = DOM.el(`.chat_message`, fmt)
    DOM.ev(msg_el, `click`, args.onclick)
    msg_el.classList.add(`clickable`)
  }

  DOM.el(`#local_chat_area`).append(fmt)
  App.trim_chat(DOM.el(`#local_chat_area`))
  App.last_local_msg = id_msg
  App.local_msg_counter = 1
  App.goto_bottom()
}

App.chat_msg = (args = {}) => {
  let def_args = {
    uname: ``,
  }

  App.def_args(def_args, args)
  let id_msg = `${App.msg_text(args.msg)} - ${args.uname}`

  if (App.last_msg === id_msg) {
    App.msg_counter += 1
    App.last_counter.textContent = ` (${App.msg_counter})`
    return
  }

  let fmt = App.format_msg(args)
  App.last_counter = DOM.el(`.chat_counter`, fmt)
  fmt.title = App.get_time()

  if (args.onclick) {
    let msg_el = DOM.el(`.chat_message`, fmt)
    DOM.ev(msg_el, `click`, args.onclick)
    msg_el.classList.add(`clickable`)
  }

  DOM.el(`#chat_area`).append(fmt)
  App.trim_chat(DOM.el(`#chat_area`))
  App.last_msg = id_msg
  App.msg_counter = 1
  App.goto_bottom()
}

App.msg_is_ok = (msg) => {
  let max = App.vars.max_chat_message_length
  return (msg.length > 0) && (msg.length <= max)
}

App.format_msg = (args = {}) => {
  let el = DOM.create(`div`, `chat_message_container`)

  if (args.icon) {
    let icon = DOM.create(`div`, `chat_icon`)
    icon.textContent = args.icon
    el.append(icon)
  }

  // Create a content container that holds both username and message
  let content_container = DOM.create(`div`, `chat_content_container`)

  if (args.uname) {
    let ucont = DOM.create(`span`, `chat_username_container`)
    let uc = DOM.create(`span`, `chat_username`)
    uc.textContent = args.uname
    uc.style.color = App.get_player_color(args.uname)

    DOM.ev(uc, `click`, () => {
      App.show_ship_stats(args.uname)
    })

    let colons = DOM.create(`span`, `chat_username_colons`)
    colons.textContent = `: `
    ucont.append(uc)
    ucont.append(colons)
    content_container.append(ucont)
  }

  let mc = DOM.create(`span`, `chat_message`)
  let mention_opts = {mentions: Boolean(args.uname), mentioned_self: false}

  // System messages can be a list of text and {uname} parts so player names get their tint
  if (Array.isArray(args.msg)) {
    App.append_msg_parts(mc, args.msg)
  }
  else {
    App.chat_urlize(mc, App.clean_string(args.msg), mention_opts)
  }

  if (mention_opts.mentioned_self) {
    el.classList.add(`chat_mentioned`)
  }

  content_container.append(mc)
  el.append(content_container)
  let counter = DOM.create(`div`, `chat_counter`)
  counter.textContent = ``
  el.append(counter)
  return el
}

// Plain text version of a message (string or parts list), used to detect repeats
App.msg_text = (msg) => {
  if (!Array.isArray(msg)) {
    return msg
  }

  return msg.map(part => typeof part === `string` ? part : part.uname).join(``)
}

// Fill a system message from parts: strings stay as (linkified) text, {uname} becomes a tinted, clickable name
App.append_msg_parts = (container, parts) => {
  for (let part of parts) {
    // Collapse whitespace but keep edge spaces, they separate the parts
    if (typeof part === `string`) {
      App.chat_urlize(container, part.replace(/\s+/g, ` `))
      continue
    }

    let name = DOM.create(`span`, `chat_inline_name`)
    name.textContent = part.uname
    name.style.color = App.get_player_color(part.uname)

    DOM.ev(name, `click`, (e) => {
      e.stopPropagation()
      App.show_ship_stats(part.uname)
    })

    container.append(name)
  }
}

App.on_kicked = (msg = `You were disconnected`, icon = `😭`) => {
  App.kicked = true
  App.close_mention_menu()

  if (App.close_board) {
    App.close_board()
  }

  App.chat_msg({icon, msg})
  DOM.el(`#canvas_container`).classList.add(`kicked`)
}

// The server was full and our idle ship gave its slot to a joining pilot
App.on_evicted = () => {
  App.on_kicked(`You were idle for a while, so your slot went to a new pilot. Reload to rejoin`, `💤`)
}

// Our ship was taken over by a reconnect from another tab or window of this browser
App.on_replaced = () => {
  App.kicked = true
  App.close_mention_menu()

  if (App.close_board) {
    App.close_board()
  }

  App.chat_msg({icon: `🪟`, msg: `You joined from another tab or window`})
}

App.intro_msg = (msg) => {
  let icon = `👨🏻‍🚀`
  App.chat_msg({icon, msg})
}

// A single pointer on spectator load before launching
App.show_spectator_intro = () => {
  App.intro_msg(`Spectating — drag to pan, open Board, or click Launch in the top right to play`)
}

// A single pointer on join, the full tips are printed on demand with "help"
App.show_intro = () => {
  App.intro_msg(`Welcome! Type "help" for tips and commands`)
  App.show_local_intro()
}

// Seed the Local tab so it explains itself (and hints at hidden meeting spots) the first time it's opened
App.show_local_intro = () => {
  let icon = `🤫`
  App.local_chat_msg({icon, msg: `Local chat is a whisper: only ships right next to you can hear it`})
  App.local_chat_msg({icon, msg: `Make it a hidden room: agree on a spot, like a certain image or a far corner, park there and type "afk" to vanish from sight while you wait`})
  App.local_chat_msg({icon, msg: `Anyone who drifts by can listen in, so choose your hideout well`})
}

// A function since App.vars is only defined at the end of the bundle
App.get_help_tips = () => [
  `Move with the arrow keys, shoot with Space (hold it to fire a charged laser)`,
  `Hold Shift to boost: extra speed that burns booster energy and may reflect lasers`,
  `Health regens over time, faster at the Safe Zone in the center (no damage there)`,
  `Shoot the Safe Zone to lock or unlock it. Locked zones bounce ships away`,
  `Destroy players and warps to upgrade your health, speed or laser`,
  `Warps move around the map: fly through one to teleport, or shoot it down`,
  `Get ${App.vars.skull_kills} kills in a row to become a Skull`,
  `Hold Enter to self-destruct when you're low on health`,
  `Drag to move the camera, mousewheel to zoom, middle click to reset`,
  `On the minimap, green dots are images and white dots are warps`,
  `The Image button (or "img something") searches images to place on the map for everyone. Image urls and drag and drop work too`,
  `The + in the top bar music player (or "yt name of song") searches YouTube to play music for everyone. YouTube urls work too`,
  `The music player can pause a song just for you, show its video (click the title) or turn music off`,
  `Tab switches between Global and Local chat. Type @name to mention a player (with autocomplete). "afk" toggles AFK mode, "board" opens the anonymous text board, "records" shows the Hall of Fame`,
  `Click your name in the top right corner to change it, pick your ship and adjust settings. The icon in the top left (or "about") shows the credits`,
]

App.check_help_cmd = (msg) => {
  if (![`help`, `/help`, `.help`].includes(msg)) {
    return false
  }

  for (let tip of App.get_help_tips()) {
    App.intro_msg(tip)
  }

  return true
}

// Same About window as the icon in the top left corner
App.check_about_cmd = (msg) => {
  if (![`about`, `/about`, `.about`].includes(msg)) {
    return false
  }

  App.show_credits()
  return true
}

App.clear_chat_input = () => {
  App.close_mention_menu()
  DOM.el(`#chat_input`).value = ``
  App.input_history_index = -1
  App.input_history_draft = ``
}

// Autocomplete dropdown state for @player mentions in the chat input
App.mention_menu = {
  open: false,
  items: [],
  index: 0,
  start: -1,
  end: -1,
}

// Locate an active @query immediately before the caret, or null when not mentioning
function find_mention_query(value, caret) {
  if ((typeof value !== `string`) || (caret === null) || (caret === undefined) || (caret < 1)) {
    return null
  }

  let before = value.slice(0, caret)
  let at = before.lastIndexOf(`@`)

  if (at === -1) {
    return null
  }

  // Require start-of-input or non-word char before "@" so emails don't trigger autocomplete
  if ((at > 0) && MENTION_WORD_CHAR.test(before[at - 1])) {
    return null
  }

  let query = before.slice(at + 1)
  let max_len = Number(App.vars?.max_username_length) || 30

  if (/^\s/.test(query) || (query.length > max_len)) {
    return null
  }

  return {start: at, end: caret, query}
}

// Filter and rank online players (including self) for the @mention dropdown
App.filter_mention_players = (query = ``) => {
  let q = String(query || ``).toLowerCase()
  let players = App.get_mention_players()

  if (q) {
    players = players.filter(p => p.username.toLowerCase().includes(q))
  }

  return players.sort((a, b) => {
    let al = a.username.toLowerCase()
    let bl = b.username.toLowerCase()

    if (q) {
      let a_starts = al.startsWith(q)
      let b_starts = bl.startsWith(q)

      if (a_starts !== b_starts) {
        return a_starts ? -1 : 1
      }

      let a_word = al.includes(` ${q}`)
      let b_word = bl.includes(` ${q}`)

      if (a_word !== b_word) {
        return a_word ? -1 : 1
      }
    }

    if (a.is_bot !== b.is_bot) {
      return a.is_bot ? 1 : -1
    }

    return al.localeCompare(bl)
  })
}

// Close and clear the @mention autocomplete dropdown
App.close_mention_menu = () => {
  let m = App.mention_menu
  m.open = false
  m.items = []
  m.index = 0
  m.start = -1
  m.end = -1
  let menu = DOM.el(`#chat_mention_menu`)

  if (menu) {
    menu.classList.add(`hidden`)
    menu.textContent = ``
  }
}

// Sync active highlight class and optionally keep the selected row scrolled into view
App.select_mention_index = (index, scroll = true) => {
  let m = App.mention_menu

  if (!m.open || !m.items.length) {
    return
  }

  let len = m.items.length
  m.index = ((index % len) + len) % len
  let list = DOM.el(`.chat_mention_list`, DOM.el(`#chat_mention_menu`))

  if (!list) {
    return
  }

  let item_idx = 0

  for (let child of list.children) {
    if (!child.classList?.contains(`chat_mention_item`)) {
      continue
    }

    let selected = item_idx === m.index
    child.classList.toggle(`selected`, selected)
    child.setAttribute?.(`aria-selected`, selected ? `true` : `false`)

    if (selected && scroll) {
      child.scrollIntoView?.({block: `nearest`})
    }

    item_idx += 1
  }
}

// Move the @mention dropdown selection up (-1) or down (+1)
App.move_mention_selection = (delta) => {
  App.select_mention_index(App.mention_menu.index + delta)
}

// Insert the chosen @player name into the chat input and close the dropdown
App.apply_mention = (index = App.mention_menu.index) => {
  let m = App.mention_menu
  let input = DOM.el(`#chat_input`)
  let item = m.items[index]

  if (!m.open || !input || !item) {
    return false
  }

  let before = input.value.slice(0, m.start)
  let after = input.value.slice(m.end)
  let suffix = after.startsWith(` `) ? `` : ` `
  let insert = `@${item.username}${suffix}`
  let max = Number(App.vars?.max_chat_message_length) || 500
  let next_value = `${before}${insert}${after}`.slice(0, max)
  input.value = next_value
  let next_caret = Math.min(before.length + insert.length, next_value.length)
  input.setSelectionRange?.(next_caret, next_caret)
  input.focus?.()
  App.close_mention_menu()
  return true
}

// Rebuild the @mention dropdown list from the current input value and caret position
App.update_mention_menu = () => {
  if (!App.joined) {
    App.close_mention_menu()
    return
  }

  let input = DOM.el(`#chat_input`)
  let menu = DOM.el(`#chat_mention_menu`)

  if (!input || !menu) {
    return
  }

  let sel_start = input.selectionStart ?? input.value.length
  let sel_end = input.selectionEnd ?? sel_start

  if (sel_start !== sel_end) {
    App.close_mention_menu()
    return
  }

  let found = find_mention_query(input.value, sel_start)

  if (!found) {
    App.close_mention_menu()
    return
  }

  let items = App.filter_mention_players(found.query)

  if (!items.length) {
    App.close_mention_menu()
    return
  }

  let m = App.mention_menu
  let prev_name = m.open && m.items[m.index] ? m.items[m.index].username : ``
  let next_index = prev_name ? items.findIndex(item => item.username === prev_name) : 0

  if (next_index < 0) {
    next_index = 0
  }

  m.open = true
  m.items = items
  m.index = next_index
  m.start = found.start
  m.end = found.end
  menu.textContent = ``
  let header = DOM.create(`div`, `chat_mention_header`)
  let title = DOM.create(`span`, `chat_mention_title`)
  title.textContent = `Mention player`
  let hint = DOM.create(`span`, `chat_mention_hint`)
  hint.textContent = `↑↓ · Tab`
  header.append(title, hint)
  let list = DOM.create(`div`, `chat_mention_list`)
  menu.append(header, list)

  for (let [i, item] of items.entries()) {
    let row = DOM.create(`div`, `chat_mention_item`)
    row.setAttribute?.(`role`, `option`)
    let color = App.get_player_color(item.username)
    let dot = DOM.create(`span`, `chat_mention_dot`)
    dot.style.backgroundColor = color
    dot.style.boxShadow = `0 0 6px ${color}`
    let label = DOM.create(`span`, `chat_mention_label`)
    let at = DOM.create(`span`, `chat_mention_at`)
    at.textContent = `@`
    let name = DOM.create(`span`, `chat_mention_name`)
    name.textContent = item.username
    name.style.color = color
    label.append(at, name)
    row.append(dot, label)

    if (item.is_self) {
      let tag = DOM.create(`span`, `chat_mention_tag self`)
      tag.textContent = `you`
      row.append(tag)
    }
    else if (item.is_bot) {
      let tag = DOM.create(`span`, `chat_mention_tag bot`)
      tag.textContent = `bot`
      row.append(tag)
    }

    // Sync hover only on real pointer motion without jumping scroll under the cursor
    DOM.ev(row, `mousemove`, () => {
      if (App.mention_menu.index !== i) {
        App.select_mention_index(i, false)
      }
    })

    DOM.ev(row, `mousedown`, (e) => {
      e.preventDefault()
      App.apply_mention(i)
    })

    list.append(row)
  }

  menu.classList.remove(`hidden`)
  App.select_mention_index(m.index)
}

// Intercept chat input navigation keys while the @mention dropdown is open
App.check_mention_keys = (e) => {
  if (!App.mention_menu.open || e.isComposing) {
    return false
  }

  let input = DOM.el(`#chat_input`)

  if (input && (input.selectionStart !== input.selectionEnd)) {
    App.close_mention_menu()
    return false
  }

  if (e.key === `ArrowDown`) {
    e.preventDefault()
    App.move_mention_selection(1)
    return true
  }

  if (e.key === `ArrowUp`) {
    e.preventDefault()
    App.move_mention_selection(-1)
    return true
  }

  if ((e.key === `Tab`) || (e.key === `Enter`)) {
    e.preventDefault()
    App.apply_mention()
    return true
  }

  if (e.key === `Escape`) {
    e.preventDefault()
    App.close_mention_menu()
    return true
  }

  return false
}

App.searching = () => {
  App.chat_msg({icon: `🌎`, msg: `Searching...`})
}

App.empty_input = () => {
  return DOM.el(`#chat_input`).value.trim() === ``
}

App.check_prev_cmd = (msg) => {
  return (msg === `/prev`) && App.prev_cmd
}

App.setup_chat = () => {
  let input = DOM.el(`#chat_input`)

  // Clicking the read-only chat bar while spectating opens Launch; ignore stray focus (e.g. Tab)
  DOM.ev(input, `click`, () => {
    if (!App.joined) {
      input.blur()
      App.launch_game()
    }
  })

  DOM.ev(input, `focus`, () => {
    if (!App.joined) {
      input.blur()
      return
    }

    App.reset_arrows()
  })

  DOM.ev(input, `input`, () => {
    App.update_mention_menu()
  })

  DOM.ev(input, `click`, () => {
    App.update_mention_menu()
  })

  DOM.ev(input, `select`, () => {
    App.update_mention_menu()
  })

  DOM.ev(input, `keyup`, (e) => {
    if ([`ArrowLeft`, `ArrowRight`, `Home`, `End`].includes(e.key)) {
      App.update_mention_menu()
    }
  })

  DOM.ev(input, `blur`, () => {
    App.close_mention_menu()
  })

  // Keep clicks on the dropdown header or scrollbar from blurring #chat_input and closing the menu
  let mention_menu = DOM.el(`#chat_mention_menu`)

  if (mention_menu) {
    DOM.ev(mention_menu, `mousedown`, (e) => {
      e.preventDefault()
    })
  }

  DOM.ev(`#chat_tab_global`, `click`, () => {
    App.show_global_chat()
  })

  DOM.ev(`#chat_tab_local`, `click`, () => {
    if (!App.joined) {
      return
    }

    App.show_local_chat()
  })

  App.default_placeholder()
  App.show_global_chat()
}

App.set_placeholder = (text) => {
  DOM.el(`#chat_input`).placeholder = text
}

App.default_placeholder = () => {
  DOM.el(`#chat_input`).placeholder = `Message or command`
}

// Player messages (not system notices) light an unread dot on the tab when it isn't open
App.on_player_chat_msg = (data, mode) => {
  let args = {msg: data.msg, uname: data.username}

  if (mode === `local`) {
    App.local_chat_msg(args)
  }
  else {
    App.chat_msg(args)
  }

  if ((App.chat_mode === mode) || (data.username === App.ship?.username)) {
    return
  }

  let tab = DOM.el(`#chat_tab_${mode}`)
  tab.classList.add(`unread`)

  if (App.msg_mentions_self(data.msg)) {
    tab.classList.add(`mentioned`)
  }
}

App.show_global_chat = () => {
  DOM.show(`#chat_area_parent`)
  DOM.hide(`#local_chat_area_parent`)
  App.goto_bottom()
  App.chat_mode = `global`
  App.update_chat_tabs()
}

App.show_local_chat = () => {
  DOM.hide(`#chat_area_parent`)
  DOM.show(`#local_chat_area_parent`)
  App.goto_bottom()
  App.chat_mode = `local`
  App.update_chat_tabs()
}

// Highlight the open tab, opening a tab also clears its unread dot
App.update_chat_tabs = () => {
  for (let mode of [`global`, `local`]) {
    let tab = DOM.el(`#chat_tab_${mode}`)
    let selected = App.chat_mode === mode
    tab.classList.toggle(`selected`, selected)

    if (selected) {
      tab.classList.remove(`unread`, `mentioned`)
    }
  }
}

App.cycle_chat = () => {
  if (App.chat_mode === `local`) {
    App.show_global_chat()
  }
  else {
    App.show_local_chat()
  }
}