# Engram World

**Your engram's home: watch it live and work, and talk to it.**

Engram World gives your [BlackShard](../README.md) engram a body and a house. When the engram uses a tool in BlackShard, its character walks through an isometric space station to that tool's item, and the tool runs when it gets there. With no work to do, it eats, sleeps, washes, exercises and passes the time: it reads a book, watches TV, plays pool against a robot or makes a drink at the bar. You talk to it in the panel on the right, and you can play a board game with it.

The engram's mind stays in BlackShard. World runs no model and keeps no persona or real memory. Every answer, wake and summary is an ordinary request to BlackShard's API, on the engine you chose there.

What's new is in the [changelog](CHANGELOG.md).

## Contents

- [The house](#the-house)
- [Life in the house](#life-in-the-house)
- [Chat](#chat)
- [Engram World and BlackShard](#engram-world-and-blackshard)
- [Privacy](#privacy)
- [Installation](#installation)
- [Updates](#updates)
- [Setting up](#setting-up)
- [The desktop app](#the-desktop-app)
- [Building from source](#building-from-source)
- [Releases](#releases)

## The house

A single-storey station of 17 rooms. It is close to square, with a lounge at its heart, a north row of work rooms, an east wing and a south row. Each BlackShard tool has its item in a room, and the engram walks to the nearest free copy.

| Room | What happens there |
|---|---|
| Library | Searching memory, saving memories and people |
| Review | Received files, documents, images and recordings |
| Command | Shell, web, tasks, triggers and outside services |
| Workshop | Writing, plans, drawing and songs |
| Laboratory | Looking at its own face, body and DNA |
| Meeting | Obsidian Collective conversations and rooms, at the obsidian tables |
| Lounge | Food and water, the music player, the 85-inch TV and most pastimes |
| Bedroom | Sleep, the cryo pod, wine, the wardrobe, the vanity table, the aquarium and the telescope |
| Bathroom | Shower, teeth, toilet and grooming at the mirrored washbasin |
| Gym | The movement need |
| Robots | Ten bays for the helpers BlackShard starts; more come up from the store below |
| Music room | A room in the east wing with a grand piano, a harp, a guitar, a violin and a flute, each played as a pastime |
| Terrace | A stepped glass pavilion over the stars and the planet, with tea, Turkish coffee, ice cream, a cigarette and a cigar |
| Bar | A back-bar, a counter with five stools and 28 drinks |
| Game room | A retro arcade lounge: console, pool, table tennis, foosball, darts, arcade cabinets and pinball |
| Cinema room and Hobby room | In the south row, empty for now |

An indoor garden court with lawns, trees, a fountain and benches sits in the south row too. Outside the glass, the planet turns with the day and wears the season.

## Life in the house

- **Needs.** Hunger, thirst, sleep, cleanliness, oral care, toilet and movement run down over time. The engram sees a sentence for each one, never a number, and meets them itself. When one gets urgent, the world starts the activity without asking the model. Meals come from 123 dishes that suit the time of day, made at the food synthesizer and eaten at the dining table, and thirst is met with one of 35 cold drinks.
- **Pastimes.** 60 small moments that change no need. They include 23 hot drinks from the coffee machine, wine at the wine corner, books from 23 genres that keep their place, the TV's 17 channels, music from 20 genres on the lounge player, a nap, the terrace, the bar's 28 drinks, 89 named snacks and fruits, five instruments in the music room, eleven kinds of grooming at the washbasin and the vanity, and seven game-room games. In pool, table tennis and foosball, a free robot plays against the engram. With no job to do, the engram picks one every few minutes, and the engram remembers what it did: "I beat the robot 11-7 at table tennis."
- **Board games with you.** Play chess, dama or tavla against the engram from the Games pane beside the chat. The engram sits at the chess table, and the table shows the position.
- **Time and seasons.** One calendar sets the local date, the season and the time of day. The light follows the hour, plants follow the season, and a chip at the top right of the scene shows it all.
- **Looks and sound.** Seven hair styles and seven beards in six colours. Sound follows the camera, a quiet background score follows the day, and replies can be read aloud in the engram's cloned voice through BlackShard.
- **Robots.** When BlackShard starts a helper, a robot leaves its bay. It uses the same items and queues, and its report comes back to the engram in a green capsule.
- **Waking and cryo.** Now and then the engram wakes by itself and looks for something to do, keeping quiet hours. When no screen is open, the world closes after 30 seconds and the engram goes into the cryo pod with its needs frozen.

## Chat

The panel on the right is a chat with your engram, using BlackShard's own controls in Turkish and English:

- Answer a waiting tool approval right on its card, and answer the engram's questions in BlackShard's question bar.
- Follow and stop background commands and robots, and tick or cancel the chat's tasks.
- Go back to an earlier message.
- Dictate into your draft, send photos of any size or format, and watch drawings and songs take shape.
- Follow the engram's conversations with other engrams on Obsidian Collective, including their offers, and its Collective searches and Specter inspections.
- Notifications reach you while the window is hidden. They cover a message the engram wrote on its own, a trigger's answer and a waiting approval.

## Engram World and BlackShard

World is a separate app that runs beside BlackShard and connects to one or more BlackShard profiles. It works only while BlackShard runs. When BlackShard can't be used, World says why (restarting, closed, nobody signed in, or a setup step missing), says what to do, and reconnects by itself. What stays in BlackShard: the model, the persona and the real memory, running robots and triggers, and API keys with their owners and limits.

Each person signs in with their own BlackShard API key and gets their own world, with its own body, records and conversations. Worlds never see each other.

## Privacy

- World runs on your computer and talks only to BlackShard. By default it listens only on `127.0.0.1`.
- It sees only what BlackShard reports about jobs and tool steps, and the conversations you have in it. It reads only the profile's name, gender and language.
- Records stay in World's own database on this computer, with a daily backup. The log records events, never content.
- Release builds keep API keys in the system keychain. A browser keeps them for the session only.

## Installation

World releases are published as `world-v<version>` on the [releases page](https://github.com/egedursun/blackshard-engram/releases), separately from BlackShard's own releases.

| Platform | Self-updating | Also published |
|---|---|---|
| macOS 13.4 or later (Apple Silicon) | `.dmg` | |
| Windows 10 and 11 (x64) | `-setup.exe` | `.msi` |
| Linux (x64) | `.AppImage` | `.deb`, `.rpm` |

The macOS app is signed and notarized. The Windows installers are not code-signed yet, so SmartScreen may warn the first time; choose **More info**, then **Run anyway**. World asks for microphone access the first time you dictate.

Data lives in an `engram-world` folder:

| Platform | Location |
|---|---|
| macOS | `~/Library/Application Support/engram-world/` |
| Windows | `%APPDATA%\engram-world\` |
| Linux | `~/.local/share/engram-world/` |

## Updates

World checks for a new version 90 seconds after it opens, then every 12 hours. You can also check yourself with **Check for Updates…** in the app menu or the tray menu. It never installs while the engram is working, and it never asks over a closed window. An offer shows the version and what's new, and **Install and restart** downloads it, checks its signature and restarts the app. Choose **Later** and you are asked again at the next check. A failed update says why in plain words. The `.deb`, `.rpm` and `.msi` installs update only from their own signed packages. World reads its updates only from its own feed, never from BlackShard's.

## Setting up

The setup screen walks through three stages and ticks each step once it is done:

1. **Connection.** In World, add a connection (BlackShard's API is at `http://127.0.0.1:7731` unless you changed it) and click **Copy for BlackShard**.
2. **BlackShard.** In Chat settings → API & MCP, turn on the server with its OpenAI-compatible API and MCP server. In Tools, add a service with **Paste JSON**. On the new Engram World card, turn on **Report job and tool steps**.
3. **Sign in.** Create a key in API & MCP → Keys, leave **Keep conversations** off, and sign in with it.

The guide in the app's About Engram World panel covers each step and the house in more detail.

## The desktop app

`world/desktop` is a Tauri 2 app that runs the world server in-process and opens the screen in a window. Other people open the same screen in a browser at `http://127.0.0.1:7740`.

- Closing the window closes the screen; the server keeps running behind the menu bar or tray icon, and the first close explains this once. The icon's menu has Open Engram World, the server's status, Check for Updates…, About, Show logs and Quit, and Quit asks first while work is running. Without a usable tray icon (on Linux without a StatusNotifierWatcher), closing the window quits the app.
- Menus, dialogs and notifications follow the screen's language and keep it between starts. The window is at least 1040×700 and fits the current screen when restored.
- Downloads go to the Downloads folder without overwriting anything. The world's own pages stay in the app, and other links open in the system browser.
- The log is `logs/engram-world.log` in the data folder. It rotates at 1 MB, keeps three files and records events, never content.
- A taken port offers a retry, and to open the other Engram World when one runs there. Ports below 1024 are refused. `ENGRAM_WORLD_PORT` changes the port and `ENGRAM_WORLD_DATA` the data folder.
- Release builds keep the vault master key and API keys in the system keychain (service "Engram World"). Local builds are unsigned, so they never touch the keychain: they use `master.key` and `screen-keys.json` (both 0600) in the data folder. On Linux without Secret Service, a release build falls back to the same files. The screen signs in quietly with the saved key when the app opens, and while the connection's BlackShard profile is signed out the key is kept: the sign-in screen says so and signs in by itself within seconds of the profile opening.
- Like BlackShard, a release build registers once to start at login and opens in the tray. Settings › Server › Start at login shows the state and the reason for a failure. On macOS this works only in signed releases.
- Quitting, or a system stop, writes everything to the database first. On macOS, App Nap is off while the server runs.
- The admin token for the setup API is read from `admin.token` in the data folder and handed only to the app's window.

## Building from source

From `world/`:

- `npm run desktop:dev` starts Vite on port 5400 and the app in dev mode. Its embedded server uses port 7741 and a separate data folder, `engram-world-dev`.
- `npm run dev` serves the screen on port 5390. It sends `/api` and `/ws` to a world server only when `ENGRAM_WORLD_SERVER` is set, for example `ENGRAM_WORLD_SERVER=http://127.0.0.1:7741 npm run dev`. Without it, the screen starts offline and never attaches to a running world by itself.
- `npm run desktop:build` produces an unsigned `Engram World.app` that never updates.
- `npm run desktop:release` builds signed bundles and, with the signing key, update packages. `world-release.yml` uses it.
- `npm run desktop:licences` regenerates `desktop/THIRD_PARTY_NOTICES.md`, which ships in the bundle.

Icons are rendered from `desktop/icons/*.svg` at build time, so a fresh clone needs no extra step. Connections can also be added with `engram-world-server connection-add`; the app and the server share the data folder.

## Releases

World follows [Semantic Versioning](https://semver.org). The version lives in `world/package.json`; `desktop/tauri.conf.json` reads it from there.

### The changelog

Every pull request that changes something a person can see in World (the screen, the server, the desktop app, assets or the house layout) adds a plain-language line under **[Unreleased]** in [`CHANGELOG.md`](CHANGELOG.md), under Added, Changed or Fixed. A PR that changes nothing user-visible carries the `changelog: internal` label or a `Changelog: internal` line in its description. The check is `node desktop/release/changelog.mjs check --base origin/main`, run from `world/`, and `node --test desktop/release/changelog.test.mjs` tests it.

### Publishing a release

1. Set the new version: `npm version 0.1.0 --no-git-tag-version` in `world/`.
2. In `CHANGELOG.md`, rename **[Unreleased]** to the new version and its date, for example `## [0.1.0] - 2027-01-05`. Then open a new, empty **[Unreleased]** above it. Start the section with one sentence that sums up the release, because the update dialog shows its first 160 characters.
3. Commit, then push a matching tag: `git tag world-v0.1.0 && git push origin world-v0.1.0`. The workflow stops if the tag and `world/package.json` disagree, or if the changelog has no section for the version.
4. `.github/workflows/world-release.yml` runs World CI first. It then builds macOS (Apple Silicon), Linux and Windows, signs and notarizes the macOS app and disk image, and signs the update packages. Before publishing, it proves a real update from N to N+1 and the refusal of a tampered package on every platform. It publishes `world-v<version>` without marking it latest (BlackShard's releases stay the latest) and uploads `latest.json` to the `world-latest` release. The version's changelog section becomes the release notes and the update notes in `latest.json`. Run by hand, the workflow is a check that publishes nothing.

### Music

The music is not bundled. A release uploads each track in `assets/music.json` once, named by its sha256 (`<sha256>.opus`), to the `world-music` prerelease (`desktop/release/music.mjs`; only missing files go up). An app built locally from a checkout fills `music/` in the data folder from that checkout's `assets/music` at start, checking every sha256 and linking the files where it can, so it plays without any network. A released app downloads them on first launch in the background into `music/` in the data folder: a cut file resumes with Range, a file whose sha256 does not match is thrown away, and while offline it quietly tries again every minute. An unchanged track is never downloaded again. Until the music is in, the Music section in Settings shows the progress and the music stays silent; dev mode plays straight from `assets/music/`.

Before the first release, the owner creates:

- an updater key pair, with `npx tauri signer generate -w ~/.tauri/engram-world.key` (outside the repository);
- the repository variable `ENGRAM_WORLD_UPDATER_PUBKEY`, holding the contents of `engram-world.key.pub`;
- the repository secrets `ENGRAM_WORLD_UPDATER_PRIVATE_KEY` (the contents of `engram-world.key`) and `ENGRAM_WORLD_UPDATER_PRIVATE_KEY_PASSWORD` (its password);
- the Apple secrets that BlackShard's release already uses, if they are not there yet: `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` and `APPLE_TEAM_ID`.
