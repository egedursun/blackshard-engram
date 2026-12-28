# Data model

Everything BlackShard stores lives in one data folder on the user's computer. There is no server-side copy.

| Platform | Data folder |
|---|---|
| macOS | `~/Library/Application Support/com.blackshard.desktop/` |
| Windows | `%APPDATA%\com.blackshard.desktop\` |
| Linux | `~/.local/share/com.blackshard.desktop/` |

## Folder layout

```
com.blackshard.desktop/
├── profiles.db                The users registry
├── terms.json                 The app version whose terms were accepted
├── users/
│   └── <user-id>/             One folder per user (32 hexadecimal characters)
│       ├── blackshard.db      The user's database
│       ├── recordings/        Spoken answers, memories and imported conversations (WAV and originals)
│       ├── photos/            Photos, stored under random file names
│       ├── media/             Video and audio attachments, copied as they are under random file names
│       ├── media-features/    Lighthouse search features of the videos and recordings in media/ (safetensors)
│       ├── voice/             Voice sample and generated clips (voice/samples)
│       ├── face/              Face clone package
│       ├── body/              Body clone: the eight original photos (body/photos) and the rigged model (body/model)
│       ├── dna/               DNA files: each file with its genotype index (dna/files/<id>), and the analysis work folder while a file is analysed (dna/work)
│       ├── profile/           Profile photo (profile/photo.jpg) and the cropped face the talking face animates (profile/talk)
│       ├── chat/              Agent memory files, including every file sent to the clone with the originals of documents and images (chat/memory), each artifact as a real file (chat/artifacts), every drawing as a PNG (chat/drawings), every song as an MP3 (chat/songs), the Lighthouse search features of recordings people sent (chat/memory-features), attachments not sent yet (chat/staging) and the subscription providers' working folders
│       ├── sync/              Cloud Sync state for this user (see Cloud Sync files)
│       ├── specter-work/      A room for each conversation with a Specter whose workspace is on: files/ and tmp/; never synced or exported, deleted with the conversation
│       ├── engines/           This user's own Claude Code, Codex and Grok Build homes (engines/claude, engines/codex, engines/grok) with their sign-ins; never exported
│       └── bifrost/           The API gateway's configuration for this user
├── models/                    Downloaded models and runtimes, shared by all users
│   ├── ggml-large-v3-turbo-q5_0.bin   Speech recognition
│   ├── voice/                 Voice engine model (VoxCPM2) and Python environment
│   ├── face/                  Face engine models and Python environment
│   ├── talk/                  Talking-face models (ampixa-talkinghead, the emotion classifier), Python environment and speed test result
│   ├── body/                  Body engine models and Python environment
│   ├── dna/                   DNA data pack (reference panels, genetic maps, Haplogrep, tables) and the DNA engine's Python environment
│   ├── speech/                Speech detection and speaker recognition
│   ├── tagging/               Field tagging model (multilingual-e5-small) and the question vectors of each language
│   ├── vision/                Photo captioning and image embedding models
│   ├── perception/            Video and sound perception models and the perception engine's Python environment
│   ├── search/                OpenSearch, its plugins, the Java runtime and the MCP bridge
│   └── bifrost/               The API gateway binary
└── search/                    The OpenSearch node's data, configuration and certificates
```

## The users registry (`profiles.db`)

| Column | Meaning |
|---|---|
| `id` | User id, 32 hexadecimal characters. Also the name of the user's folder. |
| `display_name` | The name shown on the welcome screen. Unique, case-insensitively. |
| `birth_date` | `YYYY-MM-DD`. Bounds the memory calendar and the clone's age. |
| `language` | `tr` or `en`. The user's interface and model language. |
| `gender` | `male`, `female` or `other`, chosen when the user is created and changeable on the Account page. The clone knows itself by it. |
| `created_at`, `last_signed_in_at` | Unix time in milliseconds. |
| `kdf`, `kdf_salt`, `key_nonce`, `wrapped_key` | The user's data key, wrapped with a key derived from their password. See [Security](security.md#users-and-passwords). |
| `password_change_required` | Set for users created before passwords were introduced. |
| `failed_attempts`, `locked_until` | Sign-in throttling after repeated wrong passwords. |
| `ancestors` | JSON array of the ids the profile descends from, its direct parent first. Empty for a profile created on this computer. Not shown in the interface. |
| `identity_public`, `identity_nonce`, `identity_secret` | The profile's Ed25519 identity key pair: the public key, and the secret key encrypted with the data key. See [Security](security.md#users-and-passwords). |
| `credit_key_nonce`, `credit_key_secret` | The profile's credit key encrypted with the data key, used only where the system keychain doesn't work. Empty otherwise. |
| `mobile_nonce`, `mobile_secret` | The profile's phone connection (its key and certificate, port, mode and paired devices) encrypted with the data key, used only where the system keychain doesn't work. Empty otherwise. |

## The user's database (`blackshard.db`)

SQLite with WAL journaling, `synchronous=FULL`, foreign keys on and `trusted_schema` off. All timestamps are Unix time in milliseconds; dates are `YYYY-MM-DD` strings.

### Entries

| Table | Contents |
|---|---|
| `answers` | One row per answered question (`question_id` such as `C01-001`): `audio_file`, `duration_ms`, `raw_text` (the transcript), `edited_text` (the user's correction), `transcribed_at`, `edited_at`, `transcription_ms`, `word_count`. |
| `memories` | One row per memory (`id`), with the same audio and text columns as answers. When it happened is `date_spec`: a day (`2003-03-14`), a month (`2003-03`), a season (`2003-summer`; `2004-winter` runs from December 2003 to February 2004), a year (`2003`), an age (`age:8` or `age:7-8`) or a span of years (`1995..1998`). `date_from` and `date_to` hold the days it may cover, clipped to the date of birth and today, and are recalculated when the date of birth changes. A day can hold any number of memories. |
| `writings` | `id`, `category` (`eser`, `mesaj`, `mektup`, `sosyal`, `belge`, `gorus`, `not`, `diger`), `title`, `platform`, `written_on`, `body`, `word_count`, the source file's `source_name`, `source_kind` and `source_format`, and for Diğer the style channel and target (`style_channel` `chat`/`long`, `style_target` `self`/`public`/`recipient`, `style_by` `engrave`/`owner`; the owner's choice is never replaced). |
| `writing_links` | Links attached to a writing, in order. |
| `writing_recipients` | The people a Mesaj or Mektup (or a Diğer piece aimed at someone) was written to: `writing_id`, `person_id`, `position`. They leave with the writing or the person. |
| `anecdotes` | One row per anecdote: something another person remembers about the user, in that person's words. The same audio, text and date columns as `memories`, recalculated with them when the date of birth changes. Anecdotes are kept apart from memories so that the clone never takes someone else's memory for its own. |
| `anecdote_tellers` | Who told each anecdote: `person_id` and a copy of their `name`. When the person is deleted, `person_id` is cleared and the name stays. |
| `photos` | `id`, `owner_kind` (`answer`, `memory`, `writing`, `experience`, `standalone`, `person`, `anecdote`), `owner_key`, `file_name`, `mime`, `byte_size`, `caption`, `position`, `taken_on`. A person has at most one photo. |
| `media` | Video and audio attachments: `id`, `kind` (`video`, `audio`), `owner_kind` (`answer`, `memory`, `anecdote`, `writing`, `experience`, `standalone`), `owner_key`, `file_name`, `original_name`, `mime`, `byte_size`, the optional `caption`, `position` and, for standalone video and audio memories, `taken_on`. They are never transcribed; while video and sound perception is on, what they show and sound like is captioned and indexed (see below). A record holds at most five videos and five recordings, and they are deleted with it. |

The text a user sees is `edited_text` when it exists and `raw_text` otherwise. The status shown in the interface follows from the columns: no audio and no text means unanswered, audio without text means recorded, and any text means saved.

### Writing style

| Table | Contents |
|---|---|
| `style_labels` | One row per labelled paragraph of an önce record: `record_key`, `ord` (its place in the record), `hash` (SHA-256 of its text), `form` (`chat:<rol>-<yakinlik>`, `long:<rol>-<yakinlik>`, `long:self`, `long:public`, or empty when its people sit in different cells), `options` (JSON list of option ids; empty when the paragraph was skipped), `schema_version`, `model`, `created_at`. No paragraph text is stored. |
| `style_profiles` | Per form and option: `k` (paragraphs where the option is present), `n` (labelled paragraphs in the form) and `rate` (k/n). Rebuilt from the labels whenever they or the forms change. |

The style schema itself is `src-tauri/style/schema.json`; see [AI pipeline](ai-pipeline.md#writing-style-üslup). Neither table is indexed or reachable from any tool.

### Experiences

| Table | Contents |
|---|---|
| `experiences` | One imported conversation: `occurred_on`, `start_time`, `source` (`audio` or `text`), `source_name`, `audio_file`, `duration_ms`, processing `status` (`queued`, `processing`, `ready`, `failed`), `stage`, `processed_ms`, `error`, `word_count`. |
| `experience_segments` | The lines of a conversation: `seq`, `start_ms`, `end_ms`, `speaker`, `text`, and the speaker embedding of that line. |
| `experience_speakers` | Speakers in a conversation: `speaker` key, `label`, `person_id`, `is_self`, `automatic`, and the speaker's voice centroid. |
| `people` | Everyone in the user's life, in one table: people imported from a contacts file (vCard), added by hand or named as a speaker in a conversation (`source`: `vcard`, `manual`, `speaker`). Columns: `name` (names need not be unique), `nickname`, `relation` (who they are to the user, in the user's words), `title`, `organization`, `description`, and the `voiceprint` that recognizes them in later conversations. |
| `person_dates` | A person's important days: a free-form `label` (such as a birthday or an anniversary), `month`, `day` and an optional `year`. |
| `person_contacts` | A person's phone numbers, e-mail addresses and postal addresses (`kind`), each with an optional `label`. |
| `self_voice` | The user's own voiceprint, built from the recordings marked as theirs. |

The user's own speaker is stored with `is_self = 1`, never as a word. Labels such as "Me" or "Speaker 2" are produced in the active language when the conversation is read, so existing data stays valid when the language changes.

### Voice and face

| Table | Contents |
|---|---|
| `voice_clone` | The voice sample: `reference_text`, `duration_ms`, where it came from (`source_kind`, `source_key`, `clip_start_ms`, `source_duration_ms`). |
| `voice_samples` | Generated clips: `text`, `file_name`, `duration_ms`. |
| `face_clone` | The face clone: `source_kind` (camera, upload or profile photo), `generation_ms`. |
| `body_clone` | The body clone: `height_cm`, the optional `weight_kg` (information only), the share of the texture that came from the photos (`coverage`) and `generation_ms`. |
| `dna_files` | Raw DNA files: `name`, `bytes`, `sha256` (unique), `status` (`pending`, `running`, `done`, `failed`), what the file is (`kind`: `chip` or `wgs`, `vendor`, `build`, `sex`, `genotypes`), the `error` of a failed analysis, the data `pack` version it was analysed with and how long it took (`seconds`). |
| `dna_results` | The analysis results of each file by `section` (`source`, `markers`, `clinvar`, `notable_variants`, `mtdna`, `y`, `homozygosity`, `continental_ancestry`, `regional_ancestry`, `neanderthal`, `polygenic_scores`, `drug_response`), as JSON. |

### Chat

| Table | Contents |
|---|---|
| `chat_sessions` | `id`, `title`, timestamps, and `speaker` with `speaker_source`: who the clone is talking with, set by the person (`user`) or worked out by the clone (`agent`); empty while unknown. `read_at` is when the person last looked at the chat; a message the clone wrote after it makes the chat unread. |
| `chat_messages` | `session_id`, `seq`, `role` (`user` or `assistant`), `content` (JSON: the user's text and attachments, or the assistant's text, note and tool blocks), `status` (`streaming`, `done`, `error`, `stopped`), `error`, `model`, `provider`, `usage`, `audio_file`, `specter` (the Specter that gave an answer, empty for Default), and the provider session ids used to resume a conversation. |

### Life after the clone

What the clone lived after the person was cloned, in tables that mirror the engram kinds and never write the engram tables. Every row keeps where it came from: `session_id` (kept when the chat is deleted, no foreign key), `message_seq`, `speaker` and its folded `speaker_key` (empty when it belongs to nobody in particular), `source` (`chat`, `api`, `mcp`, `collective`, `auto`, `migration` or `owner`), `actor` (`clone`, `subagent:<lane>`, `proactive`, `engrave`, `auto` or `owner`) and `owner_edited_at` (set when the person edited or added it; the clone never overwrites such a row).

| Table | Contents |
|---|---|
| `post_memories` | A memory the clone kept: `date_spec`, `date_from`, `date_to` (the same formats as engram memories), `body`, `word_count`. |
| `post_writings` | A writing: a note (`category` `not`, `title`, `body`) or a piece the clone wrote (`artifact_id`, its text read from the artifact; `category` one of the Yazıtlar categories other than `not`, empty until the clone or Engrave picks it). |
| `post_anecdotes` | Something someone told the clone about the person: dates, `body`, `teller_person_id` (an engram person), `teller_post_id`, `teller_name`. |
| `post_people` | What changed about someone: `person_id` points read-only to the engram person (with a copy of the name), or is empty for someone met after the clone; `relation`, `rol`, `yakinlik`, `title`, `organization`, `note`. One row per person and speaker; a row is used instead of the engram values for the one who told it, then rows with no speaker. |
| `post_experiences` | One per conversation: `occurred_on`, `start_time`, `title`, `summary` (written piece by piece), `summary_covered_seq`, `captured_seq`, `message_count`, `word_count`, `last_message_at`. Deleting the chat deletes its experience. |
| `post_experience_segments` | The conversation line by line: `seq`, `at_ms`, `is_self` (the clone's own words), `label`, `text`. Rewinding a chat removes the lines it took back. |
| `post_forgotten` | What was forgotten, by the clone or the person: `record_key`, a short `summary`, `session_id`, `speaker`, `actor`, `forgotten_at`. |
| `post_text_index_state`, `post_people_index_state` | Content hash and chunk count of each record in the text and people indices. |

Engram people also have `rol` (`partner`, `ust`, `esit`, `alt`) and `yakinlik` (`yakin`, `uzak`, `hasim`): stored, filled by Engrave when empty, shown and editable in the app; they are not put into the prompt.

### Agent memory

What people sent the clone and the clone's own creations, kept apart from the engram records above and never changing them.

| Table | Contents |
|---|---|
| `agent_memory` | One row per record: `kind` (`summary`: the automatic summary of a conversation, one per session and read-only; `note`: a memory the clone chose to save; `document`, `image`, `audio`, `video`, `package` and `file`: what people sent it in chat or through the API, kept when the chat is deleted), `session_id`, `speaker` and its folded `speaker_key` (empty for anonymous records), `source` (`auto`, `chat`, `api` or `mcp`), `title`, `content`, `file_name` (every sent file lives in `chat/memory`), `mime`, `byte_size`, `chars`, for summaries `message_count`, `covered_seq`, `started_at` and `last_message_at`, for recordings and videos `heard` (`pending`, `ready` or `failed`) and `duration_ms`, and for documents and images `original_name`, the original file kept next to the extracted text or resized image; their `content` is what was heard, a package's is its name followed by the files inside. |
| `agent_image_ai` | Per chat image: the image embedding, the generated caption, the models that produced them and failure counts (the same columns as `photo_ai`). |
| `agent_index_state` | Content hash and chunk count of each agent memory record and artifact in its indices. |
| `artifacts` | One row per artifact the clone wrote: `kind` (`document`, `code`, `html`, `svg`, `slides` for a Markdown deck, `sheet` for a CSV spreadsheet with formulas), `language` (for code), `title`, the current `version` with its `chars` and `lines`, `session_id` (cleared when the chat is deleted), `speaker` and `speaker_key`, `source` (`chat`, `api` or `mcp`) and `key_id` (the API key whose request wrote it, if any, so that key may change it). |
| `drawings` | One row per drawing the clone made: `title`, the English `prompt`, `depicts`, `seed`, `model` and `revision`, `width`, `height`, `steps`, `reason` (`request` or `proactive`), `file_name` in `chat/drawings`, `byte_size`, `session_id` and `message_id`, `speaker` and `speaker_key`, and `source` (`chat`, `api` or `mcp`). |
| `agent_made_files` | One row per file or folder the clone created in its workspace folder: with `file_create`, with a shell command (a new folder is one row) or by exporting an artifact (`how` is `file`, `shell` or `export`). `path` follows the file when the clone moves it; editing an existing file only updates `updated_at` of a file it made, and files elsewhere are never added. `session_id` (cleared when the chat is deleted), `speaker` and `source` (`chat`, `api` or `mcp`). Removing a row from the list leaves the file alone. |
| `drawing_ai` | The SigLIP 2 vector of each drawing (same columns as `agent_image_ai`). |
| `drawing_index_state` | What is already in the drawings index. |
| `songs` | One row per song the clone composed: `title`, the English `style`, `lyrics` (empty for an instrumental), `language`, `voice` (`own` when the clone sang it itself, `other`, or `none` for an instrumental), `recorded` (for a song in its own voice: 1 when the person's voice recording gave the singer its timbre, 0 when the voice was only described, empty for older songs and every other voice), `lines` (the sung lines with their start and end times in milliseconds, as JSON, when the model could time them), `about`, `bpm`, `keyscale`, `timesignature`, `duration_ms`, `seed`, `model` and `revision`, `reason` (`request` or `proactive`), `file_name` in `chat/songs`, `byte_size`, `session_id` and `message_id`, `speaker` and `speaker_key`, and `source` (`chat`, `api` or `mcp`). |
| `song_index_state` | What is already in the songs index. |
| `artifact_versions` | Every version of every artifact: its zstd-compressed `content`, the operation that made it (`create`, `rewrite`, `replace`, `insert`, `edit` by the person, `restore`) and the assistant `message_id` that wrote it, used to take a regenerated reply's versions back. |

A record tied to a person is visible only when the clone is talking with that person; anonymous records are visible to everyone. Deleting a chat deletes its summary, documents and images; the memories the clone saved in it and the artifacts it wrote stay.

### Tasks and triggers

| Table | Contents |
|---|---|
| `agent_tasks` | Tasks the clone keeps: `title`, `details`, `status` (`open`, `in_progress`, `done`, `cancelled`), `due` (a day or a local time), `session_id`, `speaker` and `speaker_key`, `source`. |
| `agent_task_notes` | The history of a task: numbered notes the clone added as it went. |
| `agent_triggers` | Work that starts a conversation by itself: `name`, `kind` (`at`, `cron`, `webhook`, `folder`, `watch`), `spec` (its time, schedule or folder, or the `command` or WebSocket `url` a watch follows), `prompt`, `enabled`, `token` (the secret part of a webhook address), the conversation its runs go to, `specters` (the Specters it was set up as, if any; it then fires into the conversation it was set up in), `next_run_at`, `last_run_at`, `last_status`, `last_error`, `runs` and `key_id` (the API key that set it up, if any, so its runs keep that owner). |
| `agent_trigger_runs` | Every run of a trigger: why it started (`schedule`, `missed`, `manual`, `webhook`, `folder`, `watch`), `status` (`running`, `done`, `error`, `skipped`), the error, the `event` it carried (such as the lines a watch printed), its conversation, when it was due, started and finished. The last 200 per trigger are kept. |
| `agent_helper_runs` | Helpers started with `agent_run`: the run and index, conversation, title, the brief, `status` (`running`, `done`, `error`, `stopped`), steps, the current tool, the saved steps (`blocks`, JSON), the report and whether the report was handed back to the conversation. Removed with their conversation. |
| `agent_helper_messages` | Messages a helper sent with `parent_message` to the agent that started it while working: run, index, conversation, text, time and whether they were handed over. The run records who started it in `agent_helper_runs.parent` (`chat`, `api`, `mcp`). Removed with their conversation. Helper runs (`agent_helper_runs`), tasks (`agent_tasks`) and triggers (`agent_triggers`) also keep where they came from: `key_id` (the API key), `origin_source` (`chat`, `api`, `mcp`, `wake`, `trigger`, `helper`), `parent_job` (the hooked job that made them) and `origin_metadata` (that job's request metadata, JSON). |
| `agent_proactive_runs` | The last 500 wake-ups of writing first: start and end, outcome (`running`, `spoke`, `silent`, `error`) and each check with its person, conversation, steps (JSON), what it wrote or why it stayed silent. |
| `agent_file_checkpoints` | The earlier content of files the file tools changed, per conversation and time, so going back can restore them (files over 20 MB are not kept), and the moves `file_move` and `file_delete` made (`moved_to`; a deleted item is set aside in `chat/deleted` until no checkpoint needs it). Removed with their conversation. |

### Settings, secrets and index state

| Table | Contents |
|---|---|
| `settings` | Key-value settings, such as chat settings, tool servers and the API server (`computer`: the workspace folder, permission mode and network access of the shell and file tools; `computer.rules`: lasting permission rules for commands, file paths and apps; `computer.apps`: apps blocked from screen control; `proactive`: whether the clone writes first and how often (a number with a unit: minutes, hours, days, weeks or months), its quiet hours, the conversations it writes first in (one for the unnamed user and one for each person) and the state of its check-ins; `proactive_inner`: the inner state items the operator puts into the clone's own wakes (and, for repeating ones, its conversations) (kind, text, once or repeating); `notifications`: which notifications the person wants; `serve.config`: on or off, port, local network access, which services run and the MCP mode; `serve.keys`: key names, hints, SHA-256 fingerprints, active periods and request limits, never the keys themselves; `engrave.*`: the published identity card, its record fingerprints and an Engrave in progress with its finished sections; `tagging.generation`: changes every time Engrave recalculates the tags; `chat.tools`: the tool servers, the tools turned off in each and, for outside servers, whether they join Specter conversations; `specters`: the Pause switch and every Specter with its kind, Custom name, fields and mode, on or off, price per reply in micro-credits, access table and workspace switch; `specters.hidden`: the record keys kept out of every Specter except Legacy; `specters.session.<session>`: the Specters a conversation talks to, written for each chat turn from the chat settings' `specter`; `specters.limits`: the total disk limit of the workspace rooms in GB; `engrave.specter.<id>`: a Specter's card (Markdown, in the main card's format); `engrave.spectral.<id>.<section>`: a Specter card section finished during an Engrave in progress; `search.tags_settled.photos` and `search.tags_settled.media`: which record tags the photo and file documents last took; `profile_photo`: the profile photo's size, its square avatar crop as fractions of the photo, its light and sharpness readings, whether it came from the camera or a file, and when it last changed). |
| `secrets` | API keys and other secrets, each encrypted with the user's data key (`nonce`, `ciphertext`). |
| `search_index_state` | For each record in the memory index: its content hash, chunk count and when it was indexed. Lets the index sync only what changed. |
| `people_index_state` | The same for the people index. |
| `photo_ai` | Per photo: the image embedding, the generated caption, the models that produced them, and failure counts. |

### Video and sound perception

Two sets of tables with the same columns: `media_…` for the engram's videos and recordings (parent `media.id`, column `media_id`) and `agent_media_…` for recordings people sent the clone (parent `agent_memory.id`, column `memory_id`). Rows are deleted with their parent.

| Table | Contents |
|---|---|
| `media_ai_segments`, `agent_media_ai_segments` | One caption per observation window: `modality` (`visual` or `audio`), `window_start_ms` and `window_end_ms` in the file, the English `caption`, `language`, `model` and `model_revision`, `source` (`index` for the indexing cadence, `request` for one a tool made on demand; only `index` captions are indexed) and `created_at`. One row per file, modality and window. |
| `media_ai_runs`, `agent_media_ai_runs` | One row per file and stage (`visual`, `audio`, `video_features`, `audio_features`): `status` (`done`, `absent` when the file has no such stream, `failed`), `duration_ms`, `failures` and `last_error`; for features also the feature file's `file_name` in `media-features` or `chat/memory-features`, the source file's SHA-256 (`source_hash`), `encoder`, `fingerprint` (the pinned encoder and every preprocessing setting), `format` (`safetensors/f32`), `clip_ms` and `clips`. Features are reused while the fingerprint matches. |
| `media_index_state`, `agent_media_index_state` | What is already in the two media indices. |

The `perception.enabled` setting holds whether perception is on for the user.

### Migrations

Both databases record every applied migration step in a `schema_steps` table, and `PRAGMA user_version` holds the highest applied step so older builds can still tell a newer database apart. When a database is opened, every shipped step that is not recorded runs, in ascending order, each inside one transaction together with its `schema_steps` row, and the foreign-key check must pass before it commits. A lower step that reaches a database after a higher one already ran there still runs and is logged as `late`. A database from before step tracking is read as having every step up to its `user_version`. A shipped list with two steps of the same number, or out of order, is refused before anything is written. The per-user schema is defined in `src-tauri/src/db.rs`, the registry in `src-tauri/src/profiles.rs`. A database or engram that holds a step this app does not know is refused as newer.

## Cloud Sync files

Each profile keeps its Cloud Sync state in `users/<user-id>/sync/`, which never travels with an export or a sync:

| File | Meaning |
|---|---|
| `state.json` | Whether Cloud Sync is started, the last sync time, generation and size, the note shown in the Sync tab, the last error, and whether an upload was cut short and should continue when the profile is open. |
| `cache.json` | Each file's size, modification time and piece list, so unchanged files aren't read again. |
| `password.sealed` | A password change waiting to reach Collective, encrypted with the data key. |
| `work/` | The database snapshot while a sync runs. |

`state.json` also holds `specters_pending` and `profile_pending`, set when the Specter settings or the profile card couldn't reach Collective yet and sent with the next sync, `specters_off`, set when the copy was deleted so every Specter is turned off the next time the profile's data is open, and `model_sent`, the chat model name last sent with the Specter settings, which are sent again whenever the model changes.

Discovery Index records aren't kept on disk: every sync makes them again from the memory index and the Specter cards and sends only those Collective doesn't hold yet (see [Obsidian Collective](collective.md#discovery-index-and-search)).

A download from Collective works in `users/.collective-download-<copy-id>/` until it becomes a profile: `download.json` names the download and the copy version it belongs to, so it can resume without a second charge. The data folder's `terms.json` records the app version whose terms were accepted. See [Obsidian Collective](collective.md).

## The memory index

Each user has five OpenSearch indices, reached through aliases so they can be rebuilt without downtime. The first three hold the engram, the other two the agent memory.

| Index | Name | Contents |
|---|---|---|
| Text | `bs-text-<user-id>-v<schema>-<language>`, alias `bs-text-<user-id>` | Answers, memories, writings and experiences, split into chunks of about 500 tokens. |
| Photos | `bs-photos-<user-id>-v<schema>-<language>`, alias `bs-photos-<user-id>` | One document per photo with its captions and a SigLIP 2 image vector. Photos of people and of anecdotes are not here; they belong to the people index. |
| People | `bs-people-<user-id>-v<schema>-<language>`, alias `bs-people-<user-id>` | One card per person and the anecdotes, split into chunks of about 500 tokens. Kept separate so that the People permission can close it completely. |
| Agent memory | `bs-agentmem-<user-id>-v<schema>-<language>`, alias `bs-agentmem-<user-id>` | Conversation summaries, saved memories, documents and artifacts, split into chunks of about 500 tokens. |
| Agent images | `bs-agentimg-<user-id>-v<schema>-<language>`, alias `bs-agentimg-<user-id>` | One document per chat image with its caption and a SigLIP 2 image vector. |
| Drawings | `bs-drawings-<user-id>-v<schema>-<language>`, alias `bs-drawings-<user-id>` | One document per drawing the clone made with its title, what it depicts, its prompt and a SigLIP 2 image vector. Kept apart from the engram and from images people sent. |
| Songs | `bs-songs-<user-id>-v<schema>-<language>`, alias `bs-songs-<user-id>` | One document per song the clone composed with its title, what it is about, its lyrics, its style and whose voice it was. Kept apart from the engram and from recordings people sent. |
| Media | `bs-media-<user-id>-v<schema>`, alias `bs-media-<user-id>` | One document per caption of the person's own videos and recordings. Part of the engram. |
| Agent media | `bs-agentmedia-<user-id>-v<schema>`, alias `bs-agentmedia-<user-id>` | One document per caption of recordings people sent the clone. Searched through `received_search`. |

**Text fields:** `kind` (`answer`, `memory`, `writing`, `experience`), `record_id`, `record_key` (`kind:record_id`), `chunk_index`, `chunk_count`, `title`, `content` (with `content.exact` and `content.prefix` sub-fields), `section_code`, `section_title`, `question_group`, `writing_category`, `writing_platform`, `writing_source`, `event_date`, `event_end`, `event_precision`, `event_time`, `event_year`, `participants`, `origin`, `updated_at`, `tags`, `tag_vector`.

**Photo fields:** `photo_id`, `owner_kind`, `record_key`, `user_caption`, `ai_caption`, `taken_on`, `event_year`, `mime`, `updated_at`, `embedding` (`knn_vector`), `tags`, `tag_vector`.

**People fields:** `kind` (`person`, `anecdote`), `record_id`, `record_key`, `chunk_index`, `chunk_count`, `name`, `nickname`, `relation`, `title`, `organization`, `dates`, `phones`, `emails`, `addresses`, `experience_count`, `last_talked`, `anecdote_count`, `photo_ids`, `photo_captions`, `teller_id`, `teller_name`, `event_date`, `event_end`, `event_precision`, `event_year`, `origin`, `content`, `updated_at`, `tags`, `tag_vector`.

**After the clone:** text and people documents also have `kesit` (`önce` for the engram, `sonra` for what the clone lived after the person was cloned), `speaker`, `speaker_name`, `session_id` and `source`; text documents `summary` (an experience's summary, on its first chunk); people documents `person_ref` (the engram person a later record updates), `rol` and `yakinlik`. Documents indexed before the field existed are marked `önce` once, keeping their stored tag vectors. Every search through the memory tools is wrapped in a filter for who is asking; every Specter role leaves `kesit: sonra` out, and a Collective caller reads their own through a role whose document filter takes their engram ID from a user attribute.

**Agent memory fields:** `kind` (`summary`, `note`, `document`, `artifact`), `record_id`, `record_key`, `chunk_index`, `chunk_count`, `offset` (the chunk's character offset in its document), `title`, `content`, `speaker`, `speaker_name`, `session_id`, `source`, `when`, `updated_at`.

**Media fields:** `segment_id`, `media_id`, `record_key`, `owner_kind`, `modality`, `window_start_ms`, `window_end_ms`, `content` (English, with `content.exact`), `name`, `path`, `event_date`, `event_end`, `model`, `model_revision`, `tags`, `tag_vector`.

**Agent media fields:** `segment_id`, `record_id`, `kind` (`audio`, `video`), `modality`, `window_start_ms`, `window_end_ms`, `title`, `content`, `speaker`, `speaker_name`, `path`, `when`, `model`, `model_revision`.

**Agent image fields:** `image_id`, `name`, `ai_caption`, `speaker`, `speaker_name`, `session_id`, `when`, `embedding` (`knn_vector`).

In the engram's indices `tags` holds the ids of the Engrave fields a document is about and `tag_vector` the vector they were found with: a stored binary field (384 little-endian floats in base64) that is left out of `_source`, so search results never carry it (see [AI pipeline](ai-pipeline.md#field-tagging)). Every text, people, photo and media document also has a boolean `hidden`, true when its record (or, for photos and files, the record they belong to) is kept out of Specters; Specter roles filter on it (see [Security](security.md#specters)).

The engram's search tools work only on its own indices, and on the people index only while the People permission is on; what people sent the clone is reached through `received_search`, `received_list` and `received_read`.

Text fields use a language-specific analyzer: Turkish or English stemming and stop words, plus accent folding. The language is part of the index name, so changing a user's language builds a fresh index and removes the old one. Each index stores a guide in its mapping `_meta` that explains every field to the chat model.

## Related documents

- [Engram format](engram-format.md) for the export file
- [Security](security.md) for how passwords and secrets are protected
- [AI pipeline](ai-pipeline.md) for how the index is built and searched
