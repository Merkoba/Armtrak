// Tactical grid overlay for choosing a laser after surviving a warp rift (or admin command).
// Lives inside #center so it works across Full, Map, and Mini layouts without hiding chat

const PICKER_WARN_MS = 4000
const PICKER_DANGER_MS = 2000
const PICKER_DEFAULT_TIME = 12000
const PICKER_DEFAULT_COLS = 5
const PICKER_DEFAULT_HINT = `Arrows + Space / Enter or Click to equip · Esc to keep`
const PICKER_NON_TEXT_INPUTS = [`range`, `checkbox`, `radio`, `button`, `submit`, `reset`, `color`, `file`]

// Compact one-line perk tags shown under each weapon name on the grid
const LASER_PICKER_TRAITS = {
  double: `12×2 · Parallel`,
  triple: `12×3 · Fast`,
  quad: `12×4 · Spread`,
  ripple: `12×4 · Wave`,
  mirror: `180° · Dual`,
  big: `2× Size · 12s`,
  bomb: `100 AoE`,
  mines: `100 AoE · ×20`,
  freeze: `Slows 5s`,
  confusion: `Inverts 5s`,
  flame: `Melee · Burn`,
  blade: `66% Reflect`,
  spores: `Seeks · Warps`,
}

// Crisp inline SVG weapon emblems illustrating each laser's silhouette and shot pattern
const LASER_PICKER_ICONS = {
  double: `
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <line x1="17" y1="38" x2="17" y2="12" stroke="#ff6b6b" stroke-width="5.5" stroke-linecap="round" opacity="0.32"/>
      <line x1="31" y1="38" x2="31" y2="12" stroke="#ff6b6b" stroke-width="5.5" stroke-linecap="round" opacity="0.32"/>
      <line x1="17" y1="37" x2="17" y2="12" stroke="#ff6b6b" stroke-width="3" stroke-linecap="round"/>
      <line x1="31" y1="37" x2="31" y2="12" stroke="#ff6b6b" stroke-width="3" stroke-linecap="round"/>
      <line x1="17" y1="32" x2="17" y2="12" stroke="#ffffff" stroke-width="1.3" stroke-linecap="round"/>
      <line x1="31" y1="32" x2="31" y2="12" stroke="#ffffff" stroke-width="1.3" stroke-linecap="round"/>
      <circle cx="17" cy="12" r="2.2" fill="#ffffff"/>
      <circle cx="31" cy="12" r="2.2" fill="#ffffff"/>
    </svg>
  `,
  triple: `
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <line x1="24" y1="42" x2="24" y2="10" stroke="#fde047" stroke-width="2" stroke-dasharray="2 3" opacity="0.38"/>
      <rect x="21.5" y="6" width="5" height="10" rx="2.5" fill="#fde047"/>
      <rect x="22.8" y="7.5" width="2.4" height="6.5" rx="1.2" fill="#ffffff"/>
      <rect x="21.5" y="19" width="5" height="10" rx="2.5" fill="#fde047" opacity="0.9"/>
      <rect x="22.8" y="20.5" width="2.4" height="6.5" rx="1.2" fill="#ffffff"/>
      <rect x="21.5" y="32" width="5" height="10" rx="2.5" fill="#fde047" opacity="0.72"/>
      <rect x="22.8" y="33.5" width="2.4" height="6" rx="1.2" fill="#ffffff" opacity="0.9"/>
    </svg>
  `,
  quad: `
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <line x1="16" y1="37" x2="8" y2="12" stroke="#4ade80" stroke-width="3.2" stroke-linecap="round"/>
      <line x1="21" y1="37" x2="20" y2="10" stroke="#4ade80" stroke-width="3.2" stroke-linecap="round"/>
      <line x1="27" y1="37" x2="28" y2="10" stroke="#4ade80" stroke-width="3.2" stroke-linecap="round"/>
      <line x1="32" y1="37" x2="40" y2="12" stroke="#4ade80" stroke-width="3.2" stroke-linecap="round"/>
      <line x1="14" y1="30" x2="8" y2="12" stroke="#ffffff" stroke-width="1.2" stroke-linecap="round"/>
      <line x1="20.7" y1="29" x2="20" y2="10" stroke="#ffffff" stroke-width="1.2" stroke-linecap="round"/>
      <line x1="27.3" y1="29" x2="28" y2="10" stroke="#ffffff" stroke-width="1.2" stroke-linecap="round"/>
      <line x1="34" y1="30" x2="40" y2="12" stroke="#ffffff" stroke-width="1.2" stroke-linecap="round"/>
    </svg>
  `,
  ripple: `
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path d="M16 40 C10 34, 22 28, 16 22 C10 16, 22 12, 17 8" fill="none" stroke="#fb923c" stroke-width="4.2" stroke-linecap="round" opacity="0.32"/>
      <path d="M32 40 C38 34, 26 28, 32 22 C38 16, 26 12, 31 8" fill="none" stroke="#fb923c" stroke-width="4.2" stroke-linecap="round" opacity="0.32"/>
      <path d="M16 40 C10 34, 22 28, 16 22 C10 16, 22 12, 17 8" fill="none" stroke="#fb923c" stroke-width="2.2" stroke-linecap="round"/>
      <path d="M32 40 C38 34, 26 28, 32 22 C38 16, 26 12, 31 8" fill="none" stroke="#fb923c" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="17" cy="9" r="3" fill="#fb923c"/>
      <circle cx="17" cy="9" r="1.4" fill="#ffffff"/>
      <circle cx="31" cy="9" r="3" fill="#fb923c"/>
      <circle cx="31" cy="9" r="1.4" fill="#ffffff"/>
    </svg>
  `,
  mirror: `
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <line x1="24" y1="21" x2="24" y2="7" stroke="#fde047" stroke-width="5" stroke-linecap="round" opacity="0.32"/>
      <line x1="24" y1="27" x2="24" y2="41" stroke="#fde047" stroke-width="5" stroke-linecap="round" opacity="0.32"/>
      <line x1="24" y1="20" x2="24" y2="7" stroke="#fde047" stroke-width="2.8" stroke-linecap="round"/>
      <line x1="24" y1="28" x2="24" y2="41" stroke="#fde047" stroke-width="2.8" stroke-linecap="round"/>
      <path d="M19 12 L24 6 L29 12" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M19 36 L24 42 L29 36" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <polygon points="24,20 28,24 24,28 20,24" fill="#fde047" stroke="#ffffff" stroke-width="1.2"/>
    </svg>
  `,
  big: `
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="17" fill="none" stroke="#ff5c6c" stroke-width="1.3" stroke-dasharray="4 3" opacity="0.55"/>
      <path d="M18 30 L12 36 L12 39 L19 36 Z" fill="#8a9ab5"/>
      <path d="M30 30 L36 36 L36 39 L29 36 Z" fill="#8a9ab5"/>
      <path d="M24 8 C29 11 31 18 31 25 L30 36 L18 36 L17 25 C17 18 19 11 24 8 Z" fill="#ff5c6c"/>
      <path d="M24 8 C27 10 29 13 29.5 17 L24 19 L18.5 17 C19 13 21 10 24 8 Z" fill="#e2e8f0"/>
      <ellipse cx="24" cy="39" rx="4.5" ry="3" fill="#fb923c" opacity="0.85"/>
      <ellipse cx="24" cy="38.5" rx="2.2" ry="1.6" fill="#ffffff"/>
    </svg>
  `,
  bomb: `
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="18" fill="none" stroke="#f064ff" stroke-width="1.5" stroke-dasharray="5 3" opacity="0.45"/>
      <circle cx="24" cy="24" r="12.5" fill="#f064ff" opacity="0.22"/>
      <circle cx="24" cy="24" r="8.2" fill="#f064ff"/>
      <circle cx="24" cy="24" r="4.2" fill="#ffffff"/>
      <path d="M24 4 L24 9 M24 39 L24 44 M4 24 L9 24 M39 24 L44 24" stroke="#f064ff" stroke-width="2" stroke-linecap="round" opacity="0.8"/>
    </svg>
  `,
  mines: `
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <g stroke="#cbd5e1" stroke-width="2.4" stroke-linecap="round">
        <line x1="24" y1="6" x2="24" y2="42"/>
        <line x1="6" y1="24" x2="42" y2="24"/>
        <line x1="11.5" y1="11.5" x2="36.5" y2="36.5"/>
        <line x1="36.5" y1="11.5" x2="11.5" y2="36.5"/>
      </g>
      <circle cx="24" cy="24" r="10.5" fill="#334155" stroke="#94a3b8" stroke-width="1.8"/>
      <circle cx="24" cy="24" r="4.8" fill="#f87171"/>
      <circle cx="24" cy="24" r="2" fill="#ffffff"/>
      <circle cx="24" cy="7" r="1.7" fill="#f87171"/>
      <circle cx="24" cy="41" r="1.7" fill="#f87171"/>
      <circle cx="7" cy="24" r="1.7" fill="#f87171"/>
      <circle cx="41" cy="24" r="1.7" fill="#f87171"/>
    </svg>
  `,
  freeze: `
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <rect x="20.5" y="10" width="7" height="28" rx="3.5" fill="#5ee1f5" opacity="0.24"/>
      <g stroke="#5ee1f5" stroke-width="2.2" stroke-linecap="round">
        <line x1="24" y1="7" x2="24" y2="41"/>
        <line x1="9.5" y1="15.5" x2="38.5" y2="32.5"/>
        <line x1="38.5" y1="15.5" x2="9.5" y2="32.5"/>
      </g>
      <path d="M20.5 11.5 L24 15 L27.5 11.5 M20.5 36.5 L24 33 L27.5 36.5" fill="none" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="24" cy="24" r="3.6" fill="#ffffff"/>
    </svg>
  `,
  confusion: `
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <linearGradient id="lp_confusion_grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#ff6b6b"/>
          <stop offset="35%" stop-color="#fde047"/>
          <stop offset="70%" stop-color="#5ee1f5"/>
          <stop offset="100%" stop-color="#c084fc"/>
        </linearGradient>
      </defs>
      <path d="M12 19 A13 13 0 0 1 35 15" fill="none" stroke="url(#lp_confusion_grad)" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M31 11 L36 15.5 L30.5 18" fill="none" stroke="#5ee1f5" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M36 29 A13 13 0 0 1 13 33" fill="none" stroke="url(#lp_confusion_grad)" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M17 37 L12 32.5 L17.5 30" fill="none" stroke="#c084fc" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="24" cy="24" r="4.5" fill="url(#lp_confusion_grad)"/>
      <circle cx="24" cy="24" r="1.9" fill="#ffffff"/>
    </svg>
  `,
  flame: `
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <linearGradient id="lp_flame_grad" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stop-color="#ef4444"/>
          <stop offset="50%" stop-color="#fb923c"/>
          <stop offset="100%" stop-color="#fde047"/>
        </linearGradient>
      </defs>
      <path d="M24 6 C32 15 36 22 34 31 C33 37 29 41 24 41 C19 41 15 37 14 31 C12 23 17 17 19 13 C19 17 21 18 22 15 C22 11 23 8 24 6 Z" fill="url(#lp_flame_grad)"/>
      <path d="M24 19 C28 24 29 29 28 34 C27.2 37.5 25.8 39 24 39 C22.2 39 20.8 37.5 20 34 C19 29 21 24 24 19 Z" fill="#fef08a"/>
      <ellipse cx="24" cy="35" rx="2.6" ry="3.2" fill="#ffffff"/>
    </svg>
  `,
  blade: `
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="14.5" fill="none" stroke="#cbd5e1" stroke-width="1.3" stroke-dasharray="5 4" opacity="0.45"/>
      <polygon points="24,6 28,15 20,15" fill="#e2e8f0" stroke="#94a3b8" stroke-width="1"/>
      <polygon points="40,33 30,33 34,25" fill="#e2e8f0" stroke="#94a3b8" stroke-width="1"/>
      <polygon points="8,33 14,25 18,33" fill="#e2e8f0" stroke="#94a3b8" stroke-width="1"/>
      <circle cx="24" cy="24" r="3.6" fill="#5ee1f5" opacity="0.85"/>
      <circle cx="24" cy="24" r="1.6" fill="#ffffff"/>
    </svg>
  `,
  spores: `
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path d="M24 40 Q15 30 14 19" fill="none" stroke="#5eead4" stroke-width="1.8" stroke-linecap="round" opacity="0.5"/>
      <path d="M24 40 Q24 28 24 13" fill="none" stroke="#5eead4" stroke-width="1.8" stroke-linecap="round" opacity="0.5"/>
      <path d="M24 40 Q33 30 34 20" fill="none" stroke="#5eead4" stroke-width="1.8" stroke-linecap="round" opacity="0.5"/>
      <circle cx="14" cy="18" r="5" fill="#5eead4" opacity="0.28"/>
      <circle cx="14" cy="18" r="3" fill="#5eead4"/>
      <circle cx="14" cy="18" r="1.2" fill="#ffffff"/>
      <circle cx="24" cy="12" r="5.5" fill="#5eead4" opacity="0.28"/>
      <circle cx="24" cy="12" r="3.3" fill="#5eead4"/>
      <circle cx="24" cy="12" r="1.3" fill="#ffffff"/>
      <circle cx="34" cy="19" r="5" fill="#5eead4" opacity="0.28"/>
      <circle cx="34" cy="19" r="3" fill="#5eead4"/>
      <circle cx="34" cy="19" r="1.2" fill="#ffffff"/>
    </svg>
  `,
  random: `
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <rect x="11" y="11" width="26" height="26" rx="6" fill="none" stroke="#a68bfa" stroke-width="2.2"/>
      <circle cx="18" cy="18" r="2.2" fill="#e4e8f3"/>
      <circle cx="30" cy="18" r="2.2" fill="#e4e8f3"/>
      <circle cx="24" cy="24" r="2.4" fill="#a68bfa"/>
      <circle cx="18" cy="30" r="2.2" fill="#e4e8f3"/>
      <circle cx="30" cy="30" r="2.2" fill="#e4e8f3"/>
    </svg>
  `,
  keep: `
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path d="M24 8 L37 13 V24 C37 32 31.5 38 24 41 C16.5 38 11 32 11 24 V13 Z" fill="none" stroke="#8a93ab" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M18 24.5 L22.2 28.8 L30.5 20" fill="none" stroke="#86efac" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  `,
}

