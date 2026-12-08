// NeedContext v13.0

// Main object
const NeedContext = {}
NeedContext.created = false
NeedContext.initialized = false
NeedContext.args = {}

// Overridable function to perform after show
NeedContext.after_show = () => {}

// Overridable function to perform after hide
NeedContext.after_hide = () => {}

// Minimum menu width and height
NeedContext.min_width = `25px`
NeedContext.min_height = `25px`
NeedContext.back_icon = `⬅️`
NeedContext.back_text = `Back`
NeedContext.clear_text = `Clear`
NeedContext.item_sep = `4px`
NeedContext.layers = {}
NeedContext.level = 0
NeedContext.gap = `0.5rem`
NeedContext.side_padding = `0.5rem`
NeedContext.compact_padding = `0.3rem`
NeedContext.center_top = 20
NeedContext.dragging = false
NeedContext.autohide_delay = 500
NeedContext.autohide_threshold = 5
NeedContext.autoclick_delay = 500
NeedContext.autoclick_lock = 0
NeedContext.autoclick_lock_amount = 2

// Set defaults
NeedContext.set_defaults = () => {
  NeedContext.open = false
  NeedContext.mousedown = false
  NeedContext.first_mousedown = false
  NeedContext.keydown = false
  NeedContext.filtered = false
  NeedContext.last_x = 0
  NeedContext.last_y = 0
  NeedContext.level = 0
  NeedContext.index = undefined
  NeedContext.layers = {}
  NeedContext.args = {}
  NeedContext.mouse_activity = {}
  NeedContext.autohide_enabled = false
  NeedContext.dragging = false
  NeedContext.dragged_item = undefined
  NeedContext.dragged_index = -1
  NeedContext.autoclick_lock = 0
  NeedContext.open_event = undefined
  NeedContext.reset_debouncers()
}

// Clear the filter
NeedContext.clear_filter = () => {
  if (!NeedContext.created) {
    return
  }

  NeedContext.filter.value = ``
  NeedContext.do_filter()
  NeedContext.filter.focus({preventScroll: true})
}

// Filter from keyboard input
NeedContext.do_filter = () => {
  if (!NeedContext.created) {
    return
  }

  let value = NeedContext.filter.value
  let cleaned = NeedContext.remove_spaces_2(value).toLowerCase()
  let colons = cleaned.includes(`:`)
  let hyphens = cleaned.includes(`-`)
  let selected = false

  for (let el of NeedContext.container.querySelectorAll(`.needcontext-separator`)) {
    if (cleaned) {
      el.classList.add(`needcontext-hidden`)
    }
    else {
      el.classList.remove(`needcontext-hidden`)
    }
  }

  let chars = cleaned.split(``)

  for (let el of NeedContext.container.querySelectorAll(`.needcontext-normal`)) {
    let text_el = el.querySelector(`.needcontext-text`)
    let text = text_el ? text_el.textContent.toLowerCase() : ``
    text = NeedContext.remove_spaces_2(text)

    if (!hyphens) {
      text = text.replace(/-/g, ``)
    }

    if (!colons) {
      text = text.replace(/:/g, ``)
    }

    if (chars.every(char => text.includes(char))) {
      el.classList.remove(`needcontext-hidden`)

      if (!selected) {
        NeedContext.select_item(parseInt(el.dataset.index))
        selected = true
      }
    }
    else {
      el.classList.add(`needcontext-hidden`)
    }
  }

  if (!selected) {
    NeedContext.select_item(undefined)
  }

  let back = NeedContext.container.querySelector(`#needcontext-back`)
  let clear = NeedContext.container.querySelector(`#needcontext-clear`)
  NeedContext.filtered = cleaned !== ``

  if (clear) {
    if (NeedContext.filtered) {
      let text = NeedContext.container.querySelector(`#needcontext-clear-text`)

      if (text) {
        text.textContent = value.trim()
      }

      clear.classList.remove(`needcontext-hidden`)

      if (back) {
        back.classList.add(`needcontext-hidden`)
      }
    }
    else {
      clear.classList.add(`needcontext-hidden`)

      if (back) {
        back.classList.remove(`needcontext-hidden`)
      }
    }
  }

  NeedContext.scroll_to_selected()
}

// Fill arg objects
NeedContext.def_args = (def, args) => {
  for (let key in def) {
    if ((args[key] === undefined) && (def[key] !== undefined)) {
      args[key] = def[key]
    }
  }
}

