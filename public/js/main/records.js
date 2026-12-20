// How each record is shown. The keys match the server's (sockets/records.js)
const RECORD_KINDS = [
  {key: `streak`, icon: `💥`, label: `Kill Streak`, unit: `kills`, hint: `Most kills in one life`},
  {key: `warps`, icon: `📡`, label: `Warp Breaker`, unit: `warps`, hint: `Most warps destroyed in one life`},
  {key: `upgrades`, icon: `⬆️`, label: `Fully Loaded`, unit: `upgrades`, hint: `Most upgrades in one life`},
  {key: `kamikaze`, icon: `❤️‍🔥`, label: `Kamikaze`, unit: `ships`, hint: `Most ships taken in one self-destruct`},
]

const RECORD_SCOPES = [
  {key: `all`, title: `All-Time`},
  {key: `day`, title: `Today`},
]

// The list the server sent last: {scope, key, value, username, date}
App.records = []

// Build the Hall of Fame window once, its content is filled in each time it's shown
App.setup_records = () => {
  App.msg_records = Msg.factory({
    class: `blue`,
    window_x: `floating_right`,
    disable_content_padding: true,
    window_max_width: `92vw`,
    window_max_height: `88vh`,
  })

  let c = DOM.create(`div`, ``, `records_container`)
  let header = DOM.create(`div`, ``, `records_header`)
  let title = DOM.create(`div`, ``, `records_title`)
  title.textContent = `Hall of Fame`
  let sub = DOM.create(`div`, ``, `records_sub`)
  sub.textContent = `Best single lives, by callsign. Today resets at midnight UTC`
  header.append(title, sub)
  let body = DOM.create(`div`, ``, `records_body`)
  c.append(header, body)
  App.records_el = c
  App.msg_records.set(c)
}

App.set_records = (records) => {
  App.records = Array.isArray(records) ? records : []

  if (App.records_open()) {
    App.fill_records()
  }
}

App.records_open = () => {
  return Boolean(App.msg_records && App.msg_records.is_open())
}

App.show_records = () => {
  if (!App.msg_records) {
    return
  }

  App.fill_records()
  App.msg_records.show()
}

// Short relative age like "5m" or "3d" for when a record was set
App.record_age = (date) => {
  let secs = Math.max(0, Math.floor((Date.now() - date) / 1000))

  if (secs < 60) {
    return `just now`
  }

  let mins = Math.floor(secs / 60)

  if (mins < 60) {
    return `${mins}m ago`
  }

  let hours = Math.floor(mins / 60)

  if (hours < 48) {
    return `${hours}h ago`
  }

  return `${Math.floor(hours / 24)}d ago`
}

// One record's row. Names are set as text, they are player provided
App.make_record_row = (kind, record) => {
  let row = DOM.create(`div`, `record_row`)
  row.title = kind.hint
  let icon = DOM.create(`div`, `record_icon`)
  icon.textContent = kind.icon
  let info = DOM.create(`div`, `record_info`)
  let label = DOM.create(`div`, `record_label`)
  label.textContent = kind.label
  let holder = DOM.create(`div`, `record_holder`)

  if (record) {
    let name = DOM.create(`span`, `record_name`)
    name.textContent = record.username
    name.style.color = App.get_player_color(record.username)
    let age = DOM.create(`span`, `record_age`)
    age.textContent = App.record_age(record.date)
    holder.append(name, age)
  }
  else {
    row.classList.add(`empty`)
    holder.textContent = `Unclaimed`
  }

  info.append(label, holder)
  let value = DOM.create(`div`, `record_value`)
  value.textContent = record ? record.value : `—`
  let unit = DOM.create(`div`, `record_unit`)
  unit.textContent = kind.unit
  let score = DOM.create(`div`, `record_score`)
  score.append(value, unit)
  row.append(icon, info, score)
  return row
}

// Rebuild both columns (all-time and today) from the current list
App.fill_records = () => {
  let body = DOM.el(`#records_body`, App.records_el)
  let columns = []

  for (let scope of RECORD_SCOPES) {
    let column = DOM.create(`div`, `records_column`)
    let heading = DOM.create(`div`, `records_heading`)
    heading.textContent = scope.title
    column.append(heading)

    for (let kind of RECORD_KINDS) {
      let record = App.records.find(item => (item.scope === scope.key) && (item.key === kind.key))
      column.append(App.make_record_row(kind, record))
    }

    columns.push(column)
  }

  body.replaceChildren(...columns)
}

// The server saved a new record. Everyone gets the new list, and the first time a
// pilot beats one in a life it comes with an announcement for the kill feed
App.on_records = (data) => {
  App.set_records(data.records)
  let announce = data.announce

  if (!announce) {
    return
  }

  let kind = RECORD_KINDS.find(item => item.key === announce.key)

  if (!kind) {
    return
  }

  let which = announce.scope === `all` ? `the all-time` : `today's`
  let mine = App.joined && (App.ship.username === announce.username)

  App.feed(
    `🏆`,
    [{uname: announce.username}, ` set ${which} ${kind.label} record: ${announce.value} ${kind.unit}`],
    mine,
  )
}

App.check_records_cmd = (msg) => {
  if (![`records`, `/records`, `.records`].includes(msg)) {
    return false
  }

  App.show_records()
  return true
}
