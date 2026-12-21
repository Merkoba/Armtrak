# Bots

AI-controlled bot ships that roam the map and fight, so the server never feels
empty. This started as the build spec; it is implemented in `sockets/bots.js`
(brain and manager) and `sockets/bot_chat.js` (chat), and the sections below
describe how it works.

## Decisions (agreed)

| Topic | Decision |
|---|---|
| Identification | Bots use tagged names, e.g. `[bot] Vex` |
| Stats | Bots count fully: kills, deaths, upgrades, skulls, scoreboard, same as players |
| Count | Fill to a target: bots fill up to `bot_target_ships` total ships and all leave as humans join (`bot_min: 0`) |
| Targets | Free-for-all: bots fight bots and humans alike |
| Idle | Bots **freeze** (stay on the map, stop thinking) when nobody is spectating with a visible tab and there are no humans, or every human is AFK/inactive |
| Chat | No join/leave messages for bots |
| Respawn | Same delay as players (`RESPAWN_TIME`, 5 s) |
| Admin | No per-bot kick. Commands: `bots on`, `bots off`, `bots <n>` (fixed count), `bots auto` (dynamic), `bots` (status) |

Note on stats: all stats are already in-memory only (`kills`, `deaths`,
`lasers_hit`... live on the `Ship` and reset in `reset()`), nothing goes to
`data/`. So "fully count" needs no special handling, it is just the default.

## Why this is cheap in this codebase

The server is authoritative and input-driven. A human client only sends key states:

- `ship_update` (`sockets/sockets.js`) → `App.ship_update` (`sockets/ships.js`)
  sets `up_arrow`, `down_arrow`, `left_arrow`, `right_arrow`, `charge_press`,
  `shift_press`, `fire_press` on the ship.
- `fire_laser` (`sockets/sockets.js`) → `App.fire_laser(ship)` for a single tap
  shot (cooldown enforced server-side by `ship.laser_lock`).

The simulation (`App.update_simulation` in `sockets/game.js`) then runs
`move_ships`, `move_lasers`, `check_lasers`, `check_laser_charges`,
`check_fuel`, and the boost/regen/boom/warp loops act on those flags.

**A bot is a normal `App.Ship` with no socket, plus a brain that writes the same
flags each tick and calls `App.fire_laser(ship)` directly.** Movement, physics,
weapons (including flame/blade fuel), damage, burning, warps, safe zone rules,
respawn, upgrades and skulls all work unchanged.

`ship.get_socket()` already returns `null` when `ship.socket` is null, and every
per-player emit in `ships.js` (`burn`, `on_upgrade`, `pick_laser`, `bounce`...)
is guarded by `if (socket)`, so bots won't crash those paths.

## Files

| File | Change |
|---|---|
| `sockets/bots.js` (new) | Bot manager + brain. Auto-loaded by `sockets/main.js` (it requires every `sockets/*.js`) |
| `sockets/game.js` | `App.start_game` calls `App.start_bots()`; `update_simulation` calls `App.update_bots()` **before** `App.move_ships()` |
| `sockets/ships.js` | `is_bot` field (in `to_obj`); `pick_laser()` fallback for bots; `App.ship_update` stamps `last_input_date` |
| `sockets/sockets.js` | The `fire_laser` handler also stamps `last_input_date` |
| `sockets/players.js` | Server-full check counts humans only; a join can evict a bot |
| `sockets/commands.js` | `bots` admin command (+ `HELP` / `USAGE` entries) |
| `sockets/warps.js` | Nothing if the `pick_laser()` fallback lives in `ships.js` |
| `vars.json` | Bot settings (below) |
| `public/js/main/sockets.js`, `game.js` | **Required**: silent removal for bots (see Removing). Optional: bot styling in name label / scoreboard |
| `tests/helpers/game.js` | Add `sockets/bots.js` to `game_modules` |
| `tests/bots.test.js` (new) | Tests (below) |
| `README.md` | Mention bots + the vars |

No new dependencies.

## Config (`vars.json`)

