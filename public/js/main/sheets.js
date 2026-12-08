// Ship and weapon frames are drawn at sprite_size and scaled down to their in-game size when displayed
App.setup_sheets = async () => {
  let sheets = [
    {
      key: `ship_sheet`,
      options: {
        images: [`/img/ships/sheet.png`],
        frames: {
          width: App.vars.sprite_size,
          height: App.vars.sprite_size,
          regX: App.vars.sprite_size / 2,
          regY: App.vars.sprite_size / 2,
          count: App.vars.num_ships,
        },
      },
    },
    {
      key: `laser_sheet`,
      options: {
        images: [`/img/lasers/sheet.png`],
        frames: {
          width: App.vars.sprite_size,
          height: App.vars.sprite_size,
          regX: App.vars.sprite_size / 2,
          regY: App.vars.sprite_size / 2,
          count: 2,
        },
      },
    },
    {
      key: `big_sheet`,
      options: {
        images: [`/img/bigs/sheet.png`],
        frames: {
          width: App.vars.sprite_size,
          height: App.vars.sprite_size,
          regX: App.vars.sprite_size / 2,
          regY: App.vars.sprite_size / 2,
          count: 1,
        },
      },
    },
    {
      key: `charge_sheet`,
      options: {
        images: [`/img/charges/sheet.png`],
        frames: {
          width: App.vars.sprite_size,
          height: App.vars.sprite_size,
          regX: App.vars.sprite_size / 2,
          regY: App.vars.sprite_size / 2,
          count: 2,
        },
      },
    },
    {
      key: `explosion_sheet`,
      options: {
        images: [`/img/explosions/sheet.png`],
        frames: {
          width: App.vars.explosion_sprite_size,
          height: App.vars.explosion_sprite_size,
          regX: App.vars.explosion_sprite_size / 2,
          regY: App.vars.explosion_sprite_size / 2,
          count: 72,
        },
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
          width: App.vars.sprite_size,
          height: App.vars.sprite_size,
          regX: App.vars.sprite_size / 2,
          regY: App.vars.sprite_size / 2,
          count: 1,
        },
      },
    },
    {
      key: `warp_sheet`,
      options: {
        images: [`/img/warps/sheet.png`],
        frames: {
          width: App.vars.warp_sprite_size,
          height: App.vars.warp_sprite_size,
          count: 7,
          regX: App.vars.warp_sprite_size / 2,
          regY: App.vars.warp_sprite_size / 2,
        },
        framerate: 8,
        // Frames 0-3: active vortex loop. Frames 4-6: destroyed (cracked, flickering) loop
        animations: {
          cycle_normal: {frames: [0, 1, 2, 3], next: `cycle_normal`, speed: 0.3},
          cycle_damaged: {frames: [4, 5, 6], next: `cycle_damaged`, speed: 0.1},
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
    })
  }
  catch (error) {
    console.error(`💥 Failed to load one or more spritesheets:`, error)
  }
}