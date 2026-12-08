// Corrupted data or blocked storage (privacy modes) used to throw
// during App.init and leave the game unusable
App.get_storage = (ls_name) => {
  try {
    let obj = JSON.parse(localStorage.getItem(ls_name))

    if (obj && (typeof obj === `object`)) {
      return obj
    }
  }
  catch (err) {
    console.error(`Failed to read storage:`, err)
  }

  return {}
}

App.save_storage = (ls_name, obj) => {
  try {
    localStorage.setItem(ls_name, JSON.stringify(obj))
  }
  catch (err) {
    console.error(`Failed to save storage:`, err)
  }
}

App.get_config = () => {
  App.config = App.get_storage(App.ls_config)
  App.check_model()
}

// Assign a random ship model on first visit (or if the saved one is invalid)
// so the player keeps the same ship until they pick another one.
// `random` is kept if the player chose it explicitly
App.check_model = () => {
  if (App.config.model === `random`) {
    return
  }

  let model = Number(App.config.model)

  if (Number.isInteger(model) && (model >= 1) && (model <= App.vars.num_models)) {
    App.config.model = model
    return
  }

  App.config.model = App.random_int(1, App.vars.num_models)
  App.save_config()
}

App.save_config = () => {
  App.save_storage(App.ls_config, App.config)
}