let picker_raf = null
let picker_deadline = 0
let picker_duration = PICKER_DEFAULT_TIME
let picker_preview_type = undefined
let picker_selected_index = -1
let picker_pointer_x = null
let picker_pointer_y = null
let picker_pressed_keys = {}

App.laser_picker_visible = false
App.laser_picker_rift_id = 0

// Return whether the tactical laser picker overlay is currently open
App.laser_picker_open = () => {
  return Boolean(App.laser_picker_visible)
}

// Pick a random weapon from pickable_lasers, avoiding the currently equipped one when possible
App.random_pickable_laser = () => {
  let list = App.pickable_lasers || []

  if (!list.length) {
    return ``
  }

  let current = App.ship?.laser_type
  let pool = list.filter(type => type !== current)

  if (!pool.length) {
    pool = list
  }

  return pool[Math.floor(Math.random() * pool.length)]
}

// Open (or refresh) the tactical laser picker overlay with a live countdown
App.pick_laser = (data = {}) => {
  if (App.ship?.skull) {
    return
  }

  if (App.reset_arrows) {
    App.reset_arrows()
  }

  if (App.cancel_laser_charge) {
    App.cancel_laser_charge()
  }

  clearTimeout(App.context_timeout)
  App.stop_laser_picker_timer()
  picker_pointer_x = null
  picker_pointer_y = null
  picker_pressed_keys = {}
  let c = DOM.el(`#laser_picker`)

  if (!c) {
    return
  }

  if (!App.pick_laser_created) {
    c.replaceChildren(App.make_laser_picker())
    App.pick_laser_created = true
  }

  App.laser_picker_rift_id = data?.from_rift ? Number(data.rift_id) || 1 : 0

  if (App.laser_picker_rift_id && App.set_rift_picker_mode) {
    App.set_rift_picker_mode()
  }

  let duration = Number(App.vars?.laser_picker_time) || PICKER_DEFAULT_TIME
  picker_duration = duration
  picker_deadline = Date.now() + duration
  App.show_laser_picker()
  App.refresh_laser_picker_state(true)
  App.start_laser_picker_timer()

  App.context_timeout = setTimeout(() => {
    App.dismiss_laser_picker()
  }, duration)
}