```json
"bots_enabled": true,
"bot_target_ships": 5,
"bot_spectator_ships": 10,
"bot_min": 0,
"bot_max": 5,
"bot_think_ms": 100,
"bot_reaction_ms": 250,
"bot_aim_jitter": 8,
"bot_fire_cone": 12,
"bot_view_distance": 700,
"bot_charge_rate": 0.5,
"bot_charge_cooldown_ms": 2500,
"bot_boost_refill": 80,
"bot_bravery": 0.5,
"bot_idle_minutes": 3,
"bot_names": ["Vex", "Orrin", "Kestrel", "Nyx", "Brack", "Sable", "Ion", "Rook", "Moth", "Zed"]
```

- Wanted bot count:
  - `0` when bots are off (`App.bots_enabled` false).
  - `App.bot_fixed_count` when an admin set a fixed number (`bots <n>`).
  - With no humans flying (auto): `bot_spectator_ships`, a bigger crowd so
    spectators get a show. `0` or a missing value turns it off.
  - Otherwise (auto): `clamp(bot_target_ships - humans, bot_min, bot_max)`, where
    `humans` = all non-bot ships (AFK included, they still hold a slot). With
    `bot_min: 0`, bots all leave once `bot_target_ships` humans are on.
  - Always capped so bots never push the total past `max_players`.
- Idle does **not** change the count, it only freezes the bots (see Idle rule).
  So an empty server keeps `bot_spectator_ships` frozen bots waiting.
- Adjust gradually in auto mode: at most one bot added or removed every few
  seconds, so it doesn't churn when people join and leave. Admin changes
  (`bots off`, `bots <n>`) apply immediately.
- `bots_enabled` in `vars.json` is only the startup default. The live state is
  `App.bots_enabled` and `App.bot_fixed_count` (`null` = auto), set by the admin
  command. They reset on server restart (persisting them via `App.write_file`
  like `nsfw` is a possible later addition).
- `App.vars` is sent to the client (`app.js` strips only `allowed_domains`), so
  the bot vars are public. That's harmless. The client should use `ship.is_bot`
  for styling, not `bot_names`.

## Bot lifecycle (`sockets/bots.js`)

### Creating

```js
// Make a socketless ship driven by the bot brain
App.create_bot = () => {
  let name = App.add_username(`[bot] ${pick_unused(App.vars.bot_names)}`)
  let ship = new App.Ship(name, `random`) // set_model_mode treats `random` (or falsy) as a random model
  ship.is_bot = true
  ship.socket = null
  ship.brain = new_brain()
  ship.place_at_spawn()
  App.ships.push(ship)

  // No `joined` event: no chat message for bots. Clients add the ship on
  // the next game_update (unknown ships in it are created automatically)
}
```

- Bypass `App.clean_username` for bots. It strips `[` `]`, so **humans can never
  type a name that looks like a bot**, which is good, no impersonation check needed.
- `set_model_mode("random")` gives a random model, like a player who picked random.

### Removing

Use `App.remove_ship(ship)` (it splices from `App.ships`, clears attached
flame/blade lasers and the burner), then tell clients to drop the ship.

**Client change needed:** the only way the client removes a ship today is the
`disconnection` event, and `App.on_disconnection` (`public/js/main/game.js`)
always prints "X has left". Since bots leave silently, emit
`{type: "disconnection", username, silent: true}` and make
`on_disconnection` skip the chat message when `data.silent` is set (still calling
`App.remove_ship(data.username)`). That's a two-line client change.

Which bot goes first: one that is dead (waiting to respawn), else the one with
the **lowest kills**, so a bot on a streak isn't yanked mid-fight. Removing a
dead bot is safe: `respawn()` runs from a `setTimeout` and bails if
`!App.ships.includes(this)`. Don't call removal from inside `App.destroyed`
itself (it runs `reset()`/`respawn()` on the ship right after); removal from
the bot tick or the admin command is fine.

### Death and respawn

Nothing special: `App.destroyed` → `reset()` → `respawn()` already works for any
ship, with the same `RESPAWN_TIME` (5 s) as players. On respawn also reset the
brain (`ship.brain = new_brain()`), e.g. by detecting `destroyed` going from
true → false in `update_bots`.

### Server restart

Bots are rebuilt from scratch by `start_bots`. Nothing is persisted.

## Idle rule

