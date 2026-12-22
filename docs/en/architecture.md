# Architecture

BlackShard is a [Tauri 2](https://tauri.app) desktop application. A React interface runs in the operating system's webview, a Rust core owns all data and work, and a handful of helper processes run the heavier engines. Nothing listens on the network except a few local services bound to `127.0.0.1`.

```mermaid
flowchart LR
    subgraph UI["Interface (React, in the webview)"]
        Pages["Pages and components"]
        Client["Typed client<br/>src/lib/api"]
    end
    subgraph Core["Rust core (src-tauri)"]
        Commands["Tauri commands<br/>src/commands"]
        State["AppState<br/>users, open profiles, engines"]
        DB[("SQLite<br/>profiles.db and blackshard.db")]
        Files[("Recordings, photos,<br/>voice and face files")]
    end
    subgraph Helpers["Helper processes"]
        OS["OpenSearch node<br/>(memory index)"]
        MCP["OpenSearch MCP bridge"]
        Voice["Voice engine<br/>(Python, VoxCPM2)"]
        Face["Face engine<br/>(Python, LAM)"]
        Cap["llama-server<br/>(photo captions)"]
        GW["Bifrost gateway<br/>(API providers)"]
        CLI["Claude Code / Codex / Grok Build CLI"]
    end
    Pages --> Client
    Client -- "invoke(command)" --> Commands
    Commands -- "events" --> Client
    Commands --> State
    State --> DB
    State --> Files
    State --> OS
    State --> MCP
    State --> Voice
    State --> Face
    State --> Cap
    State --> GW
    State --> CLI
```

## Processes

| Process | Started | Purpose |
|---|---|---|
| BlackShard (Tauri) | At launch | The webview and the Rust core. The core also hosts the optional [OpenAI-compatible API and MCP](http-api.md) server, which listens on `127.0.0.1:7731` while the user is signed in and has turned it on. Started as `blackshard mcp`, the same executable acts as a stdio bridge to that server for MCP clients that only start local commands. |
| OpenSearch node and Java runtime | After sign-in, once the memory index is installed | Full-text and vector search over everything the user has added. One node serves all users over TLS with a generated password; each user has their own indices, and the core only lets the digital clone search the signed-in user's. |
| OpenSearch MCP bridge (Python, via uv) | When a chat turn needs memory | Exposes read-only search tools to the chat model. |
| Voice engine (Python, via uv) | On first speech generation, or in the background when the chat opens with the talking face on; stopped after 30 minutes unused | VoxCPM2 voice cloning and speech synthesis. GPU on Apple Silicon and with an NVIDIA card; CPU elsewhere. |
| Face engine (Python, via uv) | On face clone creation; stopped as soon as the clone is done | LAM 3D head reconstruction. CPU only. |
| Talking-face engine (Python, via uv) | When the profile photo is animated with speech, or in the background when the chat opens with the talking face on; stopped after 30 minutes unused | ampixa-talkinghead (Ditto) video rendering and the per-sentence emotion classifier. Core ML on Apple Silicon; ONNX Runtime with CUDA (Linux, NVIDIA), DirectML (Windows) or the CPU elsewhere. |
| Body engine (Python, via uv) | On body clone creation; stopped as soon as the clone is done | SAM 3D Body reconstruction from eight photos, texture projection and LaMa inpainting, and the rigged glTF export. Apple Silicon GPU through Metal; CPU elsewhere. |
| DNA engine (Python, via uv) | When a DNA file is queued for analysis; stopped when the queue is empty | Reads raw DNA files, fills in missing genotypes with Beagle, estimates ancestry with FLARE, reads lineages, ClinVar, polygenic scores and drug response (PharmCAT). Runs at low priority, one file at a time. CPU only. |
| `llama-server` | When photos are described; stopped after 30 minutes unused | Runs Qwen3-VL to caption photos for search. |
| Bifrost gateway | When an API-key or local model connection is used | One OpenAI-compatible endpoint in front of OpenRouter, OpenAI, Anthropic, Gemini, Ollama, vLLM, SGLang and other servers. |
| Claude Code, Codex or Grok Build CLI | During a chat turn with a subscription provider | Runs the turn with the user's own subscription. |

Every child process is registered with `procs` and reaped on exit, cancellation or crash. The engines (the Python engines and their installer, the photo caption server, OpenSearch and its bridge, the API gateway) are also tied to the app's life: on macOS and Linux a small watchdog kills them if the app dies, and on Windows they are placed in a job object that Windows closes, killing them, when the app's process ends. Whisper (speech recognition) runs inside the core process and is unloaded after 30 minutes of inactivity.

## Frontend

```
src/
├── App.tsx               Root: language, sign-in state, lazy app shell
├── shell/                App shell, navigation, error boundary, lazy page loading
├── screens/              The welcome and users screen
├── pages/                One file or folder per page
├── components/           Feature components and the UI kit (components/ui)
├── brain/                The 3D brain: three.js engine, Web Worker, widget, dialog, live state
├── about/                Built-in introduction, guide, FAQ and About tab
├── i18n/                 Language registry, runtime and dictionaries
├── lib/                  API client, formatting, recorder, hooks, background job stores
├── mobile/               The phone app (BlackShard Mobile): pairing, connection, file bridge, Web Push
├── mobile-sw/            The phone app's service worker
└── data/                 Question sets (Turkish and English)
```

- **Talking to the core.** All calls go through the typed client in `src/lib/api`, which wraps `invoke` and `listen`. Each module there mirrors a feature area. See [IPC API](ipc-api.md).
- **State.** Server data is loaded by the app shell (`src/shell/app-shell.tsx`) and passed to pages. Cross-page state that must outlive a page, such as speech generation and face creation running in the background, lives in small external stores read with `useSyncExternalStore` (`src/lib/clone-jobs.ts`, `src/brain/live.ts`).
- **Pages load on demand.** Heavy pages are code-split (`src/shell/lazy-pages.tsx`) and preloaded shortly after sign-in.
- **Language.** The whole tree remounts when the language changes, so strings are read from the dictionary at render time. See [Internationalization](internationalization.md).
- **Preview mode.** When the interface runs in a normal browser (`npm run web:dev`), `src/lib/preview.ts` answers every command with mock data. See [Development](development.md#browser-preview).

## Backend

```
src-tauri/src/
├── lib.rs              Builder, plugin setup and the command registry
├── state.rs            AppState: users, open profiles, the profile on screen, engines and background workers
├── commands/           Tauri commands grouped by feature, plus shared helpers
├── profiles.rs         The users registry (profiles.db)
├── identity.rs         Each profile's Ed25519 identity key pair
├── vault.rs            Password-derived keys and encrypted secrets
├── user_data.rs        A signed-in user's folders and database connection (one per user; a thread that holds it can take it again)
├── db.rs               The per-user database schema and queries
├── memory.rs           Dated memories and anecdotes (the same code, two tables)
├── people.rs           People: cards, important days, contact details, anecdote tellers
├── vcard.rs            Reading contacts files with calcard
├── writing.rs          Writings and file text extraction (extract.rs)
├── photo.rs            Photo storage and validation
├── media.rs            Video and audio attachments: checking, copying and removing them
├── audio.rs, transcribe.rs, model.rs    Audio helpers, Whisper and its model download
├── voice.rs, tts_engine.rs              Voice engine installation, voice sample and speech synthesis
├── face.rs             Face engine installation and the face worker
├── talk.rs             Talking-face engine installation, speed test and the talking-face worker
├── body.rs             Body engine installation, the eight body photos and the body worker
├── dna/                The DNA data pack, the analysis queue, the stored results and the genotype index
├── pyengine.rs         The shared runner for the face and body engines' Python sidecars
├── external.rs         Notices when another process, such as a seed, writes the user's database
├── experience/         Conversation import, transcription, speaker separation, people
├── search/             OpenSearch install and lifecycle, indexing (text, photos, people), photo and people search, MCP bridge
├── vision/             Photo captioning (llama-server) and image embeddings (SigLIP 2)
├── chat/               Chat sessions, prompt, providers (Claude, Codex, Grok, API) and streaming
├── tools/              Built-in tools (documents, web) and the user's MCP servers
├── engram.rs           Encrypted export and import
├── mobile/             BlackShard Mobile: the phone listener (libp2p WebRTC Direct, Managed through Collective), pairing, the command dispatcher, Web Push and the keys kept before unlock
├── caller.rs, alerts.rs  Which profile a call acts for, and events and notifications that also reach paired phones
├── brain.rs            Statistics for the brain visualization
├── fetch.rs            Resumable, verified downloads with pause and disk-space checks
├── procs.rs            Child process registry and watchdog
├── i18n.rs             Backend languages and message catalogs
└── error.rs            AppError and how it is sent to the interface
```

### Lifecycle

1. **Launch.** `AppState::open` opens `profiles.db`, sweeps temporary engram folders and starts background threads (search service, experience worker, Whisper idle reaper, and a watcher that checks every open profile's database every 1.5 seconds with `PRAGMA data_version` and, when another process has written to it, wakes that profile's memory index and, if the profile is on screen, tells the interface to reload its data with `data://external`).
2. **Sign-in.** The user's password unlocks their vault. If the profile is locked, a runtime opens: `UserData` opens the user's folder and database, migrations run, orphaned files are swept, and the profile gets its own language, tool hub, OpenSearch identity and local server. If the profile is already open in the background, the same runtime comes on screen; that also needs the password.
3. **Work.** Commands run blocking work on Tauri's blocking pool, never on the async runtime. Long jobs report progress through events.
4. **Switching, locking and quitting.** Switching profile only changes the profile on screen; the previous profile's runtime keeps running in the background. Locking stops that profile's chat turns, server, triggers and experience, Engram and DNA work, closes its runtime and wipes its vault key from memory. Quitting locks every profile; closing the window is not quitting.
5. **Desktop behaviour** (`src-tauri/src/desktop/`).
   - **Sleep.** While a phone is paired or any open profile has a Specter that is on and not paused, the app asks the system not to sleep when idle: an `IOPMAssertion` of type `PreventUserIdleSystemSleep` on macOS, a `PowerRequestSystemRequired` power request on Windows, and on Linux `org.gnome.SessionManager.Inhibit` with the suspend flag or `org.freedesktop.PowerManagement.Inhibit`, whichever the desktop provides. Each carries a reason in the interface language, which `pmset -g assertions`, `powercfg /requests` or `gnome-session-inhibit --list` show. Only idle sleep is held back: the screen still turns off and locks, closing the lid or choosing sleep still sleeps, and logind is never blocked. The condition is checked again when a Specter is switched or paused, when a profile opens or closes, and every 30 seconds.
   - **Starting at sign-in.** A release build registers itself once, on its first start, and writes `.autostart-registered` in its data folder so it never registers again (uninstalling deletes it with the entry, so a new install registers once more); turning it off in the system's login items settings is respected. macOS uses `SMAppService` with the agent `Contents/Library/LaunchAgents/com.blackshard.desktop.autostart.plist` inside the app, which the system drops when the app is deleted; Windows writes `BlackShard` under `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, which the uninstaller removes except during an update; Linux writes `~/.config/autostart/BlackShard.desktop`, which the deb and rpm remove scripts delete; its `TryExec` names the program, so desktops skip the entry once the program is gone, as when an AppImage is deleted. The entry starts the app with `--autostart`: the window stays hidden and the app waits in the tray, or opens the window when there is no tray.
   - **Shutdown and sign-out.** The app never holds up a system shutdown or sign-out and asks nothing: open profiles are locked and engines stopped at once, and an unfinished upload resumes the next time the profile opens. macOS reports it with `NSWorkspaceWillPowerOffNotification`, Windows with `WM_QUERYENDSESSION` and `WM_ENDSESSION`, Linux with logind's `PrepareForShutdown` (under a delay inhibitor) and `SIGTERM`.

### Events

The core pushes progress and changes to the interface with Tauri events, for example `model://download-progress`, `experience://progress`, `chat://message` and `brain://changed`. The full list, with payload schemas, is in [`docs/api/openapi.yaml`](../api/openapi.yaml) under `webhooks`.

Events also reach paired phones through `src-tauri/src/alerts.rs`: an event that belongs to a profile goes only to phones using that profile.

### Errors

Every command returns `Result<T, AppError>`. Errors reach the interface as `{ code, message }`, where `code` is one of `db`, `io`, `validation`, `model`, `transcription`, `network`, `internal` or `cancelled`, and `message` is already translated into the active language.

## Related documents

- [IPC API](ipc-api.md) for commands and events
- [Data model](data-model.md) for databases, files and indices
- [AI pipeline](ai-pipeline.md) for models and how the digital clone works
- [Security](security.md) for the threat model and protections