// Show the menu
NeedContext.show = (raw_args = {}) => {
  let args = Object.assign({}, raw_args)

  let def_args = {
    root: true,
    expand: false,
    picker_mode: false,
    margin: 0,
    compact: false,
    autohide: false,
    autoclick: false,
  }

  NeedContext.def_args(def_args, args)

  if (!args.items || !args.items.length) {
    return
  }

  let has_normal = args.items.some(x => {
    if (args.from_back && x.removed) {
      return false
    }

    if (args.compact && !x.icon) {
      return false
    }

    return !x.separator
  })

  if (!has_normal) {
    return
  }

  if (!NeedContext.initialized) {
    NeedContext.init()
  }

  NeedContext.reset_debouncers()

  if (!NeedContext.created) {
    NeedContext.create()
  }

  // Save a clean copy of the layer args before coordinates are clamped
  let layer_args = Object.assign({}, args)
  delete layer_args.from_back

  if (args.e && (args.e.clientX !== undefined) && (args.e.clientY !== undefined)) {
    args.x = args.e.clientX
    args.y = args.e.clientY
  }
  else if (args.element) {
    let rect = args.element.getBoundingClientRect()
    args.x = rect.left
    args.y = rect.top + args.margin
  }

  if (args.root && !args.from_back) {
    NeedContext.level = 0
    NeedContext.layers = {}
    NeedContext.first_mousedown = false
    NeedContext.mousedown = false
    NeedContext.keydown = false
    NeedContext.autohide_enabled = false
    NeedContext.mouse_activity = {}
    NeedContext.autoclick_lock = 0
    NeedContext.open_event = args.e
  }

  let center = (args.x === undefined) || (args.y === undefined)
  args.items = args.items.slice(0)
  let index = 0
  let c = NeedContext.container

  c.innerHTML = ``
  c.style.left = `unset`
  c.style.top = `unset`
  c.style.transform = `unset`
  c.style.minWidth = `unset`
  c.style.minHeight = `unset`

  if (args.title && !args.compact) {
    let title = document.createElement(`div`)
    title.id = `needcontext-title`

    if (args.title_icon) {
      let icon = document.createElement(`div`)
      icon.classList.add(`needcontext-title-icon`)
      icon.append(args.title_icon)
      title.append(icon)
    }

    let text = document.createElement(`div`)
    text.textContent = args.title.trim()
    title.append(text)
    c.append(title)

    if (args.title_number) {
      let number = document.createElement(`div`)
      number.classList.add(`needcontext-title-number`)
      title.append(number)
    }

    c.classList.add(`with_title`)
    c.classList.remove(`without_title`)
  }
  else {
    c.classList.remove(`with_title`)
    c.classList.add(`without_title`)
  }

  if (!args.root) {
    c.append(NeedContext.back_button(args))
  }

  c.append(NeedContext.clear_button())
  let normal_items = []

  if (args.compact) {
    c.classList.add(`needcontext-compact`)
  }
  else {
    c.classList.remove(`needcontext-compact`)
  }

  for (let item of args.items) {
    if (args.from_back && item.removed) {
      continue
    }

    if (args.compact && !item.icon) {
      continue
    }

    let el = document.createElement(`div`)
    el.classList.add(`needcontext-item`)

    if (item.separator) {
      el.classList.add(`needcontext-separator`)
    }
    else {
      el.classList.add(`needcontext-normal`)

      if (item.highlight) {
        el.classList.add(`needcontext-highlight`)
      }

      if (item.image) {
        let image = document.createElement(`img`)
        image.loading = `lazy`
        image.draggable = false

        image.addEventListener(`error`, (e) => {
          e.target.classList.add(`needcontext-hidden`)
        })

        image.classList.add(`needcontext-image`)
        image.src = item.image
        el.append(image)
      }

      if (item.icon) {
        let icon = document.createElement(`div`)
        icon.classList.add(`needcontext-icon`)

        if (item.icon_action) {
          icon.addEventListener(`click`, (e) => {
            item.icon_action(e, icon)
          })
        }

        icon.append(item.icon)
        el.append(icon)
      }

      if (item.text) {
        let text = document.createElement(`div`)
        text.classList.add(`needcontext-text`)
        text.textContent = item.text.trim()
        el.append(text)
      }

      if (args.compact) {
        let titles = [item.text, item.info].filter(Boolean)
        el.title = titles.join(` - `)
      }
      else if (item.info) {
        el.title = item.info.trim()
      }

      if (item.bold) {
        el.classList.add(`needcontext-bold`)
      }

      if (item.direct_action) {
        el.addEventListener(`click`, (e) => {
          if (!NeedContext.open || e.shiftKey || e.ctrlKey || e.altKey) {
            return
          }

          if (e.target && e.target.closest && e.target.closest(`.needcontext-icon`) && item.icon_action) {
            return
          }

          NeedContext.hide(e)
          item.direct_action(e)
        })
      }

      el.dataset.index = index
      item.index = index

      el.addEventListener(`mousemove`, () => {
        let index = parseInt(el.dataset.index)

        if (NeedContext.index !== index) {
          NeedContext.select_item(index)
        }
      })

      if (args.from_back && item.picked) {
        el.classList.add(`needcontext-picked`)
      }

      index += 1
      normal_items.push(item)
    }

    if (args.on_drag) {
      el.draggable = true
    }

    item.element = el

    if (!args.from_back) {
      item.picked = false
      item.removed = false
    }

    c.append(el)
  }

  let selected_index = args.index

  if (selected_index === undefined) {
    for (let [i, item] of normal_items.entries()) {
      if (item.selected) {
        selected_index = i
        break
      }
    }
  }

  if ((selected_index === undefined) || Number.isNaN(selected_index)) {
    selected_index = 0
  }

  selected_index = Math.max(0, Math.min(selected_index, normal_items.length - 1))

  NeedContext.layers[NeedContext.level] = {
    args: layer_args,
    root: args.root,
    items: args.items,
    normal_items,
    last_index: selected_index,
    x: layer_args.x,
    y: layer_args.y,
  }

  if (args.root && !args.from_back) {
    NeedContext.args = layer_args
  }

  if (args.expand && args.element) {
    c.style.minWidth = `${args.element.clientWidth}px`
  }
  else {
    c.style.minWidth = NeedContext.min_width
  }

  c.style.minHeight = NeedContext.min_height
  NeedContext.main.classList.remove(`needcontext-hidden`)
  NeedContext.update_title()

  let pad = 5

  if (center) {
    c.style.left = `50%`
    c.style.transform = `translateX(-50%)`
    args.y = NeedContext.center_top
  }

  if (args.y < pad) {
    args.y = pad
  }

  if (((args.y + c.offsetHeight) + pad) > window.innerHeight) {
    let diff = Math.abs((args.y + c.offsetHeight) - window.innerHeight)
    args.y -= diff + pad
  }

  args.y = Math.max(args.y, 0)
  c.style.top = `${args.y}px`
  NeedContext.last_y = args.y

  if (!center) {
    if (args.x < pad) {
      args.x = pad
    }

    if (((args.x + c.offsetWidth) + pad) > window.innerWidth) {
      let diff = Math.abs((args.x + c.offsetWidth) - window.innerWidth)
      args.x -= diff + pad
    }

    args.x = Math.max(args.x, 0)
    c.style.left = `${args.x}px`
    c.style.transform = `unset`
    NeedContext.last_x = args.x
  }
  else {
    NeedContext.last_x = undefined
  }

  NeedContext.filter.value = ``
  NeedContext.filter.focus({preventScroll: true})
  NeedContext.filtered = false
  NeedContext.select_item(selected_index)
  NeedContext.scroll_to_selected()
  NeedContext.open = true
  NeedContext.after_show()
}