```
humans = App.ships.filter(s => !s.is_bot)
active = humans.filter(s => !s.afk && !inactive(s))
idle   = !has_watching_spectator() && (active.length === 0)
```

- Visitors land in spectator mode, so a spectator (a socket without a ship) whose
  tab is showing keeps the bots running: `App.has_watching_spectator`. Clients
  report a hidden tab with the `presence` event (`socket.ak_hidden`), so a
  forgotten background tab doesn't keep them awake.

- AFK today is **manual** only: the player types `afk`, the client emits `afk`,
  `App.go_afk` → `ship.go_afk()` sets `afk = true` and `visible = false`. AFK
  ships are invisible, so bots ignore them as targets anyway.
- Many players just tab away without typing `afk`, so also add an inactivity
  check: in `App.ship_update`, stamp `ship.last_input_date = Date.now()` when
  any flag changes (and in the `fire_laser` handler and on deliberate actions like chat, board posts or media picks, see `activity_events` in `sockets/sockets.js`). A human is inactive after
  `bot_idle_minutes` without input. This is server-only and doesn't change AFK
  semantics for the player.

What "idle" does to bots (decided): **freeze**.

- On entering idle: `reset_arrows(true)` on every bot (this also releases
  `fire_press`, so a flame/blade ends after `FUEL_MIN_BURN` via `check_fuel`) and
  skip the brain while idle. Bots coast to a stop (`decrease_speed`) and sit.
- They stay normal ships: still visible, still hittable, regen still works.
  That's fine, since idle means no active human is around to care.
- Lasers already in flight still land. A bot that was mid-fight can still die
  or score a kill a moment after freezing; that's acceptable.
- On leaving idle (an active human appears): reset each bot's brain (fresh
  target, `engage_date`) so they don't instantly snap onto the returning player.
  Give them the normal `bot_reaction_ms` delay.
- Cheap: frozen bots cost one flag check per tick each.
- Edge: an *inactive* (not AFK) human stays visible. Frozen bots won't shoot
  them, but a frozen bot is a free kill for them when they come back. That's fine.

## Admin command (`sockets/commands.js`)

One command, following the existing `if (cmd === ...)` chain and `out(...)`
replies:

| Command | Effect |
|---|---|
| `bots` | Status: on/off, mode (`auto` or fixed n), current bot count, idle or not |
| `bots on` | `App.bots_enabled = true`; bots fill in per the current mode |
| `bots off` | `App.bots_enabled = false`; remove every bot immediately (silent removal) |
| `bots <n>` | `App.bot_fixed_count = n` (integer, `0`..`max_players`); add/remove right away to reach n. Also turns bots on |
| `bots auto` | `App.bot_fixed_count = null`; back to the dynamic fill-to-target rule |

- Add a line to `HELP`: `bots [on | off | auto | <n>]`.
- Reject a non-integer or out-of-range n with a short usage message.
- A fixed count still freezes when idle and still yields to humans when the
  server is full (a joining human evicts a bot).
- `App.sync_bots(immediate)` in `bots.js` does the add/remove work; the command
  calls it with `immediate = true`, and the periodic tick calls it with `false`
  (one bot change at a time).

## Server full check

`App.on_add_user` (`sockets/players.js`) refuses joins when
`App.ships.length >= App.vars.max_players`. Bots must not block humans:

Do both:

- Refuse only when **humans** fill the server:
  `App.ships.filter(s => !s.is_bot).length >= max_players`.
- Otherwise, if the total `App.ships.length >= max_players` (bots are taking the
  slot), silently remove one bot (same choice rule as Removing) before
  `create_ship`. This is what keeps a fixed `bots <n>` from ever locking out a
  human, and keeps the total at or under `max_players`.

## The brain

### Tick model

- `App.update_bots()` runs every simulation tick (60 fps) but each bot only
  **thinks** every `bot_think_ms` (~100 ms, staggered by bot index so they don't
  all think on the same tick). Between thinks it keeps its last flags, like a
  human holding keys.
- Thinking is cheap: a handful of bots × all ships distance checks. No
  pathfinding, so no performance concern.
- Wrap each bot's think in its own `try/catch` (log and continue). The whole
  `update_simulation` runs inside a single `App.safe_run`, with no per-ship
  isolation, so an exception in `update_bots` would otherwise skip
  `move_ships`, `move_lasers` and the rest of that tick for everyone.