// Build the reusable laser picker DOM panel once and attach delegated handlers
App.make_laser_picker = () => {
  let panel = DOM.create(`div`, ``, `laser_picker_panel`)
  let header = DOM.create(`div`, ``, `laser_picker_header`)
  let grid_bg = DOM.create(`div`, ``, `laser_picker_grid_bg`)
  let title_row = DOM.create(`div`, ``, `laser_picker_title_row`)
  let title_group = DOM.create(`div`, ``, `laser_picker_title_group`)
  let title = DOM.create(`div`, ``, `laser_picker_title`)
  title.textContent = `Laser Picker`
  let current = DOM.create(`div`, ``, `laser_picker_current`)
  let current_dot = DOM.create(`span`, ``, `laser_picker_current_dot`)
  let current_name = DOM.create(`span`, ``, `laser_picker_current_name`)
  current.append(current_dot, current_name)
  title_group.append(title, current)
  let header_right = DOM.create(`div`, ``, `laser_picker_header_right`)
  let countdown = DOM.create(`div`, ``, `laser_picker_countdown`)
  let countdown_dot = DOM.create(`span`, ``, `laser_picker_countdown_dot`)
  let countdown_text = DOM.create(`span`, ``, `laser_picker_countdown_text`)
  countdown.append(countdown_dot, countdown_text)
  let close = DOM.create(`button`, ``, `laser_picker_close`)
  close.type = `button`
  close.textContent = `×`
  close.title = `Keep current laser (Esc)`
  close.setAttribute(`aria-label`, `Close laser picker`)
  header_right.append(countdown, close)
  title_row.append(title_group, header_right)
  let timer = DOM.create(`div`, ``, `laser_picker_timer`)
  let timer_fill = DOM.create(`div`, ``, `laser_picker_timer_fill`)
  timer.append(timer_fill)
  header.append(grid_bg, title_row, timer)
  let grid = DOM.create(`div`, ``, `laser_picker_grid`)
  let list = App.pickable_lasers || []

  for (let type of list) {
    grid.append(make_picker_card(type))
  }

  grid.append(make_picker_utility_card(`random`, `Random`, `Surprise me`, `#a68bfa`))
  grid.append(make_picker_utility_card(`keep`, `Keep`, ``, `#8a93ab`))
  let footer = DOM.create(`div`, ``, `laser_picker_footer`)
  let footer_hint = DOM.create(`span`, ``, `laser_picker_footer_hint`)
  footer_hint.textContent = PICKER_DEFAULT_HINT
  footer.append(footer_hint)
  let keys = DOM.create(`div`, ``, `laser_picker_keys`)
  let sep_1 = DOM.create(`span`, `laser_picker_key_sep`)
  sep_1.textContent = `·`
  let sep_2 = DOM.create(`span`, `laser_picker_key_sep`)
  sep_2.textContent = `·`

  keys.append(
    make_picker_key_group([`↑↓←→`], `Move`),
    sep_1,
    make_picker_key_group([`Space`, `Enter`], `Pick`),
    sep_2,
    make_picker_key_group([`Esc`], `Keep`),
  )

  panel.append(header, grid, footer, keys)

  // Prevent mouse clicks or dragged cancels from leaving focus on a card button,
  // while still blurring chat/board inputs when clicking back onto the picker panel
  DOM.ev(panel, `mousedown`, (e) => {
    if (is_picker_input_focused()) {
      document.activeElement.blur?.()
    }

    e.preventDefault()
  })

  DOM.ev(grid, `click`, (e) => {
    let card = e.target.closest(`.laser_picker_card`)

    if (!card) {
      return
    }

    App.select_picked_laser(card.dataset.laser)
  })

  // Sync pointer selection only on actual mouse movement so a stationary cursor
  // resting under the grid never hijacks keyboard navigation on open or scroll
  DOM.ev(grid, `mousemove`, (e) => {
    let card = e.target.closest(`.laser_picker_card`)

    if (!card) {
      return
    }

    if ((typeof e.clientX === `number`) && (typeof e.clientY === `number`)) {
      if ((e.clientX === picker_pointer_x) && (e.clientY === picker_pointer_y)) {
        return
      }

      picker_pointer_x = e.clientX
      picker_pointer_y = e.clientY
    }

    let idx = get_picker_cards().indexOf(card)

    if (idx !== -1) {
      App.set_laser_picker_selected(idx, false)
    }
  })

  // Support coordinate-less synthetic mouseover events without letting stationary cursors hijack selection
  DOM.ev(grid, `mouseover`, (e) => {
    if ((typeof e.clientX === `number`) && (typeof e.clientY === `number`)) {
      return
    }

    let card = e.target.closest(`.laser_picker_card`)

    if (!card) {
      return
    }

    let idx = get_picker_cards().indexOf(card)

    if (idx !== -1) {
      App.set_laser_picker_selected(idx, false)
    }
  })

  DOM.ev(grid, `focusin`, (e) => {
    let card = e.target.closest(`.laser_picker_card`)

    if (!card) {
      return
    }

    let idx = get_picker_cards().indexOf(card)

    if (idx !== -1) {
      App.set_laser_picker_selected(idx, false)
    }
  })

  DOM.ev(close, `click`, () => {
    App.dismiss_laser_picker()
    refocus_after_picker()
  })

  App.laser_picker_panel = panel
  return panel
}

