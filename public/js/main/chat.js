App.send_to_chat = () => {
  let input = DOM.el(`#chat_input`)
  let msg = App.clean_string(input.value)
  input.value = ``
  input.focus()
  App.check_chat(msg)
}

App.check_chat = (msg) => {
  App.chat_command_checks = [
    App.check_img_command,
    App.check_yt_command,
    App.check_afk_cmd,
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

App.chat_urlize = (container, msg) => {
  let url_regex = /https?:\/\/[^\s"'<>]+|(?<!\S)(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}(?:\/[^\s"'<>]*)?/g
  let last_index = 0
  let match

  while ((match = url_regex.exec(msg)) !== null) {
    if (match.index > last_index) {
      container.append(document.createTextNode(msg.slice(last_index, match.index)))
    }

    let raw = match[0]
    let href = raw.startsWith(`http://`) || raw.startsWith(`https://`) ? raw : `https://${raw}`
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

    last_index = url_regex.lastIndex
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
  let id_msg = `${args.msg} - ${args.uname}`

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
  let id_msg = `${args.msg} - ${args.uname}`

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
  return (msg.length > 0) && (msg.length < max)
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

    DOM.ev(uc, `click`, () => {
      App.show_ship_stats(args.uname)
    })

    let ship = App.get_ship_by_username(args.uname)

    if (ship !== App.ship) {
      if (ship && ship.visible) {
        uc.classList.add(`visible`)
      }
      else {
        uc.classList.add(`invisible`)
      }
    }

    let colons = DOM.create(`span`, ``, `chat_username_colons`)
    colons.textContent = `: `

    ucont.append(uc)
    ucont.append(colons)
    content_container.append(ucont)
  }

  let mc = DOM.create(`span`, `chat_message`)
  App.chat_urlize(mc, App.clean_string(args.msg))
  content_container.append(mc)

  el.append(content_container)

  let counter = DOM.create(`div`, `chat_counter`)
  counter.textContent = ``
  el.append(counter)

  return el
}

App.on_kicked = () => {
  App.chat_msg({icon: `😭`, msg: `You were disconnected`})
  DOM.el(`#canvas_container`).classList.add(`kicked`)
}

App.intro_msg = (msg) => {
  let icon = `👨🏻‍🚀`
  App.chat_msg({icon, msg})
}

App.show_intro = () => {
  App.intro_msg(`Place an image on the map (visible to everyone) with "img something" or by pasting an image url`)
  App.intro_msg(`Images can also be drag and dropped from your computer`)
  App.intro_msg(`Play a youtube song (for everyone) by searching it with "yt name of song", or pasting a youtube url`)
  App.intro_msg(`Upgrade your ship by destroying other players`)
  App.intro_msg(`Go to the Safe Zone in the center to avoid damage`)
  App.intro_msg(`The green dots on the minimap represent images`)
  App.intro_msg(`The white dots on the minimap represent warps`)
  App.intro_msg(`Press and hold Shift to get a speed boost at the detriment of health`)
  App.intro_msg(`Health regens over time. It regens faster at the Safe Zone`)
  App.intro_msg(`There are warps moving around the map that can be used or destroyed`)
  App.intro_msg(`The Safe Zone can be locked and unlocked with lasers`)
  App.intro_msg(`Red image = Health Upgrade | Green image = Laser Change | Blue image = Speed Upgrade`)
  App.intro_msg(`Drag to move the camera around`)
  App.intro_msg(`Mousewheel changes the zoom`)
  App.intro_msg(`Middle Click resets camera`)
  App.intro_msg(`Press and hold Enter to self-destruct when you're low on health`)
  App.intro_msg(`Move with the arrow keys (Up/Down Left/Right)`)
  App.intro_msg(`Shoot with spacebar. (Hold to fire a charged laser)`)
}

App.clear_chat_input = () => {
  DOM.el(`#chat_input`).value = ``
}

App.searching = () => {
  App.chat_msg({icon: `🌎`, msg: `Searching...`})
}

App.empty_input = () => {
  return DOM.el(`#chat_input`).value.trim() === ``
}

App.uploading = () => {
  App.chat_msg({icon: `📤`, msg: `Uploading...`})
}

App.check_prev_cmd = (msg) => {
  return (msg === `/prev`) && App.prev_cmd
}

App.setup_chat = () => {
  DOM.ev(`#chat_input`, `focus`, () => {
    App.reset_arrows()
  })

  DOM.ev(`#chat_picker_global`, `click`, () => {
    App.show_global_chat()
  })

  DOM.ev(`#chat_picker_local`, `click`, () => {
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

App.show_global_chat = () => {
  DOM.show(`#chat_area_parent`)
  DOM.hide(`#local_chat_area_parent`)
  DOM.el(`#chat_picker_global`).classList.add(`selected`)
  DOM.el(`#chat_picker_local`).classList.remove(`selected`)
  App.goto_bottom()
  App.chat_mode = `global`
}

App.show_local_chat = () => {
  DOM.hide(`#chat_area_parent`)
  DOM.show(`#local_chat_area_parent`)
  DOM.el(`#chat_picker_global`).classList.remove(`selected`)
  DOM.el(`#chat_picker_local`).classList.add(`selected`)
  App.goto_bottom()
  App.chat_mode = `local`
}

App.cycle_chat = () => {
  if (App.chat_mode === `local`) {
    App.show_global_chat()
  }
  else {
    App.show_local_chat()
  }
}