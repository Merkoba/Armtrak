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
}

App.save_config = () => {
  App.save_storage(App.ls_config, App.config)
}