// Build a compact keyboard shortcut group with styled <kbd> badges for the legend strip
function make_picker_key_group(keys, label) {
  let group = DOM.create(`span`, `laser_picker_key_group`)

  for (let i = 0; i < keys.length; i++) {
    if (i > 0) {
      let slash = DOM.create(`span`, `laser_picker_key_slash`)
      slash.textContent = `/`
      group.append(slash)
    }

    let kbd = DOM.create(`kbd`)
    kbd.textContent = keys[i]
    group.append(kbd)
  }

  let text = DOM.create(`span`)
  text.textContent = label
  group.append(text)
  return group
}

// Create a grid card for one pickable weapon
function make_picker_card(type) {
  let info = App.laser_info?.[type]
  let color = info?.color || `#5ee1f5`
  let name = App.laser_name(type)
  let trait = LASER_PICKER_TRAITS[type] || info?.category || ``
  let btn = DOM.create(`button`, `laser_picker_card`)
  btn.type = `button`
  btn.dataset.laser = type
  btn.style.setProperty(`--laser_color`, color)
  btn.title = info?.tagline ? `${name} — ${info.tagline}` : name
  let emblem = DOM.create(`div`, `laser_picker_emblem`)
  emblem.innerHTML = LASER_PICKER_ICONS[type] || ``
  let label = DOM.create(`div`, `laser_picker_name`)
  label.textContent = name
  let sub = DOM.create(`div`, `laser_picker_trait`)
  sub.textContent = trait
  let equipped = DOM.create(`span`, `laser_picker_equipped_dot`)
  equipped.title = `Currently equipped`
  btn.append(equipped, emblem, label, sub)
  return btn
}

