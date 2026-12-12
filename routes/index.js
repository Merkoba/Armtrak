const express = require(`express`)
const router = express.Router()

module.exports = (routes, App) => {
  routes.router = router

  routes.router.get(`/`, function(req, res, next) {
    let c = {}
    c.title = `trak`
    c.version = App.vars.version
    c.num_models = App.vars.num_models
    c.name = App.vars.name
    c.company = App.vars.company
    c.year = App.vars.year
    c.local_area = App.vars.local_area
    c.space_units = App.vars.space_units
    c.max_chat_message_length = App.vars.max_chat_message_length
    res.render(`main`, c)
  })
}