// Hide the menu
NeedContext.hide = (e) => {
  if (NeedContext.open) {
    let after_hide = NeedContext.args && NeedContext.args.after_hide
    NeedContext.main.classList.add(`needcontext-hidden`)
    NeedContext.set_defaults()
    NeedContext.after_hide()

    if (after_hide) {
      after_hide(e)
    }
  }
}

// Select an item by index
NeedContext.select_item = (index) => {
  if (!NeedContext.created) {
    return
  }

  let els = Array.from(NeedContext.container.querySelectorAll(`.needcontext-normal`))

  for (let el of els) {
    let i = parseInt(el.dataset.index)

    if (i === index) {
      el.classList.add(`needcontext-item-selected`)
    }
    else {
      el.classList.remove(`needcontext-item-selected`)
    }
  }

  NeedContext.index = index
}

NeedContext.scroll_to_selected = (block = `center`) => {
  if (!NeedContext.created) {
    return
  }

  let el = NeedContext.container.querySelector(`.needcontext-item-selected`)

  if (el) {
    el.scrollIntoView({block})
  }
}

// Select an item above or below
NeedContext.select_next = (direction = `down`, bounce = false) => {
  let layer = NeedContext.get_layer()

  if (!layer) {
    return
  }

  let waypoint = false
  let first_visible
  let items = layer.normal_items.slice(0)
  items = items.filter(x => !x.removed)

  if (direction === `up`) {
    items.reverse()
  }

  for (let item of items) {
    if (!NeedContext.is_visible(item.element)) {
      continue
    }

    if (first_visible === undefined) {
      first_visible = item.index
    }

    if (waypoint) {
      NeedContext.select_item(item.index)
      NeedContext.scroll_to_selected(`nearest`)
      return
    }

    if (item.index === NeedContext.index) {
      waypoint = true
    }
  }

  if (!bounce) {
    NeedContext.select_item(first_visible)
    NeedContext.scroll_to_selected(`nearest`)
    return true
  }

  NeedContext.select_next(`up`)
}

