# IPC API

BlackShard has no HTTP or network API. The interface and the Rust core talk through [Tauri IPC](https://v2.tauri.app/develop/calling-rust/): the interface **invokes commands** and the core **emits events**. The complete, machine-readable description of every command, event and data type is the OpenAPI 3.1 document [`docs/api/openapi.yaml`](../api/openapi.yaml).

## Reading the specification

- Each command is a `POST /<command>` operation on the `ipc://localhost` server. This mirrors how Tauri carries an `invoke` call: a request to `ipc://localhost/<command>` with the arguments as the body.
- Events are listed under `webhooks`, keyed by event name (for example `chat://message`), with their payload schema.
- Shared types are in `components/schemas`. Their names match the TypeScript interfaces in `src/lib/api`.
- `x-client-method` gives the matching method on the typed client, for example `api.createProfile`.

Any OpenAPI 3.1 viewer can render the file, such as Swagger Editor, Redocly or the OpenAPI extension in your editor.

## Calling conventions

```ts
import { api } from "@/lib/api";

const profile = await api.signIn(profileId, password);
const answers = await api.listAnswers();
```

- **Arguments** are a JSON object with camelCase keys. Tauri converts them to the Rust function's snake_case parameters.
- **Results** are JSON. Commands that return nothing resolve with `null`.
- **Binary uploads** (recordings, photos, files to import) send raw bytes as the request body, with metadata in `x-…` headers. Recordings are 16 kHz mono PCM as little-endian 32-bit floats. These operations use `application/octet-stream` in the specification.
- **Files on disk** are returned as absolute paths and displayed through Tauri's asset protocol (`convertFileSrc`), which is limited to the users folder and to the files the clone created in its workspace.

## Errors

A failed command rejects with an `AppError`:

```json
{ "code": "validation", "message": "This name is already taken." }
```

| Code | Meaning |
|---|---|
| `validation` | The input was rejected; the message explains why and is safe to show. |
| `model` | A model or engine is missing, failed or produced unusable output. |
| `transcription` | Speech recognition failed. |
| `network` | A download or remote call failed. |
| `io` | A file operation failed. |
| `db` | A database operation failed. |
| `cancelled` | The user stopped the operation (for example a paused download). Not an error to show. |
| `internal` | An unexpected failure. |

Messages are translated into the active language on the Rust side. The client turns every rejection into a `BackendError` with `code` and `message` (`src/lib/api/core.ts`).

## Events

| Event | Payload | When |
|---|---|---|
| `updates://status` | `UpdateStatus` | The updater's state changed: checking, downloading (with progress), ready, waiting for a job, installing, deferred or failed. See [Updates](updates.md). |
| `model://download-progress` | `DownloadProgress` | The speech recognition and speaker models are downloading. |
| `voice://install-progress` | `VoiceInstallProgress` | The voice engine is being set up: model download, then Python components. |
| `face://install-progress` | `FaceInstallProgress` | The face engine is downloading or installing. |
| `transcription://progress` | `TranscriptionProgress` | An answer is being transcribed. |
| `memory://progress` | `{ memoryId, percent }` | A memory is being transcribed. |
| `experience://progress` | `ExperienceProgress` | A conversation is being processed. |
| `experience://changed` | experience id | A conversation was added, changed or finished. |
| `voice://synthesis-progress` | `SynthesisSegment` | A part of a long text has been spoken. |
| `face://progress` | `FaceJobProgress` | A face clone job advanced. |
| `chat://talk-part` | `TalkPart` | One part of a reply has been rendered as a talking-face video. |
| `body://install-progress` | `BodyInstallProgress` | The body engine is downloading or installing. |
| `body://progress` | `BodyJobProgress` | A body clone job advanced. |
| `dna://install-progress` | `DnaInstallProgress` | The DNA data pack is downloading, unpacking, or its Python environment is installing. |
| `dna://analysis` | `DnaAnalysisEvent` | A DNA file started, advanced through a stage, finished or failed; while genotypes are filled in or phased, `part` and `parts` give the chromosome. |
| `image://install-progress` | `ImageInstallProgress` | The drawing model is downloading or the image engine is installing. |
| `image://progress` | `DrawProgress` | A drawing is being made: the engine loading, the steps of the drawing and saving it. |
| `generation://changed` | `GenerationStatus` | Image or music generation was turned on or off, installed or removed. |
| `drawing://changed` | `DrawingChange` | A drawing was made or deleted. |
| `music://install-progress` | `MusicInstallProgress` | The music model is downloading or the music engine is installing. |
| `music://progress` | `ComposeProgress` | A song is being composed: the engine loading, planning, singing, mixing and saving. |
| `song://changed` | `DrawingChange` | A song was composed or deleted. |
| `perception://install-progress` | `PerceptionInstallProgress` | The perception models are downloading or the perception engine is installing. |
| `perception://changed` | `PerceptionStatus` | Video and sound perception was turned on or off, installed or removed. Indexing progress is in `SearchStatus.media` (`search://status`). |
| `made-file://changed` | none | The clone created, moved or edited a file in its workspace, or one was removed from the list. |
| `account://signed-in` | `Profile` | Development builds only: the app signed in by itself from `src-tauri/.dev-signin.json`. |
| `anecdote://progress` | `{ memoryId, percent }` | An anecdote's recording is being transcribed. |
| `vision://download-progress` | `DownloadProgress` | The photo analysis models are downloading. |
| `chat://session` | `ChatSession` | A chat session was created or renamed. |
| `chat://message` | `ChatMessage` | A chat message was created or updated while streaming. |
| `search://status` | `SearchStatus` | The memory index changed state or finished syncing. |
| `tools://changed` | none | Tool servers changed state. |
| `brain://changed` | none | Something that affects the brain statistics changed. |
| `data://external` | none | Another process, such as a development seed, wrote to the signed-in user's database; the interface reloads its data. |
| `engram://progress` | `EngramProgress` | An engram export or import advanced. |
| `post://changed` | none | A record from after the clone was added, changed or forgotten, by the clone or the owner. |
| `engrave://status` | `EngraveStatus` | Engrave started, advanced, paused, finished or was cancelled. |

Subscribe with the client's `on…` methods, which return an unsubscribe function:

```ts
const stop = await api.onChatMessage((message) => render(message));
stop();
```

## Adding a command

1. Write the command in the right module under `src-tauri/src/commands/` (or the feature's own `commands.rs`). Make it `async` and return `AppResult<T>`, validate every argument, and run blocking work with `blocking(...)`. A synchronous command runs on the main thread, where any wait freezes the whole window, so there are none.
2. Put user-visible messages in `src-tauri/locales/<lang>/core.json` for every language and use `crate::t!(...)`.
3. Register it in `tauri::generate_handler!` in `src-tauri/src/lib.rs`.
4. Add a typed method to the matching module in `src/lib/api/` and, if the browser preview needs it, a mock in `src/lib/preview.ts`.
5. Regenerate the specification:

   ```bash
   npm run docs:api
   ```

   The generator reads the typed client with the TypeScript compiler, writes `docs/api/openapi.yaml`, and fails if the client calls a command that is not registered in `lib.rs`.

## Related documents

- [Architecture](architecture.md)
- [Data model](data-model.md)
- [Security](security.md#the-ipc-surface)
