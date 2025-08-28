const SPACE_PRESS_DELAY = 225
const SPACE_CHARGE_DEB_DELAY = 200

App.activate_key_detection = () => {
  DOM.ev(`#canvas`, `click`, () => {
    DOM.el(`#chat_input`).blur()
  })

  DOM.ev(document, `keydown`, (e) => {
    if (e.repeat) {
      if (e.key === ` `) {
        e.preventDefault()
      }

      return
    }

    let input = DOM.el(`#chat_input`)
    input.focus()

    if (e.key === `Enter`) {
      App.send_to_chat()
      e.preventDefault()
      return false
    }
    else if (e.key === `ArrowLeft`) {
      App.left_arrow = true
    }
    else if (e.key === `ArrowUp`) {
      App.up_arrow = true
    }
    else if (e.key === `ArrowRight`) {
      App.right_arrow = true
    }
    else if (e.key === `ArrowDown`) {
      App.down_arrow = true
    }
    else if (e.key === `Escape`) {
      App.clear_chat_input()
    }
    else if (e.key === ` `) {
      if (input.value.trim() === ``) {
        input.value = ``
        App.start_space_charge()
        e.preventDefault()
      }
    }

    App.activity = true
  })

  DOM.ev(document, `keyup`, (e) => {
    let input = DOM.el(`#chat_input`)
    input.focus()

    if (e.key === `ArrowLeft`) {
      App.left_arrow = false
    }
    else if (e.key === `ArrowUp`) {
      App.up_arrow = false
    }
    else if (e.key === `ArrowRight`) {
      App.right_arrow = false
    }
    else if (e.key === `ArrowDown`) {
      App.down_arrow = false
    }
    else if (e.key === ` `) {
      if (input.value.trim() === ``) {
        if ((Date.now() - App.space_press_date) < SPACE_PRESS_DELAY) {
          App.fire_laser()
        }

        App.cancel_space_charge()
        input.value = ``
        e.preventDefault()
      }
    }

    App.activity = true
  })

  App.space_charge_debouncer = App.create_debouncer(() => {
    App.space_press = true
    App.activity = true
    App.play_audio(`charge`)
  }, SPACE_CHARGE_DEB_DELAY)
}

App.start_space_charge = () => {
  App.space_press_date = Date.now()
  App.space_charge_debouncer.call()
}

App.cancel_space_charge = () => {
  App.space_charge_debouncer.cancel()
  App.space_press_date = Date.now()
  App.space_press = false
  App.stop_audio(`charge`)
}

App.setup_clicks = () => {
  DOM.ev(document, `click`, () => {
    setTimeout(() => {
      App.play_youtube()
    }, 500)
  }, {once: true})

  DOM.el(`#sound_toggle`).addEventListener(`click`, () => {
    App.toggle_sound()
  })

  DOM.el(`#music_toggle`).addEventListener(`click`, () => {
    App.toggle_music()
  })
}

App.setup_focus = () => {
  DOM.ev(document, `blur`, () => {
    App.reset_arrows()
    App.cancel_space_charge()
  })

  DOM.ev(window, `resize`, () => {
    App.scroll_to_bottom()
  })

  DOM.ev(document, `dragover`, (e) => {
    e.preventDefault()
  })

  const MAX_IMAGE_BYTES = App.vars.max_image_size * 1024 * 1024

  DOM.ev(document, `drop`, (e) => {
    e.preventDefault()
    let files = e.dataTransfer.files

    if (files.length > 0) {
      let file = files[0]

      if (file.size > MAX_IMAGE_BYTES) {
        console.info(`Image is too big.`)
        return
      }

      if (file.type.startsWith(`image/`)) {
        let form_data = new FormData()
        form_data.append(`image`, file)
        form_data.append(`x`, App.ship.x)
        form_data.append(`y`, App.ship.y)

        fetch(`/upload`, {
          method: `POST`,
          body: form_data,
        })
          .then((response) => {
            if (response.ok) {
              console.info(`File uploaded successfully`)
            }
            else {
              console.error(`Failed to upload file`)
            }
          })
          .catch((error) => {
            console.error(`Error uploading file:`, error)
          })

        App.chat_msg(`📤 Uploading`)
      }
      else {
        console.warn(`Dropped file is not an image`)
      }
    }
  })
}

App.scroll_to_bottom = () => {
  setTimeout(() => {
    let el = DOM.el(`#canvas_container`)

    if (el) {
      el.scrollTo({
        top: el.scrollHeight,
        behavior: `smooth`,
      })
    }
  }, 1000)
}

App.reset_arrows = () => {
  App.left_arrow = false
  App.right_arrow = false
  App.up_arrow = false
  App.down_arrow = false
  App.space_press = false
  App.activity = true
}