// Do the selected action
NeedContext.select_action = (e, index = NeedContext.index, mode = `mouse`) => {
  let target_el = (e && e.target && e.target.closest) ? e.target : undefined

  if (mode === `mouse`) {
    if (!target_el || !target_el.closest(`.needcontext-normal`)) {
      return
    }
  }

  let layer = NeedContext.get_layer()

  if (!layer) {
    return
  }

  let item = layer.normal_items[index]

  if (!item || item.removed) {
    return
  }

  if (item.element && !NeedContext.is_visible(item.element)) {
    return
  }

  if ((mode === `mouse`) && (e.button === 0) && target_el.closest(`.needcontext-icon`) && item.icon_action) {
    return
  }

  let x = NeedContext.last_x
  let y = NeedContext.last_y

  let show_below = (items) => {
    layer.last_index = index
    NeedContext.level += 1

    if (e && (e.clientY !== undefined)) {
      y = e.clientY
    }

    let args = {x, y, items, root: false}
    NeedContext.fill_args(args)
    NeedContext.show(args)
  }

  let do_items = (items) => {
    if (!items || !items.length) {
      return
    }

    if ((items.length === 1) && items[0].direct && items[0].action) {
      NeedContext.action(items[0], e)
    }
    else {
      let has_normal = items.some(x => !x.separator && (!NeedContext.args.compact || x.icon))

      if (!has_normal) {
        return
      }

      show_below(items)
    }
  }

  async function check_item() {
    if (item.action) {
      NeedContext.action(item, e)
      return
    }
    else if ((mode === `keyboard`) && item.direct_action) {
      NeedContext.hide(e)
      item.direct_action(e)
      return
    }
    else if (item.items) {
      do_items(item.items)
    }
    else if (item.get_items) {
      let current_level = NeedContext.level
      let items = await item.get_items()

      if (!NeedContext.open || (NeedContext.level !== current_level) || (NeedContext.get_layer() !== layer)) {
        return
      }

      do_items(items)
    }
  }

  let check_modifiers = () => {
    if (e && e.shiftKey) {
      if (item.shift_action) {
        NeedContext.shift_action(item, e)
      }

      return true
    }
    else if (e && e.ctrlKey) {
      if (item.ctrl_action) {
        NeedContext.ctrl_action(item, e)
      }

      return true
    }
    else if (e && e.altKey) {
      if (item.alt_action) {
        NeedContext.alt_action(item, e)
      }

      return true
    }

    return false
  }

  if (mode === `keyboard`) {
    if (!check_modifiers()) {
      check_item()
    }

    return
  }

  if (e.button === 0) {
    if (!check_modifiers()) {
      check_item()
    }
  }
  else if (e.button === 1) {
    if (item.middle_action) {
      NeedContext.middle_action(item, e)
    }
  }
  else if (e.button === 2) {
    if (item.context_action) {
      NeedContext.context_action(item, e)
    }
  }
}

// Check if item is hidden
NeedContext.is_visible = (el) => {
  return !el.classList.contains(`needcontext-hidden`)
}

// Remove all spaces from text
NeedContext.remove_spaces = (text) => {
  return text.replace(/[\s-]+/g, ``)
}

// Remove all spaces from text (without -)
NeedContext.remove_spaces_2 = (text) => {
  return text.replace(/\s+/g, ``)
}

