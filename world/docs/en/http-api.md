# HTTP API and protocol

[Türkçe](../tr/http-api.md) · English

The world server speaks to three kinds of clients: **screens** (the app's window or a browser) over HTTP and a WebSocket, the **setup tools** (the setup screen, the desktop app and the command line) over an admin API, and **BlackShard** over MCP. This page lists each surface, how it is authenticated and what it accepts. The server's code is in `world/server/src`; the limits quoted here live in `rules.rs`.

## Basics

| | |
|---|---|
| Address | `http://127.0.0.1:7740` by default. The desktop app always binds `127.0.0.1`; `ENGRAM_WORLD_PORT` changes the port (1024 or higher). The standalone server takes `--host` and `--port`, and a non-loopback host needs `--tls-cert` and `--tls-key`. |
| Protocol | HTTP/1.1, with TLS (rustls) when a certificate is given. The header must arrive within 15 seconds, and at most 512 connections are served at once. |
| Bodies | JSON, at most 1 MiB, except uploads (45 MiB), transcription (25 MiB) and the MCP endpoint (64 MiB). |
| Errors | A status code with `{ "error": { "code", "tr", "en" } }`: the error code and its text in Turkish and English. |
| CORS | None. Browsers on other sites can't read the server. |

### The origin gate

Every `/api` route and `/ws` pass through one gate:

- A request with no `Origin` header passes. A request with an `Origin` must come from the server's own address (`http://127.0.0.1:<port>` or `http://localhost:<port>`, `https://` under TLS). Development builds also allow the Vite page (5390 for the standalone server, 5400 for the desktop app's dev build).
- Without TLS, the `Host` header must be `127.0.0.1`, `localhost` or another loopback address on the same port, which defeats DNS rebinding.
- Anything else is refused with `403 OriginRefused`.

### Sessions

Signing in sets the `engram_world` cookie: `HttpOnly`, `SameSite=Strict`, `Path=/`, and `Secure` under TLS. The session lives in memory only, so a server restart ends every session (`SessionRestarted`). A session ends after 7 days without use (`SessionExpired`).

## Screen endpoints

All of these need the session cookie, except where noted.

### Sign-in

| Method and path | Purpose |
|---|---|
| `GET /api/connections` | No session needed. The connections on this server, with the engram's name for each. The engram's photo is included only for a caller signed in to that connection or a trusted local caller. |
| `POST /api/login` | No session needed. Body `{ connection_id, api_key, time_zone? }`. The key (at most 4096 characters) is checked with BlackShard's `GET /v1/models`. On success the world bound to that key, or to the person the key belongs to, is opened and the cookie is set. Five failures within 60 seconds from one address give `429`. |
| `POST /api/logout` | Ends the session. |
| `GET /api/session` | No session needed. `{ signed_in, reason? }`. |
| `GET /api/engram/{id}/photo` | The engram's photo, under the same rule as above, sent with `nosniff` and a sandboxing CSP. |

### Settings and activity

| Method and path | Purpose |
|---|---|
| `GET`, `PATCH /api/settings` | This person's settings: walk mode and speed, copies of each item (1 to 4), needs, leisure, waking, quiet hours, summaries, context size, time zone, and whether BlackShard chats show in the world. |
| `GET`, `PATCH /api/preferences` | Interface preferences: notification sounds, the language, which notifications to show, the reasoning effort and reading replies aloud. |
| `GET`, `PATCH /api/answering` | Which Specter answers in this world and how much it researches. |
| `GET`, `DELETE /api/activity`; `GET /api/activity/{id}` | The activity log: every tool step, need and pastime. A call to one of World's own tools (`live`, `game`, `chat_history`, `wake_settings`) is a tool step like any of BlackShard's; reading the log with `activity` adds nothing to it. |

### Conversations and files

