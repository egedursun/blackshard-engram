# Development

This guide covers working on BlackShard: setting up, running, the browser preview, conventions, checks and releases. For installing build prerequisites, see [Building from source](../../README.md#building-from-source) in the README.

## First run

```bash
git clone https://github.com/egedursun/blackshard-engram.git
cd blackshard-engram
bash scripts/build-voice-engine.sh
bash scripts/build-talk-engine.sh
bash scripts/build-face-engine.sh
bash scripts/build-ffmpeg.sh
bash scripts/build-body-engine.sh
bash scripts/build-dna-engine.sh
npm install
npm run dev
```

`npm run dev` starts Vite on `http://localhost:1420` and the Tauri app on top of it. Frontend changes reload instantly; Rust changes rebuild and restart the app.

| Script | What it does |
|---|---|
| `npm run dev` | Run the desktop app in development mode. |
| `npm run web:dev` | Run only the interface in a browser, with mock data. |
| `npm run build` | Build installers for the current platform. |
| `npm run typecheck` | Type-check the interface. |
| `npm run docs:api` | Regenerate `docs/api/openapi.yaml` from the typed client. |

The sidecar scripts download pinned sources, build them and place the results in `src-tauri/binaries/`, `src-tauri/resources/face-engine/`, `src-tauri/resources/body-engine/`, `src-tauri/resources/voice-engine/`, `src-tauri/resources/talk-engine/` and `src-tauri/resources/dna-engine/`, all ignored by Git. Set `FACE_TARGET` to build for another Rust target triple.

## Browser preview

`npm run web:dev` serves the interface without the Rust core. Every command is answered by `src/lib/preview.ts` with realistic mock data, which makes layout work and screenshots fast. Query parameters control the state:

| Parameter | Effect |
|---|---|
| `user` | Start signed in. |
| `page=<page>` | Open a page: `overview`, `chat`, `questions`, `memories`, `experiences`, `writings`, `gallery`, `voice`, `face`, `account`, `about`. |
| `lang=en` | Use English for the signed-in user. |
| `voice` | Start with a voice clone. |
| `voicemodel=missing`, `face=missing` | Show the download cards (downloads can be paused and resumed). |
| `space=low` | Simulate low disk space on the voice download card. |
| `search=<state>` | Memory index states: `installing`, `runtime`, `starting`, `failed`, `photos-installing`, `photos-captioning`, `photos-failed`. |
| `claude=missing`, `claude=logout`, `codex=…`, `grok=…` | Subscription connection states in the chat settings. |
| `api=none`, `experiences=none` | Empty states. |
| `remote` | Show the interface the way the phone app does, with the phone's layout rules. `npm run test:e2e` uses it to check every phone screen at 320–430 px in Chromium (Android) and WebKit (iPhone): nothing may pan sideways, and the header and tab bar must not move when a screen is pulled past either end. |

Example: `http://localhost:1420/?user=1&lang=en&page=chat`.

The preview and its mock data exist only in development; production builds contain none of it.

## Phone over a development tunnel

Development builds also listen for the phone on a local WebSocket and, when `cloudflared` is installed, open a Cloudflare quick tunnel to it, so a phone can reach the computer from any network even when UDP is blocked. Its state is in the system temporary folder (`blackshard-devtunnel-<port>.json` and `.log`). The pairing code carries the tunnel's address only once the name resolves. Every 20 seconds the app checks each tunnel: when Cloudflare has dropped it ("Tunnel not found" in the log), its name no longer resolves or its `cloudflared` has exited, the app stops that `cloudflared`, starts a new tunnel and shows a new code; extra `cloudflared` processes for the same port and tunnels for ports no profile uses any more are stopped. Release builds have no tunnel.

## Conventions

- **No comments in code.** Names, types and small functions carry the meaning. Documentation lives in `docs/`.
- **Every user-visible string is translated.** See [Internationalization](internationalization.md).
- **Shared UI first.** Use the primitives in `src/components/ui` and the page layout in `src/components/layout/page.tsx` so every page looks and behaves the same.
- **Every feature shows up on the Overview page**, and every long operation shows its progress.
- **Small files.** Split components past roughly 500 lines into cohesive files next to them.
- **Rust:** return `AppResult<T>`, validate inputs at the command boundary, run blocking work off the async runtime, never panic on user data, and keep secrets out of logs and errors. `cargo clippy --all-targets` must be clean.
- **Tests stay fast.** The whole Rust suite runs in seconds and covers critical invariants only. Tests that need models, OpenSearch or the network are marked `#[ignore]`.
- **Numbers live in the central rules.** Every limit, wait, timeout, retry, page size and cap is a field of `LocalRules` in `src-tauri/src/rules.rs` (BlackShard only) or of the shared `RULES`, and the interface reads them from `src/lib/rules.generated.ts`. The groups are: engine calls and caps (`engine_*`, `claude_tool_timeout_ms`, `codex_tool_timeout_seconds`, `grok_tool_timeout_seconds`, `title_seconds`), the API model path (`api_*`, `gateway_*`, `context_*_tokens`), tool servers and hooks (`remote_*`, `tool_*`, `hook_*`), tools (`web_*`, `document_*`, `page_*`, `shell_*`, `screen_*`, `proxy_*`, `room_*`, `job_*`, `image_edge_px`), helpers, triggers and wake-ups (`helper*`, `trigger_*`, `proactive_*`, `busy_*`, `summary_*`) and the serve surface (`serve_*`, `feed_*`, `mcp_*`). The tests `engine_code_takes_its_numbers_from_the_rules` and `collective_code_takes_its_numbers_from_the_rules` fail on a new number written in `chat/`, `tools/`, `agent/`, `serve/` or the Collective code; only protocol, format and unit constants stay inline, each listed with its reason.

## Checks

```bash
npm run typecheck
npx vite build
cd src-tauri
cargo clippy --all-targets
cargo test --lib
```

Long end-to-end tests run on demand, for example:

```bash
cargo test --lib -- --ignored search::lifecycle_tests
```

## Test data

`npm run dev` runs the app with its own identifier, `com.blackshard.desktop.dev` (see `src-tauri/tauri.dev.conf.json`), so the development build has a data folder of its own and never touches an installed copy of BlackShard. Released builds always start empty.

To load the fictional [test persona](../../examples/personas/001) (answers to all 1,968 questions and 1,000 memories) into the development data folder:

```bash
cd src-tauri
cargo test --lib persona_seed -- --ignored
BS_DATA_DIR=/tmp/bs cargo test --lib persona_seed -- --ignored   # into another folder
```

The seed checks every answer against the question set before writing anything, and running it again only adds the answers and memories that are missing, keeping everything else (delete the user in the app to start over). On macOS and Linux, if the development folder has no models yet, it makes a copy-on-write clone of an installed copy's models, so nothing is downloaded twice and no extra disk space is used where the file system supports it.

The persona's people and the anecdotes they tell about her (`examples/personas/001/people.json`) are loaded by a second seed, once the persona exists. It too only adds what is missing. A running app notices the write and reloads its data by itself.

```bash
cargo test --lib seed_persona_001_people -- --ignored
```

## API documentation

The IPC specification is generated, never edited by hand. After adding or changing a command, run `npm run docs:api` and commit the updated `docs/api/openapi.yaml`. See [IPC API](ipc-api.md#adding-a-command).

## Continuous integration and releases

- **CI** (`.github/workflows/ci.yml`) type-checks and builds the interface, and runs clippy and the tests on macOS, Linux and Windows for every push and pull request.
- **Releases** (`.github/workflows/release.yml`) run when a `v*` tag is pushed. They build the sidecars and the installers for macOS (Apple Silicon), Linux (x64) and Windows (x64) and attach them to a draft release.
- **Update packages.** With the `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` secrets, the release also builds and signs the update packages and publishes `latest.json`; a tag build stops without them. Builds embed `BLACKSHARD_DEFAULT_UPDATE_URL`, the repository's `releases/latest/download/latest.json`. See [Updates](updates.md#releases).
- **Signing.** macOS signing and notarization turn on when these repository secrets exist: `APPLE_CERTIFICATE` (base64 `.p12`), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` (an app-specific password) and `APPLE_TEAM_ID`. Without them the builds are unsigned.

## Versioning

The version lives in one place: the `version` field of `package.json`. Everything else inherits it:

| Consumer | How it reads the version |
|---|---|
| Installers and the app bundle | `tauri.conf.json` points `version` at `../package.json`. |
| Rust core | `build.rs` reads `package.json` and exposes it as `crate::VERSION` (engram manifests, MCP servers, the download user agent). |
| Interface | `src/lib/version.ts` imports `package.json` and exports `APP_VERSION`; every screen that shows the version uses it. |
| OpenAPI specification | `scripts/generate-openapi.mjs` copies it into `info.version`. |
| Phone app ([BlackShard Mobile](mobile.md)) | `vite.config.ts` reads `package.json` into `__APP_VERSION__`. The phone sends it to the computer when it connects and compares it with the computer's `crate::VERSION`, and its service worker names its cache after it and the commit (`__BUILD_ID__`). |

BlackShard follows [Semantic Versioning](https://semver.org). While the major version is `0`, the About tab marks the build as an early release.

## Publishing a release

1. Set the new version, for example `npm version 0.2.0 --no-git-tag-version`, and run `npm run docs:api`.
2. Move the entries under **Unreleased** in [`CHANGELOG.md`](../../CHANGELOG.md) to a section for the new version.
3. Commit, then push a matching tag: `git tag v0.2.0 && git push origin v0.2.0`. The workflow stops if the tag and `package.json` disagree.
4. Wait for the workflow, review the draft release on GitHub and publish it. Installed copies see the new version once it is published, because `latest/download/latest.json` follows the latest published release.