// Prepare css and events
NeedContext.init = () => {
  if (NeedContext.initialized) {
    return
  }

  NeedContext.initialized = true
  let style = document.createElement(`style`)

  let css = `
    #needcontext-main {
      position: fixed;
      z-index: 999999999;
      width: 100%;
      height: 100%;
      top: 0;
      left: 0;
    }

    .needcontext-hidden {
      display: none !important;
    }

    #needcontext-container {
      z-index: 2;
      position: absolute;
      background-color: white;
      color: black;
      font-size: 16px;
      font-family: sans-serif;
      display: flex;
      flex-direction: column;
      user-select: none;
      border: 1px solid #2B2F39;
      border-radius: 5px;
      padding-bottom: 5px;
      max-height: 80vh;
      overflow-y: auto;
      overflow-x: hidden;
      text-align: left;
      max-width: 98%;
    }

    #needcontext-container.needcontext-compact {
      flex-direction: row;
      flex-wrap: wrap;
      padding-left: ${NeedContext.compact_padding};
      padding-right: ${NeedContext.compact_padding};
    }

    .needcontext-compact .needcontext-text {
      display: none;
    }

    .needcontext-compact .needcontext-separator {
      display: none;
    }

    #needcontext-container.without_title {
      padding-top: 5px;
    }

    #needcontext-title {
      font-weight: bold;
      padding-left: ${NeedContext.side_padding};
      padding-right: ${NeedContext.side_padding};
      background-color: rgba(67, 220, 255, 0.47);
      padding-top: 4px;
      padding-bottom: 4px;
      margin-bottom: 2px;
      display: flex;
      flex-direction: row;
      gap: ${NeedContext.gap};
      align-items: center;
      justify-content: flex-start;
    }

    #needcontext-filter {
      opacity: 0;
      position: fixed;
      top: 0;
      left: 0;
      width: 1px;
      height: 1px;
      padding: 0;
      border: 0;
      pointer-events: none;
    }

    .needcontext-item {
      white-space: nowrap;
      display: flex;
      flex-direction: row;
      align-items: center;
      gap: ${NeedContext.gap};
    }

    .needcontext-normal {
      padding-left: ${NeedContext.side_padding};
      padding-right: ${NeedContext.side_padding};
      padding-top: ${NeedContext.item_sep};
      padding-bottom: ${NeedContext.item_sep};
      cursor: pointer;
    }

    .needcontext-highlight {
      border: 1px solid currentColor !important;
      border-radius: 10px;
    }

    .needcontext-picked .needcontext-text {
      text-decoration: line-through;
      opacity: 0.7;
    }

    .needcontext-button {
      padding-left: ${NeedContext.side_padding};
      padding-right: ${NeedContext.side_padding};
      padding-top: ${NeedContext.item_sep};
      padding-bottom: ${NeedContext.item_sep};
      display: flex;
      flex-direction: row;
      align-items: center;
      gap: ${NeedContext.gap};
      cursor: pointer;
    }

    .needcontext-button:hover {
      text-shadow: 0 0 1rem currentColor;
    }

    .needcontext-separator {
      border-top: 1px solid currentColor;
      margin-left: ${NeedContext.side_padding};
      margin-right: ${NeedContext.side_padding};
      margin-top: ${NeedContext.item_sep};
      margin-bottom: ${NeedContext.item_sep};
      opacity: 0.7;
    }

    .needcontext-item-selected {
      background-color: rgba(0, 0, 0, 0.18);
    }

    .needcontext-icon {
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .needcontext-image {
      width: 1.11rem;
      height: 1.11rem;
      object-fit: contain;
      margin-right: 0.1rem;
    }

    .needcontext-bold {
      font-weight: bold;
    }
  `

  style.innerText = css
  document.head.appendChild(style)

  document.addEventListener(`mousedown`, (e) => {
    if (!NeedContext.open || !e.target || (e === NeedContext.open_event)) {
      return
    }

    NeedContext.first_mousedown = true

    if (e.target.closest && e.target.closest(`#needcontext-container`)) {
      NeedContext.mousedown = true

      if ((e.button === 1) && e.target.closest(`.needcontext-normal`)) {
        e.preventDefault()
      }
    }
  })

  document.addEventListener(`mouseup`, (e) => {
    if (!NeedContext.open || !e.target) {
      return
    }

    let target_el = e.target.closest ? e.target : undefined

    if (!target_el || !target_el.closest(`#needcontext-container`)) {
      if (NeedContext.first_mousedown) {
        NeedContext.dismiss(e)
      }
    }
    else if (target_el.closest(`.needcontext-back`)) {
      if (e.button === 0) {
        NeedContext.go_back()
      }
    }
    else if (target_el.closest(`.needcontext-clear`)) {
      if (e.button === 0) {
        NeedContext.clear_filter()
      }
    }
    else if (NeedContext.mousedown) {
      NeedContext.select_action(e)
    }

    NeedContext.mousedown = false
  })

  document.addEventListener(`mousemove`, (e) => {
    if (!NeedContext.open || !e.target) {
      return
    }

    NeedContext.check_mouse_range(e)
    NeedContext.check_auto_funcs(e)

    if (NeedContext.autoclick_lock > 0) {
      NeedContext.autoclick_lock -= 1
    }
  })

  document.addEventListener(`mouseover`, (e) => {
    if (!NeedContext.open || !e.target) {
      return
    }

    NeedContext.check_mouse_range(e)
    NeedContext.check_auto_funcs(e)
  })

  document.documentElement.addEventListener(`mouseleave`, (e) => {
    if (!NeedContext.open) {
      return
    }

    if (NeedContext.autoclick_debouncer) {
      NeedContext.autoclick_debouncer.cancel()
    }

    if (NeedContext.args.autohide) {
      NeedContext.autohide_debouncer.call_2(e)
    }
  })

  document.addEventListener(`keydown`, (e) => {
    if (!NeedContext.open) {
      return
    }

    NeedContext.keydown = true

    if (NeedContext.autoclick_debouncer) {
      NeedContext.autoclick_debouncer.cancel()
    }

    if ([`ArrowUp`, `ArrowLeft`].includes(e.key)) {
      NeedContext.select_next(`up`)
      e.preventDefault()
    }
    else if ([`ArrowDown`, `ArrowRight`].includes(e.key)) {
      NeedContext.select_next()
      e.preventDefault()
    }
    else if (e.key === `Backspace`) {
      if (!NeedContext.filtered) {
        NeedContext.go_back()
        e.preventDefault()
      }
      else if (document.activeElement !== NeedContext.filter) {
        NeedContext.filter.focus({preventScroll: true})
      }
    }
    else if (!e.ctrlKey && !e.altKey && !e.metaKey && (e.key.length === 1)) {
      if (document.activeElement !== NeedContext.filter) {
        NeedContext.filter.focus({preventScroll: true})
      }
    }
  })

  document.addEventListener(`keyup`, (e) => {
    if (!NeedContext.open) {
      return
    }

    if (!NeedContext.keydown) {
      return
    }

    if ([`Shift`, `Control`, `Alt`, `Meta`].includes(e.key)) {
      return
    }

    NeedContext.keydown = false

    if (e.key === `Escape`) {
      NeedContext.dismiss(e)
      e.preventDefault()
    }
    else if (e.key === `Enter`) {
      NeedContext.select_action(e, undefined, `keyboard`)
      e.preventDefault()
    }
  })

  NeedContext.start_autohide()
  NeedContext.start_autoclick()
  NeedContext.set_defaults()
}

