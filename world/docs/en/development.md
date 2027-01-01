# Development

[Türkçe](../tr/development.md) · English

This guide covers working on Engram World: setting up, running it beside BlackShard, the checks and tests, the conventions and the internal documents contributors use. Releases have their own page, [Updates and releases](updates.md).

## Prerequisites

All platforms: [Node.js](https://nodejs.org) 22 (what CI uses), [Rust](https://rustup.rs) stable and Git. A BlackShard to connect to: a release, or `npm run dev` at the repository root.

<details>
<summary><b>macOS</b></summary>

```bash
xcode-select --install
```
</details>

<details>
<summary><b>Windows</b></summary>

Visual Studio Build Tools with the "Desktop development with C++" workload. WebView2 comes with Windows 11 and up-to-date Windows 10.
</details>

<details>
<summary><b>Linux (Debian or Ubuntu)</b></summary>

```bash
sudo apt install build-essential libwebkit2gtk-4.1-dev librsvg2-dev \
  libayatana-appindicator3-dev libdbus-1-dev pkg-config
```
</details>

## First run

```bash
git clone https://github.com/egedursun/blackshard-engram.git
cd blackshard-engram/world
npm ci
npm run desktop:dev
```

`npm run desktop:dev` starts Vite on `http://127.0.0.1:5400` and the desktop app on top of it. Its embedded server listens on port 7741 and keeps its data in a separate folder, `engram-world-dev`, so a development build never touches an installed World's data. The development identifier is `com.blackshard.world.dev`.

| Script (in `world/`) | What it does |
|---|---|
| `npm run desktop:dev` | The desktop app in development mode (Vite on 5400, server on 7741, data in `engram-world-dev`). |
| `npm run dev` | Only the screen, on port 5390. It sends `/api` and `/ws` to a server only when `ENGRAM_WORLD_SERVER` is set, for example `ENGRAM_WORLD_SERVER=http://127.0.0.1:7741 npm run dev`. Without it the screen starts offline and never attaches to a running world by itself. |
| `npm run desktop:build` | An unsigned local build (`Engram World.app` on macOS) that never updates itself. |
| `npm run desktop:release` | Signed bundles and, with the updater key, update packages. The release workflow uses it; it refuses to build when the versions are out of step. |
| `npm run desktop:licences` | Regenerates `desktop/THIRD_PARTY_NOTICES.md` from the lock files and the music catalogue. |
| `npm run typecheck` | Type-checks the screen. |
| `npm test` | The screen's unit tests (Vitest). |
| `npm run check` | Type-check, unit tests and a production build of the screen. |
| `npm run e2e` | End-to-end tests in headless Chromium against a real server and a fake BlackShard. |
| `npm run trace` | Checks the spec traceability table (see [For contributors](#for-contributors)). |

The world server can also run on its own, without the desktop app. Give it its own data folder: without `ENGRAM_WORLD_DATA` it uses the same `engram-world` folder as an installed World.

```bash
cd world/server
export ENGRAM_WORLD_DATA="$HOME/engram-world-scratch"
cargo run -- --port 7745
cargo run -- connection-add "Home profile" --port 7745
```

`serve` (the default) prints the address it listens on. `connection-add` prints the new connection, its MCP address and its secret header; `connection-list` lists the connections, and `connection-move <number> <address>` points one at another BlackShard (the key is read from `--key-stdin` or `ENGRAM_WORLD_API_KEY`, never from the command line). While the server runs, these commands go through its setup API.

### Connecting a development World to BlackShard

Follow the same three stages as the [Quick start](../../README.md#quick-start), with the development server's address: in BlackShard, add the service from **Copy for BlackShard**, turn on **Report job and tool steps**, then sign in to World with a BlackShard key.

### Ports and folders

| | Release | `npm run desktop:dev` |
|---|---|---|
| World server | 7740 | 7741 |
| Screen | served by the server | Vite on 5400 |
| Data folder | `engram-world` | `engram-world-dev` |
| App identifier | `com.blackshard.world` | `com.blackshard.world.dev` |

`npm run dev` uses 5390. `ENGRAM_WORLD_PORT` (1024 or higher) and `ENGRAM_WORLD_DATA` change the desktop app's port and data folder.

## Checks

From `world/`:

```bash
npx tsc -b
npx vitest run
npx vite build
(cd server && cargo fmt --check && cargo clippy --all-targets --locked -- -D warnings && cargo test --locked)
(cd desktop && cargo fmt --check && cargo clippy --all-targets --locked -- -D warnings && cargo test --locked)
```

On Linux, run the desktop tests inside a D-Bus session: `dbus-run-session -- cargo test --locked`.

The full `npx vitest run` is about 30 hours of single-worker test files, most of it the animation and clip sweeps, so [World CI](../../../.github/workflows/world-ci.yml) runs it in 16 shards per OS (`npx vitest run --shard=<i>/16`; run one the same way locally). The long sweeps are split into slice files, `tests/anim/<name>.<i>.test.ts`, which run every n-th move of `tests/anim/<name>.ts` through the same tests (`tests/anim/slice.ts`; `tests/anim/slices.test.ts` checks that no slice is missing), so no file runs longer than about ten minutes. CI runs the server's tests with [cargo-nextest](https://nexte.st) in three hash partitions plus one partition with its two long simulations; `cargo test --locked` runs the same tests.

The release scripts have their own tests:

```bash
cd desktop
node --test release/changelog.test.mjs release/manifest.test.mjs release/signature.test.mjs \
  release/updater-e2e.test.mjs release/version.test.mjs release/licences.test.mjs
```

### Tests

| Where | What |
|---|---|
| `world/tests/` | Vitest unit and interface tests for the screen and the panel, in Turkish and English, with axe accessibility checks. |
| `world/server/src/**` and `world/server/src/tests/` | Rust unit and integration tests. `testkit/` holds a fake BlackShard (OpenAI-compatible API, MCP and hooks) that the tests and the end-to-end binary use. |
| `world/desktop/tests/` | The desktop app: configuration, the keychain, the language, links, logs, notices, the updater flow, single instance, signals, shutdown and the window. |
| `world/e2e/` | Playwright scenarios against `engram-world-e2e`, a server built with the `e2e` feature that starts a fake BlackShard on its own ports and a throwaway data folder. |
| `world/desktop/release/*.test.mjs` | The changelog check, the updater manifest, signatures, the end-to-end updater harness, the version check and the third-party notices. |

The end-to-end server chooses free ports and a temporary data folder, so it never touches a running World or BlackShard.

### Render smoke

`e2e/startup.spec.ts` (run with `npm run e2e -- startup.spec`) is the startup gate: a fresh launch that signs in from a kept key must draw its first frame, sign in and become interactive within the startup budget in `scripts/startup.mjs` (set for an idle machine), log its `startup` line, and keep drawing frames while the camera pans afterwards. `node scripts/startup.mjs [log]` prints the `startup` lines of `engram-world.log` (the real data folder's by default) as a phase table and marks any phase over the budget, so a real launch can be checked; see [the architecture](architecture.md) for the sequence and [the HTTP API](http-api.md) for the fields.

`node scripts/render-smoke.mjs [dist]` checks that a built screen draws in headless WebKit, the engine of the desktop app's web view. It serves `dist` (default `world/dist`, from `npx vite build`) from a static server on a free port, with no World server behind it. It loads the house view and the whole-station view, and fails on any page error, console error, WebGL error or `render_error` report, or when a view draws fewer than 30 frames in its 5 seconds (10 seconds of drawing in all). It prints `render-smoke: ok fps=<house>/<station>` or `render-smoke: FAIL <reason>`, exits non-zero on failure, closes its browser and finishes within 90 seconds (`SMOKE_BUDGET_MS` changes that). On a busy machine under the capture lock, most of that time is the first full frame compiling every shader. On a shared machine, run it under the capture lock, so only one browser runs at a time.

## Conventions

- **No comments in code.** Names, types and small functions carry the meaning. Documentation lives in `world/docs`.
- **Every visible string in Turkish and English.** The screen keeps its strings next to the code that uses them (`src/panel/strings.ts`, `info-copy.ts`, `controls-words.ts` and others); the server's are in `text.rs`; the desktop app's in `words.rs`. Turkish addresses the reader as *sen*.
- **One rules table.** Limits, durations and catalogues live in `world/server/src/rules.rs` and `rules/`, and in the screen's `rules.ts` files, not scattered through the code.
- **The server owns the state.** The screen never decides what the engram does; it draws what the server sends.
- **Wire types are generated.** After changing `protocol.rs`, run `ENGRAM_WORLD_WRITE_PROTOCOL=1 cargo test protocol` in `world/server` and commit the regenerated `world/src/protocol/` files.
- **Free assets only.** Everything that ships must be redistributable: music under Creative Commons licenses that allow it, CC0 or the public domain; sounds are made in code. Every track is listed in `assets/music.json` with its license and source, and `npm run desktop:licences` turns that into the third-party notices.
- **Track tempo.** Each player track in `assets/music.json` carries `bpm` (folded into 72 to 144 beats a minute) and `beat` (the time of its first beat, in seconds), which the dance studio's moves follow. `node scripts/tempo.mjs` measures them from the audio with ffmpeg: a log spectral-flux onset envelope, an autocorrelation tempo estimate weighted towards 120 BPM, then a fine search of tempo and phase over the whole track that keeps the beat grid on the onsets for its full length. Run it after adding a track; `node scripts/tempo.mjs --verify [id…]` prints, for each track, the share of strong onsets that land within 70 ms of the beat grid next to the share chance would give, and how much stronger the onsets are on the beat than a quarter beat off it.
- **The cooking studio spec.** [`docs/specs/mutfak-atolyesi.json`](../specs/mutfak-atolyesi.json) is the owner's machine-readable spec for the cooking studio, copied verbatim. `server/src/rules/cooking.rs` holds the menu, the eight methods' step sequences and the moves each step plays, and exports them to `src/protocol/cooking.json`; its tests and `tests/cooking-spec.test.ts` load the spec and fail if a method, a step, the shared start or end, the menu bounds, a dish model, the prop list, the dish tally or the one-move-per-method rule drifts from it. Each cooking move, and the synthesizer meal `eat`, also writes its legs (every step, walk and the sit, with its station and length) to `assets/animations.json`, with each walk's eased length (`ease_mm`) and rounding (`grain_ms`) and a `paced` table of the leg lengths at the slowest, default and fastest stage walking speed. When a meal starts the server takes the engram's walking speed (the stage setting, slowed when drunk), keeps it for that meal, times the meal by it and sends it as `walk_mms` with the animation start; the client plays a paced copy of the move whose walks, and only its walks, take that speed (`src/anim/paced.ts`). `tests/cooking-motion.test.ts` and the server's leg tests keep both sides equal to the `paced` table at all three speeds, keep the walks at or under the walking speed, the root continuous, the feet planted while working and the engram facing the station with its working hand on it. `tests/cooking-quality.test.ts` holds the studio to working order: the fridge or pantry doors stand open while the hand is inside, the tap runs while the produce is under it, bottles and the jug pour neck down from the spout, the rolling pin rolls flat across its own axis, chopped produce lies on the board, every resting prop and piece of food touches what is under it at every step, and doors, tap, burners, fryer lamps and the basket stay still when the studio is not in use.
- **The chat works like BlackShard's chat.** World's chat should look and behave exactly like BlackShard's for the same message, tool step or file; BlackShard is the reference and is not changed to suit World. Every file under `world/src/ui/chat` is listed in [`world/chat-copies.json`](../../chat-copies.json) exactly once: as a **copy**, byte for byte BlackShard's file with its imports pointed at the World files listed for them and at the modules World stands in with (`ui/chat/blackshard/`: BlackShard's `t` filled with World's words, and the few BlackShard API calls the copies make, each with its reason); as a **port**, World's version of BlackShard files it cannot copy as they are, pinned to the content both sides had when they were last compared; or as **World-only**. `npm run chat:copies` (and `tests/chat-copies.test.ts`) fails on any difference in a copy, on a port whose BlackShard files or World file changed since that review, and on a chat file in no list. When BlackShard's chat changes, run `npm run chat:sync` to copy its files over the copies; for a port, carry the change over by hand and record the review with `npm run chat:pin -- <file>`. The `parity` test project (`tests/parity/`) renders BlackShard's real components next to World's with the same input and fails on any difference in markup or behaviour; `tests/ui/chat-media-kinds.test.tsx` renders every media kind BlackShard's chat shows (read from BlackShard's code) in World's chat and plays or opens it against a fake server.
- **The changelog.** A pull request that changes something a person can see adds a line under **[Unreleased]** in [`world/CHANGELOG.md`](../../CHANGELOG.md); see [Updates and releases](updates.md#the-changelog).

## For contributors

These internal documents in `world/docs/` back the code:

| Document | What it is |
|---|---|
| [`spec-trace.md`](../spec-trace.md) and [`spec-trace.json`](../spec-trace.json) | Every requirement of the Engram World specification, with the code and tests that meet it. Generated by `npm run trace`; `tests/trace.test.ts` and `server/src/tests/trace.rs` fail when a requirement loses its proof. |
| [`manual-checks.md`](../manual-checks.md) | Requirements no automated test can guard, with the exact steps to check them before a release. |
| [`ux-audit.md`](../ux-audit.md) | The interface audit (in Turkish and English): method, findings and their state. |

The repository's [contributing guide](../../../CONTRIBUTING.md) applies to World too: open an issue to discuss larger changes first, and report security problems privately as described in [SECURITY.md](../../../SECURITY.md).

## Related documents

- [Architecture](architecture.md)
- [HTTP API and protocol](http-api.md)
- [Security](security.md)
- [Updates and releases](updates.md)
