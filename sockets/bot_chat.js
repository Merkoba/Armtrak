const DEFAULT_CHAT_CHANCE = 25
const GLOBAL_COOLDOWN_MS = 8 * 1000
const BOT_COOLDOWN_MS = 20 * 1000
const TYPING_MIN_MS = 900
const TYPING_MAX_MS = 2200
const TYPING_PER_CHAR_MS = 35
const TYPING_CAP_MS = 3200
const RECENT_MEMORY = 20
const PERSONALITY_MATCH_CHANCE = 0.6
const MAX_INLINE_NAME_LEN = 16

const BOT_CHAT_MESSAGES = {
  // Bot destroyed a real player
  kill: {
    cocky: [
      `ez`,
      `too slow`,
      `didnt even boost`,
      `bro flew straight into it`,
      `sit down`,
      `skill issue tbh`,
      `clipped that`,
      `calculated`,
      `not even close`,
      `my grandma dodges better than that`,
      `read u like a book`,
      `outplayed ngl`,
      `too ez {name}`,
      `u walked right into my laser`,
      `free upgrade ty`,
      `dont even try to run`,
      `built different`,
      `try turning next time`,
    ],
    happy: [
      `yooo got em`,
      `lets gooo`,
      `wait that actually hit??`,
      `ayyy`,
      `hehe`,
      `no way i landed that`,
      `finally got one`,
      `niceeee`,
      `oh that felt clean`,
      `boom`,
      `we are so back`,
      `i am gaming rn`,
      `lets go {name}`,
      `woo`,
      `ok im locked in now`,
      `that shot was kinda nasty`,
      `yessir`,
      `love when a plan works`,
    ],
    petty: [
      `thats for earlier btw`,
      `shoulda stayed in the safe zone`,
      `told u not to chase me`,
      `karma`,
      `maybe shoot straighter next time`,
      `enjoy the 5 second timeout`,
      `have fun respawning`,
      `and stay out`,
      `yeah keep boosting straight at me`,
      `hope those upgrades were nice`,
      `rip your streak`,
      `remember me {name}`,
      `dont start what u cant finish`,
      `shoulda ran when u had the chance`,
      `bye bye upgrades`,
      `all that chasing for nothing`,
      `next time bring a better laser`,
      `sorry not sorry`,
    ],
    chill: [
      `gg`,
      `mb`,
      `sry bro`,
      `close one ngl`,
      `my bad`,
      `good fight`,
      `oops`,
      `gg {name}`,
      `almost had me there`,
      `nothing personal`,
      `respect tho`,
      `sorry i panicked`,
      `wild fight`,
      `fair fight`,
      `lol oops`,
      `didnt mean to do u like that`,
      `we cool right`,
      `sheesh close one`,
    ],
    weird: [
      `my cat walked on the spacebar`,
      `space taxes collected`,
      `u have been orbited`,
      `sent u to the shadow realm`,
      `the voices told me to shoot left`,
      `i sneezed and accidentally killed u`,
      `get rotated`,
      `another soul for the warp`,
      `i was playing with my feet`,
      `behold my geometry`,
      `your ship looked tasty`,
      `sorry my dog is driving`,
      `cosmic vibe check failed`,
      `returned to stardust`,
      `my microwave beeped and i locked in`,
      `beep boop or whatever`,
      `get sent to the soup dimension`,
      `the stars aligned for that one`,
    ],
  },
  // Real player destroyed a bot
  death: {
    angry: [
      `bro WHAT`,
      `lagged so hard`,
      `my keyboard stopped working i swear`,
      `ok buddy`,
      `actual aimbot`,
      `hello?? where was my boost`,
      `nah thats bs`,
      `bruh`,
      `no shot that hit me`,
      `rigged game`,
      `my turn key is literally stuck`,
      `why is everyone targeting me`,
      `how did that even connect`,
      `ok {name} whatever`,
      `bro chill`,
      `i pressed shift i swear`,
      `who gave u that laser`,
      `im heated rn`,
    ],
    petty: [
      `enjoy the free kill i was eating`,
      `im coming right back for u`,
      `doesnt count i wasnt even looking`,
      `nice third party`,
      `lucky shot`,
      `ok {name} im remembering that`,
      `wait till i get a real laser`,
      `u only got me cuz i was low`,
      `counting that as a tie`,
      `wow real brave shooting me from behind`,
      `u just got lucky`,
      `my cat bumped my elbow`,
      `doesnt count i had single`,
      `bold move for someone in laser range`,
      `enjoy it while it lasts`,
      `keep that same energy in 5 seconds`,
      `i let u have that one`,
      `noted`,
    ],
    chill: [
      `ns`,
      `ok fair`,
      `lmao got me`,
      `respect`,
      `clean shot ngl`,
      `gg`,
      `wp`,
      `oof nice one`,
      `alright that was sick`,
      `fair enough`,
      `gg {name}`,
      `cant even be mad`,
      `ok u cooked me`,
      `dang good shot`,
      `well played`,
      `lol u got my number`,
      `smooth`,
      `deserve that one tbh`,
    ],
    sad: [
      `man...`,
      `i just spawned too`,
      `pain`,
      `why is it always me`,
      `rip my upgrades`,
      `not again`,
      `i had a family`,
      `there goes my whole build`,
      `sigh`,
      `i just wanted to vibe`,
      `cant have anything nice in space`,
      `my poor ship`,
      `bro i was literally minding my business`,
      `it be like that`,
      `oof my soul`,
      `welp`,
      `why {name} why`,
      `back to single laser i guess`,
    ],
    weird: [
      `tell my ship i loved her`,
      `brb recalibrating my soul`,
      `i dropped my soup`,
      `my monitor turned off`,
      `evaporated`,
      `turning into space dust brb`,
      `my hamster unplugged my thrust`,
      `ow my polygons`,
      `i forgot how to steer mid fight`,
      `going to the shadow realm`,
      `my brain lagged not my wifi`,
      `did u just delete my atoms`,
      `goodbye cruel sector`,
      `i was busy admiring a star`,
      `uninstalling gravity`,
      `my hull privileges have been revoked`,
      `respawning with worse posture`,
      `folded like a lawn chair`,
    ],
  },
}