// Create elements
NeedContext.create = () => {
  NeedContext.main = document.createElement(`div`)
  NeedContext.main.id = `needcontext-main`
  NeedContext.main.classList.add(`needcontext-hidden`)
  NeedContext.container = document.createElement(`div`)
  NeedContext.container.id = `needcontext-container`
  NeedContext.filter = document.createElement(`input`)
  NeedContext.filter.id = `needcontext-filter`
  NeedContext.filter.type = `text`
  NeedContext.filter.autocomplete = `off`
  NeedContext.filter.spellcheck = false
  NeedContext.filter.placeholder = `Filter`

  NeedContext.filter.addEventListener(`input`, (e) => {
    NeedContext.do_filter()
  })

  NeedContext.main.addEventListener(`contextmenu`, (e) => {
    e.preventDefault()
  })

  NeedContext.container.addEventListener(`dragstart`, (e) => {
    NeedContext.dragstart_action(e)
  })

  NeedContext.container.addEventListener(`dragover`, (e) => {
    if (NeedContext.dragging) {
      e.preventDefault()
    }
  })

  NeedContext.container.addEventListener(`dragenter`, (e) => {
    if (NeedContext.dragging) {
      e.preventDefault()
      NeedContext.dragenter_action(e)
    }
  })

  NeedContext.container.addEventListener(`dragend`, (e) => {
    if (NeedContext.dragging) {
      NeedContext.dragging = false
      NeedContext.dragend_action(e)
    }
  })

  NeedContext.main.append(NeedContext.filter)
  NeedContext.main.append(NeedContext.container)
  document.body.appendChild(NeedContext.main)
  NeedContext.created = true
}

// Drag start
NeedContext.dragstart_action = (e) => {
  let layer = NeedContext.get_layer()

  if (!layer || !layer.args.on_drag) {
    return
  }

  let target = (e.target && e.target.closest) ? e.target.closest(`.needcontext-item`) : undefined

  if (!target || !target.draggable) {
    return
  }

  NeedContext.dragging = true
  NeedContext.dragged_item = target
  let list = NeedContext.container
  let items = Array.from(list.querySelectorAll(`.needcontext-item`))
  NeedContext.dragged_index = items.indexOf(target)
}

// Drag enter
NeedContext.dragenter_action = (e) => {
  let dragged = NeedContext.dragged_item
  let target = (e.target && e.target.closest) ? e.target.closest(`.needcontext-item`) : undefined

  if (!dragged || !target || (dragged === target)) {
    return
  }

  let list = NeedContext.container
  let items = Array.from(list.querySelectorAll(`.needcontext-item`))
  let index_dragged = items.indexOf(dragged)
  let index_target = items.indexOf(target)

  if ((index_dragged < 0) || (index_target < 0)) {
    return
  }

  if (index_dragged < index_target) {
    list.insertBefore(dragged, target.nextSibling)
  }
  else {
    list.insertBefore(dragged, target)
  }

  let normals = Array.from(list.querySelectorAll(`.needcontext-normal`))

  for (let [i, el] of normals.entries()) {
    el.dataset.index = i
  }

  let new_index_dragged = normals.indexOf(dragged)

  if (new_index_dragged >= 0) {
    NeedContext.select_item(new_index_dragged)
  }
}

// Drag end
NeedContext.dragend_action = (e) => {
  let layer = NeedContext.get_layer()
  let on_drag = layer && layer.args.on_drag
  let list = NeedContext.container
  let dragged = NeedContext.dragged_item
  let start_index = NeedContext.dragged_index
  let items = Array.from(list.querySelectorAll(`.needcontext-item`))
  let index_end = items.indexOf(dragged)
  NeedContext.hide(e)

  if (on_drag && (start_index >= 0) && (index_end >= 0) && (start_index !== index_end)) {
    on_drag(start_index, index_end)
  }
}

// Current layer
NeedContext.get_layer = () => {
  return NeedContext.layers[NeedContext.level]
}

// Previous layer
NeedContext.prev_layer = () => {
  return NeedContext.layers[NeedContext.level - 1]
}

// Go back to previous layer
NeedContext.go_back = () => {
  if (NeedContext.level === 0) {
    return
  }

  let layer = NeedContext.prev_layer()

  if (!layer) {
    return
  }

  delete NeedContext.layers[NeedContext.level]
  NeedContext.level -= 1

  let args = Object.assign({}, layer.args, {
    index: layer.last_index,
    from_back: true,
  })

  NeedContext.show(args)
}

// Create back button
NeedContext.back_button = (args) => {
  let el = document.createElement(`div`)
  el.id = `needcontext-back`
  el.classList.add(`needcontext-back`)
  el.classList.add(`needcontext-button`)
  let icon = document.createElement(`div`)
  icon.append(NeedContext.back_icon)
  el.append(icon)

  if (!args.compact) {
    let text = document.createElement(`div`)
    text.textContent = NeedContext.back_text.trim()
    el.append(text)
  }

  el.title = `Shortcut: Backspace`
  return el
}

