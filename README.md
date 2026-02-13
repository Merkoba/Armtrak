## Installation

>npm install

>fill data/youtube_key.txt (get a youtube key first)

>fill data/image_instance.txt (this is a 4get instance url)

>fill data/image_scraper.txt (for instance ddg)

>www start

You can use [commands](#commands) while the server runs.

---

Armtrak is a multiplayer space shooting game. It's based on Node.js and EaselJS. You pick a name and start shooting other ships to destroy them. You get a random ship out of many different models. At the beginning your ship starts with normal stats (health, max speed and laser level) but you increase them by destroying other ships. Everytime you destroy a ship, one of those three stats is increased at random. If you are destroyed you will return to the original stats. It has a chat area at the right which also displays game notifications. The player's name is shown beneath the ship. There's a minimap that shows the location of ships. You warp to the other side of the map when you reach an edge. There are sound effects and explosion sprites. If youtube video links are posted in the chat or you search for a video with "yt some song", the video audio sounds in the background for everyone. Sound can be toggled on and off. There's a hud on top which shows the current stats. You restore one hit of health when destroying another ship. You can place images on the map by pasting an image url. There's a 'safe zone' in the middle of the map and you can't receive damage when in there. You can charge lasers by holding spacebar to fire a more powerful attack. There is an image worker that downloads images and turns them into lighter jpgs, and deletes unused images. Images can also be drag and dropped from a computer to the game to be uploaded. Holding Shift activates a speed boost. While in speed boost, the ship goes faster and reflects normal lasers. There is a warp on each corner than can be used to teleport to a random location near the center of the map. The warps can be destroyed. Destroyed warps recover automatically over time.

---

Here are some screenshots:

---

First version:

![](screenshots/1.jpg)

![](screenshots/2.jpg)

Newer version:

![](screenshots/3.gif)

Latest version:

![](screenshots/4.jpg)

---

Some ideas here were originated by me as far as I know.

Some new mechanics I haven't seen in other games.

---

## Commands <a name="commands"></a>

`youtube_key` with argument.

The YouTube API key.

---

`youtube` with argument

Change the youtube video manually for all players.

The sender is shown as 👾.

---

`instance` with or without argument.

This is the 4get instance for image search.

Find an instance you like in `4get.ca`.

---

`scraper` with or without argument.

This is the 4get image search scraper.

For instance it can be `ddg` or `brave`, or `google`, etc.

---

`kick` with a username argument.

Used to kick players.

There is still no ban mechanism in place.

And there are no special/admin accounts.

---

`ban` with a username argument.

Ban an ip.

---

`unban` with an ip argument.

Unban an ip.

---

`bans` with no arguments.

List banned ips.

---

`clear_images` with no arguments.

Clears and removes all the images.

---

`stop_youtube` with no arguments.

Clears and stops the youtube.

---

`enable_nsfw` with no arguments.

Allow nsfw images in search results.

---

`disable_nsfw` with no arguments.

Try to avoid nsfw images in search results.

---

`prev` with no arguments.

Run the previous command.

---

`picker` with a username argument.

Enable the laser picker on a player.

---

`laser` with a username and laser argument.

Gives that player a specific laser.

---

`skull` with a username argument.

Makes that player a skull.

---

## Credits

lolcat: 4get, tester, and suggestions.

whale: Tester and suggestions.

su: Tester and suggestions.

sprites: Awesome sprites.

gemini: Useful assistant.

claude: Useful assistant.

chatgpt: Useful assistant.

youtube: Current source of music.

bloatcat: Current 4get instance.