### Geometry helpers (server)

- Rotation: `0` = up, clockwise positive, y grows downward (see `fire_laser`:
  `nose_y = y - offset * cos(rot)`). So the bearing from A to B is
  `App.normalize_angle(to_degrees(Math.atan2(dx, -dy)))`.
- **The map wraps** (`App.wrap_coords`, `bg_width`/`bg_height` 3000). Use the
  shortest wrapped delta: `dx = ((bx - ax + W*1.5) % W) - W/2` (same for y).
  Otherwise bots fly the long way across the map.
- `App.angle_diff(from, to)` (`public/js/shared/shared.js`) gives the signed
  shortest turn. `> deadzone` → `right_arrow`, `< -deadzone` → `left_arrow`.
- **Confusion swaps left and right** (`on_left_arrow` calls `turn_right` while
  `ship.confused`). Either invert the bot's turn flags while confused (perfect
  play), or don't (the bot gets confused like a human, more fun). Recommend:
  don't invert, but stop firing while confused.
- Turn rate is `rotation_step` / `rotation_step_moving` degrees per tick, so
  use a deadzone of about `rotation_step` to avoid jittering left/right.

### States

A small state machine per bot, re-evaluated each think:

1. **Wander**: no target in `bot_view_distance`. Pick a random waypoint (avoid
   the safe zone and warps), fly to it with `up_arrow`, pick a new one when it's
   reached or after a timeout. Sometimes aim at a live warp instead and shoot it,
   since destroying warps grants upgrades (`App.on_warp_hit` → `upgrade()`).
2. **Engage**: a target is chosen. Turn toward the lead point, thrust to keep a
   preferred range (laser type dependent, see Weapons), fire when the aim error
   is under `bot_fire_cone` (plus jitter) and `Date.now() >= ship.laser_lock`.
3. **Retreat**: low health alone is not a reason to run. At or below
   `low_health` % the bot sizes up the fight (`retreat_plan`): it only runs when
   outnumbered (2+ threats within 450 px) or outgunned (the nearest enemy has more
   than `1.2 + bravery` times its HP; `bot_bravery` is the base, each brain gets
   ±0.25). Otherwise it keeps fighting from a bit further back
   (`WOUNDED_RANGE_MULT`). When it does run:
   - **Zone**: only if the zone is open to it and its edge is within 600 px. The
     run commits until the zone is reached, then the bot heals inside until 60 %.
   - **Break contact**: veer away at an angle (not a straight line), urgent-boost
     if the enemy is close, so regen starts after 2 s without damage.
   - **Last stand**: enemy within 200 px and booster under 40 means it can't get
     away, so it doesn't turn its back and fights instead.
   A retreat lasts at least 2 s, and after one ends the bot can't start another
   for 10 s, so it doesn't yo-yo out of fights.
   Regen (`App.start_regen_loop`, `game.js`): once a second, after 2 s
   without damage, +3 HP outside or **+6 HP inside the safe zone**, halved at
   5+ kills.
4. **Evade** (optional, later): if a laser is heading at the bot within a short
   time-to-impact, turn perpendicular and boost.

### Target selection

Candidates: `ship.visible && !ship.destroyed && ship !== me && !ship.in_safe_zone
&& !ship.is_invulnerable()` (spawn protection, see `is_invulnerable()`).
`ship.afk` ships are invisible so they drop out on their own.

Score = distance (wrapped) with modifiers:
- Prefer whoever last damaged me (`brain.last_attacker`, which could be set by
  wrapping `on_hit` or by checking `health` drops plus the nearest shooter).
- Small bonus for skull ships (bigger reward: 3 upgrades on a skull kill).
- **Sticky**: keep the current target unless a new one is much better
  (e.g. 30% closer), so bots don't flip-flop.
- Free-for-all: humans and bots treated the same. Optionally give humans a
  small preference so a lone human always has company.

### Aiming

- Lead the target: `t = dist / laser_speed`, aim at `target + target_v * t`
  (`vx`/`vy` are on the ship). Laser speed comes from
  `App.Laser.types[ship.laser_type].speed`. It is **not** added to the ship's
  speed (`Laser.build` sets `laser.speed = obj.speed`), so the lead math is plain.
  Check that laser and ship speeds use the same per-tick units (`move_lasers` vs
  `movetick`) before relying on it.