// Create clear button
NeedContext.clear_button = () => {
  let el = document.createElement(`div`)
  el.id = `needcontext-clear`
  el.classList.add(`needcontext-clear`)
  el.classList.add(`needcontext-button`)
  el.classList.add(`needcontext-hidden`)
  let icon = document.createElement(`div`)
  icon.append(NeedContext.back_icon)
  let text = document.createElement(`div`)
  text.id = `needcontext-clear-text`
  text.textContent = NeedContext.clear_text.trim()
  el.append(icon)
  el.append(text)
  el.title = `Type to filter. Click to clear`
  return el
}

// Do an action
NeedContext.action = (item, e) => {
  if (item.element) {
    if (!NeedContext.is_visible(item.element)) {
      return
    }

    if (e && e.target && e.target.closest && e.target.closest(`.needcontext-icon`)) {
      if (item.icon_action) {
        return
      }
    }
  }

  let args = NeedContext.args
  let after_action = args && args.after_action

  if (args && args.picker_mode && item.element) {
    item.element.classList.add(`needcontext-picked`)
    NeedContext.filter.focus({preventScroll: true})
    item.picked = true
    let layer = NeedContext.get_layer()
    let layer_items = layer ? layer.normal_items : []
    let all_picked = true

    for (let layer_item of layer_items) {
      if (layer_item.removed) {
        continue
      }

      if (!layer_item.picked) {
        all_picked = false
        break
      }
    }

    if (all_picked) {
      NeedContext.hide(e)
    }
  }
  else {
    NeedContext.hide(e)
  }

  item.action(e)

  if (after_action) {
    after_action(e)
  }
}

// Dismissed by clicking the overlay or Escape
NeedContext.dismiss = (e) => {
  if (!NeedContext.open) {
    return
  }

  let after_dismiss = NeedContext.args && NeedContext.args.after_dismiss
  NeedContext.hide(e)

  if (after_dismiss) {
    after_dismiss(e)
  }
}

// Shift Click action
NeedContext.shift_action = (item, e) => {
  if (item.element) {
    if (!NeedContext.is_visible(item.element)) {
      return
    }
  }

  let after_shift_action = NeedContext.args && NeedContext.args.after_shift_action
  NeedContext.hide(e)
  item.shift_action(e)

  if (after_shift_action) {
    after_shift_action(e)
  }
}

// Ctrl Click action
NeedContext.ctrl_action = (item, e) => {
  if (item.element) {
    if (!NeedContext.is_visible(item.element)) {
      return
    }
  }

  let after_ctrl_action = NeedContext.args && NeedContext.args.after_ctrl_action
  NeedContext.hide(e)
  item.ctrl_action(e)

  if (after_ctrl_action) {
    after_ctrl_action(e)
  }
}

// Alt Click action
NeedContext.alt_action = (item, e) => {
  if (item.element) {
    if (!NeedContext.is_visible(item.element)) {
      return
    }
  }

  let after_alt_action = NeedContext.args && NeedContext.args.after_alt_action
  NeedContext.hide(e)
  item.alt_action(e)

  if (after_alt_action) {
    after_alt_action(e)
  }
}

// Middle Click action
NeedContext.middle_action = (item, e) => {
  if (item.element) {
    if (!NeedContext.is_visible(item.element)) {
      return
    }
  }

  let after_middle_action = NeedContext.args && NeedContext.args.after_middle_action

  if (NeedContext.args && NeedContext.args.middle_action_remove) {
    NeedContext.remove_item(item)
  }
  else {
    NeedContext.hide(e)
  }

  item.middle_action(e)

  if (after_middle_action) {
    after_middle_action(e)
  }
}

// Context (right click) action
NeedContext.context_action = (item, e) => {
  if (item.element) {
    if (!NeedContext.is_visible(item.element)) {
      return
    }
  }

  let after_context_action = NeedContext.args && NeedContext.args.after_context_action
  NeedContext.hide(e)
  item.context_action(e)

  if (after_context_action) {
    after_context_action(e)
  }
}

// Remove an item
NeedContext.remove_item = (item) => {
  let was_selected = NeedContext.index === item.index

  if (was_selected) {
    NeedContext.select_next(`down`, true)
  }

  item.removed = true
  item.element.remove()

  if (NeedContext.index === item.index) {
    NeedContext.select_item(undefined)
  }

  NeedContext.update_title()
  NeedContext.filter.focus({preventScroll: true})
}

// Update the title
NeedContext.update_title = () => {
  if (!NeedContext.created) {
    return
  }

  let title = NeedContext.container.querySelector(`#needcontext-title`)

  if (!title) {
    return
  }

  let number = title.querySelector(`.needcontext-title-number`)

  if (!number) {
    return
  }

  let num_items = NeedContext.count_items()
  number.textContent = `(${num_items})`
}

// Count the number of items
NeedContext.count_items = () => {
  let layer = NeedContext.get_layer()

  if (!layer) {
    return 0
  }

  let items = layer.normal_items
  items = items.filter(x => !x.removed)
  items = items.filter(x => !x.fake)
  return items.length
}

