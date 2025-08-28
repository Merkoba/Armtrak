const express = require(`express`)
const router = express.Router()

module.exports = (routes, App) => {
  routes.router = router

  routes.router.get(`/`, function(req, res, next) {
    let c = {}
    c.title = `trak`
    c.version = App.vars.version
    c.num_models = App.vars.num_models
    res.render(`main`, c)
  })
}