// Create a utility card (Random or Keep) that completes the 5×3 tactical grid
function make_picker_utility_card(action, title, trait, color) {
  let btn = DOM.create(`button`, `laser_picker_card utility ${action}`)
  btn.type = `button`
  btn.dataset.laser = action
  btn.style.setProperty(`--laser_color`, color)
  let emblem = DOM.create(`div`, `laser_picker_emblem`)
  emblem.innerHTML = LASER_PICKER_ICONS[action] || ``
  let label = DOM.create(`div`, `laser_picker_name`)
  label.textContent = title
  let sub = DOM.create(`div`, `laser_picker_trait`)
  sub.textContent = trait
  btn.append(emblem, label, sub)
  return btn
}

// Sync the equipped highlight, header badge, keep-card label, and optional preview reset
App.refresh_laser_picker_state = (reset_preview = true) => {
  let panel = App.laser_picker_panel

  if (!panel) {
    return
  }

  let equipped = App.ship?.laser_type || `single`
  let equipped_name = App.laser_name(equipped)
  let equipped_color = App.laser_info?.[equipped]?.color || `#5ee1f5`
  let dot = DOM.el(`#laser_picker_current_dot`, panel)
  let name_el = DOM.el(`#laser_picker_current_name`, panel)

  if (dot) {
    dot.style.backgroundColor = equipped_color
    dot.style.boxShadow = `0 0 8px ${equipped_color}`
  }

  if (name_el) {
    name_el.textContent = `Current: ${equipped_name}`
  }

  for (let card of DOM.els(`.laser_picker_card`, panel)) {
    let type = card.dataset.laser
    card.classList.toggle(`equipped`, type === equipped)

    if (type === `keep`) {
      let sub = DOM.el(`.laser_picker_trait`, card)

      if (sub) {
        sub.textContent = equipped_name
      }

      card.title = `Keep ${equipped_name} and close (Esc)`
    }
  }

  if (reset_preview) {
    picker_preview_type = undefined
    let cards = get_picker_cards()

    if (cards.length) {
      let initial = cards.findIndex(card => card.dataset.laser === equipped)
      App.set_laser_picker_selected(initial !== -1 ? initial : 0, true)
    }
    else {
      picker_selected_index = -1
      App.set_laser_picker_preview(null)
    }
  }
  else if (picker_preview_type === `keep`) {
    picker_preview_type = undefined
    App.set_laser_picker_preview(`keep`)
  }

  App.update_laser_picker_timer()
}