const PERSONALITIES = [
  {kill: `cocky`, death: `angry`},
  {kill: `cocky`, death: `petty`},
  {kill: `happy`, death: `sad`},
  {kill: `happy`, death: `chill`},
  {kill: `petty`, death: `petty`},
  {kill: `petty`, death: `angry`},
  {kill: `chill`, death: `chill`},
  {kill: `weird`, death: `weird`},
  {kill: `weird`, death: `sad`},
  {kill: `happy`, death: `weird`},
]

// Pick one random element from a non-empty array
function random_item(list) {
  return list[Math.floor(Math.random() * list.length)]
}

// Pick a kill/death sentiment pairing that gives each bot a subtle recurring vibe
function pick_personality() {
  return random_item(PERSONALITIES)
}

// Choose a sentiment bucket for this outcome, favoring the bot's personality while staying varied
function pick_sentiment(outcome, bot) {
  let groups = BOT_CHAT_MESSAGES[outcome]
  let names = Object.keys(groups)

  if (!bot.chat_personality) {
    bot.chat_personality = pick_personality()
  }

  let preferred = bot.chat_personality[outcome]

  if (preferred && groups[preferred] && (Math.random() < PERSONALITY_MATCH_CHANCE)) {
    return preferred
  }

  return random_item(names)
}

// Pick a message from the chosen sentiment, avoiding recent repeats and overlong inline names
function pick_message(outcome, sentiment, opponent_name, recent_messages) {
  let pool = BOT_CHAT_MESSAGES[outcome][sentiment]
  let allow_name = Boolean(opponent_name) && (opponent_name.length <= MAX_INLINE_NAME_LEN)
  let eligible = pool.filter(line => allow_name || !line.includes(`{name}`))
  let fresh = eligible.filter(line => !recent_messages.includes(line))
  let source = fresh.length ? fresh : eligible
  let template = random_item(source)
  recent_messages.push(template)

  if (recent_messages.length > RECENT_MEMORY) {
    recent_messages.shift()
  }

  if (template.includes(`{name}`)) {
    return template.replaceAll(`{name}`, () => opponent_name)
  }

  return template
}

// Estimate a human-like typing delay so chat messages arrive naturally after a kill or death
function calc_typing_delay(msg) {
  let base = TYPING_MIN_MS + Math.floor(Math.random() * (TYPING_MAX_MS - TYPING_MIN_MS))
  let typed = msg.length * TYPING_PER_CHAR_MS
  return Math.min(TYPING_CAP_MS, base + typed)
}

module.exports = (io, App) => {
  let pending_chats = new Map()
  let recent_messages = []
  let last_global_chat = 0
  App.bot_chat_messages = BOT_CHAT_MESSAGES

  // Drop queued chat for one removed bot, or clear every queued bot chat when called with no ship
  App.clear_bot_chat = (ship = null) => {
    if (ship) {
      pending_chats.delete(ship)
      return
    }

    pending_chats.clear()
  }

  // Maybe queue a casual bot chat reaction when a bot kills a real player or gets destroyed by one
  App.on_bot_kill_event = (destroyed_ship, destroyer, mode) => {
    if (!destroyed_ship || !destroyer || (destroyed_ship === destroyer)) {
      return
    }

    let bot_killed_human = Boolean(destroyer.is_bot) && !destroyed_ship.is_bot
    let human_killed_bot = !destroyer.is_bot && Boolean(destroyed_ship.is_bot)

    if (!bot_killed_human && !human_killed_bot) {
      return
    }

    let raw_chance = App.vars.bot_chat_chance
    let chance = raw_chance === undefined ? DEFAULT_CHAT_CHANCE : Number(raw_chance)

    if (!Number.isFinite(chance) || (chance <= 0)) {
      return
    }

    let bot = bot_killed_human ? destroyer : destroyed_ship
    let human = bot_killed_human ? destroyed_ship : destroyer

    if (!App.ships.includes(bot) || App.are_bots_idle?.()) {
      return
    }

    let now = Date.now()

    if (pending_chats.has(bot)) {
      return
    }

    if ((now - last_global_chat) < GLOBAL_COOLDOWN_MS) {
      return
    }

    if ((now - (bot.last_chat_date || 0)) < BOT_COOLDOWN_MS) {
      return
    }

    if ((Math.random() * 100) >= chance) {
      return
    }

    let outcome = bot_killed_human ? `kill` : `death`
    let sentiment = pick_sentiment(outcome, bot)
    let msg = pick_message(outcome, sentiment, human.username, recent_messages)
    let delay = calc_typing_delay(msg)
    last_global_chat = now
    bot.last_chat_date = now

    pending_chats.set(bot, {
      msg,
      sentiment,
      outcome,
      send_at: now + delay,
    })
  }

  // Deliver any queued bot chat messages whose typing delay has elapsed
  App.update_bot_chat = (now = Date.now()) => {
    if (!pending_chats.size) {
      return
    }

    for (let [bot, entry] of pending_chats.entries()) {
      if (!App.ships.includes(bot)) {
        pending_chats.delete(bot)
        continue
      }

      if (now >= entry.send_at) {
        pending_chats.delete(bot)

        App.emit_all(`update`, {
          type: `chat_msg`,
          username: bot.username,
          msg: entry.msg,
        })
      }
    }
  }
}

