const express = require(`express`)
const router = express.Router()

module.exports = (routes, vars) => {
  routes.router = router

  routes.router.get(`/`, function(req, res, next) {
    let c = {}
    c.title = `trak`
    c.version = vars.version
    res.render(`main`, c)
  })
}