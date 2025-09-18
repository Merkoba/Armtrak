App.setup_sheets = async () => {
  let sheets = [
    {
      key: `ship_sheet`,
      options: {
        images: [`/img/ships/sheet.png`],
        frames: {
          width: App.vars.ship_width,
          height: App.vars.ship_height,
          regX: App.vars.ship_width / 2,
          regY: App.vars.ship_height / 2,
          count: App.vars.num_ships,
        },
      },
    },
    {
      key: `laser_sheet`,
      options: {
        images: [`/img/lasers/sheet.png`],
        frames: {
          width: App.vars.laser_width,
          height: App.vars.laser_height,
          regX: App.vars.laser_width / 2,
          regY: App.vars.laser_height / 2,
          count: 2,
        },
      },
    },
    {
      key: `big_sheet`,
      options: {
        images: [`/img/bigs/sheet.png`],
        frames: {
          width: App.vars.big_width,
          height: App.vars.big_height,
          regX: App.vars.big_width / 2,
          regY: App.vars.big_height / 2,
          count: 1,
        },
      },
    },
    {
      key: `charge_sheet`,
      options: {
        images: [`/img/charges/sheet.png`],
        frames: {
          width: App.vars.laser_width,
          height: App.vars.laser_height,
          regX: App.vars.laser_width / 2,
          regY: App.vars.laser_height / 2,
          count: 2,
        },
      },
    },
    {
      key: `explosion_sheet`,
      options: {
        images: [`/img/explosion.png`],
        frames: {width: 96, height: 96, regX: 0, regY: 0},
        animations: {
          explode: [0, 71, false],
        },
      },
    },
    {
      key: `mine_sheet`,
      options: {
        images: [`/img/mines/sheet.png`],
        frames: {
          width: App.vars.mine_width,
          height: App.vars.mine_height,
          regX: App.vars.mine_width / 2,
          regY: App.vars.mine_height / 2,
          count: 1,
        },
      },
    },
    {
      key: `warp_sheet`,
      options: {
        images: [`/img/warps/sheet.png`],
        frames: {
          width: 72,
          height: 72,
          count: 4,
          regX: 36,
          regY: 36,
        },
        framerate: 8,
        animations: {
          cycle_normal: {frames: [0, 1, 2, 3], next: `cycle_normal`, speed: 0.8},
          cycle_damaged: {frames: [0, 1, 2, 3], next: `cycle_damaged`, speed: 0.25},
        },
      },
    },
  ]

  try {
    let loading = sheets.map(sheet => new createjs.SpriteSheet(sheet.options))
    let loaded = await Promise.all(loading)

    loaded.forEach((sheet, index) => {
      let key = sheets[index].key
      App[key] = sheet
      console.info(` > ${key} assigned.`)
    })
  }
  catch (error) {
    console.error(`💥 Failed to load one or more spritesheets:`, error)
  }
}