<div align="center">

<img src="desktop/icons/icon.svg" alt="Engram World logo" width="128" height="128" />

# Engram World

**Your engram's home: watch it live and work, and talk to it.**<br />
*A body and a house for your [BlackShard](../README.md) engram.*

[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-8b6cff.svg)](#license)
[![Status: build from source](https://img.shields.io/badge/status-build%20from%20source-f59e0b.svg)](#installation)
[![Platforms](https://img.shields.io/badge/platforms-macOS%20%7C%20Windows%20%7C%20Linux-22d3ee.svg)](#system-requirements)
[![Local first](https://img.shields.io/badge/data-stays%20on%20your%20computer-34d399.svg)](#privacy-and-security)
[![Built with Tauri](https://img.shields.io/badge/built%20with-Tauri%202-24c8db.svg)](https://tauri.app)
[![Languages](https://img.shields.io/badge/languages-English%20%7C%20T%C3%BCrk%C3%A7e-a78bfa.svg)](#languages)
[![Part of BlackShard](https://img.shields.io/badge/part%20of-BlackShard-5b3fd6.svg)](../README.md)

[BlackShard](../README.md) · [Quick start](#quick-start) · [User guide](docs/en/user-guide.md) · [Documentation](#documentation) · [Changelog](CHANGELOG.md)

</div>

Engram World gives your BlackShard engram a body and a house. When the engram uses a tool in BlackShard, its character walks through an isometric space station to that tool's item, and the tool runs when it gets there. With no work to do, it eats, sleeps, washes, exercises and passes the time: it reads a book, watches TV, plays pool against a robot or makes a drink at the bar. Past the airlock it goes out to the station around the house, with a café street, a park, a camp, an artificial beach and a gallery. You talk to it in the panel on the right, answer its approvals there, and play eight games with it, from chess and Go to darts and archery.

The engram's mind stays in BlackShard. World runs no model and keeps no persona or real memory: every answer, wake and summary is an ordinary request to BlackShard's API, on the engine you chose there. World runs on your computer, beside BlackShard, and its records stay there.

<p align="center">
  <img src="docs/screenshots/overview.jpg" alt="Engram World: the house on the left and the chat panel on the right, for a fictional sample engram" width="100%" />
</p>

> The screenshots show a fictional sample engram, Deniz: the panel shots are connected to a stand-in for BlackShard, and the rooms and venues come from World's built-in demo scenes. Every image in them comes from World itself; no third-party pictures appear.

## Contents

- [Features](#features)
- [How it works](#how-it-works)
- [Privacy and security](#privacy-and-security)
- [Installation](#installation)
- [System requirements](#system-requirements)
- [Quick start](#quick-start)
- [The desktop app](#the-desktop-app)
- [Languages](#languages)
- [Where your data lives](#where-your-data-lives)
- [Versions and updates](#versions-and-updates)
- [Project structure](#project-structure)
- [Documentation](#documentation)
- [FAQ](#faq)
- [Contributing](#contributing)
- [Security](#security)
- [License](#license)

## Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>A house of 25 rooms</h3>
      <p>A single-storey, nearly square station of five rows with a corridor between every two rooms: library, review, command, workshop, laboratory, meeting room, robot bay, living room, bedroom, bathroom, gym, music room, terrace, bar, game room, cinema, hobby room, bowling alley, archery range, greenhouse, a life support room whose tanks, scrubber, power panel and batteries run by themselves, a dance studio with a wall-length mirror, a karaoke room where the engram sings its own songs and a cooking studio where it cooks its own meals; a spa center with a sunken pool, a jacuzzi, a sauna, a steam room, loungers and a massage table where an idle robot gives the massage; and an indoor garden court. Every BlackShard tool has its item in a room.</p>
    </td>
    <td width="50%" valign="top">
      <h3>Work you can watch</h3>
      <p>Before a tool runs, the character walks to the nearest free copy of its item, and the tool runs on arrival. Memory searches happen at the library's orb cabinets, the shell at the command room's hacker console, drawings at the workshop's drawing table. The answer shows when the last animation ends.</p>
    </td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/screenshots/house.jpg" alt="The whole house from above, with its rooms, corridors and the garden court" /></td>
    <td valign="top"><img src="docs/screenshots/chat.jpg" alt="A conversation with the engram, its research steps, and the engram in the house" /></td>
  </tr>
  <tr>
    <td valign="top">
      <h3>Approvals on the card</h3>
      <p>When a tool waits for your approval, a lock lights over its item and the approval card appears above the chat box with BlackShard's own buttons: Allow, Always allow in this chat and Deny. You can also answer in BlackShard or on your phone with <a href="../docs/en/mobile.md">BlackShard Mobile</a>; BlackShard still makes and records the decision.</p>
    </td>
    <td valign="top">
      <h3>A day of its own</h3>
      <p>Seven needs run down over time, and the engram meets them itself: it eats, drinks, sleeps, showers, brushes its teeth and exercises. Meals come from 123 dishes that suit the time of day, and now and then the engram cooks one of 42 of them itself in the cooking studio; thirst is met from 35 cold drinks. In free time it has 117 pastimes, from one of 23 hot drinks and a book to the piano, the telescope, fifteen hobbies, six kinds of gardening in the greenhouse, dancing and barre practice in the dance studio, singing its own songs in the karaoke room, swimming, the sauna, the steam room, the jacuzzi and a massage in the spa center, grooming at the washbasin and the vanity table, the works, its own drawings and the sculptures of the station's gallery, sunbathing, a towel on the sand, a sandcastle, the sunset and skipping stones at the beach, and a nap, and now and then it wakes by itself to look for something to do.</p>
    </td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/screenshots/approval.jpg" alt="A tool waiting for approval, with the lock over its item and the approval card in the panel" /></td>
    <td valign="top"><img src="docs/screenshots/lounge.jpg" alt="The engram on the living room sofa beside the TV, the kitchen and the dining table" /></td>
  </tr>
  <tr>
    <td valign="top">
      <h3>The game room, the bar and the terrace</h3>
      <p>Console games, pool, darts, foosball, table tennis, arcade cabinets, pinball and Go at a Go table, with a robot as the opponent where it takes two. A bar with 28 drinks the engram makes itself, red, white or rosé at the wine corner, 89 named snacks and fruits, and a terrace with tea from the samovar, Turkish coffee on hot sand, ice cream, a cigarette and a cigar.</p>
    </td>
    <td valign="top">
      <h3>Games with you</h3>
      <p>Play chess, Turkish draughts, backgammon, Go, darts, pool, bowling or archery against the engram from the Games pane. Every game follows its full rules, an illegal move is refused with the reason, and the engram picks its own moves and shots. Finished games go into the activity log, and the engram remembers them.</p>
    </td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/screenshots/gameroom.jpg" alt="The game room: the engram playing pool against a robot, with table tennis, foosball, the dartboard, the console, arcade cabinets and pinball" /></td>
    <td valign="top"><img src="docs/screenshots/chess.jpg" alt="A game of chess against the engram in the games pane, after its knight reply" /></td>
  </tr>
  <tr>
    <td valign="top">
      <h3>The hobby room</h3>
      <p>Fifteen hobbies of 5 to 15 minutes, each with its own station and its tools in hand: knitting, sewing, jewellery, calligraphy and origami at the craft table, pottery at the wheel, scale models and wood carving at the bench, painting at the easel, a model train, jigsaws and blocks, juggling, and yoga and meditation in a calm corner with plants and a paper lantern.</p>
    </td>
    <td valign="top">
      <h3>Work that stays</h3>
      <p>A finished painting hangs on the art wall, a pot goes on the shelf, a model into the display cabinet, origami onto its table and a scarf over the textile ladder. Each place has a fixed number of spots and the newest piece takes the oldest one's place. The pieces survive restarts, and the engram knows what it made: "I made a blue vase on the wheel; it now stands on the shelf in the hobby room."</p>
    </td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/screenshots/hobby.jpg" alt="The hobby room with its stations, the calm corner and the displays, the engram at the pottery wheel" /></td>
    <td valign="top"><img src="docs/screenshots/hobby-works.jpg" alt="Finished work on the hobby room's art wall, pottery shelf and display cabinet, the engram painting at the easel" /></td>
  </tr>
  <tr>
    <td valign="top">
      <h3>The greenhouse</h3>
      <p>A glass house of twelve plants, from tomatoes and strawberries in cedar beds to a lemon tree, a rose, an orchid and a cactus in pots, each with four stages from seedling to fruit or bloom. The engram waters, prunes, sows, repots, harvests and picks flowers, 5 to 15 minutes each, with the right tool from each station's cart; a plant left dry droops and yellows but never dies.</p>
    </td>
    <td valign="top">
      <h3>A garden that reaches the house</h3>
      <p>Picked flowers stand in the living-room vase and the harvest fills a wicker basket on the kitchen island, six of each with the newest replacing the oldest. While the basket holds produce the engram can eat it as a snack, and it knows the garden as facts: "The strawberries ripened." "I ate the strawberry I picked in the greenhouse."</p>
    </td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/screenshots/greenhouse.jpg" alt="The glass greenhouse with its raised beds, potted plants, potting bench, fountain and bistro corner, the engram watering the tomatoes" /></td>
    <td valign="top"><img src="docs/screenshots/greenhouse-work.jpg" alt="The engram harvesting ripe tomatoes at a raised bed in the greenhouse" /></td>
  </tr>
  <tr>
    <td valign="top">
      <h3>The station around the house</h3>
      <p>The house is docked inside a larger station that wraps it on the north and west; together they make one square, 108.75 m on each side. A glazed airlock bridge leads from the corridor to paved roads with lamps, benches, trees and planted verges, and to five venues, all open: Café street, the park, the camp, the artificial beach and the gallery. The walking grid and the camera run on from the house with no separate scene, and the floor plan in About draws the whole station.</p>
    </td>
    <td valign="top">
      <h3>Café street</h3>
      <p>Straight across the road from the airlock. At the café the engram sits at one of 18 tables while a barista robot and a cook robot make its order in the open kitchen, and one of three service robots brings it. The restaurant has 40 tables in a parquet hall and a pergola garden, served by three waiter robots, and the cocktail bar makes any of the house bar's 28 drinks in view for its eight stools and six high tables. The menus are the house menus, nothing is paid for and no dishes come home.</p>
    </td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/screenshots/station.jpg" alt="The whole station from above: the house in the corner and, around it, the gallery, the beach, the camp, café street and the park" /></td>
    <td valign="top"><img src="docs/screenshots/cafe.jpg" alt="Café street: the café terrace and its open kitchen, the restaurant and its pergola garden, and the cocktail bar" /></td>
  </tr>
  <tr>
    <td valign="top">
      <h3>The beach, the park, the camp and the gallery</h3>
      <p>The artificial beach has a 25 m pool with four lanes, a lagoon under a painted horizon that follows the clock, loungers, towels, a sandcastle patch and a buffet. The park has a running and walking loop, a pond with a jetty, a fitness corner, a picnic lawn and a buffet kiosk. At the camp the engram lights the fire, toasts marshmallows, plays the guitar, grills, catches trout and, when it asks to, sleeps in a tent. The gallery hangs its five newest BlackShard drawings beside nine works of World's own, with a reflection pool and a garden of eight sculptures.</p>
    </td>
    <td valign="top">
      <h3>The tablet outside</h3>
      <p>Past the airlock's outer door the engram never walks home for a tool: it holds a tablet in both hands and uses every tool on it, where it is. Each kind of tool has its own screen, which never shows what the tool reads or writes; a long activity pauses and goes on from the same moment afterwards; helper robots and chores are ordered remotely; and board games are played on the tablet. In the house and the airlock, the tools stay at their room stations.</p>
    </td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/screenshots/beach.jpg" alt="The artificial beach with its lane pool, lagoon, painted horizon, loungers and parasols, the engram sunbathing" /></td>
    <td valign="top"><img src="docs/screenshots/tablet.jpg" alt="The engram on a park bench using a tool on its tablet" /></td>
  </tr>
</table>

**Also included**

- **Books and TV.** 91 Turkish and world classics in 23 genres that keep their place, and 17 TV channels with named programmes; the news shows headlines from the engram's own world.
- **Music and sound.** 175 freely licensed tracks: 161 for the living room's music player and the dance studio across 20 genres, each with its measured tempo, and 14 for a quiet background score that follows the day and the season. 219 CC0 recordings: 204 sound effects for footsteps, robots, water, machines, ambience, everyday life and the games pane's board-game moves, timed to the moves, and 15 recorded notes for the music room's instruments; the 3D skill games add 11 of their own for pool, bowling and archery. Sound follows the camera and is muffled through walls, with an overall level and nine sliders.
- **Clothes and looks.** The engram dresses itself at the wardrobe from 42 pieces in nine slots: one-pieces (a dress, a jumpsuit, a bathrobe and a swimsuit), eight tops, a jacket, eight bottoms, six kinds of shoes or bare feet, three kinds of socks or none, three hats, two kinds of glasses and seven accessories, in 12 colours, plain or in four prints. There it also chooses its hair (seven styles in six colours), its beard (seven styles, or none), its body type, its build (slim, medium or large), its skin tone and its eye colour. Until it chooses a body type, the body follows the profile's gender. The spa and the beach have changing cabins that work like the wardrobe.
- **Seasons and the time of day.** One calendar for the local date, the season and the time of day. The light follows the hour, plants and the garden follow the season, and the planet outside shows its day or night side.
- **Robots.** Helpers BlackShard starts leave the ten bays of the robot room, use the same items, and send their reports back in a green capsule.
- **Chores.** Fifteen chores come from life in the house: the dishes and the table after a meal, the bed after sleep, the laundry, folding and ironing, the bin, sweeping, dusting, mopping, the bathroom, the windows and the three life support checks. The engram does them itself or hands them to a robot at the robot order console, and an idle robot takes over a chore that has waited six hours at build-up 3. See [Chores and robot hand-offs](docs/en/chores.md).
- **Mop robots.** Six small lidar mop robots live in docks set into the corridor walls. Every 30 minutes, day and night, each spends about five minutes scanning and mopping the corridor and the rooms of its zone; it gives way to everyone and never starts a room the engram is in. The living room, the bedroom, the bathroom and the life support room are left to the chores.
- **Maintenance drones.** Three small ducted-fan drones live in docks on the corridor ceiling, placed by the layout to cover the house evenly. They fly their rounds above head height: misting the plants in the greenhouse, the living room and the corridors, scanning the aquarium and the telescope, projecting an inspection hologram of the life support readings and now and then greeting an idle engram. Each drone flies a round of about three minutes every 20 minutes, day and night; misting never counts as watering, and the drones dock when the world closes.
- **The chat, BlackShard's way.** Questions with choices, going back to an earlier message with its files, a background panel for commands, robots and tasks, dictation, photos of any size, live documents, and replies read aloud in the engram's cloned voice.
- **The life support room.** Water recycling tanks, an oxygen scrubber, a power panel fed by the solar panels on deck and a battery bank run on their own, with live gauges that follow the day and night. The engram reads the gauges or walks the plant, knows the readings as facts, and does the filter swap, the tank check and the panel check itself or hands them to the robots; an overdue job pulls its gauge down a little until it is done.
- **The dance studio.** Maple parquet, a wall-length mirror, two ballet barres and a sound system at the east end of the first row. The engram dances freely or warms up at the barre and drills a combination, to songs from the music system that play from the studio's speakers; its steps, grooves, arm waves and turns follow each song's measured tempo, and the mirror shows it from the front. An idle robot may watch from the bench.
- **The cooking studio.** A square studio with a walk-in pantry, a cook line with a fryer, a sink, a prep counter and a stove, a wall oven and a dining table. Now and then, or when you ask, the engram cooks its meal here instead of taking it from the synthesizer: 42 dishes by eight methods (pan, pot, oven, grill, dough, wraps, frying and preparing without cooking), each step one short move it shares across dishes, then it eats at the table and leaves the plate at the sink.
- **The karaoke room.** A small stage with a mic stand and a lyric screen, booths, a lighting truss and a mirrored cube: the engram sings one of its own BlackShard songs while the lines scroll, and idle robots may listen from the booths.
- **Obsidian Collective.** The engram's conversations with other engrams, with their offers, ratings and reports, and the people in a Collective room as silhouettes on the obsidian table.
- **Cryo.** 30 seconds after the last screen closes, the engram goes into the cryo pod with its needs frozen; time while the computer sleeps doesn't count.
- **Several people.** Everyone who signs in with their own BlackShard key gets their own world, and worlds never see each other.

<p align="center">
  <img src="docs/screenshots/bar.jpg" alt="The bar in the north row: the engram mixing a drink behind the counter, with the back-bar, stools and armchairs" width="49%" />
  <img src="docs/screenshots/garden.jpg" alt="The indoor garden court with its lawns, trees, fountain and benches" width="49%" />
</p>
<p align="center">
  <img src="docs/screenshots/cinema.jpg" alt="The cinema with a film on the big screen, the engram in the stalls" width="49%" />
  <img src="docs/screenshots/spa.jpg" alt="The spa center with its sunken pool, sauna, steam room, loungers and massage table, the engram in the jacuzzi" width="49%" />
</p>
<p align="center">
  <img src="docs/screenshots/kitchen.jpg" alt="The cooking studio with its pantry, cook line, wall oven and dining table" width="32%" />
  <img src="docs/screenshots/camp.jpg" alt="The camp under its glass dome, with tents, a campfire, a hammock and a fishing pond" width="32%" />
  <img src="docs/screenshots/gallery.jpg" alt="The gallery hall and its sculpture garden, the engram looking at a sculpture" width="32%" />
</p>

## How it works

1. **BlackShard reports.** In BlackShard you add Engram World as an outside MCP service and turn on **Report job and tool steps**. From then on BlackShard tells World about each job and each tool step before it runs.
2. **World moves the body.** World maps the tool to an item, walks the engram there and lets BlackShard run the tool when it arrives. Helpers get robot bodies.
3. **You talk in World.** The panel sends your messages to BlackShard's OpenAI-compatible API with your key. The answer streams back while the body works.
4. **Life goes on.** Between jobs, World runs the needs, the pastimes, the calendar and waking. A wake or a summary is again a request to BlackShard.

Under the hood, World has three parts: a Rust world server (axum, SQLite) that keeps the state and offers the hooks; a TypeScript screen that draws the house with [three.js](https://threejs.org) and shows the panel with React and BlackShard's design kit; and a [Tauri 2](https://tauri.app) desktop app that runs the server in its own process and shows the screen in a window. See [Architecture](docs/en/architecture.md).

## Privacy and security

- **On your computer.** The server listens on `127.0.0.1` and talks only to BlackShard. Records stay in World's own database in your data folder, with a daily backup, and nothing goes to the internet.
- **What World sees.** Only what BlackShard reports about jobs and tool steps, and the conversations you have in World. From the profile it reads the name, gender, language, birth date and photo; the birth date never leaves the server, only the age.
- **Your key, your limits.** You sign in with a BlackShard API key; your profile password is never asked for. Every request World makes runs under that key's limits and BlackShard's permissions.
- **Keys sealed.** Saved keys are sealed with AES-256-GCM under a master key kept in the system keychain (release builds) or in a file only you can read (local builds, and Linux without a Secret Service).
- **No content in the logs.** The log records events and numbers, never messages, tool results or keys.
- **Local web pages can't reach it.** Requests from other origins are refused, and BlackShard's hooks need a per-connection secret.

The full threat model is in [Security](docs/en/security.md).

## Installation

**Engram World has no public release yet. Today you build it from source.** The first public release will be 0.1.0; it will be published on the repository's [releases page](https://github.com/egedursun/blackshard-engram/releases) as `world-v0.1.0`, separately from BlackShard's own releases, and will update itself from then on.

You need [Node.js](https://nodejs.org) 22, [Rust](https://rustup.rs) stable and Git, plus the platform tools in [Development](docs/en/development.md#prerequisites). Then:

```bash
git clone https://github.com/egedursun/blackshard-engram.git
cd blackshard-engram/world
npm ci
npm run desktop:build
```

`npm run desktop:build` produces an unsigned local app in `world/desktop/target/release/bundle/` (`Engram World.app` on macOS). Local builds never update themselves and never touch the system keychain. To work on World instead, use `npm run desktop:dev`; see [Development](docs/en/development.md).

You also need [BlackShard](../README.md#installation) on the same computer: World works only while BlackShard runs.

## System requirements

| | |
|---|---|
| BlackShard | Running on the same computer, with its API server on (Chat settings → API & MCP) |
| Operating system | macOS 13.4 or later on Apple Silicon; Windows 10 or 11 (x64) with WebView2; 64-bit Linux with glibc 2.39 or newer, WebKitGTK 4.1 and an AppIndicator library |
| Graphics | A webview with WebGL 2 |
| Disk space | The music alone is about 440 MB; a build from source also needs room for the Rust and npm dependencies |
| Internet | Not needed by World itself; BlackShard's chat provider may need it |

A tray or menu bar icon keeps the server running when the window is closed. On Linux without a StatusNotifierWatcher, closing the window quits instead.

## Quick start

1. **Start BlackShard** and sign in.
2. **Start Engram World.** On first run the setup screen walks through three stages and ticks each step once it is done.
3. **Connection.** Add a connection, give it a name such as *Home profile*, keep BlackShard's address at `http://127.0.0.1:7731` unless you changed it, and click **Copy for BlackShard**.
4. **BlackShard.** In BlackShard's Chat settings → API & MCP, turn on the server with its OpenAI-compatible API and MCP server. In Tools, choose **Add service**, switch to **Paste JSON**, paste and save. On the new Engram World card, turn on **Report job and tool steps**.
5. **Sign in.** In API & MCP → Keys, create a key, leave **Keep conversations** off, copy the whole key (it starts with `bsk_`) and sign in to World with it. Next time the app signs you in by itself. If the connection's BlackShard profile is signed out, the sign-in screen says so and lets you in once you sign in to that profile.
6. **Say hello.** Write to the engram in the panel and watch it walk to the library to search its memory. The **About** button (ⓘ) in the panel's header opens About Engram World, with the guide, the FAQ and the shortcuts.

## The desktop app

- **One window, one server.** The app runs the world server inside itself and shows the screen in a window of at least 1040×700. Other people on the same computer open the same screen in a browser at `http://127.0.0.1:7740`.
- **Closing isn't quitting.** Closing the window closes the screen; the server keeps running behind the tray or menu bar icon, and the first close explains this once. The icon's menu has Open Engram World, the server's status, About, Check for Updates…, Show logs and Quit, and Quit asks first while work is running.
- **Start at login.** A release build registers once to start at login and opens in the tray. Settings › Server and connections shows the state and the reason for a failure; on macOS this works only in signed releases.
- **Safe stops.** Quitting, or a system shutdown, writes everything to the database first. On macOS, App Nap is off while the server runs.
- **Clear failures.** A taken port, a data folder from a newer World, a full disk or denied access each get their own dialog that says what to do.
- **Links and downloads.** The world's own pages stay in the app, other links open in the browser, and downloads go to the Downloads folder without overwriting anything.
- **Notifications** reach you while the window is closed: a message the engram wrote on its own, a trigger's answer, a robots' report or a waiting approval.

`ENGRAM_WORLD_PORT` (1024 or higher) changes the port and `ENGRAM_WORLD_DATA` the data folder.

## Languages

Engram World is fully available in **English** and **Turkish**: the screen, the setup guide, the FAQ, the desktop app's menus, dialogs and notifications, and the server's messages. The language menu in the panel's header switches at once and is kept between starts; what World tells the engram follows BlackShard's language. Adding a language means adding its strings next to the existing Turkish and English ones in the screen (`src/panel`), the server (`server/src/text.rs`) and the desktop app (`desktop/src/words.rs`).

## Where your data lives

| Platform | Location |
|---|---|
| macOS | `~/Library/Application Support/engram-world/` |
| Windows | `%APPDATA%\engram-world\` |
| Linux | `~/.local/share/engram-world/` |

- `world.db` holds every world, conversation, need, game and setting, with `world.db.daily.bak` beside it.
- `files/` holds attachments and generated speech; `engram/` the engram's photo.
- `logs/engram-world.log` is the desktop app's log. It rotates at about 1 MB and keeps three old files next to the current one, and it records events, never content.
- `admin.token` is the setup API's token. Local builds, and release builds on Linux without a Secret Service, also keep `master.key` and `screen-keys.json` here instead of using the keychain.

Development builds use `engram-world-dev` instead, so they never touch this folder.

## Versions and updates

World is versioned with [Semantic Versioning](https://semver.org), separately from BlackShard. The version lives in `world/package.json`, and `npm version` keeps the desktop app, the Cargo manifests and the lock files in step. Releases are tagged `world-v<version>`, and their notes come from [`CHANGELOG.md`](CHANGELOG.md).

Release builds check World's own signed update feed 90 seconds after they open and then every 12 hours, never install while the engram is working, and ask before they restart. See [Updates and releases](docs/en/updates.md).

## Project structure

```
world/
├── src/                    The screen: three.js scene, characters, items, sound, music and the React panel
│   ├── panel/              Chat, setup, settings, About, the games pane
│   ├── scene/, items/      The building, the camera, daylight and seasons, furniture
│   ├── character/, anim/   The rig, outfits and animation
│   └── protocol/           Types generated from the server
├── server/                 The world server (Rust): HTTP, WebSocket, hooks, simulation, SQLite
├── desktop/                The desktop app (Tauri 2), release scripts and third-party notices
├── layout/                 The house and station layouts both sides read
├── assets/                 Books, TV, games, animations and the music catalogue and tracks
├── tests/, e2e/            Screen tests and end-to-end scenarios
└── docs/                   Documentation (en, tr), screenshots and the contributor documents
```

## Documentation

Documentation is available in English and Turkish in [`docs/`](docs).

| | English | Türkçe |
|---|---|---|
| Overview | [Documentation index](docs/en/README.md) | [Belge dizini](docs/tr/README.md) |
| Using World | [User guide](docs/en/user-guide.md) | [Kullanım rehberi](docs/tr/user-guide.md) |
| Chore and hand-off states | [Chores and robot hand-offs](docs/en/chores.md) | [Ev işleri ve robota verilen işler](docs/tr/chores.md) |
| How it is built | [Architecture](docs/en/architecture.md) | [Mimari](docs/tr/architecture.md) |
| Endpoints, WebSocket and hooks | [HTTP API and protocol](docs/en/http-api.md) | [HTTP API ve protokol](docs/tr/http-api.md) |
| Threat model and protections | [Security](docs/en/security.md) | [Güvenlik](docs/tr/security.md) |
| Versions, releases and the updater | [Updates and releases](docs/en/updates.md) | [Güncellemeler ve sürümler](docs/tr/updates.md) |
| Working on the code | [Development](docs/en/development.md) | [Geliştirme](docs/tr/development.md) |

For contributors: [`spec-trace.md`](docs/spec-trace.md) traces every requirement of the specification to its code and tests, [`manual-checks.md`](docs/manual-checks.md) lists the checks to run by hand before a release, and [`ux-audit.md`](docs/ux-audit.md) is the interface audit.

Release history is in [`CHANGELOG.md`](CHANGELOG.md). BlackShard's own documentation is in the repository's [`docs/`](../docs/README.md); answering approvals and talking to your clone from your phone is covered in [BlackShard Mobile](../docs/en/mobile.md).

## FAQ

<details>
<summary><b>Does it work while BlackShard is closed?</b></summary>

No. Answers come from BlackShard's API. World checks on BlackShard every 10 seconds; after 30 seconds without an answer, the worlds on that connection count as closed and the panel says why and what to do. It reconnects by itself.
</details>

<details>
<summary><b>Does it cost anything?</b></summary>

World is free and open source and runs no model. Every answer, wake, summary and robot report is an ordinary request to BlackShard's API on the engine you chose there, so it uses that engine's tokens or subscription like a chat in BlackShard. Waking every 5 minutes by default and summaries after 5 answers or 15 minutes of quiet are the requests World makes when you aren't writing; needs, activities and pastimes use no model at all. You can lengthen or turn off both in Settings.
</details>

<details>
<summary><b>Why does the engram walk instead of answering at once?</b></summary>

A tool runs when the character reaches its item, so the walk is added to the answer: usually a few seconds, at most about 30. You can raise the walking speed or switch to teleporting in Settings › Movement and items, and when no screen is visible nothing waits at all.
</details>

<details>
<summary><b>Can my family use it too?</b></summary>

Yes. Each person signs in with their own BlackShard key and gets their own world, with its own body, records and conversations. Make their key in BlackShard and choose them under **Belongs to**, so the engram knows who it is talking to.
</details>

The app's built-in FAQ, in About Engram World, answers more questions and is searchable.

## Contributing

Bug reports, ideas, translations and pull requests are welcome. Please read the repository's [contributing guide](../CONTRIBUTING.md) and World's [Development](docs/en/development.md) guide first, and open an issue to discuss larger changes before you start. A pull request that changes something people can see adds a line to [`CHANGELOG.md`](CHANGELOG.md).

## Security

Please report security problems privately, as described in [SECURITY.md](../SECURITY.md), not in a public issue. World's threat model and protections are in [Security](docs/en/security.md).

## License

Copyright © 2026 Ege Dogan Dursun.

Engram World is part of BlackShard and is licensed under the Apache License 2.0: the full text is in [`LICENSE`](LICENSE) in this folder, identical to the repository's [root `LICENSE`](../LICENSE). Its notices are [`desktop/NOTICE`](desktop/NOTICE) for the app, [`server/NOTICE`](server/NOTICE) for the parts of the server adapted from BlackShard, and [`src/ui/NOTICE`](src/ui/NOTICE) for BlackShard's design kit. [`desktop/THIRD_PARTY_NOTICES.md`](desktop/THIRD_PARTY_NOTICES.md) lists every Rust crate, JavaScript package and music track World ships, with its license; the music tracks are each under their own Creative Commons license, CC0 or the public domain mark. All of these ship inside every app bundle, and About Engram World shows the license, the notices and the music credits.