// Util to create a debouncer
NeedContext.create_debouncer = (func, delay) => {
  let timer
  let obj = {}

  function clear() {
    clearTimeout(timer)
    timer = undefined
  }

  function run(...args) {
    func(...args)
  }

  obj.call = (...args) => {
    clear()

    timer = setTimeout(() => {
      timer = undefined
      run(...args)
    }, delay)
  }

  obj.call_2 = (...args) => {
    if (timer) {
      return
    }

    obj.call(...args)
  }

  obj.now = (...args) => {
    clear()
    run(...args)
  }

  obj.cancel = () => {
    clear()
  }

  return obj
}

// Reset debouncers
NeedContext.reset_debouncers = () => {
  if (NeedContext.autohide_debouncer) {
    NeedContext.autohide_debouncer.cancel()
  }

  if (NeedContext.autoclick_debouncer) {
    NeedContext.autoclick_debouncer.cancel()
  }
}

// Check auto functions
NeedContext.check_auto_funcs = (e) => {
  if (!NeedContext.open || !e.target) {
    return
  }

  let is_main = e.target.id === `needcontext-main`

  if (!is_main && NeedContext.autohide_debouncer) {
    NeedContext.autohide_debouncer.cancel()
  }

  if (NeedContext.args.autohide) {
    if (is_main && NeedContext.autohide_enabled) {
      NeedContext.autohide_debouncer.call_2(e)
    }
  }

  if (NeedContext.args.autoclick) {
    let target_el = e.target.closest ? e.target : undefined
    let item = target_el ? target_el.closest(`.needcontext-normal`) : undefined

    if (!item && target_el) {
      item = target_el.closest(`.needcontext-back`)
    }

    if (item) {
      NeedContext.autoclick_debouncer.call(item, e)
    }
    else if (NeedContext.autoclick_debouncer) {
      NeedContext.autoclick_debouncer.cancel()
    }
  }
}

// Check mouse range
NeedContext.check_mouse_range = (e) => {
  if (NeedContext.autohide_enabled) {
    return
  }

  if (e.target.id !== `needcontext-main`) {
    return
  }

  let x = e.clientX
  let y = e.clientY

  if (NeedContext.mouse_activity.initial_x === undefined) {
    NeedContext.mouse_activity.initial_x = x
    NeedContext.mouse_activity.initial_y = y
    return
  }

  let rect = NeedContext.container.getBoundingClientRect()

  function check(diff) {
    let done = diff > NeedContext.autohide_threshold

    if (done) {
      NeedContext.autohide_enabled = true
    }

    return done
  }

  if (y < rect.top) {
    if ((y < NeedContext.mouse_activity.initial_y) && (y < rect.top)) {
      let diff = rect.top - y

      if (check(diff)) {
        return
      }
    }
  }

  if (y > rect.bottom) {
    if ((y > NeedContext.mouse_activity.initial_y) && (y > rect.bottom)) {
      let diff = y - rect.bottom

      if (check(diff)) {
        return
      }
    }
  }

  if (x < rect.left) {
    if ((x < NeedContext.mouse_activity.initial_x) && (x < rect.left)) {
      let diff = rect.left - x

      if (check(diff)) {
        return
      }
    }
  }

  if (x > rect.right) {
    if ((x > NeedContext.mouse_activity.initial_x) && (x > rect.right)) {
      let diff = x - rect.right

      if (check(diff)) {
        return
      }
    }
  }
}

// Start autohide
NeedContext.start_autohide = (delay) => {
  if (NeedContext.autohide_debouncer) {
    NeedContext.autohide_debouncer.cancel()
  }

  NeedContext.autohide_debouncer = NeedContext.create_debouncer((e) => {
    NeedContext.hide(e)
  }, delay || NeedContext.autohide_delay)
}

// Start autoclick
NeedContext.start_autoclick = (delay) => {
  if (NeedContext.autoclick_debouncer) {
    NeedContext.autoclick_debouncer.cancel()
  }

  NeedContext.autoclick_debouncer = NeedContext.create_debouncer((el, e) => {
    if (!NeedContext.open || (NeedContext.autoclick_lock > 0)) {
      return
    }

    let item_el = el.closest(`.needcontext-normal`)

    if (item_el) {
      NeedContext.select_action(e, parseInt(item_el.dataset.index))
      NeedContext.lock_autoclick()
    }
    else if (el.closest(`.needcontext-back`)) {
      NeedContext.go_back()
      NeedContext.lock_autoclick()
    }
  }, delay || NeedContext.autoclick_delay)
}

// Lock the autoclick until it moves
NeedContext.lock_autoclick = () => {
  NeedContext.autoclick_lock = NeedContext.autoclick_lock_amount
}

// Fill an args object
NeedContext.fill_args = (args) => {
  args.compact = NeedContext.args.compact
  args.autohide = NeedContext.args.autohide
  args.autoclick = NeedContext.args.autoclick
}