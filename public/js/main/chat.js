App.send_to_chat = () => {
  if (!App.joined) {
    return
  }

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

App.chat_urlize = (container, msg) => {
  let last_index = 0
  let match
  URLIZE_REGEX.lastIndex = 0

  while ((match = URLIZE_REGEX.exec(msg)) !== null) {
    if (match.index > last_index) {
      container.append(document.createTextNode(msg.slice(last_index, match.index)))
    }

    let raw = match[0]
    last_index = URLIZE_REGEX.lastIndex
    let has_scheme = raw.startsWith(`http://`) || raw.startsWith(`https://`)

    // An image on the map, by its file name
    let image = has_scheme ? null : App.images.find(img => img.name === raw)

    if (image) {
      container.append(App.image_name_link(image, raw))
      continue
    }

    // Other file names aren't domains, keep them as text
    if (!has_scheme && FILE_EXT_REGEX.test(raw.split(`/`)[0])) {
      container.append(document.createTextNode(raw))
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
      let link = DOM.create(`a`, `chat`)
      link.target = `_blank`
      link.rel = `noopener noreferrer`
      link.href = safe_url
      link.textContent = raw
      container.append(link)
    }
    else {
      container.append(document.createTextNode(raw))
    }
  }

  if (last_index < msg.length) {
    container.append(document.createTextNode(msg.slice(last_index)))
  }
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

  // System messages can be a list of text and {uname} parts so player names get their tint
  if (Array.isArray(args.msg)) {
    App.append_msg_parts(mc, args.msg)
  }
  else {
    App.chat_urlize(mc, App.clean_string(args.msg))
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

App.on_kicked = () => {
  App.kicked = true

  if (App.close_board) {
    App.close_board()
  }

  App.chat_msg({icon: `😭`, msg: `You were disconnected`})
  DOM.el(`#canvas_container`).classList.add(`kicked`)
}

// Our ship was taken over by a reconnect from another tab or window of this browser
App.on_replaced = () => {
  App.kicked = true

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
  `Tab switches between Global and Local chat. "afk" toggles AFK mode, "board" opens the anonymous text board`,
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
  DOM.el(`#chat_input`).value = ``
  App.input_history_index = -1
  App.input_history_draft = ``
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

  DOM.el(`#chat_tab_${mode}`).classList.add(`unread`)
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
      tab.classList.remove(`unread`)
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