// Return all rendered weapon and utility cards inside the laser picker panel
function get_picker_cards() {
  let panel = App.laser_picker_panel

  if (!panel) {
    return []
  }

  return DOM.els(`.laser_picker_card`, panel) || []
}

// Detect the active responsive grid column count (5, 3, or 2) with a safe default fallback
function get_picker_columns() {
  let panel = App.laser_picker_panel
  let grid = panel ? DOM.el(`#laser_picker_grid`, panel) : null

  if (grid && (typeof window !== `undefined`) && (typeof window.getComputedStyle === `function`)) {
    let tracks = window.getComputedStyle(grid)?.gridTemplateColumns

    if (tracks && (tracks !== `none`)) {
      let trimmed = tracks.trim()
      let repeat_match = trimmed.match(/^repeat\(\s*(\d+)\s*,/)

      if (repeat_match) {
        let count = parseInt(repeat_match[1])

        if (count > 0) {
          return count
        }
      }
      else if (!trimmed.includes(`(`)) {
        let count = trimmed.split(/\s+/).filter(Boolean).length

        if (count > 0) {
          return count
        }
      }
    }
  }

  return PICKER_DEFAULT_COLS
}

// Return the currently selected card's laser/action key, or null when nothing is selected
App.get_laser_picker_selected = () => {
  let cards = get_picker_cards()

  if ((picker_selected_index < 0) || (picker_selected_index >= cards.length)) {
    return null
  }

  return cards[picker_selected_index]?.dataset?.laser || null
}

// Highlight one card as the active keyboard/mouse selection and sync its tactical footer readout
App.set_laser_picker_selected = (index, scroll = false) => {
  let cards = get_picker_cards()

  if (!cards.length) {
    picker_selected_index = -1
    App.set_laser_picker_preview(null)
    return null
  }

  let next = Math.max(0, Math.min(cards.length - 1, index))
  picker_selected_index = next

  for (let i = 0; i < cards.length; i++) {
    let selected = i === next
    cards[i].classList.toggle(`selected`, selected)
    cards[i].setAttribute(`aria-selected`, selected ? `true` : `false`)
  }

  let active = cards[next]

  if (scroll) {
    active.scrollIntoView?.({block: `nearest`, inline: `nearest`})
  }

  let type = active.dataset.laser || null
  App.set_laser_picker_preview(type)
  return type
}

// Move the active selection by (dx, dy) across the responsive grid with clean wrapping
App.move_laser_picker_selection = (dx, dy) => {
  let cards = get_picker_cards()
  let len = cards.length

  if (!len) {
    return null
  }

  let idx = (picker_selected_index >= 0) && (picker_selected_index < len) ? picker_selected_index : 0
  let next = idx

  if (dx !== 0) {
    next = (idx + dx + len) % len
  }
  else if (dy !== 0) {
    let cols = Math.min(len, get_picker_columns())
    let col = idx % cols

    if (dy > 0) {
      next = (idx + cols) < len ? idx + cols : col
    }
    else {
      next = (idx - cols) >= 0 ? idx - cols : col + (Math.floor((len - 1 - col) / cols) * cols)
    }
  }

  return App.set_laser_picker_selected(next, true)
}

// Update the footer tactical readout and panel accent color for the hovered card
App.set_laser_picker_preview = (type) => {
  let panel = App.laser_picker_panel

  if (!panel) {
    return
  }

  let next = type || null

  if (next === picker_preview_type) {
    return
  }

  let footer = DOM.el(`#laser_picker_footer`, panel)

  if (!footer) {
    return
  }

  picker_preview_type = next

  if (!next) {
    panel.style.removeProperty(`--picker_accent`)
    let hint = DOM.create(`span`, ``, `laser_picker_footer_hint`)
    hint.textContent = PICKER_DEFAULT_HINT
    footer.replaceChildren(hint)
    return
  }

  if (next === `random`) {
    panel.style.setProperty(`--picker_accent`, `#a68bfa`)
    let badge = DOM.create(`span`, `laser_picker_footer_badge`)
    badge.textContent = `Random`
    let text = DOM.create(`span`, `laser_picker_footer_text`)
    text.textContent = `Equip a random weapon from the arsenal`
    footer.replaceChildren(badge, text)
    return
  }

  if (next === `keep`) {
    let equipped_name = App.laser_name(App.ship?.laser_type || `single`)
    panel.style.setProperty(`--picker_accent`, `#86efac`)
    let badge = DOM.create(`span`, `laser_picker_footer_badge`)
    badge.textContent = `Keep`
    let text = DOM.create(`span`, `laser_picker_footer_text`)
    text.textContent = `Dismiss picker and keep ${equipped_name}`
    footer.replaceChildren(badge, text)
    return
  }

  let info = App.laser_info?.[next]

  if (!info) {
    return
  }

  panel.style.setProperty(`--picker_accent`, info.color)
  let badge = DOM.create(`span`, `laser_picker_footer_badge`)
  badge.textContent = info.category
  let text = DOM.create(`span`, `laser_picker_footer_text`)
  text.textContent = info.tagline
  let stats = DOM.create(`span`, `laser_picker_footer_stats`)
  let dmg = info.stats?.[0]?.value
  let cd = info.stats?.[1]?.value
  stats.textContent = [dmg, cd].filter(Boolean).join(` · `)
  footer.replaceChildren(badge, text, stats)
}

// Handle clicking a weapon or utility card in the picker
App.select_picked_laser = (choice) => {
  if (!App.laser_picker_open()) {
    return false
  }

  if (choice === `keep`) {
    App.dismiss_laser_picker()
    refocus_after_picker()
    return true
  }

  let laser = choice === `random` ? App.random_pickable_laser() : choice

  if (!laser || !(App.pickable_lasers || []).includes(laser)) {
    return false
  }

  // The server's pick_laser handler starts the rift exit transition directly
  let from_rift = Boolean(App.laser_picker_rift_id)
  App.laser_picker_rift_id = 0
  App.emit(App.socket, `pick_laser`, {laser})
  App.hide_laser_picker()

  if (from_rift && App.set_rift_returning) {
    App.set_rift_returning()
  }

  refocus_after_picker()
  return true
}

// Dismiss the picker without swapping lasers, notifying the server if it came from a warp rift
App.dismiss_laser_picker = () => {
  let rift_id = App.laser_picker_rift_id
  App.laser_picker_rift_id = 0
  App.hide_laser_picker()

  if (rift_id) {
    if (App.set_rift_returning) {
      App.set_rift_returning()
    }

    if (App.socket && App.emit) {
      App.emit(App.socket, `rift_dismiss`, {id: rift_id})
    }
  }
}

// Show the picker overlay and reveal the mouse cursor immediately so clicking is effortless
App.show_laser_picker = () => {
  App.laser_picker_visible = true
  DOM.show(`#laser_picker`)

  if (App.show_canvas_cursor) {
    App.show_canvas_cursor()
  }
}

// Hide the picker overlay and stop all timers/animation frames
App.hide_laser_picker = () => {
  clearTimeout(App.context_timeout)
  App.stop_laser_picker_timer()
  App.laser_picker_visible = false
  App.laser_picker_rift_id = 0
  picker_preview_type = undefined
  picker_selected_index = -1
  picker_pointer_x = null
  picker_pointer_y = null
  picker_pressed_keys = {}
  let c = DOM.el(`#laser_picker`)

  if (c) {
    if ((typeof document !== `undefined`) && document.activeElement && c.contains?.(document.activeElement)) {
      document.activeElement.blur?.()
    }

    DOM.hide(c)
  }

  if (App.cursor_debouncer) {
    App.cursor_debouncer.call()
  }
}

// Drive the smooth countdown progress bar and numeric timer while open
App.start_laser_picker_timer = () => {
  App.stop_laser_picker_timer()

  let tick = () => {
    if (!App.laser_picker_open()) {
      picker_raf = null
      return
    }

    let left = App.update_laser_picker_timer()

    if (left <= 0) {
      App.dismiss_laser_picker()
      return
    }

    picker_raf = requestAnimationFrame(tick)
  }

  if (typeof requestAnimationFrame === `function`) {
    picker_raf = requestAnimationFrame(tick)
  }
}

// Stop the countdown animation loop
App.stop_laser_picker_timer = () => {
  if (picker_raf !== null) {
    cancelAnimationFrame(picker_raf)
    picker_raf = null
  }
}

// Update the countdown text, bar fill width, and urgency state; returns remaining ms
App.update_laser_picker_timer = () => {
  let left = Math.max(0, picker_deadline - Date.now())
  let ratio = picker_duration > 0 ? Math.min(1, left / picker_duration) : 0
  let panel = App.laser_picker_panel

  if (!panel) {
    return left
  }

  let text = DOM.el(`#laser_picker_countdown_text`, panel)
  let pill = DOM.el(`#laser_picker_countdown`, panel)
  let fill = DOM.el(`#laser_picker_timer_fill`, panel)
  let warn = (left <= PICKER_WARN_MS) && (left > PICKER_DANGER_MS)
  let danger = left <= PICKER_DANGER_MS

  if (text) {
    text.textContent = `${(left / 1000).toFixed(1)}s`
  }

  if (pill) {
    pill.classList.toggle(`warn`, warn)
    pill.classList.toggle(`danger`, danger)
  }

  if (fill) {
    fill.style.width = `${(ratio * 100).toFixed(2)}%`
    fill.classList.toggle(`warn`, warn)
    fill.classList.toggle(`danger`, danger)
  }

  return left
}

// Return whether a text/select control (like chat or a board composer) currently holds focus
function is_picker_input_focused() {
  if ((typeof document === `undefined`) || !document.activeElement) {
    return false
  }

  let active = document.activeElement
  let tag = active.tagName

  if (tag === `INPUT`) {
    let type = (active.type || `text`).toLowerCase()
    return !PICKER_NON_TEXT_INPUTS.includes(type)
  }

  return (tag === `TEXTAREA`) || (tag === `SELECT`) || Boolean(active.isContentEditable)
}

// Route Arrow keys, Space/Enter, and Escape to the laser picker while keeping chat typing usable
App.check_laser_picker_keys = (e) => {
  if (!App.laser_picker_open()) {
    return false
  }

  if (e.ctrlKey || e.altKey || e.metaKey) {
    return false
  }

  if (e.key === `Escape`) {
    e.preventDefault()

    if (!e.repeat) {
      App.dismiss_laser_picker()
      refocus_after_picker()
    }

    return true
  }

  if (is_picker_input_focused()) {
    return false
  }

  let dir = null

  if (e.key === `ArrowLeft`) {
    dir = [-1, 0]
  }
  else if (e.key === `ArrowRight`) {
    dir = [1, 0]
  }
  else if (e.key === `ArrowUp`) {
    dir = [0, -1]
  }
  else if (e.key === `ArrowDown`) {
    dir = [0, 1]
  }

  if (dir) {
    e.preventDefault()

    // Ignore repeats of keys that were already held before the picker opened
    // (e.g. the last rift arrow press or flying), while allowing intentional hold-to-repeat
    if (e.repeat && !picker_pressed_keys[e.key]) {
      return true
    }

    picker_pressed_keys[e.key] = true
    App.move_laser_picker_selection(dir[0], dir[1])
    return true
  }

  if ((e.key === ` `) || (e.key === `Enter`)) {
    e.preventDefault()

    // Ignore key-repeat so holding Space/Enter across the rift transition never auto-picks
    if (!e.repeat) {
      let choice = App.get_laser_picker_selected()

      if (choice) {
        App.select_picked_laser(choice)
      }
    }

    return true
  }

  return false
}

// Return focus to the arena canvas after picking when no modal or board is open
function refocus_after_picker() {
  if (App.board_open && App.board_open()) {
    return
  }

  if (App.focus_canvas) {
    App.focus_canvas()
  }
}
