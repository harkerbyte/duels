# Changelog

## 1.2.0
- New game: Thunder Dojo, a real-time fighter with six fighters, six arenas, combos, supers, finishing moves, practice mode, in-arena chat and invites.
- Fix: other players got "not found" for new clans and rooms. Database errors (no read permission, partition out of scope) are no longer reported as "not found"; a remembered miss is re-checked; a joiner keeps looking for a brand-new room or clan for a few seconds, and new records are read back in the background (warning only).
- Thunder Dojo is now 3D only: a software-rendered low-poly renderer with a tracking camera, 3D fighter-select portraits, blood and a dismemberment finisher (Blood can be switched off). The 2D look is removed.
- Powers: an elemental special for every fighter, a bind special inside element form (Shadow Twine and friends), element strikes in form (Shade's fist slaps sideways, his kick sends them back), combo strings with per-fighter enders, special cancels and juggles.
- New pixel look inspired by sprite stacking (Pixel, Chunky, Smooth via the Look button): stacked-layer fighters with outlines, posterised dithered palette.
- New touch controls: a round move stick and icon buttons in a thumb arc, cooldown rings, S/M/L pad size, floating over the screen corners in Wide mode.
- Element forms for all seven fighters (Q): invulnerable, unblockable strikes and a damage field themed on each element.
- Rebuilt renderer: smooth lofted fighter models, six real 3D arenas (no painted backdrops, no floor dropouts), faster drawing, automatic resolution scaling, responsive wide and compact layouts.
- New fighter: Shade (smoke bomb, shadow form with invulnerability, unblockable strikes and a grip that drains an opponent standing above, and a swallow-into-the-ground finisher). Finer 3D geometry for every fighter, most of all Raijin.
- New: `/api/health`, a database id in "not found" messages, and a stronger `scripts/check_db.py`.
- Everything uses partition `duelers`. Unique fields: `room`, `cable_id`, `game_room`. Every record carries all three; older records are filled in when read.


## 1.1.0

- **Heaven Brawl**: a real-time arcade fighter over shadeDB. Each player writes their own record and reads the other's. It checks your connection first and lets each player decide whether to play, has on-screen touch controls plus keyboard, a wide mode, and a practice mode against the computer that needs no network.
- **Heaven Fighters** (the turn-based duel), **clans** with cable IDs and chat, a **speed test** that says whether lag is the database or the network, and leave-and-delete for rooms.
- Persistent connections to shadeDB.

- `start.sh` writes a ready-made `.env` for a shared demo database on first run, so the game works straight after cloning. `./start.sh --custom` uses your own `.env` and never touches it. `--demo` and `--write-env` regenerate the demo one. A `.env` of your own is never overwritten.
- The game says when you are on the demo database, because rooms and chat there are public.

## 1.0.0

First public release.

- Three games for two players: **chess** (full rules and a casual computer opponent), **Snakes & Ladders**, and **Heaven Fighters**, a simultaneous-move duel with four fighters.
- **Rooms** with names and optional passwords. The host chooses whether leaving deletes the room.
- **Clans**: a named group with a unique cable ID, a member list that remembers who joined and left, a chat, and game invites.
- **Speed test** that times real shadeDB queries and says whether lag comes from the database or the network.
- shadeDB is the only channel between players: no websockets, no server-sent events. Persistent HTTPS connections to the database.
- Black and white interface, light and dark, full screen on phones, installable as an app, chat with reactions.
- Offline mode with a local file, LAN play, Docker image, and a test suite that needs no network.
