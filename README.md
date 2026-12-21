# Armtrak

New Look:

![Armtrak](screenshots/screenshot.jpg)

![Armtrak](screenshots/about.jpg)

![Armtrak](screenshots/ships.jpg)

![Armtrak](screenshots/confusion.jpg)

**An original multiplayer 2D space shooter built with Node.js, Socket.IO, and PixiJS — featuring a lockable Safe Zone, a shared image canvas, 16 wild laser types, destructible warps, boost-reflection, and a shared YouTube jukebox.**

Land directly in **Spectator Mode** to watch the live `3000 × 3000` wrap-around arena, read chat, listen to the jukebox, or browse and post on the anonymous board—then click **Launch** in the top right whenever you're ready to pick a callsign and fly (or click **Spectate** anytime to return to spectator mode). Fight other players and warps to upgrade your ship's health, speed, and weaponry: your first upgrade steps your laser from `single` to `double`, and subsequent upgrades cycle in order through `+10` max health (up to `200`), `+0.14` max speed (up to `2.2`), and a random laser (looping through a shuffled order of every type)—while getting destroyed resets your stats back to baseline.

---

## What Makes Armtrak Unique

Beyond classic 2D arcade dogfighting, Armtrak layers together a set of original multiplayer sandbox mechanics:

- **Shared Image Canvas** — Drop images directly onto the shared map via drag-and-drop, file upload, direct URL, or `img <query>` search. A background Sharp worker optimizes them before they appear for everyone.
- **Lockable Safe Zone** — The center of the map shields ships from damage and doubles health regeneration—but **shooting the Safe Zone toggles its lock** (green = open, red = locked). Locked zones bounce ships away, `charge` and `bomb` shots ricochet off the perimeter, and **Skull** players are barred from entering.
- **16 Distinct Laser Types** — From `double`, `triple`, `quad`, and `mirror` shots to `ripple` waves, `freeze` beams, steering-inverting `confusion` shots, size-doubling `big` beams, proximity `mines`, exploding `bomb`s, nose-mounted `flame`throwers, spinning `blade` shields, and warp-traveling `spores`.
- **Speed Boost & Laser Reflection** — Hold `Shift` to burn booster energy for extra speed and a **66% chance to reflect** incoming non-static lasers right back into the arena.
- **Melee Lasers & Laser Fuel** — `flame` and `blade` are melee lasers attached to your ship. They last while `Space` is held, draining a fuel tank (shown next to the laser name) that refills when released, and an emptied tank can't relight until it's back to 25%. Since holding `Space` is what keeps them going, **melee lasers have no charged shot**. They also go out when you enter the Safe Zone.
- **Moving, Destructible Warps & Warp Rifts** — Four warps relocate across the arena every 5 minutes. Shoot an active warp down (`300 HP`) for a guaranteed **+1 upgrade**—destroyed warps bounce lasers, and destroying a warp with a `confusion` laser turns it into a **deadly trap** that zaps ships on contact. Flying through an active warp teleports you away, with a **25% chance** (`warp_rift_chance`, with a per-player `warp_rift_cooldown_seconds` cooldown) of pulling you out of arena time into **Signal Echo**, a neon pattern-memory unlock: watch two long arrow patterns (6 then 7 steps) and repeat them with the Arrow keys within `warp_rift_time` (16s). There are no replays and no retries, a single wrong key fails. The server owns the patterns and judges every keypress (presses sent before a pattern finishes playing count as misses), so the client can't fake a win. Unlock it to open the **Laser Picker** (a tactical grid overlay centered over the arena with weapon emblems, live stats on selection/hover, a countdown bar, `Random` / `Keep` quick-actions, and full keyboard or mouse control via Arrow keys + `Space`/`Enter` or click that works across Full, Map, and Mini layouts) before re-materializing at the warp's saved exit coordinates—or fail and be cast out at the exit **confused**.
- **Fair Reappearances** — Ships get `3s` of spawn protection, and a shorter `1.5s` shield when coming back from `afk` or a Warp Rift that drops the moment they fire. Protected ships can't be hurt, and can't ram others either. A Rift exit is re-picked if a warp moved onto it while you were inside. Hit Rate counts warp hits as hits, and a `flame` or `blade` burst as one shot that lands once.
- **Skull Mode & Kamikaze Self-Destruct** — Rack up **10 kills** to become a **Skull** (triple high-damage skull blasts, barred from the Safe Zone, worth **3 upgrades** to whoever takes you down). When critically damaged (`≤ 30 HP`), hold `Enter` to overload your ship in a `200`-damage blast against nearby ships and warps.
- **AI Bots** — AI-controlled ships roam the arena, shoot warps for upgrades, fight humans and each other with any laser (including melee fuel, boost, charged shots and mines), boost in committed bursts, open fights and punish slowed, confused or distracted targets with charged shots, back off while still shooting when hurt and only run (to a nearby safe zone, or out of contact so regen starts) when actually losing, make a last stand when cornered, steer around deadly warps, and occasionally drop casual sentiment-based chat messages after killing or being destroyed by a human (marked with `🤖` in the leaderboard and ship stats). By default bots fill the server up to `bot_target_ships` (5), grow to a bigger crowd of `bot_spectator_ships` (10) while nobody is flying so spectators get a show, leave silently as humans join, yield slots when the server is full, and freeze when nobody is around: no active human pilots and no spectator with the game's tab showing (so visitors landing in Spectator Mode always find a live arena). Tune them in `vars.json` (`bots_enabled`, `bot_target_ships`, `bot_spectator_ships`, `bot_min`, `bot_max`, `bot_think_ms`, `bot_reaction_ms`, `bot_fire_delay_ms`, `bot_aim_jitter`, `bot_fire_cone`, `bot_view_distance`, `bot_charge_rate` (per-second chance to start a charged shot while one is possible), `bot_charge_cooldown_ms`, `bot_boost_refill` (booster level a bot waits for before starting a chase boost), `bot_bravery` (0–1, how bad the odds must be before a hurt bot runs), `bot_idle_minutes`, `bot_chat_chance`, `bot_names`) or control them live with the `bots` console command.
- **Shared YouTube DJ & Proximity Chat** — Play background audio for the whole server with `yt <query>` or a YouTube URL, and switch between **Global Chat** and whisper-range **Local Chat** (only ships within a small `300 × 300` area around you can hear it) with `Tab` or the **Global Chat** / **Local Chat** tabs under the minimap; a pulsing dot on a tab means players wrote there while you weren't looking. Type `@name` to mention any online player (including yourself) with live dropdown autocomplete (`ArrowUp`/`ArrowDown` to browse, `Tab`/`Enter` or click to insert, `Escape` to dismiss)—messages mentioning you stand out with a highlighted row and styled `@name` pill. The Local tab opens with a short note on using it as a hidden room: meet at an agreed image or corner, then go `afk` to stay out of sight. Every player gets a stable color tint (derived from their name) on their chat name, chat notices (joins, leaves, renames, images, songs, warps), kill feed entries and leaderboard row; ship labels on the map stay white.
- **Anonymous Text Board** — Click **Board** in the bottom bar (or type `board`) to open a dark, translucent chan-style textboard over the arena while keeping the music player and chat sidebar visible—works straight from **Spectator Mode** (no need to launch a ship) or while `afk`. When new threads or non-saged replies arrive while the board is closed, the **Board** button lights up with a glowing activity indicator and corner beacon without shifting the bottom bar's layout—scoped to what's open in the board (any thread when on the catalog, or only new replies to that thread when a specific thread is open; saged replies stay quiet). Every post is completely nameless (`Anonymous`) with global sequential post numbers (`No. 1`, `No. 2`, …), catalog grid/list views with live filtering, `>greentext`, clickable `>>id` quote links with hover previews and backlinks, bump-on-reply with optional `sage` and bump/reply limits, live Socket.IO updates, rolling thread pruning, and zero-dependency SQLite persistence (`data/board.db` via built-in `node:sqlite`). **Image threads** link the board to the image canvas: every placed image has its own thread, reached from the **Thread** button in the image viewer. The thread only starts existing with its first comment (which counts as a reply for cooldowns and hourly caps, not as a new thread), so images nobody talks about don't fill the catalog. Image threads sit outside `board_max_threads`: they are capped by the number of placed images instead, so they never push normal threads out. Image threads show their picture in the catalog and at the top of the thread, with **Show on map** to move the camera to it. On the map, images with replies carry a small speech-bubble badge with the reply count that pulses when there are replies you haven't read; click it (or tap it while spectating) to open the thread. A thread lives as long as its image: when the image leaves the map for any reason (covered, replaced by its owner's newer images, pushed out by `max_images`, taken down by an admin or cleared), its thread and replies are deleted with it. Tune limits and cooldowns in `vars.json` (`board_max_threads`, `board_bump_limit`, `board_max_replies`, `board_max_subject_length`, `board_max_body_length`, `board_cooldown_seconds`, `board_thread_cooldown_seconds`, `board_grace_seconds`, `board_max_threads_per_hour`, `board_max_posts_per_hour`).
- **Hall of Fame** — The best single lives ever flown on the server are kept across restarts (`data/records.db`), both all-time and for the current day (resets at midnight UTC): longest **Kill Streak**, most warps destroyed (**Warp Breaker**), most upgrades (**Fully Loaded**) and most ships taken in one self-destruct (**Kamikaze**). Beating one is announced in the kill feed, once per life. Open it with the **🏆 Records** button in the Fleet Roster or by typing `records`. Records go by callsign (there are no accounts), bots can't hold them, and a count only qualifies past a small minimum (3 kills, 2 warps, 5 upgrades, 2 ships).
- **Phones & Tablets** — Touch screens get a floating steering stick and `Fire` / `Boost` / `Rev` buttons over the arena, with a compact layout for phones held sideways. See [Touch Controls](#touch-controls).

---

## Arsenal

| Laser | Behavior |
| :--- | :--- |
| `single` | Basic single shot *(default)* |
| `double` | Twin wing-mounted lasers *(first upgrade)* |
| `triple` | Fast 3-round burst |
| `quad` | 4-way spread volley |
| `mirror` | Fires forward and backward simultaneously |
| `ripple` | Dual wave-oscillating laser streams |
| `big` | Enlarges hit ships to `2×` size and damage for 12s |
| `bomb` | Explodes on impact or at max range; ricochets off the Safe Zone |
| `mines` | Stationary proximity mines (60s lifetime, up to 20 per player: laying more removes the oldest) that can also be shot to detonate. They leave the arena with their owner, and one touching a warp hits it once |
| `freeze` | Slows hit ships for 5s |
| `confusion` | Reverses target steering for 5s; turns destroyed warps deadly |
| `flame` | Close-range flamethrower attached to your ship's nose with burn damage over time. Hold `Space` to keep it burning |
| `blade` | Triangle of blades spinning around your ship that burns on contact and reflects lasers, while you keep full control. Hold `Space` to keep it spinning |
| `spores` | 3 fast-swooping bioluminescent orbs that seek nearby targets and burst through active warps |
| `charge` | Hold `Space` to fire a `100`-damage charged shot (ricochets off the Safe Zone). Not available with the melee lasers (`flame`, `blade`), where holding `Space` keeps them going instead |
| `skull` | Unlocked at 10 kills — triple `80`-damage skull volley |

---

## Controls & Chat Commands

### Controls

| Action | Input |
| :--- | :--- |
| Thrust / Reverse / Turn | `ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight` |
| Fire Laser / Charged Shot | Tap `Space` / Hold `Space` (melee lasers `flame` and `blade` have no charged shot, holding keeps them going instead) |
| Speed Boost (+ Reflection) | Hold `Shift` |
| Self-Destruct (at `≤ 30 HP`) | Hold `Enter` |
| Type in Chat / Send | Start typing any character / `Enter` |
| Recall Previous / Next Sent Message | `ArrowUp` / `ArrowDown` (while typing in chat) |
| Mention a Player in Chat | Type `@` to open autocomplete (`ArrowUp`/`ArrowDown`, `Tab`/`Enter` or click to insert, `Escape` to close) |
| Clear Chat & Focus Game | `Escape` |
| Switch Global / Local Chat | `Tab`, or click the `Global Chat` / `Local Chat` tabs under the minimap |
| Launch / Return to Spectator Mode | Click **Launch** in the top right to pick your callsign and deploy (a name already in use gets a number added, upper and lower case count as the same name); click **Spectate** (with a quick confirmation) to leave the arena and keep watching or browsing |
| Change Your Name & Settings (Ship Model, Layout, Image Brightness, Sound Effects Volume) | Click your name chip (or the **⚙** button while spectating) in the top right corner (mousewheel over a slider nudges it) |
| Laser Picker | `ArrowUp` / `ArrowDown` / `ArrowLeft` / `ArrowRight` to move, `Space` / `Enter` (or click) to pick, `Escape` to keep current |
| Laser Details & Visual Preview | Click your laser name in the top HUD bar, or any ship's laser pill in the Fleet Roster (`←` / `→` or footer dots browse all 16 lasers) |
| Fleet Roster & Pilot Stats | Click `Ships` or `Hit Rate` in the bottom bar (type to filter by name, laser, hull, or tag; sort by Name, Kills, Hit Rate, Speed, or HP), or click any player's name in chat for their dossier |
| About / Credits | Click the game icon in the top left corner, or type `about` |
| Pan / Zoom / Reset Camera | Left-drag / Mousewheel / Middle-click (canvas or minimap). While spectating, the camera follows the action by itself until you drag it, and a reset hands it back. It picks the hottest fight (shots, hits and kills, not just ships near each other), frames both fighters, won't cut away from a fight that's still going, holds on a kill for a moment before following the killer, cuts instead of panning across empty map, and follows a ship across the map edge once, but switches to another scene if it dips straight back so the view doesn't flip back and forth |
| Music Player | Top bar: play / pause the current song just for you, click the title to watch its video in a popup (closing it keeps the song playing), speaker toggles music on / off, slider or mousewheel for volume |
| Discuss an Image | Click **Thread** in the image viewer, or the speech-bubble badge on an image that already has replies |
| Place Image on Map | Click **Image** (search and pick with `WASD` / Arrows + `Space` / `Enter` or click, `/` to re-search, link or upload), or drag & drop an image onto the window |
| Play a Song | Click **＋** in the top bar music player (search and pick with `WASD` / Arrows + `Space` / `Enter` or click, `/` to re-search, or a YouTube link) |

### Touch Controls

On phones and tablets the game shows on-screen controls once you launch (they appear after a touch and go away when a mouse is used, so touch-screen laptops get both). Nothing is different for the server: they drive the same inputs as the keys.

| Action | Touch |
| :--- | :--- |
| Steer / Thrust | Drag anywhere on the left half of the arena: a stick appears under your thumb. Point it where you want to fly and the ship turns to face that way, push it further out to thrust (a light push only turns, to aim without moving) |
| Fire Laser / Charged Shot | Tap **Fire** / Hold **Fire** (holding keeps `flame` and `blade` going) |
| Speed Boost (+ Reflection) | Hold **Boost** |
| Brake / Reverse | Hold **Rev** |
| Self-Destruct | Hold **Destruct** (the button only shows up at `≤ 30 HP`) |
| Pan / Zoom / Reset Camera | While spectating: drag / pinch / double tap on the arena |
| Warp Rift (Signal Echo) | Tap the arrow pads |
| Laser Picker, Launch, Settings, Board | Tap, like clicking |

The stick aims at a heading instead of pressing left / right for you, so it compensates for latency: it tracks the turning it already sent and measures how long turns take to show up, which keeps the ship from wobbling around its target on slow mobile connections. Confusion is not corrected: a confused ship flies away from where the stick points.

Phones are played sideways. On small landscape screens the interface gets compact: the arena takes the whole width, the chat becomes a drawer opened with the speech bubble button in the top bar, and the minimap is hidden. Held upright, a phone only shows a hint to rotate it.

### Chat Commands

| Command | Description |
| :--- | :--- |
| `img <query>` or `img <url>` | Search images via 4get and pick one to place at your ship, or place a URL right away (also `.img` / `/img`) |
| `yt <query>` or `yt <url>` | Search YouTube and pick a track to play for all players, or play a URL right away (also `.yt` / `/yt`) |
| `afk` | Toggle AFK mode (requires full health to enter) |
| `board` | Open or close the anonymous text board (also `.board` / `/board`) |
| `records` | Show the Hall of Fame: all-time and daily records (also `.records` / `/records`) |
| `help` | Show gameplay tips and commands in chat (also `.help` / `/help`) |
| `about` | Show the version and credits (also `.about` / `/about`) |
| `/prev` | Repeat your previous chat message or command |

> New players can share images and music (`img`, `yt`, uploads) after a short grace period (`media_grace_minutes` in `vars.json`, 5 by default). Until then the **Image** and music player **＋** buttons are dimmed, with the time left in their tooltips. Admins are exempt.

> **Media Pacing** — Images and YouTube have separate, session-backed limits that scale with the number of active human players (bots don't count, and admins are exempt):
> - **YouTube** — Each song is locked for other players for `youtube_lock_seconds` (default `60s`, `90s` with 6+ humans, capped to the video's duration for short clips, and `0s` when playing solo). The player who picked the song gets one free self-override to fix a mistake, followed by a per-player DJ cooldown (`youtube_cooldown_seconds`, default `120s`, `180s` with 6+ humans).
> - **Images** — Players get a burst of `image_burst` charges (default `3`, refilling 1 every `image_refill_seconds` = `30s`; solo gets `5` / `10s`, busy rooms of 6+ humans get `2` / `45s`), with failed uploads/downloads automatically refunded. Each player can hold up to `max_images_per_player` active images on the map (default `8`, `6` with 6+ humans, unlimited solo)—placing more replaces *their* oldest image instead of pushing out everyone else's. On each new image upload, any older image that is at least `image_cover_percent`% covered (`70` by default; `0` disables) by newer images above it is automatically deleted from both the server and all clients. Button tooltips show live countdowns and ready charges.

> **Idle Slots** — The server holds up to `max_players` humans (`vars.json`, 20 by default). When it's full, a joining pilot takes the slot of the human who has been idle the longest, if that pilot has gone `idle_evict_minutes` (10 by default; `0` disables it) without doing anything (moving, firing, chatting, posting on the board, picking music or images, and so on). Going `afk` or parking in the Safe Zone counts as idle too, so hidden rooms stay open as long as people keep talking. Nobody is removed while there's room to spare.

> Players joining only hear the current track if it was picked within the last `join_music_minutes` (`vars.json`, 30 by default). Older tracks stay silent until someone picks a new one.

---

## Screenshots

### Latest Version

![Latest version](screenshots/4.jpg)

### Evolution

![Newer version](screenshots/3.gif)

![First version 1](screenshots/1.jpg)

![First version 2](screenshots/2.jpg)

---

## Installation & Running Locally

### Prerequisites

- **Node.js** `22.13+` (built-in `node:sqlite`, or **Nix** with Flakes enabled)
- Optional: a [YouTube Data API v3](https://developers.google.com/youtube/v3) key for `yt` search, and a [4get](https://4get.ca) instance URL for `img` search.

### Setup

```bash
git clone https://github.com/Merkoba/Armtrak.git
cd Armtrak
npm install
```

Configure optional media integrations (either by editing the files in `data/` or via server console commands at runtime):

- `data/youtube_key.txt` — YouTube Data API key
- `data/image_instances.txt` — 4get instance URLs, one per line, tried in order (e.g. from `4get.ca`). An older single-instance `data/image_instance.txt` is picked up automatically the first time
- `data/image_scraper.txt` — 4get image scraper (e.g. `ddg`, `brave`, `google`)

> If an instance fails (down, timed out, captcha page), `img` falls back to the next one, and the failed instance moves to the back of the line for 5 minutes. Failures are logged to the server console.

> **Note:** Update `allowed_domains` in `vars.json` before deploying publicly. The session secret is read from the `SESSION_SECRET` env var, or from `data/session_secret.txt`, which is generated with a random value on first start. Sessions of players who joined are saved to `data/sessions.json` (every minute and on shutdown), so restarts and deploys don't restart their media grace period.

> Each IP can hold up to `max_connections_per_ip` connections (`vars.json`, 8 by default), so idle scripted connections can't flood the game broadcasts. Raise it if many players share one network (a school or office). Loopback addresses are exempt, so make sure the reverse proxy forwards `X-Forwarded-For`.

### Start the Server

```bash
npm start
```

Or in production mode:

```bash
npm run prod
```

The server listens on `http://127.0.0.1:3000` by default, so only this machine (the reverse proxy) can reach it. Override the port with `PORT` and the address with `HOST` (for example `HOST=0.0.0.0` when the proxy runs on another machine, or to play over a LAN without one).

---

## Hosting & Deployment

A public server is the Node process kept alive by a process manager, with a reverse proxy in front handling HTTPS and WebSockets.

> **Run exactly one instance.** The whole game (ships, lasers, chat, bots) lives in the memory of a single process, so don't use pm2's cluster mode, `-i <n>` or any other load balancing. A second instance would also fight over the control socket used by `bin/console`.

### With pm2

```bash
npm install -g pm2
cd Armtrak
NODE_ENV=production pm2 start bin/www --name armtrak --node-args="--stack-trace-limit=3"
pm2 save       # remember the process list
pm2 startup    # print the command that starts pm2 (and Armtrak) on boot, run what it prints
```

Day-to-day:

```bash
pm2 logs armtrak      # server output and errors
pm2 restart armtrak   # restart (sessions are saved on shutdown)
pm2 status
npm run console       # admin prompt, see "Server Console Commands"
```

A process manager runs the server without a terminal, so the in-terminal `Cmd >` prompt isn't there. Use `npm run console` (or `bin/console`) from the install directory, as the same user that runs pm2.

### With systemd

As an alternative to pm2, save this as `/etc/systemd/system/armtrak.service` (adjust `User`, the paths, and the `node` path from `which node`):

```ini
[Unit]
Description=Armtrak
After=network.target

[Service]
Type=simple
User=armtrak
WorkingDirectory=/home/armtrak/Armtrak
Environment=NODE_ENV=production
ExecStart=/usr/bin/node --stack-trace-limit=3 bin/www
Restart=on-failure
RestartSec=2

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now armtrak
journalctl -u armtrak -f   # logs
```

### Reverse Proxy (Apache)

[`vhost.txt`](vhost.txt) is the Apache virtual host used for the live server: TLS, the WebSocket upgrade for Socket.IO, `X-Forwarded-Proto`, and a `10 MB` request body limit (the image upload size). Change `ServerName` and the certificate paths, then enable the modules it uses:

```bash
sudo a2enmod ssl proxy proxy_http proxy_wstunnel rewrite headers
sudo systemctl reload apache2
```

Apache's `mod_proxy` adds `X-Forwarded-For` on its own, and the server trusts exactly one proxy hop (`trust proxy = 1`), so real client IPs show up for bans and the per-IP connection limit. If `kick` warns that banning would hit every player, or everyone shows the same IP, the proxy isn't forwarding the header. Any other proxy (nginx, Caddy) works too, as long as it forwards WebSocket upgrades and sets `X-Forwarded-For`.

### Shutdown & Restarts

`SIGINT` and `SIGTERM` (sent by `pm2 restart`, `systemctl restart` or Ctrl+C) shut the server down cleanly: player sessions are written to `data/sessions.json`, the board database is closed and the control socket is removed. Players reconnect on their own after a restart, and their media grace period carries over. Placed images and the current song are saved in `data/` and come back, but the arena itself (ships, upgrades, kills, warps, bots) starts fresh.

### Updating

```bash
cd Armtrak
git pull
npm install
pm2 restart armtrak   # or: sudo systemctl restart armtrak
```

Everything in `data/` (keys, instances, session secret, sessions, bans, placed images, the board database) is kept across updates.

---

## Server Console Commands

Commands can be run from three places, all sharing the same command set:

- **Terminal** — when the server is started from a terminal, type into its `Cmd >` prompt.
- **`bin/console`** — when the server runs as a daemon/service (see [Hosting & Deployment](#hosting--deployment)), `npm run console` (or `bin/console`) opens a prompt connected to it through a local control socket (`data/admin.sock`, only accessible to the user running the server). Run a single command with `bin/console ban someone`. Unix socket paths are limited to ~107 characters, so for deep install directories set `ARMTRAK_CONTROL_SOCKET` to a shorter path (for both the server and `bin/console`).
- **In-game** — set a password with `admin_password <password>`, then log in from the game chat with `/login <password>` and run commands with `/a <command>` (e.g. `/a kick someone`, `/a help`). `/logout` drops admin rights. Admins also get a **Delete** button in the image viewer to remove the shown image (and its board thread) for everyone. As a safety net, a password-looking message such as `login <password>` (missing the `/`) is never sent to chat. Login messages are never broadcast, failed attempts are logged, and 5 failures lock that IP out for 15 minutes. Admin status lasts for the connection only.

| Command | Description |
| :--- | :--- |
| `youtube_key <key>` | Set the YouTube Data API key |
| `youtube <query\|url>` | Play a YouTube track for all players (shown as `👾`) |
| `stop_youtube` | Stop and clear the current YouTube track |
| `instances` (or `instance`) | List the 4get instances in the order they're tried, with recent failures marked |
| `instance <url>` | Replace the list with a single instance and run a test search on it |
| `instance add <url>` | Add a fallback instance to the end of the list and test it |
| `instance rm <number\|url>` | Remove an instance from the list |
| `instance test [number\|url]` | Run a test search on one instance, or on all of them |
| `scraper [name]` | View or set the 4get image search scraper (e.g. `ddg`, `brave`, `google`). Setting it runs a test search, and unusual names get a warning |
| `media` | Show the image search and YouTube setup: instances, scraper, NSFW filter, whether a YouTube key is set |
| `images` | List placed images (newest first) with their names, titles, owners and age |
| `rmimage <name> [name...]` | Remove specific images for everyone and delete their files and board threads (extension optional) |
| `rmimages <username>` | Remove every image placed under that name, along with their board threads |
| `clear_images` | Remove all placed images from the map, along with their board threads |
| `board` | List active anonymous board threads (newest bumped first) with their post numbers, subjects/snippets, reply counts and age |
| `rmpost <id> [id...]` | Delete specific board posts (deleting a thread's OP removes the entire thread and its replies) |
| `clear_board` | Wipe all threads and replies from the anonymous board |
| `records` | List the all-time and daily records |
| `clear_records` | Wipe every record |
| `enable_nsfw` / `disable_nsfw` | Toggle NSFW filtering for image search results |
| `kick <username>` | Disconnect a player |
| `ban <username>` | Ban a player's IP and disconnect everyone on it (alts/other tabs included) |
| `unban <ip>` | Remove an IP from the ban list |
| `bans` | List all banned IPs |
| `picker <username>` | Open the laser picker for a player |
| `rift <username>` | Send a player into a warp rift (Signal Echo) |
| `laser <username> [type]` | Give a player a specific (or random) laser type |
| `upgrade [username]` | Upgrade yourself (in-game) or a named player by one step |
| `skull <username>` | Turn a player into a Skull |
| `bots [on \| off \| auto \| <n>]` | View bot status, toggle bots on/off, switch to dynamic auto-fill, or set a fixed bot count |
| `admin_password <password>` | Set the in-game admin password (logs out current admins) |
| `admin_disable` | Disable in-game admin login |
| `help` | List the commands |
| `prev` | Re-run the previous console command |

---

## Development & Linting

### With Nix Flakes

```bash
nix develop --command npm install
nix develop --command npm start
nix develop --command npm test
nix develop --command ./utils/check.sh
nix develop --command ./utils/fix.sh
```

### With Node.js / npm

```bash
npm install
npm test
./utils/check.sh
./utils/fix.sh
```

### Tests

Game logic tests use Node's built-in test runner, no extra dependencies:

```bash
npm test
```

They cover the melee lasers (`flame` and `blade`): the flame's rotated hit area, laser fuel (burn time, the lock until 25%, taps, the safe zone), the blade's spin and steering, what melee lasers do to ships, warps and the Safe Zone, the client staying in sync when a laser update fails, and AI bots (auto-fill, idle freezing, admin controls, silent removal, server-full eviction, aiming, melee fuel, deadly-warp avoidance, respawn and a 10k-tick soak), plus the fairness rules in `tests/fairness.test.js` (reappearance shields, ramming, hit rate, what a leaving player takes with them, and bots staying awake for spectators). `tests/touch.test.js` covers the touch controls: reading the stick, the turn decision, and the whole steering loop flown through a fake server with up to 300ms of lag. `tests/helpers/game.js` loads the server's game modules without starting the server, with a fake clock, so a test can place ships, hold fire and advance the simulation tick by tick.

### Sprites & Rendering

Ships, lasers, charges, the `big` shot, mines, warps, the explosion, the flame laser's animation, the safe zones and the favicon are vector drawings generated by `sources/generate.py`. The sprites are written as SVGs straight into `public/img/<kind>/`, and the browser rasterizes each kind into one texture atlas at load (`public/js/main/sheets.js` sets the resolution: `96px` for ships and weapons and `256px` for warp frames, both doubled on HiDPI screens, and `192px` for the 72 explosion frames). Warp frames 1–4 are the active vortex loop and frames 5–7 the destroyed loop. The 6 flame frames loop with their tongues flowing toward the tip, and are rasterized at `128px` since the game stretches them 4× tall. Safe zones are rasterized at `768px`: each weekday (UTC) has its own color and emblem (`safe_zone_1` = Sunday … `safe_zone_7` = Saturday), and a red padlock `_locked` variant is shown while the zone is locked. The favicon set (`favicon.svg`, `favicon.ico`, `favicon.png`, `apple-touch-icon.png`) is rendered into `public/` (this is the only step that needs ImageMagick). The game scales each sprite down to its in-game size (`ship_width`, laser width, etc.), so art resolution never affects gameplay. The number of ship models is the number of `ship*.svg` files. The original images are kept in `sources/<kind>/classic/`.

```bash
python3 sources/generate.py   # rewrites the sprites in public/img (ImageMagick only for the favicon)
```

Rendering uses [PixiJS](https://pixijs.com/) (WebGL), vendored as `public/js/libs/pixi.min.js`. Colored laser and ship variants are baked into cached textures once instead of filtering each sprite every frame. The game canvas renders at the real on-screen resolution (up to 2× `devicePixelRatio`) and scales the world to fit, so sprites, labels and uploaded images stay sharp at any window size or zoom. `canvas_width` in `vars.json` is the default visible world width; zoom changes it.

---

## Credits

- **lolcat** — 4get, testing, and suggestions
- **whale** — Testing and suggestions
- **su** — Testing and suggestions
- **sprites** — Awesome sprites
- **gemini**, **claude**, **chatgpt** — Useful assistants
- **youtube** — Music playback
- **bloatcat** — 4get instance

---

## License

Armtrak is **dual-licensed**:

### 1. Open Source — GNU AGPLv3

Armtrak is free and open-source software licensed under the **GNU Affero General Public License v3.0** ([LICENSE](LICENSE)).

You are free to use, study, modify, and self-host it. If you distribute a modified version or run a modified instance over a network for others to interact with, you **must** release your full modified source code under the AGPL-3.0 license.

### 2. Commercial License

If you wish to host a modified proprietary instance, integrate Armtrak into a closed-source product, or deploy it commercially without the source-disclosure obligations of AGPL-3.0, a **commercial license** is available.

For commercial licensing inquiries, contact **Merkoba** at [merkoba.com](https://merkoba.com) or via [GitHub](https://github.com/Merkoba/Armtrak).
