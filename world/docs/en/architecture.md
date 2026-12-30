# Architecture

[Türkçe](../tr/architecture.md) · English

Engram World has three parts: a Rust **world server** that keeps the state, the time and the hooks; a TypeScript **screen** that draws the house with three.js and shows the chat panel in React; and a [Tauri 2](https://tauri.app) **desktop app** that runs the server in its own process and opens the screen in a window. World is a separate app that runs beside [BlackShard](../../../README.md). It runs no model: every answer, wake and summary is a request to BlackShard's API.

```mermaid
flowchart LR
    subgraph BS["BlackShard (separate app)"]
        API["OpenAI-compatible API<br/>/v1 on 127.0.0.1:7731"]
        BSMCP["BlackShard MCP server<br/>/mcp"]
        Hooks["Hook client<br/>(Report job and tool steps)"]
    end
    subgraph Desktop["Engram World desktop app (Tauri 2)"]
        Shell["Shell: window, tray, menus,<br/>updater, notifications, keychain"]
        subgraph Server["World server (Rust, axum)"]
            HTTP["HTTP API and WebSocket<br/>/api, /ws"]
            MCP["World MCP server<br/>/mcp (hooks and world tools)"]
            Sim["Bodies, needs, life,<br/>calendar, games"]
            DB[("SQLite<br/>world.db")]
        end
    end
    Screen["Screen (three.js + React)<br/>in the window or a browser"]
    Screen -- "HTTP and WebSocket" --> HTTP
    Shell --> Server
    Hooks -- "hook_job_start, hook_tool_start, ..." --> MCP
    Server -- "chat, wakes, summaries" --> API
    Server -- "profile, photo" --> BSMCP
    HTTP --> Sim
    MCP --> Sim
    Sim --> DB
```

## Processes

| Process | Started | Purpose |
|---|---|---|
| Engram World (Tauri) | At launch, or at sign-in when start at login is on | The window, the tray or menu bar icon, the app menu, the updater and notifications. It runs the world server inside the same process and serves the bundled screen, its sound effects and the downloaded music from it. |
| World server | With the desktop app; or on its own as `engram-world-server` | HTTP API, WebSocket, the MCP server BlackShard reports to, the simulation of the house and the SQLite database. It listens on `127.0.0.1:7740` by default. |
| Screen | In the app's window, or in any browser that opens `http://127.0.0.1:7740` | Draws the house, the characters and the robots, plays sound and music, and shows the chat panel, settings, setup and the games pane. |
| BlackShard | By you; World never starts it | Answers chats, runs tools, robots and triggers, and reports each job and tool step to World. |

On macOS the app holds an activity token while the server runs, so App Nap does not slow it down. Quitting, a system shutdown or a signal flushes the database before the process ends.

## How a tool step becomes a walk

1. You write in the panel. The screen sends a `send` message over the WebSocket.
2. The server starts a chat job and calls BlackShard's `POST /v1/chat/completions` with your key, streaming the answer back to the screen as `chat_delta` events.
3. BlackShard calls World's MCP hook `hook_job_start`, and World answers with a short note: first what the engram is doing, since when and what is queued next, then where it is, what is around it, what it wears, the date, the season and the time of day, its needs, and last the house map. Every job in which the engram thinks or acts (a World chat, a robot report, a World or BlackShard wake, a trigger, an engram reply and an app chat) gets the same live-state facts from one builder: what it is doing and what is queued, the room, the chores waiting and how far each one got, the robots, the needs, what was left unfinished and the game being played. Only the conversation's own context differs.
4. Before each tool runs, BlackShard calls `hook_tool_start`. World maps the tool to an item (for example memory search to the library's orb cabinet, the shell to the command room's hacker station), picks the nearest free copy and walks the body there. The answer to the hook, `run` or `deny`, is given only when the body arrives, so the tool runs on arrival.
5. `hook_approval` shows a lock over the item while BlackShard waits for your approval. `hook_tool_end` stops the animation. `hook_job_end` ends the job.
6. The answer shows in the panel when the last animation ends. Every step goes into the activity log.

If no screen is visible, tools never wait: the body is placed straight at the item. Handing chores to robots is the exception, because the order belongs at the robot station: the engram walks there in the walk's real time and gives the order on arrival, whether or not a screen is watching. A window that comes back to the front counts as visible as soon as it has focus, before any click. If the world is closed, tools run in BlackShard as usual and only the activity log records them.

Helpers that BlackShard starts with `agent_run` get a robot body instead of the engram's. A robot leaves one of the ten bays in the robot room, or comes up from the store below when all ten are busy, and its report flies back to the engram in a green capsule.

## The world server

`world/server` is a Rust crate (`engram-world-server`) on [axum](https://github.com/tokio-rs/axum), [tokio](https://tokio.rs), [rusqlite](https://github.com/rusqlite/rusqlite) and [rmcp](https://github.com/modelcontextprotocol/rust-sdk).

```
world/server/src/
├── main.rs, cli.rs        Command line: serve, connection-add, connection-list, connection-move
├── http.rs                Router, origin and session gates, login, settings, activity, health, TLS
├── app.rs                 Shared state: sessions, screens, origins, the login rate limit, backups
├── screen.rs              The WebSocket loop and the messages a screen sends
├── protocol.rs            Wire types, exported to TypeScript with ts-rs
├── rules.rs, rules/       Every limit, duration and catalogue in one place
├── setup.rs               Connections, the admin token and the setup checks
├── worlds.rs              Sign-in: one world per BlackShard key or person
├── db.rs, store.rs        SQLite, migrations, backups, queries
├── vault.rs               The master key, the keychain and AES-256-GCM sealing
├── log.rs, metrics.rs     Content-free log lines and in-memory counters
├── blackshard.rs          The HTTP client for BlackShard's API
├── hooks.rs               The MCP server BlackShard reports to
├── profile.rs             The engram's name, gender, language and photo, read over BlackShard's MCP
├── chat.rs, request.rs    Chat jobs and the request sent to BlackShard
├── conversations.rs, messages.rs, memory.rs   Conversations, attachments and summaries
├── mirror.rs, collective.rs, controls.rs      BlackShard chats, Obsidian Collective, shells, helpers, approvals and rewind
├── body.rs, body/, path.rs, layout.rs         Bodies, walking, the house layout
├── body/drones.rs                              The three maintenance drones: docks placed from the layout, rounds, flights, facts
├── mops.rs, body/mops.rs                       The six mop robots: docks computed from the layout, zones and lanes, outings, yielding, facts
├── needs.rs, life.rs, living.rs, drunk.rs     Needs, activities, pastimes and the world tools
├── timers.rs                                  Life timers that freeze while the world is closed
├── calendar.rs, greenhouse.rs                 The date, the season, the time of day and the plants
├── wake.rs, continuity.rs                     Waking on its own, quiet hours, time zone
├── robots.rs, crew.rs                         Robot reports and the background panel
├── books.rs, tv.rs, music.rs, games.rs, wardrobe.rs   Catalogues
├── minigames.rs, minigames/                   Chess, dama, tavla, Go, darts, pool, bowling and archery
└── tests/, testkit/                            Integration tests and a fake BlackShard
```

### Lifecycle

1. **Start.** The server opens the data folder (`engram-world`), opens `world.db`, runs any pending migrations and checks the database with `PRAGMA quick_check`. A database made by a newer World is refused and left untouched.
2. **Listen.** It binds `127.0.0.1:7740`. The standalone server accepts `--host` and `--port`; a host other than loopback is refused unless `--tls-cert` and `--tls-key` are given.
3. **Connect.** For each connection it checks BlackShard every 10 seconds. After 30 seconds without an answer, the worlds on that connection count as closed even with a screen open, and the panel says why.
4. **Sign in.** A screen signs in with a BlackShard API key. The server checks the key with BlackShard (`GET /v1/models`) and opens the world bound to that key or to the person it belongs to.
5. **Live.** While a screen is visible, the world is open: needs run down, the engram passes the time, wakes now and then and answers. 30 seconds after the last screen closes, the world closes: the engram goes into the cryo pod, the maintenance drones fly home, and its needs, the house chores, the greenhouse's water and its drunkenness freeze. A clock gap of more than 60 seconds, as when the computer sleeps, counts as closed time. The closed span has one source. `Stage::freeze_to` moves the needs' time forward without decay. The next needs write applies the span to the live timers (`Stage::shift_timers`: the plants' watering times, the drunkenness, the beat and visit memories, the maintenance drones' next rounds) and carries it to the store, which moves the stored timers by it in the same transaction (`timers::freeze`: the chores' time anchors, `plants.watered_at` and every row of `life_timers`). Any new wall clock timer in life state must move at that same point. The mop robots keep their plans outside `Life`: from the close they hold still and on the reopening every leg moves by the closed span (`body::mops`), so they neither drift nor jump. Two guards enforce this: `timers::tests` fails for a stored time column that is neither frozen nor listed as a record, and `body::life::frozen` fails to compile when a `Life` field is added without being classified. Times that only record when something happened (activity rows, books read, films watched, works made, picks) stay as they are. The life support station's readings are pure functions of the clock and stand for machines that run on their own, so they stay on the wall clock and keep running while the world is closed.
6. **Maintain.** Every hour it prunes old hook answers and makes a daily `VACUUM INTO` backup when the last one is older than 24 hours.

### Persistence

One SQLite database, `world.db`, in WAL mode, holds every world, conversation, message, activity record, need, game and setting. Message texts are stored compressed with zstd. Migrations are numbered and recorded; before a migration the server writes a `VACUUM INTO` copy and keeps the last three. Attachments and generated speech live under `files/`, the engram's photo under `engram/`.

## The screen

`world/src` is a TypeScript app built with [Vite](https://vite.dev).

```
world/src/
├── main.ts, world.ts, boot.ts    Start-up, the scene loop, loading
├── house.ts, layout.ts           The house built from layout/ev-yerlesimi.json
├── station/                      The station around the house from layout/istasyon.json, loaded after the house; registry.ts is the only part at startup
├── scene/                        three.js stage, camera, daylight, seasons, GPU warm-up
├── sky/                          The space backdrop around the station, loaded after the scene starts
├── items/                        Furniture and the items tools are used at; items/mops/ draws the mop robots, loaded after startup
├── scene/doorway.ts              The shared helper that opens doors for actors other than the engram (mop robots, drones)
├── character/, anim/             The rig, outfits, gait, inverse kinematics and animation kits
├── fx/, garden/, tv/             Props and effects, plants, the TV's channels and programmes
├── live/                         Live state, the clock, motion and visibility
├── music/, audio/, sfx/          The music player, the background score, the sound engine and the sound effects
├── panel/                        The React panel: chat, setup, settings, About, games pane
├── protocol/                     Types generated from the server's protocol.rs
└── ui/                           BlackShard's design kit, copied under Apache 2.0
```

- **One source of truth.** The server owns all state. The screen draws what the server sends and asks for a full `snapshot` when it misses an event.
- **Drawing only when needed.** The scene stops drawing while the window is hidden or nothing moves. It draws at about 30 frames a second while the window is in the background. An open 3D game pane draws on its own canvas beside it, and the house keeps its full frame rate while anything in it moves.
- **Warm-up in batches.** After the world opens, every shader the house can show is compiled and drawn once off screen, a batch at a time within the frame budget. Each batch touches only its own objects, so the warm-up ends within seconds and a first use never stalls a frame. The hidden warm-up set (about 80,000 objects) is kept out of the scene's per-frame matrix update and settled once before the first batch, so waiting for a calm run of frames costs no frame time.
- **Frame stats.** While the live screen is drawing, it posts its frame stats to `POST /api/frame-stats` about every 30 seconds. The server writes them to `engram-world.log` as a `frame_stats` line. See [the HTTP API](http-api.md) for the fields.
- **One bad object never stops the scene.** The frame loop catches a frame that throws and asks for the next one. The error is reported once per message as a `render_error` line. When it comes back, a mesh three.js cannot cull is set aside on a layer no camera sees. Every replacement of a drawn mesh's geometry goes through `scene/geometry.ts`, which never leaves a mesh without geometry or bounds. `tests/render-bounds.test.ts` and the render smoke fail on any render error, so this protects the owner's screen without hiding a bug.
- **A restored GPU context.** The desktop app ends WebKit's GPU process when World comes back to the front, after a wake and after an unlock, which takes every shader, buffer and texture with it. When the context comes back, the scene's shaders compile in parallel before the next draw, and the warm-up runs again, so the first frames after a return do not freeze the window.
- **Specks.** A mesh whose whole bounding sphere spans less than one CSS pixel on screen skips both the main and the shadow pass until the view comes close enough for it to show. In the whole-station view this is the cutlery, the meals and the drones' small parts.
- **Same layout everywhere.** `world/layout/ev-yerlesimi.json` is read by both the server (paths, items, rooms) and the screen (walls, furniture).
- **The station.** `world/scripts/station.mjs` generates `world/layout/istasyon.json` from `world/layout/station-plan.json`, the house outline, and the venue recipes in `world/scripts/venues/`. It holds the roads, the venues, the airlock, every dressing piece, and the night lights. Run `node scripts/station.mjs` after changing any of them; `tests/station.test.ts` fails when the JSON is stale.
  - The streetscape is data in the plan's `landscape` section. Each stretch of verge takes a character: the plane-tree avenue and the café-side promenade on the north road between the crossing and the park lane, gardens along the rest of the house frontage, and meadows in each venue's colours along the venues. Every gap between lamps, openings and run ends takes the next bay of its character's sequence. Specimen trees stand only where the plan names them: gate flanks, crossing corners, side-road mouths and road ends. The planting models are in `src/station/landscape.ts`. Beds curb only their long sides and the verge ends are walls of kind `verge`, so neighbouring beds read as one planted verge. A venue or section still to come gets the plan's `soon` composition: a raised island (`istasyon yakinda adasi:<venue>`, with the venue's pylon and specimen tree) framed by four two-sided beds (`istasyon ada tarhi:<scheme>`) with lamps and stone end curbs. The café recipe builds its gate-street median from the same models.
  - Seeing the engram through the station, the house's way: the house's walls are cut low and items in front of the engram fade as ghosts (`scene/occlusion.ts`). The station's walls, partitions, pavilion frames, kerbs and airlock are merged meshes, so `src/station/ghostwalls.ts` splits every solid mesh under the station's group, once at load, into its pieces: the connected parts of its geometry with their small attachments, each vertex stamped with its piece's id (instanced meshes: one piece per instance). While the engram is on the station floor, a piece whose triangles stand between the camera and a body point is hidden in its merged mesh by its id (a discard in the shader) and drawn again as a ghost with the house's ghost material, opacity and depth pass, then brought back once it is no longer in the way. Nothing is split into new draws until a piece ghosts, as in the house. It works on whatever lies under the station's group, so every venue scene is covered without registering anything; a mesh that must never ghost sets `userData.noGhost`. Station decor and venue items are ghosted by the house's own ghosting. The house's ghosting measures each solid part of a piece as it really stands (its own box and placement, `OwnerParts.solids`), so a turned part such as a palm frond counts only where it is; foliage (parts tagged `leaf` or `bloom`) ghosts at `FOLIAGE_GHOST_OPACITY` in the colour its leaves show this season. Made ghosts are merged per material and kept in a least-recently-used cache of `GHOST_CACHE` pieces (never disposing one on screen); the shader warm-up compiles every ghost program from `ghostSamples()`, one small mesh per ghost material and attribute layout, instead of a ghost per piece. `tests/station-see-through.test.ts` samples engram spots in every venue, on the roads and in the airlock and fails on any piece in the way that does not ghost, and on any that ghosts without being in the way.
  - The server adds the station's walls, pieces and venue items to the house's walk grid. The grid's lattice is anchored on the house, so house cells stay where they were. `House::item` and `copies_of` also find venue items.
  - The screen loads the station after the house is drawn. It adds the dressing to the house's batched meshes using only materials the house already draws, so the dressing adds no draw calls. The floor, hull and glass merge into two meshes for each arm of the station (north and west), and the camera skips an arm it does not see.
- **The café.** Kafe sokak's café section is generated by the recipe `world/scripts/venues/kafe.mjs` (walls, decor, the 18 `cafe_table` items, a `toilet` copy and the service robots' fixed rails) into the station layout, so the server walks to it and routes `eat`, `drink` and `coffee` at a café table to the café moves (`server/src/kafe.rs`). The guest's moves (`kafe_eat.<meal>`, `kafe_drink.<beverage>`) reuse the house desk sitting, meal styles and drink grips (`src/anim/kits/kafe/`); one clock, `SERVE` in `kafe/plan.ts` with each order's preparation time from `kafe/times.ts` (`timesOf`), times the guest, the kitchen and the service robot, so the order is handed over at the same moment on every side and the server's enter delta (read from `assets/animations.json`) matches. A second order asked while the engram sits at a café table is chained to the current one (`Act.chain`, `kafe::served_seat`). It is served at the same table and handed over seated: on the server, `life_finish` starts it at the current act's end with no exit, idle or walk, and shortens its enter by the move's `seated` offset (from `assets/animations.json`). On the screen, `anim/actor.ts` starts the new move at that offset without playing the last one's exit. The server tells the screen about the order when it is asked, as a planned activity naming the table; the kitchen starts it from `KAFE_ORDERS` (`kafe/plan.ts`) right away, and serves it on the move's own clock (`FxState.origin`). The barista and the cook (`kafe/kitchen.ts`) make every order from props that are always in view (cups and glasses on the drinks shelf, plates and bowls on the cook's shelf, the blender jar, the kettle, the pan and the pot), fill it with the house level and stream props or turn the food out over the meal's empty vessel, and set it on the kitchen pass at the spot the table's service robot takes it from. The café scene, its models, the two kitchen robots and the three service robots load with the station chunk (`src/station/kafe/`): every robot is a pure function of time on the house robot rig, driven by the café table's live state.
- **The restaurant and the bar.** The venue recipe is `kafeSokak` in `world/scripts/venues/index.mjs`: the café's recipe, then `restoran.mjs` and `bar.mjs` add the other two sections (walls tagged with their `part`, decor, the 40 `restoran_table`, 8 `bar_stool`, 6 `bar_high_table` and one `bar_station` item, and their robots). On the server one table of seat kinds, `kafe::SEATS`, says what each serves and under which move names (`restoran_eat.<meal>` and `restoran_drink.<beverage>` at a restaurant table, `barsokak_drink.<drink>` at a stool and `barsokak_table.<drink>` at a high table, for the `bar` kind); `kafe::served_seat` covers all four, so the café's routing, enter delta and seated chaining work for every section, and a chain is only made for a kind the seat serves. Bar drinks keep the house bar's event name and its drunkenness rule. The restaurant's guest moves are the café's (`servedMeals` and `servedDrinks` in `anim/kits/kafe/guest.ts` with `RESTORAN_SERVED` from `kafe/plan.ts`); its kitchen is the café kitchen's layout moved whole, run by the café's `buildService` with its own name, liveries and longest rail (`reach`, so `timesOf(order, reach)`). The bar's guest moves (`anim/kits/barsokak/`) mount and sip with the house bar's frames; `barsokak/tender.ts` drives the bartender with the house bar's own ritual beats (`prepBeats` on the station through `counterGeo`), then a fixed-budget delivery along the bar line, and the waiter is the café's service robot carrying a `BarOrder`. `src/station/restoran/` and `src/station/barsokak/` draw the shells, the restaurant's open kitchen and the bar's station: the house bar counter and shelf models with their static parts merged per material class, the shelf's bottles instanced, and the tools in the bartender's hand hidden on the counter. Both load with the station chunk.
- **Kafe sokak's doors and clock.** `kafeScene` (`src/station/kafe/index.ts`) builds one sliding-door set for every `door` feature of the three sections (`station/venues/doors.ts`, on the airlock's trigger and rate; each venue describes its leaf as blocks with `glassLeaf` or `solidLeaf` and hands its doors to the station as its layer's `sliding`, and the station's `doorLeaves` draws every venue's leaves as one instanced unit block per material, so all the station's doors cost a draw per material however many venues and doors there are; as leaves slide, the station's wall ghosting re-measures their pieces (`StationWalls.moved`), so a leaf ghosts where it stands; `tests/station-doors.test.ts`) and opens it for `doorwayActors(actors)`, the same list the house doors use; the street's robots are registered there with `passThroughDoors("kafe-sokak", roots)`. The same layer reads the seats' clock once per frame (`readTableClock` in `anim/kits/kafe/plan.ts`) and hands it to the café's, the restaurant's and the bar's services, so every robot runs on the guests' own clock; on a frame no seat publishes, the clock carries on from the last offset to the frame clock. `tests/kafe/doors.test.ts` and `tests/restoran/clock.test.ts` gate both.
- **The beach.** Yapay plaj is generated by `world/scripts/venues/plaj.mjs` (the plan: the artificial horizon, the pool and its lanes, the lagoon and jetty, the loungers, towel places, the sandcastle place, the sunset benches, two `changing_cabin` copies, the towel shelf and the bucket rack), `plaj-buffet.mjs` (the kiosk, its counter and book shelf, the robot's entry) and `plaj-decor.mjs` (parasols, palms, dune beds and lanterns). Features of kind `hole` cut the station deck and ground away under the water, and the lagoon's edges are walls of kind `water`. Every surface the engram or a prop touches comes from one table, `src/station/plaj/contact.ts`: the water levels, the pool floor, the treads, the lounger, the benches, the towel, the castle's sand and the jetty. The scene (`src/station/plaj/scene.ts`: the horizon's sky follows the World clock through the venue layer's `sky` hook, and the water and caustics are shared), the stock layer (`stock.ts`: the book, the towels, the pail and spade, the stones and a standing castle, each hidden on its shelf while a hand holds it) and the buffet robot (`buffet.ts`, on the shared catch-up rule) load with the station chunk. On the server (`server/src/plaj.rs`), at the beach the movement need is met by `exercise` variant `plaj_swim` at a lane, hunger by `plaj_eat.<meal>` and thirst by `plaj_drink.<beverage>` at a lounger (stops buffet, lounger, buffet), and its pastimes are `plaj_sunbathe`, `read` at `plaj_lounger`, `plaj_towel`, `plaj_sandcastle`, `plaj_sunset`, `plaj_skip`, `snack` and `ice_cream` at a lounger. `plaj::local_spots` keeps every copy and stop inside the beach while the engram is there and out of it anywhere else (`body/life_plaj.rs` walks every beach kind from inside the beach and checks every point of every walk). Swimming needs swimwear: before a lane swim the engram changes in the nearest beach cabin with the wardrobe's own move (`wardrobe.cabin`, `swimwear::into_swimwear`), keeps swimwear on for beach pastimes, and changes back in a beach cabin before anything else. The castle's two hours come from the activity records (`Life.castle`, a record), are sent in the snapshot and the `plaj` event, and the screen drops an expired castle only after its place has been out of view.
- **The park.** The park pavilion is generated by `world/scripts/venues/park.mjs`: a rubber loop (walking lane outside, running lane inside) inside a planted outer band, a cross of paths to a planted plaza, and four gardens (pond and jetty, fitness corner, picnic lawn, buffet and book exchange by the gate), with the station's landscape models and the park's own (`src/station/park/models.ts`, built to the shared sizes in `src/station/park/dims.ts`). Its items carry the stands and poses of the park moves (`src/anim/kits/park/`), and the loops' corner points travel in the layout's `service` entry `park_loops`. On the server (`server/src/park.rs`), in the park the movement need is met on the park's equipment (`exercise` variants `park_run`, `park_pull_up`, `park_dips`, `park_stretch`), hunger by a picnic (`park_picnic.<meal>` at a picnic place, stops kiosk, place, kiosk) and thirst by a thermos (`park_thermos.<beverage>` at a bench); which meals and drinks the buffet serves is read from `assets/animations.json`, and the enter is timed by the move's paced legs at the act's walking speed (`anims::paced`), as on the screen. `park::local` keeps every copy choice in the park while the engram is there and out of the park anywhere else, and `life::stop_copy` takes a stop's item from the same venue as the place, never from the house, so no park walk falls back to a house route (`body/life_park.rs` walks every park kind from inside the park and checks every point of every walk). The laps (`park_walk`, `exercise.park_run`) halt where they are stopped: the screen brakes the body to a halt on its lane and leaves it there, and the kit writes where it rests for every 0.1 s of the enter and the first lap into `assets/animations.json` (`halts`, `exercise-lap.ts` `haltTable`), so the server puts the body at the same place (`anims::halt_at`, `Stage::halt_of`) and the next walk starts there, never back at the start post. The fitness corner has walks in from the north path, from the east path and from the loop between the pull-up bar and the parallel bars. A workout or a sleep that starts on a full or nearly full need still plays its move's enter and one whole loop (`Stage::act_duration`), since a started workout counts in full and a second one asked right after starts on a full need. The engine's outings (`Recent.outing`, `rules.outing_picks`) keep a few pastimes in a venue once it has gone there. The park scene (`src/station/park/scene.ts`: floors and the pond's water) and the buffet robot (`src/station/park/buffet.ts`) load with the station chunk.
- **The gallery.** The venue recipe is `world/scripts/venues/galeri.mjs`. It writes the hall's walls, its doors and floors, the drawings wall's slots and card, the sculptures' pads and the pool. It also writes 9 `galeri_artwork`, 5 `galeri_drawing`, 8 `galeri_sculpture`, 5 `galeri_bench` and 4 `galeri_pool_seat` items, the rooms' and the garden's decor, and the three sections (`galeri_salon`, `galeri_havuz`, `galeri_bahce`).
  - **Server.** `server/src/galeri.rs` names the five pastimes. Each has only gallery copies, so a pastime always happens in the gallery, and asked from home the engram walks out to it. The life loop reads the engram's drawings from BlackShard's `GET /v1/state/drawings` every two minutes (`living.rs` `drawings_due`, read-only, as `made.rs` does). It offers a `galeri_drawing` slot only while a drawing hangs in it, and treats BlackShard out of reach as nothing hung.
  - **Screen.** `src/station/galeri/` holds the scene (merged per house material class: matte with its shadow, glass and lit; the hall's one sliding door opens for `doorwayActors`, its leaves drawn with the station's) and the models. `drawings.ts` is the lazy drawings layer. Its first read is a few seconds after the station loads, or when the wall comes on screen. The newest five are decoded once into one 1152 × 768 atlas, cropped to each frame's window, with the frames, mats and labels in one merged mesh. With no drawings, or BlackShard out of reach, it shows the "no works yet" card. `sound.ts` holds the pool, the hush and the doors.
  - **Moves.** The moves are in `src/anim/kits/galeri.ts`. The sculpture walk is a `walkOut` move, so a cut walks back round the ring at an easy pace.
- **The camp.** The camp pavilion is generated by `world/scripts/venues/kamp.mjs`: a fire clearing, the camp kitchen, the pond with its fishing deck, the tent row and the hammock, joined by packed-earth trails (features of kind `trail`) and set in a wood planted in three passes around keep zones, so no open floor is larger than 3 x 3 m. Its models are in `src/station/kamp/models.ts`, built to the shared sizes in `src/station/kamp/dims.ts` and tones in `src/station/kamp/theme.ts`; the stock a hand takes (the cooler's containers, the camp cup, the plates and grill food) is built once in `src/station/kamp/stock.ts`, so the piece in place and the prop in the hand (`src/fx/props/kamp.ts`) are the same geometry. The camp scene (`src/station/kamp/scene.ts`: floors, the fire's flame and embers as instanced meshes, the firelight) loads with the station chunk; its pieces shared with the moves and props load with the late station chunk. The camp's moves are trips between its places (`src/anim/kits/kamp/trip.ts`): legs of work at a stop and walks within a fixed budget, played as one walkOut move with stops, so a chained activity walks and never snaps; every stop's item sees the play (`anim/actor.ts`), so the cooler's lid and stock follow the hand. Sitting in a camp chair is shared (`src/anim/kits/kamp/seat.ts`). On the server (`server/src/kamp.rs`, `body/kamp.rs`), at the camp hunger is met at the grill (`kamp_grill.<dish>`, stops cooler, grill, chair, grill, cooler) or by fishing (`kamp_fish`), thirst from the cooler (`kamp_drink.<drink>`, stops cooler, chair, cooler) or the cezve (`kamp_coffee`, which also meets thirst there), and sleep in a tent (`kamp_sleep`) only when the engram chose to be at the camp. `kamp::local` keeps every copy choice in the camp while the engram is there, and `kamp::stops` routes every camp act through the camp's own places (`body/life_kamp.rs` walks every camp place from the house and back and chains camp acts inside the camp). The fire's state is `Camp` in the life state (`lit_at`, `left_at`), shifted by a closed span like every life timer and sent to the screen as `CampView` in the snapshot and the `camp` event; the screen draws it from `src/live/camp.ts`. The shipped `animations.json` keeps only the keys the screen reads (`vite.config.ts` `ANIMATION_KEYS`), so a trip's legs and walking-speed rows cost the startup bundle nothing.
- **Wire types.** `world/src/protocol/*.ts` are generated from `protocol.rs`; regenerate them with `ENGRAM_WORLD_WRITE_PROTOCOL=1 cargo test protocol` in `world/server`.

## The segment boundary rule

Every actor's motion is a chain of segments: walks, turns and plays (a move's enter, loop and exit, or a cut exit). The server decides each segment; the screen draws it as a pure function of time (`src/anim/actor.ts`). A jump, snap or teleport happens only at a boundary between two segments, so one rule covers every activity, every actor and every interrupt:

1. **A segment starts where the last one left the body.** The server starts a play that names a placed item only where it has put the body: at the move's entry stand (the first stop of a multi-stop move, otherwise the copy's or seat's stand). If the body is elsewhere, it walks there first, so the walk's time is in its own timeline. A chained order at the same seat hands over seated, with no exit and no enter.
2. **A walk starts where the last one leaves the body.** The server's `Stage::walk` checks every path against where the actor's last planned walk leaves it at the walk's start, and routes the missing leg in front when they differ by more than `REJOIN_M` (a robot turned back while still on its way out, a return planned before the outward walk ends). The screen joins every walk to where it actually draws the body, so a walk that begins during an exit or a cut never draws a straight line through a wall or across the room.
3. **The screen never snaps.** If a play's first frame stands away from the rendered root anyway, the screen walks a short gap at the walk's own pace (a bridge walk, up to `BOUNDARY.walk`) or fades across a long one as teleport mode does, and starts the play on arrival, instead of blending or planting the root across it.
4. **A reconnect replays the same last segments.** A snapshot hands each actor's last stopped play (`ended`) and its last walks and halts (`replanned`: the walks a new walk took over while they were under way, and a halt with the walk it stopped, which stand the body where the screen drew the stop) to the screen with the current walk and play, and keeps a robot's settle until its way into the bay is drawn, so a screen that connects or comes back to the front draws every body where a watching screen does.
5. **Teleport mode is the only jump.** It fades out and in; nothing else moves a root faster than the fastest legal walk.
6. **Nothing catches up by playing faster** (`src/live/catchup.ts`). When the screen falls behind the server (the window hidden or in the background, a stalled frame, events told late), the gap is resolved where nobody sees it:
   - An event about a moment the screen never showed (it arrives while the window is hidden, or starts before the window came back and no frame was drawn since) keeps its server times, so the first frame back shows every actor where it is now.
   - A late walk the screen was showing for may play at most `CATCH_UP.squeeze` times its planned pace and never above the fastest walk, however late an exit ends; it ends late instead, and the next segment's bridge takes up the difference.
   - The venues' robots and layers read only the placed items' state (`TABLE_STATES`, `PARK_STATES` and their clocks). A copy drawn off the scene, like the warm-up's lit copies, is `detached` and never publishes to it (`tests/live/prime-venues.test.ts`).
   - The venue robots draw the present after an unseen gap and glide at walk pace through a job change in view (`glideFrom`, `glided`).
   - The drawing clock (`ServerClock.smooth`) follows a new server offset at `CLOCK.slew`, so a better clock sample never steps every actor at once.

Three checks hold the rule:

- **The boundary gate.** `server/src/body/boundary.rs` runs every life kind and every variant (read from the life registry, so new ones are covered without a list) through the real server in chained, cut, stopped, stopped-on-its-way-then-asked-again and closed-and-reopened sequences (every kind is also cut on its way by another, so a halt and a new walk meet every kind whatever the pairings), and records every actor's motion events and a snapshot after each request and at the start of every walk that follows a halt or another walk still under way. `tests/live/boundary.test.ts` replays them through the screen's real `Feed` and `Actor`. It fails on a play that starts away from the rendered root (a server that did not walk the body there), a bridge walk, a walk faster than the fastest legal walk, a root that moves more than one frame's step, and a reconnect that draws a root somewhere else. The recorded streams in `tests/live/fixtures/boundary/` must match the server: regenerate them with `ENGRAM_WORLD_WRITE_BOUNDARY=1 cargo test boundary` in `world/server`.
- **The snaps gate.** `tests/anim/snaps.test.ts` plays every move's enter, loop, exit and cut exits at 60 frames a second for root, joint, heading, prop and foot jumps. A move paced by the act's walk (`MoveDef.paced`: a trip to a rack, a shelf or a synthesizer) is also played, one per kit family, at the slowest and the fastest walk setting, in full and cut, since its walk legs shrink or grow while its other legs stay. The root is checked for every family; families still listed in `PACED_OPEN` with what fails at a pace are held to the root until they pass in full.
- **The catch-up gate.** `tests/live/catchup.test.ts` hides the window for 3 and 20 seconds around the requests of the boundary streams, with events arriving while hidden or held back until the return, and runs the café and restaurant services through the same, and fails on any root that moves more than one frame's step after the return or through a job change in view.
- **The snap log.** On the owner's machine, the screen's snap detector (`src/live/snaps.ts`) logs any root jump or over-speed as a `snap` line in `engram-world.log` (see [`POST /api/snap`](http-api.md)). Breaches of one actor less than half a second apart are one episode, logged once with its frame count and span.

### Motion shape

A root that never jumps can still move badly: a walk that starts at full speed, a corner taken in one frame, a wrist that turns 75° between two frames, a body that stops dead when its play is cut. The screen's hitch detector (`src/live/hitch.ts`) measures that shape on every actor, every frame, with the limits in `HITCH`:

- **Start, stop, speed:** the root's speed changes faster than `accel` (36 m/s²) between two frames, or a slow body (a mop) goes from standing to `lurch` or more in one frame and holds it.
- **Corner:** the root's direction of travel turns faster than `corner` (9 rad/s) while it moves.
- **Spin, pop:** the facing, or any bone of the rig, changes angular velocity faster than `pop` (700 rad/s²).
- **Slide:** a planted sole slides more than `slip` per frame during a walk, a turn, a rail or a move that plants its feet.
- **Freeze, blend:** within `seam` of a hand-over between a play and a walk, the frame freezes after moving, or pops.

The same code is the screen's log and the gates, so what a gate passes is what the screen stays quiet about. The motion follows from shared rules rather than from each move or venue:

- **One corner rule** (`src/anim/corners.ts`). Every path corner is a circular arc sampled every 3°: the Actor's walks at every speed (`ROUND.radius`, the same at every speed so a walk re-timed mid-stride keeps its curve, shrunk where the house grid is blocked), every walk inside a move and every venue robot's rail (`kitPath`, `KIT_CORNER`), the café kitchen's walkways, the linen chores and the mop robots' legs (`MOP_PLAN.corner`).
- **Eased walks.** A kit's own walk takes the walk trapezoid when that peaks lower than its smoothstep ease (a long walk, or a fast walk setting), and every walk back over the part already walked (`kitWalked`) follows the same curve and pace. Mop legs follow the walk trapezoid the server times them with (`rules::stride_ms`), and drones follow a monotone cubic through the server's samples, so neither starts, stops or turns in one frame.
- **Reaches blend into the pose.** A reach of low weight blends the solved arm with the pose's own arm (`solve`, `armFrom`: the reach path by `armShare`, the wrist and the forearm's twist by the weight), and a blend between a frame with a reach and one without carries an `arm` weight, so a hand that takes hold or lets go moves out of the pose it was in. The venue robots keep the palm's straight path to its rest and ease into their own arm only at the end, so a hand letting go of a plate never swings through the guest's.
- **Gaze and grip channels are low-passed in play time** (`STEADY` in `src/anim/play.ts`). A move's look target and weight, and its reach weights, wrist, twist and elbow aims, are averaged over a moving box of grid samples, so a stage change in a move ramps instead of popping the head or the arm. The hand's own target is never averaged.
- **Exits carry the play on.** A play stopped or cut while the body walks (a gait frame on the move) blends into its exit from the play still running and slowing to a halt over `CARRY_ON`, never from a frozen frame; its props stay as they were at the stop. A venue robot cut on its way out brakes along its rail over `ROBOT.brake` before it turns back.
- **A re-planned walk carries on.** A halt that the server replaces with a new walk at the same instant (it re-plans a walk under way as a halt and a walk) never stops the body.

Two more checks hold it:

- **The hitch gate.** The snaps sampler (`tests/anim/snap.ts`) runs every frame through the detector, so the snaps gate, the walk, re-plan and approach gates, the robot lift and scene gates and the station walks fail on a hitch too. The boundary gate checks the real server streams frame by frame around every seam (`hitchProblems` in `tests/live/boundary.ts`), and the café service, the park buffet, the mop and the drone tests check those bodies. What the shared fixes have not reached yet (a move's own keyed choreography) is listed in `tests/fixtures/hitches.json`, one group per move or actor with its count, cause and reason (`tests/anim/hitches.ts`): a test fails when a group's count rises or a new group appears, and when a count drops until the file is shrunk to match, so the list only ever gets shorter. Rewrite it after a fix with `HITCH_KNOWN_WRITE=1` and `node scripts/hitches.mjs`.
- **The hitch log.** On the owner's machine, each actor's breaches less than half a second apart are one episode, logged once as a `hitch` line in `engram-world.log` through [`POST /api/hitch`](http-api.md): the worst breach's kind, part, value and limit, every kind the episode had, where it was, and the segments around it.

## The desktop app

`world/desktop` is a Tauri 2 app (`engram-world-desktop`) that links the server crate.

```
world/desktop/src/
├── shell.rs       The app: windows, tray, events, close and quit
├── server.rs      Starting and stopping the embedded server, port and data folder
├── screen.rs      Serving the bundled screen, the sound effects and the music with a fixed CSP
├── bridge.rs      Commands the screen may call: keys, notifications, admin token, language
├── devices.rs     Hears macOS output device changes, wake and unlock, and tells the screen to rebuild its sound
├── stuck.rs       Notices WebKit's audio output stuck, recovers it step by step, and recycles World's own GPU process on return, wake and unlock
├── menu.rs        The tray and app menus
├── updater.rs     Update checks and installs
├── launch.rs      Start at login
├── notices.rs     System notifications
├── logs.rs        The rotating log file
├── links.rs       Which links stay in the app and which open in the browser
├── status.rs      Open worlds and running jobs, for the tray and for quitting
└── words.rs       The app's own Turkish and English texts
```

- A second launch brings the running window to the front instead of starting another copy.
- The window is 1320×860 at first and never smaller than 1040×700.
- Closing the window keeps the server running behind the tray or menu bar icon. Without a usable tray (on Linux without a StatusNotifierWatcher), closing the window quits.
- The app hands the setup API's admin token only to its own window.

## Related documents

- [HTTP API and protocol](http-api.md) for the endpoints, the WebSocket and the hooks
- [Chores and robot hand-offs](chores.md) for the chore and hand-off states and their tests
- [Security](security.md) for the threat model and protections
- [Development](development.md) for running, testing and building
- [Updates and releases](updates.md) for versions, the changelog and the updater