- Add human-like error: a random offset of ±`bot_aim_jitter` degrees,
  re-rolled every think, plus a `bot_reaction_ms` delay before reacting to a new
  target (store `brain.engage_date`).
- Charged shot: a real tactic, not a rare accident. The bot aims at where the
  target will be when the charge releases (relative motion over the remaining
  build-up ticks, then lead for the charge laser's flight) and may start while
  still closing in, so the shot is ready as it reaches range. While a charge is
  possible it starts with a per-second chance of `bot_charge_rate`, ×2.5 when the
  target is an easy mark (frozen/slowed, confused, shooting a warp, being hit by
  someone else, fleeing in a straight line, or at the opening of a fight). It
  tolerates aim slips under 300 ms, drops the charge if it's about to release
  off-target, never charges at a blade-shielded target, and waits
  `bot_charge_cooldown_ms` after each charged shot. Not for flame/blade (melee
  lasers have no charge), and the skull can charge.

### Weapons

Bots get lasers the normal way: `upgrade()` on kills/warps picks random lasers
via `change_laser_type()`. Behaviour per type (see `App.Laser.types` in
`sockets/lasers.js`):

- **Normal projectile lasers**: tap fire via `App.fire_laser(ship)` respecting
  `laser_lock`. Preferred range ≈ half the laser's `max_distance`.
- **Flame / blade (melee, `App.melee_lasers`)**: they need `fire_press` held,
  not taps (`App.check_fuel` ignites when `fire_press` is set and drains fuel).
  Close to melee range, hold `fire_press` while in range, release when out of
  range or `fuel_locked`, then kite until the tank refills
  (`fuel_locked` clears at `FUEL_UNLOCK_RATIO`). Blade also shields
  (`shielded()`), so a blade bot can charge straight in.
- **Mines**: drop them while fleeing or circling. Low priority.
- **Skull**: every shot becomes `skull` automatically, just fire normally.

### Boost

`shift_press` drains `booster` (5 per 250 ms step, +3 per step when released);
locking at 0 (`lock_boost`). Bots boost in committed bursts (`update_boost`):
- **Chase** bursts (closing distance) only start from a tank of at least
  `bot_boost_refill` and stop at 25, keeping the rest for emergencies.
- **Urgent** bursts (retreats, melee kiting, deadly warps) start from 20 and may
  drain the tank.
- A burst runs at least 750 ms unless the tank runs dry, and at most 1.5 s
  (chase) or 1 s (urgent) before it's re-decided.
This hysteresis replaces a single "boost while above 30" threshold, which made
bots stutter (refill to 33, boost one step, release, repeat). Charged shots can't build up while boosting
(`check_laser_charges` skips ships with `ship.boost`); normal taps still fire.

### Hazards

- **Deadly warps**: `warp.deadly` kills on contact (`movetick` → `App.at_warp`),
  ignoring spawn protection. Bots must steer around deadly warps (treat them as
  a repulsor: if the next ~0.5 s of travel overlaps one, turn away).
- **Live warps** teleport (`App.warp`). It's fine to fly through them, which is
  maybe even fun, but the bot should drop its waypoint afterward.
- **Ship collisions**: `check_ship_collision` → random crash/bounce. No special
  handling; maybe avoid ramming at low health.
- **Self destruct / boom**: skip for v1. Later: a low-health bot surrounded by
  enemies could `start_self_destruct()` (see the `boom_distance` logic).

## Ship changes (`sockets/ships.js`)

1. `this.is_bot = false` in the constructor, and add `is_bot` to `to_obj()`.
   It doesn't need to be in `SHIP_SYNC_FIELDS`: it never changes after creation,
   and new ships start with `changed = true`, so it goes out with the first
   full object.
2. `pick_laser()`: for a socketless ship nothing happens today, so the 25%
   `laser_picker_chance` warp reward (`sockets/warps.js`) is **silently
   lost**. Fix:
   ```js
   if (!socket) {
     // Bots (and disconnected ships) can't use the picker, give a random laser instead
     this.change_laser_type()
     return
   }
   ```
3. `App.ship_update` and the `fire_laser` handler: stamp `last_input_date` (for the
   inactivity check).

## Things already safe (verified)

- **Admin commands** (`sockets/commands.js`, `sockets/admin.js`) target players
  through sockets (`get_socket_by_username`, `socket.ak_ship`), so bots can't be
  kicked or banned (they don't have an IP). Decided: no per-bot kick; bots are
  controlled through the `bots` command (see Admin command).
- **Chat**: bots don't chat. Optional flavor: canned taunts on a kill, rate-limited.
- **Images/media**: tied to sockets, bots never trigger them.
- **Session ship ids** (`App.session_ship_ids`, `replace_stale_ship`) only look
  at ships in a session's id list, and bots are never in one.
- **Name collisions**: `App.add_username` dedupes against all ships, and humans
  can't produce `[` `]`.
- **Laser ownership**: lasers keep `laser.ship` / `username`; client lasers
  look up the owner by username (`public/js/main/lasers.js`), and bots have
  unique usernames.
- **Per-player emits** (`burn`, `upgrade`, `bounce`, etc.) are guarded by
  `get_socket()`.

## Client (optional polish)

Only the `silent` disconnection check is required (see Removing). Nice to have:
- `public/js/main/feedback.js:154` name label: a 🤖 or dimmer color when `ship.is_bot`.
- `public/js/main/stats.js` scoreboard: mark bots.

## Tests (`tests/bots.test.js`)

Use `tests/helpers/game.js` (fake clock, no sockets); add `sockets/bots.js` to
its `game_modules`.

- Bots spawn up to the target in auto mode; when idle they stay but freeze
  (all flags false, no new lasers fired over N ticks).
- Leaving idle resets brains (no instant fire on the returning human).
- `bots off` removes all bots; `bots 3` gives exactly 3; `bots auto` returns to
  the fill rule; invalid input is rejected.
- Bot removal emits `disconnection` with `silent: true`; bot creation emits no `joined`.
- Bot count drops as humans join; a full server evicts a bot for a human.
- All humans AFK (and/or inactive) → bots freeze.
- A bot turns toward and fires at a stationary target in range; lasers are created
  and respect `laser_lock`.
- A bot with flame/blade holds `fire_press` in range and stops when `fuel_locked`.
- A bot avoids a deadly warp in its path (doesn't die to it over N ticks).
- A bot killed respawns after `RESPAWN_TIME` and its brain resets.
- A removed (evicted) bot that was dead doesn't respawn (the `respawn` guard).
- `pick_laser()` on a socketless ship changes the laser.
- Wrapped-distance helper: targets across the map edge resolve to the short path.
- No exceptions over a long soak: 5 bots fighting for ~10k ticks.

## Build order (suggested)

1. `is_bot` field, `pick_laser` fallback, server-full fix. (small, safe)
2. `bots.js` manager: create/remove, fill-to-target, freeze-on-idle, silent
   removal (+ the client `silent` check), `bots` admin command. Bots just sit there.
3. Brain v1: wander + engage with projectile lasers + retreat.
4. Melee laser handling, boost, deadly-warp avoidance.
5. Tests, then tune `bot_aim_jitter` / `bot_reaction_ms` by playing.
6. Client polish + README.
7. Later: evade, mines, self-destruct, chat taunts, saving the `bots` settings
   across restarts, per-bot personality (aggressive / cautious / sniper weights).

## Tuning notes

- Perfect aim is no fun. Start with jitter ~8°, reaction ~250 ms, and maybe
  per-bot skill levels from 0.6–1.0 that scale jitter and reaction.
- Give bots a reason to spread out (wander waypoints far from other bots) so a
  joining human doesn't get mobbed at spawn. Optionally bots ignore humans for
  the first few seconds after the human spawns (on top of spawn invulnerability).
- Watch that bots don't farm each other into permanent skulls while humans
  are around; if they do, lower bot-vs-bot target preference.

## Open questions

All resolved (see Decisions). Left to tune while playing: `bot_aim_jitter`,
`bot_reaction_ms`, and whether per-bot skill levels (`bot_skill`) are worth adding.