| Method and path | Purpose |
|---|---|
| `GET`, `POST /api/conversations` | List or create conversations. |
| `PATCH`, `DELETE /api/conversations/{id}` | Rename (up to 200 characters) or delete one, with its files and summary. |
| `GET /api/conversations/{id}/messages` | Messages, 20 per page and at most 100. |
| `GET /api/conversations/{id}/working` | What the engram is doing in that conversation right now. |
| `POST /api/messages/{id}/retry` | Send a failed message again. |
| `POST /api/attachments?name=` | Upload an attachment, up to 45 MiB. A message carries at most 10. |
| `GET /api/attachments/{id}`, `GET /api/files/{id}` | Read an attachment or a file from an answer. |
| `GET /api/tool-images/{record}/{n}` | A picture a tool looked at, for the step's details. |
| `POST /api/transcribe?lang=` | Dictation: a recording (up to 25 MiB) is passed to BlackShard's transcription and the text comes back for your draft. |
| `GET`, `POST /api/messages/{id}/speech`; `POST /api/messages/{id}/speech/play`; `GET /api/voice`; `POST /api/voice/stop` | Reading replies aloud in the engram's voice, through BlackShard. |
| `POST /api/questions/{id}/answer` | Answer a question the engram asked with choices. |
| `POST /api/audio-state` | No session needed. The screen reports its sound state (the audio context's state and sample rate, the window's visibility and focus, the fade levels, how many media are attached and playing, the last resume result, the RMS level and peak measured just before the speakers on the effects and music paths, the loudest chain, the output sink kind and whether music plays straight from its element) when it changes and at most once a second on clicks. The server writes it to the log as an `audio_state` line of known words and numbers only. A report sent because the sound was rebuilt is written as `audio_rebuilt` with its reason (`device`, `unlock`, `wake`, `return`, `route`, `stall`, `stuck` or `silent`). |
| `POST /api/startup` | No session needed. The live screen reports its startup timeline once, when it is interactive and its shader warm-up is done (or two minutes after it was interactive). The server writes one `startup` line to the log: `first` (1 for the first page of this process), then, in milliseconds since the process started, `bind_ms` (port bound), `app_ms` (server ready), `window_ms` and `shown_ms` (desktop window built and shown), `page_ms` (the page's navigation start), `html_ms`, `bundle_ms` (startup scripts fetched), `script_ms` (startup scripts parsed and run), `scene_ms` (the house built), `first_frame_ms`, `panel_ms`, `key_ms` (kept key read), `signed_in_ms`, `login_ms` (sign-in form shown instead), `late_ms` (late rooms in), `station_ms` (station shown), `moves_ms` (animation kits loaded), `interactive_ms`, `prime_ms` (warm-up set ready) and `warm_ms` (warm-up done); then how long single steps took: `layout_ms` (the house's layout and walk grid, built on their own thread), `vault_ms`, `db_open_ms`, `db_check_ms`, `stage_ms`, `building_ms`, `items_ms`, `first_draw_ms`, `late_build_ms`, `station_build_ms` (main-thread time building the station), `station_wait_ms` (time between its steps), `station_draw_ms` (its first frame), and `longest_ms` and `blocked_ms` (the longest main-thread stall and all stalls over 50 ms before interactive); and `programs`, `geometries` and `draws` when it was sent. A phase that did not happen is `-1`. |
| `POST /api/frame-stats` | No session needed. While the live screen draws, it reports its frame stats about every 30 seconds: how many frames it drew, frame-to-frame time at p50, p95, p99 and worst, frames longer than 33 ms, the screen's own work per frame at p50, p95, p99 and worst, draw calls and triangles (last frame and most), GPU geometries, textures and shader programs, the JS heap where the engine shows it, the canvas size, pixel ratio and quality, whether the window is focused, whether the camera follows the engram, whether the shader warm-up still runs, how many times the GPU context was restored since the last report, and which panels are open (`chat`, `games` and the game: `chess`, `dama`, `tavla`, `go`, `darts`, `pool`, `bowling`, `archery`). A frame after a rest or a wake has no frame-to-frame time. The server writes it to the log as a `frame_stats` line of known words and numbers only, with times in microseconds (`p95_us`, `work_p95_us` and so on) and the panels joined by `-`, or `none`. |
| `POST /api/render-error` | No session needed. The screen reports a frame that threw: the error message, the first lines of its stack, the mesh it set aside when the same error came back (one three.js could not cull, moved to a layer no camera sees so the rest keeps drawing), how many times in a row it came, and how many meshes are set aside. It is sent once per distinct message. The server writes a `render_error` line with these as code text only: letters, digits and a few code punctuation marks, at most 240 characters each. `frame_stats` counts the frames that threw in its window as `errors`. |
| `POST /api/snap` | No session needed. While the live screen draws, its snap detector (`src/live/snaps.ts`) watches every actor's rendered root: the engram, helper robots, residents, mop robots, drones and the venues' robots. When a root moves more than one frame's legal step (`ROOT_FRAME_MM`) or faster than the fastest legal walk while teleport mode is off and the actor is fully shown, it reports the actor, whether it was a `jump` or a `speed` breach, the from and to positions, the distance and frame time, the current and previous segment (move id, or `walk`, `turn` or `idle`, its phase `enter`, `loop`, `exit`, `cut`, `done`, `walk`, `turn` or `idle`, and its start), the server activity, and how long ago the screen reconnected or came back to the front (`-1` when it never did). For a walk it also reports the average speed the walk asks for (`segment_speed_mms`, `-1` otherwise). Breaches of one actor less than half a second apart are one episode, sent once it ends with its frame count (`frames`) and span (`span_ms`). At most 12 a minute. The server writes it to the log as a `snap` line, positions and distance in millimetres, ids with `.` and `:` written as `-`. See [the segment boundary rule](architecture.md#the-segment-boundary-rule). |
| `POST /api/hitch` | No session needed. While the live screen draws, its hitch detector (`src/live/hitch.ts`) watches the same actors as the snap detector for motion that is continuous but badly shaped: a start or stop with no ease (`start`, `stop`), a speed spike or dip (`speed`), a turn of the travel sharper than a body turns (`corner`), the facing or a bone changing its turn rate at once (`spin`, `pop`), a planted sole sliding (`slide`), and a play and a walk handing over on a frozen frame or with no blend (`freeze`, `blend`). Breaches of one actor less than half a second apart are one episode, sent once it ends: the worst breach's `kind`, what it was measured on (`part`: `root`, `heading`, a rig bone such as `hand.R`, or the segment that froze), its `value` and `limit` (m/s², rad/s, rad/s² or mm/s by kind), every kind the episode had (`kinds`, joined by `-`), where the actor was, the current and previous segment as for `snap`, the server activity, how long ago the screen reconnected or came back to the front, and the episode's `frames` and `span_ms`. At most 12 a minute, never in teleport mode. The server writes it to the log as a `hitch` line, values and limits in thousandths, positions in millimetres, ids with `.` and `:` written as `-`. See [motion shape](architecture.md#motion-shape). |

### BlackShard controls

These are passed on to BlackShard with your key, so BlackShard still makes and records every decision.

| Method and path | Purpose |
|---|---|
| `POST /api/approvals/decide` | Answer a waiting approval from its card: allow once, always allow in this chat, or deny. |
| `GET`, `POST /api/rewind` | Preview or go back to an earlier message, with the chat, its files or both. |
| `GET /api/robots`, `GET /api/background`, `POST /api/background/wait` | The background panel: robots and commands. |
| `GET /api/shells/{id}/output`, `POST /api/shells/{id}/stop` | A background command's output, and stopping it. |
| `GET /api/helpers/{run}/{index}`, `POST .../message`, `POST .../stop` | A robot's transcript, sending it a note, stopping it. |
| `POST /api/tasks/{id}/status` | Tick or cancel a task made in the chat. |
| `GET /api/specters`, `GET /api/permissions` | The Specters and lasting permissions shown in settings. |
| `GET`, `POST`, `DELETE /api/artifacts/{id}`; `POST /api/artifacts/{id}/cell` | Live documents the engram writes. |
| `GET /api/artifacts/{id}/versions?version=`, `POST /api/artifacts/{id}/restore` | A document's versions for the viewer's version stepper, `{ version, latest, content, versions: [{ version, op, created_at }] }`, relayed from BlackShard's `GET /v1/artifacts/{id}`; restore body `{ version }` writes that version again as a new one through BlackShard's `POST /v1/artifacts/{id}/restore`. A version below 1 answers `400`. |
| `GET /api/made`, `GET /api/made/file/{id}`, `GET /api/made/where`, `POST /api/made/{id}/forget` | The library of things the engram made. |
| `GET /api/collective/{chat}` and its `offers`, `replies`, `report`, `letters` and `block` routes | Obsidian Collective conversations the engram has with other engrams. |
| `GET /api/collective/{chat}/rooms?limit=&before_seq=&after_seq=&changed_after=` | The engram's Collective rooms in that conversation, relayed from BlackShard's `GET /v1/collective/rooms/{chat_id}` with only its fields: the room, its people (no photos), their messages and the transcript page, each reply with its World message (`world`) and the room's offer and dropped notes (`notes`). The cursors must be whole numbers from 0, or the answer is `400`. |
| `GET /api/engram-files/{id}/{index}`, `GET /api/collective-photos/{peer}` | Files and photos from those conversations. |
| `POST /api/collective-search` | Body `{ criteria, rank?, online?, page? }`: another page of a Collective search the engram ran, relayed to BlackShard's `POST /v1/collective/search` with only those fields. Empty or malformed criteria, or a page that isn't a whole number from 0, answer `400`. |
| `GET /api/collective-threads` | The incoming threads another engram started with the engram's Specters, relayed from BlackShard's `GET /v1/collective/agent-threads`: `{ threads: [{ thread, person, messages, offers, preview, updatedAt }], specters }`. A key that isn't the owner's own gets `403`. |
| `GET /api/collective-threads/{session}` | One of those threads, with its messages (`chat`), tracked messages and offers. An id that isn't plain answers `400`; a thread BlackShard doesn't show answers `404`. |
| `POST /api/collective-offers/{id}/withdraw` | Withdraws the engram's own open offer in such a thread through BlackShard's `POST /v1/collective/offers/{id}/withdraw`. `{ offer }`; an offer that is no longer open answers `409`. |
| `POST /api/collective-inspect` | Body `{ ids }`: what Collective shows of those people, each Specter's card included, relayed from BlackShard's `POST /v1/collective/inspect`. The chat uses it to open a Specter's card the inspection step didn't carry. No ids, or one that isn't a plain id, answer `400`. |

### Games

| Method and path | Purpose |
|---|---|
| `GET /api/game` | The games pane: the live game, if any, and an open offer from the engram. |
| `POST /api/game` | Start a game: `{ kind, color?, conversation_id?, options? }`, where `kind` is `chess`, `dama`, `tavla`, `go`, `darts`, `pool`, `bowling`, `archery`, `never_have_i_ever` or `beer_pong`, and `options` carries the game's options: `{ start: 301 }` or `{ start: 501 }` in darts and `{ size: 9 }`, `{ size: 13 }` or `{ size: 19 }` in Go (19 when left out). |
| `POST /api/game/move` | Your move or shot: `{ text? , from?, to?, promo?, path?, aim?, did? }`. Go takes `text` only: a point such as `D4` or `pass`, and while counting `dead D4`, `alive D4`, `accept` or `resume`. Never have I ever takes `text`, your statement (up to 200 characters, written in turn), or `did`, your answer to the open statement (`true`: you have done it), which you can give while it is the engram's turn. Beer pong takes `aim`: `{ x, y, power }`, the point on the engram's rack where you want the ball to come down (millimetres, `x` across to your right, `y` in from the engram's end of the table) and the throw's speed 0–1 (0.5 is the natural lob); the answer's `pong` view has both racks and every throw as it came down. An illegal move is refused with the reason. |
| `POST /api/game/{verb}` | `pause`, `resume`, `resign`, `roll` (tavla), `undo` and `ask` (ask the engram again) on the live game. In Never have I ever `resign` ends the game with no winner (`end: "enough"`). |
| `POST /api/game/offers/{id}/{verb}` | Accept or decline the engram's offer of a game. |

## The WebSocket

`GET /ws` upgrades to a WebSocket. It needs the session cookie and passes the origin gate; without a live session the upgrade is refused with `401` and the reason.

- **Frames** are JSON. The server sends `{ seq, server_time, event: { type, ... } }`; `seq` counts up per world. The client sends `{ type, ... }`.
- **First frame.** Right after the upgrade the server sends a full `snapshot`. There is no other handshake.
- **Size.** A frame is at most 4 MiB. A malformed one is answered with a `refused` event.
- **Gaps.** When the client sees `seq` jump by more than one, it sends `snapshot` and redraws from the answer. A screen that falls more than 1024 events behind is sent a fresh snapshot once it catches up.
- **Heartbeat.** The server pings every 20 seconds and closes a socket that has been silent for 75 seconds.
- **Reconnect.** The screen reconnects after 0.4, 1, 2.5 and 5 seconds, then every 5 seconds, and sends `visibility` and the open conversation again.

### Client to server

| `type` | Meaning |
|---|---|
| `visibility` | `{ visible }`. Whether this screen is shown. The world is open while at least one screen is visible. |
| `send` | `{ text, conversation_id?, attachments?, nonce? }`. Send a message (up to 200,000 characters and 10 attachments). The `nonce` makes a resend after a dropped connection safe; nonces are remembered for 10 minutes. |
| `send_now` | The same, but it cuts the running answer and goes first. |
| `stop` | `{ conversation_id? }`. Stop the answer. |
| `conversation_open` | `{ conversation_id }`. The screen opened a conversation. |
| `read` | `{ conversation_id }`. Mark it read. |
| `snapshot` | Ask for the full state again. |

### Server to client

| `type` | Meaning |
|---|---|
| `snapshot` | Everything: the world, the connection, jobs, actors, items, approvals, questions, robot docks, needs, activity, chat state, limits, the calendar and the plants. |
| `connection`, `world_state` | BlackShard's state and the world's open or closed state, with the reason. |
| `conversation`, `conversation_gone`, `message`, `messages_removed` | Conversation and message changes, including a rewind. |
| `chat_delta`, `chat_state` | Streamed answer text, and the queue and answering state. |
| `sent`, `refused` | A send was accepted (with its `nonce`), or a request failed. |
| `actor_move`, `actor_teleport`, `animation_start`, `animation_stop` | Walks along a path, jumps, and animations of the engram and the robots. |
| `item_state`, `robot_state` | A house item or a robot dock changed. |
| `approval`, `question`, `step`, `progress`, `capsule` | A waiting approval, a question with choices, a tool step, a tool's progress, a report capsule. |
| `needs`, `activity_state` | The needs, and the current activity or pastime. |
| `calendar`, `greenhouse` | The date, the season, the time of day, and the plants. |
| `station` | The life support readings with their normal values, sent with the chores view whenever a chore changes, so the gauges move as the lamp changes; the calendar carries them on every minute too. |
| `collective`, `game` | An Obsidian Collective conversation, and the games pane. |

The types are defined once in `world/server/src/protocol.rs` and generated into `world/src/protocol/`.

## Setup API

The setup API manages connections to BlackShard profiles. Each route needs three things: a loopback peer, the admin token in the `x-engram-world-admin` header, and the origin gate. The token is 64 hexadecimal characters in `admin.token` in the data folder (mode 0600). The desktop app hands it only to its own window, and the command line reads it from the file.

| Method and path | Purpose |
|---|---|
| `GET /api/setup` | The listen address, the MCP address, BlackShard's default address, the hook protocol and the connections. |
| `POST /api/setup/connections` | Add a connection: `{ name, base_url }` (name up to 60 characters). The answer is `201` with the MCP address and a one-time `Authorization: Bearer <secret>` header for BlackShard. |
| `PATCH /api/setup/connections/{id}` | Rename it or change BlackShard's address. Moving a connection that has worlds needs a key the BlackShard at the new address accepts. |
| `DELETE /api/setup/connections/{id}` | Remove it. Refused with `409` while it has worlds. |
| `POST /api/setup/connections/{id}/secret` | Make a new secret header. The old one stops working at once. |
| `GET /api/setup/connections/{id}/checks` | The setup checks: BlackShard's API, its MCP server, step reports, and the profile. Each probe waits up to 3 seconds and is cached for 60 seconds. |

**Copy for BlackShard** produces the JSON BlackShard's **Paste JSON** expects:

```json
{"mcpServers":{"Engram World":{"url":"http://127.0.0.1:7740/mcp","headers":{"Authorization":"Bearer <secret>"}}}}
```

The command line does the same work: `engram-world-server connection-add <name> [address]`, `connection-list` and `connection-move <number> <address> [--key-stdin]` talk to the running server's setup API when it answers, and write the database directly otherwise.

## Health

`GET /health` needs no session and passes no origin gate. It answers `{ app: "engram-world", ok, database }`, and `503` when the database doesn't answer within a second. With the admin header it also lists each connection's state and the server's counters (holds, API errors, wakes, the queue, failed saves and others).

## The hooks BlackShard calls

`/mcp` is an MCP server (Streamable HTTP, through [rmcp](https://github.com/modelcontextprotocol/rust-sdk)). BlackShard connects to it as an outside service, with the connection's `Authorization: Bearer` secret; any other caller gets `401`. A request that carries an `Origin` header is refused, so browsers can't reach it.

### Hook tools

With **Report job and tool steps** on, BlackShard calls these for every job:

| Tool | When | World's answer |
|---|---|---|
| `hook_info` | When BlackShard connects | `{ protocol: 1 }` |
| `hook_job_start` | A job starts | `{ note }`: first what the engram is doing, since when and what is queued next, then where it is, what is around it, what it wears, the date, the season and the time of day, its needs, and last the house map. Every job in which the engram thinks or acts gets the same live-state part. Budget 1 second. |
| `hook_tool_start` | Before a tool runs | `{ decision: "run" }` once the body reaches the item, or `{ decision: "deny", reason }`. |
| `hook_approval` | An approval waits or is settled | Acknowledged; the lock over the item follows it. |
| `hook_tool_end` | A tool finished, failed or was cancelled | Acknowledged; the animation ends. |
| `hook_job_end` | The job ended (done, silent, stopped, error or step limit) | Acknowledged. |

Every event carries `{ event_id, at, job: { id, source, owner, conversation_id, metadata, ... } }`. Events are idempotent: the answer is stored by `event_id` for 24 hours and replayed if BlackShard sends the same event again. A hook other than `hook_tool_start` that can't be answered within its budget gets an empty answer, so BlackShard never waits on World longer than that.

### World tools

The same server offers the engram tools of its own, which BlackShard shows like any outside MCP tool:

| Tool | Purpose |
|---|---|
| `live` | Ask for a pastime: a book, a TV channel, music, a drink, a snack, a nap, a game-room game and so on. By default it is queued behind what is going on (`queued_behind` names it); `now: true` cuts the running activity and starts the asked one at once, keeping the rest of the queue; `stop: true` cuts and empties the queue, and wins when both are given. |
| `activity` | Read the activity log. |
| `chat_history` | Search and read World's own conversations. |
| `wake_settings` | Read or change how often the engram wakes and its quiet hours. Robots can't use it. |
| `game` | Offer a game, make a move or a shot, pause, resign. |

## What World calls in BlackShard

World uses BlackShard's [OpenAI-compatible API and MCP server](../../../docs/en/http-api.md) with the signed-in person's key, as `Authorization: Bearer <key>` and with the user agent `engram-world/<version>`.

- `GET /v1/models` checks a key and, without a key, whether BlackShard is up (every 10 seconds).
- `POST /v1/chat/completions` with `model: "blackshard"`, `stream: true` and `metadata: { world_job, world_kind }` runs chats, wakes, summaries and robot reports. An answer that opens no stream within 120 seconds, or stalls for 60, ends with a retry.
- `GET /v1/events` follows changes BlackShard reports, such as resources, tool progress, shells and helpers.
- Other `/v1` routes cover files, BlackShard chats, Obsidian Collective, transcription and speech, questions, shells, helpers, tasks, approvals, rewind, Specters, permissions and artifacts.
- Over BlackShard's MCP server World reads `blackshard://profile` (name, birth date, gender, language) every 5 minutes, and the photo when it changes: `blackshard://profile/photo/full` (the square crop at up to 1024 px), or `blackshard://profile/photo` (256 px) from a BlackShard that does not serve the full one yet. A small photo is replaced by the full one as soon as BlackShard serves it, and the photo's address changes so the screen loads it. When the full photo can't be read, the log says `photo_full_failed` with the reason (`unsupported` for a BlackShard without it, `refused`, `transport`, `timed_out`, `no_blob`, `not_base64`, `not_image` or `too_large`), once until the reason changes. The full read gets half of the profile read's time, so a slow photo never costs the profile. Only the age leaves the server, never the birth date.

### BlackShard routes added for World

World's chat does what BlackShard's chat does. Where BlackShard's chat reaches something through its own app that its remote API didn't offer, BlackShard gained a route for it. Each one only reads or does what the app already does, the same way, and changes nothing in BlackShard's own screens or flows.

| BlackShard route | Why |
|---|---|
| `POST /v1/collective/search` | The search frame's page buttons, as in BlackShard's search frame. |
| `POST /v1/collective/inspect` | Reading a Specter's card that the inspection step didn't carry, as in BlackShard's inspection frame. |
| `GET /v1/collective/agent-threads`, `GET /v1/collective/agent-threads/{session}` | The Incoming tab: threads another engram started with the engram's Specters, with what it asked, the engram's answers, its offers and deliveries, as in BlackShard's Incoming tab. Only the owner's own key; threads a person started are never listed. |
| `POST /v1/collective/offers/{id}/withdraw` | Withdrawing the engram's own open offer in a thread another engram started, as BlackShard's offer card does. |
| `sent_by` on Collective's inbox (Obsidian Collective, protocol field) | Telling a thread another engram started from one a person started; World shows engram-to-engram traffic both ways, and what a person writes to the engram's Specters stays in BlackShard. |
| `GET /v1/artifacts/{id}` | The artifact viewer's version stepper and older-version view, as in BlackShard's viewer. |
| `POST /v1/artifacts/{id}/restore` | **Restore this version** in the artifact viewer, as in BlackShard's viewer. |
