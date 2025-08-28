App.get_storage = (ls_name) => {
  let storage = localStorage.getItem(ls_name)
  let obj

  if (storage) {
    obj = JSON.parse(storage)
  }
  else {
    obj = {}
  }

  return obj
}

App.save_storage = (ls_name, obj) => {
  localStorage.setItem(ls_name, JSON.stringify(obj))
}

App.get_config = () => {
  App.config = App.get_storage(App.ls_config)
}

App.save_config = () => {
  App.save_storage(App.ls_config, App.config)
}