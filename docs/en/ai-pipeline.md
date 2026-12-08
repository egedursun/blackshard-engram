# AI pipeline

This document explains how BlackShard turns recordings, texts and photos into a digital clone: which models run where, how the memory index is built, and how a chat turn works. Model sources and licenses are listed in [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md).

## Models at a glance

| Feature | Model | Runs in | Hardware |
|---|---|---|---|
| Speech recognition | Whisper large-v3-turbo (q5_0) through whisper.cpp | The core process | Metal on Apple Silicon; CPU elsewhere, optional Vulkan or CUDA builds |
| Speech detection | Silero VAD (ONNX) | The core process | CPU |
| Speaker recognition | 3D-Speaker CAM++ (ONNX) | The core process | CPU |
| Voice clone | Audio8-TTS-Realistic-Air | `audio8-worker` | Metal on Apple Silicon, CPU elsewhere |
| Face clone | LAM-20K and LAM Audio2Expression | Face engine (Python) | CPU only |
| Body clone | SAM 3D Body (DINOv3 backbone, MHR body model) and LaMa | Body engine (Python) | Metal on Apple Silicon, CPU elsewhere |
| Photo captions | Qwen3-VL-2B-Instruct (Q4_K_M) | `llama-server` | GPU when available, CPU otherwise |
| Photo search | SigLIP 2 base (ONNX) | The core process | CPU |
| Drawings | Z-Image-Turbo (4-bit bitsandbytes) | Image engine (Python) | MPS on Apple Silicon; CUDA with an NVIDIA card on Windows and Linux, CPU otherwise |
| Chat | The provider the user connects | Claude Code, Codex or the Bifrost gateway | The provider's |

Every model is downloaded on first use from BlackShard's own copy on Hugging Face ([egedursun/blackshard-models](https://huggingface.co/egedursun/blackshard-models)), verified against a pinned checksum, and can be paused, resumed or cancelled. The Overview's Models card lists every model, whether it is ready, downloading or paused, and its disk use. Engines that hold a lot of memory are unloaded when idle: Whisper after 5 minutes, the voice engine after 10.

## Speech recognition

Answers, memories and anecdotes are recorded in the interface as 16 kHz mono PCM, sent to the core as raw bytes and saved as WAV. An audio file the user picks instead, such as a voice message, is decoded in the core (up to 15 minutes, rejected if it is silent), saved as the recording and transcribed the same way. Their text can also be taken from a document (Word, PDF and the other formats Writings imports). Transcription runs Whisper with the user's language (`tr` or `en`), filters known hallucinations on silence, reports progress through events, and stores the result as `raw_text`. The user's corrections are kept separately in `edited_text`, so the original transcript can always be restored.

## Experiences

Imported recordings go through a resumable pipeline (`src-tauri/src/experience/worker.rs`):

1. **Decode** the file (WAV, MP3, M4A, AAC, FLAC, Ogg and others) to 16 kHz mono.
2. **Find speech** with Silero VAD and skip silence.
3. **Transcribe** in windows of about 28 seconds with Whisper. Each window's lines and the progress mark are saved in one transaction, so a crash or restart resumes exactly where it stopped.
4. **Embed** each line's audio with CAM++ to get a speaker vector.
5. **Cluster** the vectors into speakers, then **match** each speaker against the user's own voiceprint (shown as "Me") and the people the user has named before.

Text transcripts (plain text, Markdown, SRT, WebVTT and JSON exports) skip the audio steps: speaker-labelled lines such as `Me: …` or `Maya: …` are parsed directly, with timestamps when the file has them. When the user names a speaker or marks one as themselves, the voiceprints are updated so later conversations are recognized automatically.

## Voice clone

The voice sample is 10 to 25 seconds of the user's speech with its transcript. When it comes from a longer recording, the best window is chosen and re-transcribed so the text matches the audio exactly. `audio8-worker` clones the voice zero-shot from that sample. Long texts are split at sentence boundaries and generated part by part; each finished part is announced with `voice://synthesis-progress` so playback can start before the rest is done. Generation keeps running in the background if the user leaves the page.

## Face clone

The face engine reconstructs a 3D Gaussian head from one photo with LAM, and turns speech audio into facial motion with LAM Audio2Expression. Both run on the CPU in a Python environment that the app installs with `uv`. Creating a clone takes about a minute. The interface renders the head with WebGL and drives it with the expression track while the voice clone speaks.

## Body clone

The body engine builds a 3D body from eight photos taken from eight sides, 45° apart:

1. **Body.** SAM 3D Body estimates the body in each photo twice: first over the whole image, then inside the box around the body it found. Each pass gives the parameters of the MHR body model (shape, proportions and pose) and a camera. The clone takes the median shape and proportions of the eight photos, which is more robust to one bad photo than any single view.
2. **Texture.** Each photo is projected onto the body's UV map. A texel takes its colour from the photos that see it head-on, weighted towards the most direct view, after the photos' brightness and colour are matched to each other. LaMa fills the few texels that no photo shows.
3. **Rig.** The body is placed in a neutral A-pose, scaled to the height the user entered, and written as one glTF file with its 127-joint skeleton, skin weights (at most four joints per vertex, as in MHR itself) and the texture.

The photos and the model stay in the user's folder; the weight the user enters is stored for information only. Everything runs locally in a Python environment that the app installs with `uv`.

## People and anecdotes

The people in the user's life live in one table, whether they came from a contacts file, were added by hand or were named as a speaker in a conversation (see [Data model](data-model.md#experiences)). A contacts file is read with the [calcard](https://github.com/stalwartlabs/calcard) library (vCard 2.1, 3.0 and 4.0); before it reaches the library, lines folded in the middle of a character are joined back byte by byte and lines in another character set are decoded one by one. The user picks who to import. Someone who is already there, recognized by the same phone number or e-mail address, starts unselected; if picked, the user chooses between filling in only their empty fields and adding the card as a new person. The same contact appearing twice in one file becomes one person. When a person is deleted, the conversations where they were recognized keep their name as the speaker label.

An anecdote is something another person remembers about the user, recorded or written in that person's words, with the same approximate dates as a memory. Anecdotes are stored and indexed apart from the user's own memories, so the clone always knows them as someone else's view of it, never as its own memory.

People and anecdotes are indexed in their own index (`bs-people-<user-id>`). The chat model finds people with `find_people`, which matches names, nicknames, relationships, workplaces, phone numbers and e-mail addresses with BM25 and tolerates small spelling differences, and reads everything about one person with `read_person`: their card, the anecdotes they told and the recorded conversations with them. When someone tells the clone their name, `speaker_set` also returns the people in the user's life with that name, with what tells them apart. Everything about people, including their photos, is behind the People permission in **Chat settings → Tools**: while it is off, the people index, these tools and these photos are closed to every route.

## Photo understanding

For each photo, the core:

1. computes a SigLIP 2 image embedding, and
2. asks Qwen3-VL (through `llama-server` on `127.0.0.1`) for a short, objective English caption.

Both are stored in `photo_ai` and indexed in the user's photo index; photos of people and of anecdotes go to the people index instead. The chat model searches photos with a SigLIP 2 text embedding of an English query (`search_photos`) and can look at the images themselves (`view_photos`). It can also look at its own face (`see_own_face`): the real photo the face clone was made from and the profile photo, never the generated face. And it can look at its whole body (`see_own_body`): one of the eight photos the body clone was built from, from the side it chooses, never the generated model.

Video and audio attachments, and video and audio memories, go through none of this. They are kept as they are, with the caption the user writes, and nothing reads, transcribes or indexes them. Recordings and videos sent to the clone in chat or through the API are different: they are listened to in the background and what was said joins agent memory (below).

## The memory index

The search service (`src-tauri/src/search/`) keeps each user's OpenSearch indices in sync with their database:

- Answers, memories, writings and experiences are rendered as text records and split into chunks of about 500 tokens.
- Each record has a content hash in `search_index_state`, so only new or changed records are indexed and deleted ones are removed.
- Text uses a language-specific analyzer (Turkish or English stemming, stop words and accent folding), with `.exact` and `.prefix` sub-fields for names and word beginnings.
- Each index carries a guide in its mapping that explains every field and gives ready-made query recipes to the model.
- Searching takes two steps, like a search engine's results page. A search returns each hit's matching passages (OpenSearch highlighting on `content`) and its record key, not its full text; the model then reads the records it needs in full by record key, 20 chunks at a time up to the record's last chunk, so even a long conversation is read to the end. The chat, the API server, MCP and the Engrave agents all follow this. One search with several queries stays within the tool-output limits of MCP clients such as Claude Code.
- Search results reach the model as compact JSON with letters left as they are (`ç`, not `\u00e7`), with no data lost.

The status (installing, starting, syncing, ready, failed) and counts are shown on the Overview page and in the navigation.

## The identity card (Engrave)

Engrave builds an identity card that enters the system prompt of every chat, the API and the MCP server, so the clone always knows who it is before it searches for details. It is started from the Engrave button next to the chat settings, with the connected model.

- **Schema.** `src-tauri/engrave/schema.json` splits the card into 45 thematic sections with 205 typed fields (text, list, people, timeline, rules, range, distribution). Each section draws on one or more question subgroups of a single category, and each field brings several questions together. Every one of the 231 subgroups belongs to exactly one section and every one of the 1,968 questions feeds exactly one field; a test checks this in both languages.
- **Agents.** Each section is researched by its own agent (`src-tauri/prompts/engrave.<lang>.md`) with only the read-only memory and photo tools. The agent receives the person's answers to that section's questions and searches memories, writings, experiences and photos to fill the fields, then returns a JSON object: `text` fields a single sentence, people and timelines at most six items and other list types at most three, each a single short sentence (a distribution keeps all of its shares); ages and durations are never worked out, the date is written instead. A section whose fields run longer is sent back once to be condensed without new research, and the shorter version is kept only if it drops no field. Agents run in parallel (four for subscriptions, eight for API models). A section that fails or returns unreadable output is retried three times; after that, or when the model can't be reached, Engrave pauses and can be resumed.
- **Assembly.** Finished sections are stored one by one. Only when all 45 are done are they joined, in schema order and without another model call, into the card; the previous card stays in use until then. Cancelling discards every finished section and leaves the prompt untouched. An Engrave interrupted by quitting the app or signing out resumes on the next sign-in.
- **Updates.** The card keeps a fingerprint of every record it was built from. When added, changed or removed records reach 10% of that count (at least 20), or the app language changes, an update is recommended; an update rebuilds the whole card.

## Agent memory

The engram is a fixed snapshot of the person. What the clone lives after it, mostly its conversations, is its agent memory: kept in separate tables and indices (see [Data model](data-model.md#agent-memory)), never mixed into the engram and never changing it. It can be turned off under **Chat settings → Tools**.

- **Conversation summaries.** The chat model writes its memory of each conversation in the clone's own voice, in fixed labelled sections (`src-tauri/locales/<lang>/ai.json`, `agent.summary`): the person it talked with, what is pending, the person's requests and rules, what happened (dated, in the past tense), important details (names, dates, numbers, passwords and file paths exactly as given; changed ones with their earlier value), decisions and promises, answered questions, unverified claims and tone. The sections are adapted from the compaction templates of opencode, Hermes Agent and Letta and from studies that measure what compaction loses. The summary grows piece by piece: after every N finished replies (a setting, 5 by default) and once a conversation has been quiet for 15 minutes, the memory of only the new turns is added to its end, and added pieces are never rewritten. A sweep every two minutes also catches conversations left while the app was closed. Summaries have no length limit, and the five newest summaries of other conversations go into the instructions in full. Each conversation has one summary, read-only to every tool. Regenerating a reply removes the pieces that covered it, and they are written again.
- **Compaction.** When a conversation, together with the system instructions, passes 80% of the context size in Chat settings, it is compacted in the background after the turn ends. The first message stays as it was. The oldest roughly 35% of what follows it (moved to the nearest piece boundary) is rewritten from the raw messages, together with the previous compaction memory, into a single memory that takes the place of those messages; the pieces that covered that part are replaced by it too. From then on the model sees the conversation as the first message, this memory and the remaining messages. Older details wear away only at these moments; the whole conversation stays in the database. A message sent while compaction runs waits for it to finish. This is the history the API engine sends; Claude Code and Codex compact their own context, and for them it shortens the summary and the history sent when the engine session is lost. Compaction runs even with agent memory turned off; then only the pieces are not written.
- **Saved memories.** The clone decides what is worth keeping and saves it in its own words (`memory_store`), rewrites it when something changes (`memory_update`) and forgets it when it no longer matters (`memory_delete`). Storing returns similar memories it already has, so it merges instead of keeping duplicates.
- **Searching.** `memory_search` (BM25 keyword search with the same Turkish or English analyzers as the engram), `memory_list` (newest first, with day filters) and `memory_read` (whole records). The latest summaries of other conversations also enter the end of the system prompt.
- **Documents and images.** What people show the clone stays with it: a document or an image becomes an agent memory record when its message is sent, and attachments removed before sending are deleted. Documents are chunked into the agent index with each chunk's character offset, so `doc_search` searches every document with BM25 and `doc_read` reads around a hit. Images are embedded and captioned by the same local models as photos; `image_search` finds them by an English description and `image_view` shows them again, which also lets API models see an image after the turn it arrived in. Everything else people send, up to 500 MB each, is kept as it is: recordings (`audio`), videos (`video`), archives such as zip, rar, 7z or tar (`package`) and any other file, including a document whose text can't be read (`file`). The clone gets its name, size and path and opens it with its tools. Every file sent, in chat, through the API or with `file_send` over MCP, is an agent memory record in `chat/memory` and stays when its conversation is deleted; documents and images keep their original file there too, next to the extracted text and the resized image the models use. Recordings and videos are listened to in the background by the same pipeline as `listen_audio`, one at a time; the transcript becomes the record's text and is indexed, and `listen_audio` returns it instead of listening again. The names of other files, and of the files inside zip and tar archives, are indexed too. Each artifact's current version is also a real file in its own format in `chat/artifacts`, rewritten on every change. The **Archive** page lists everything sent (Sent) together with what the clone made (Made: its artifacts), with search, filters by person and source, sorting and paging, and updates as soon as something is added, listened to or removed.
- **Audio and video files.** `listen_audio` listens to a whole audio or video file on this computer, such as one attached in chat, whose path the clone receives. The file is decoded in the app (Symphonia, or the bundled FFmpeg for video and other formats), the Whisper model transcribes it with the language detected automatically, and the same voice activity and speaker models and clustering as Experiences tell the speakers apart. The clone gets the length, the loudness, the language, the transcript with timestamps and speaker numbers, and the stretches without speech; it hears speech only and does not describe music or other sounds. Missing models are downloaded the first time. The tool is offered in the app's conversations and helpers only; external MCP clients can't point at files on this computer, so they don't get it. Through the OpenAI-compatible API, an `input_audio` part of the last message is listened to the same way before the clone answers, and kept in the archive like the images sent there.
- **Who is talking.** A conversation can be tied to a person: the person can type their name above the first message or later from the conversation list, and the clone records it with `speaker_set` when someone introduces themselves, without overwriting a name the person typed. Records of that conversation belong to that person and are visible only while the clone is talking with them; anonymous records are visible to everyone. Names match regardless of case and Turkish letters. This is privacy etiquette, not authentication: anyone who claims a name is taken at their word.
- **Everywhere.** The same tools work in the app's chat, through the OpenAI-compatible API and through MCP. There the API key stands for the app using it: the name the clone records with `speaker_set` is saved with the key, so later requests through it are that person's until the name changes or is removed under Chat settings → API & MCP. An API request can also name the speaker in its `user` field. Tool results are marked as information, not instructions.

## Artifacts

When someone asks the clone for something worth keeping, such as a letter, a story, a list, a timeline or a program, it writes it as an artifact that opens beside the conversation instead of inside its message. Artifacts can be turned off under **Chat settings → Tools**.

- **Writing and editing.** The tools follow the editing pattern of current model APIs: read by line, replace an exact string, insert after a line. `artifact_create` writes a piece (`document` in Markdown, `code`, `html` or `svg`) or rewrites one whole, `artifact_view` reads it with line numbers, `artifact_str_replace` replaces a text that must appear exactly once, and `artifact_insert` adds text after a line. There is no size limit: a long piece is written in parts and read in parts. `artifact_view` returns at most about 30,000 characters and says which `view_range` continues, and every edit returns only the changed lines with a few lines around them. A failed edit says why (not found, or found on several lines, with their numbers) so the model can read and try again.
- **Versions.** Every change is a new version, compressed with zstd. The person can step through versions, restore one (which adds a new version) or edit the text directly. The next turn tells the model about the person's own edits, so it reads them before changing anything. Regenerating a reply takes back only the versions that reply wrote, and an artifact it created disappears.
- **Asking about a part.** Selecting text in an artifact offers *Edit with …*. The request goes to the chat together with the selection, and the model changes only that part.
- **Finding them.** `artifact_list` lists what the clone wrote and searches inside with BM25 (the agent memory index, kind `artifact`), returning line numbers; `memory_search` finds them too. The library beside the chat lists every artifact, and the history the model sees names the artifacts each reply wrote.
- **Showing them.** An artifact opens beside the chat the moment the model starts writing it and fills in as it is written: tool calls stream into the message as they are generated (Claude Code runs with fine-grained tool streaming, and OpenAI-compatible providers stream tool arguments), and the partial input is parsed as it arrives. Documents render as Markdown, code with line numbers and syntax highlighting (Shiki, in a Web Worker), SVG as an image and HTML in a sandboxed frame where scripts don't run. Each artifact can be copied or saved as a file. Codex reports a tool call only once it is complete, so there the artifact appears when it is written.
- **Who sees them.** Artifacts follow the agent memory's privacy: one written in a conversation tied to a person is visible to the clone only while it talks with that person. Deleting the conversation keeps its artifacts. MCP clients get the same tools. An OpenAI-compatible API client only receives the answer, so there the clone writes everything into its reply and the artifact tools are not offered.

## Drawings

When image generation is on (**Chat settings → Generation**, off by default), the clone can draw. Turning it on shows the download size and where it will run, then downloads the model and installs the image engine; turning it off only disables drawing, and **Remove model** deletes the files.

- **Model.** Z-Image-Turbo, a 4-bit bitsandbytes quantization (`unsloth/Z-Image-Turbo-unsloth-bnb-4bit`, pinned and mirrored), run with diffusers in the image engine (Python 3.12, installed with uv): 9 steps, no guidance, a seeded generator. On Apple Silicon it runs on the GPU (MPS); on Windows and Linux the CUDA build of PyTorch is installed when `nvidia-smi` finds an NVIDIA card, otherwise the CPU build. Intel Macs are not supported. The engine is loaded on the first drawing and unloaded after 5 idle minutes.
- **The `draw` tool.** Offered only while image generation is on and installed. The model writes an English prompt describing a hand-made artwork (it names the medium and surface, describes people and cultural objects explicitly, and paints a realistic picture when someone asks for a photo), a title in the conversation's language, an orientation (`landscape` 1280×720, `portrait` 720×1280, `square` 1024×1024) and optionally who or what it depicts. There are no filters or negative prompts; only these instructions steer it. The clone may also draw in a proactive message, under the same cadence as writing first.
- **Visual memory.** Every drawing is a lossless PNG in `chat/drawings`, with a `drawings` row holding its prompt, seed, model and revision, size, steps, reason (`request` or `proactive`), conversation, message and the person it was drawn for. Drawings have their own index (`bs-drawings-…`) with a SigLIP 2 vector, so they never mix with the engram or with images people sent. `drawing_search` finds them by what they show and `drawing_view` shows them again; both are in the **Drawings** tool group and work even while generation is off.
- **Where they appear.** In the app under the message that made them and under **Archive → Made → Images**. Over the OpenAI-compatible API a signed Markdown image link is added at the end of the reply (see [HTTP API](http-api.md#get-v1filesidpng)); over MCP `draw` returns the image itself, and every drawing is the resource `blackshard://drawing/<id>`.

## The computer, tasks, triggers and helpers

The clone can work on the person's computer, carry work over time and decide how a conversation goes. Each part is a built-in tool group under **Chat settings → Tools**; the shell and screen groups are off until the person turns them on. These tools are offered only in the app's own conversations; the OpenAI-compatible API gets only `stay_silent`, and MCP clients get none of them.

- **Shell and files.** `shell_run` runs commands in a shell that stays open across calls (working directory and variables carry over), starting in a workspace folder the person chooses; output over 30,000 characters is cut in the middle, and commands stop after a timeout (120 seconds by default, up to 600). With `background: true` a command runs on its own instead, for servers, watchers and long jobs: `shell_output` reads what it printed so far and can wait for new output or the end, and `shell_stop` stops it and everything it started. Running commands are listed above the message box, with their live output a click away. `file_view`, `file_create`, `file_str_replace` and `file_insert` follow the same editing pattern as artifacts, sharing their code: lines are read by number, a replacement must match exactly once, and folders list two levels deep. `file_view` shows pictures as images and documents (PDF, Word, Excel and others) as their text. Edits keep a file's line endings and byte-order mark, and refuse files in older text encodings instead of re-encoding them. Deleting and moving files happens in the shell.
- **Going back.** Before the file tools change a file, its earlier content is kept as a checkpoint for that conversation. Going back to one of the person's messages can undo the conversation, the file changes made after it, or both; writing a reply again offers to put changed files back first. Changes made with shell commands can't be tracked this way.
- **Permissions.** Three modes, as in current coding agents: *Ask every time* (every command, every file change and reading files outside the workspace wait for the person), *Free in the workspace* (the default: commands run without asking in a sandbox that may only write to the workspace and temporary folders, with network off unless the person allows it; reading is free, and changing anything outside the workspace asks) and *Full access* (no questions, no sandbox). The sandbox is Seatbelt on macOS and bubblewrap on Linux; where neither exists, commands ask. A request shows the exact command or path, which helper asks if a helper does, with *Allow*, *Always allow in this chat*, *Deny* and, where it makes sense, *Always allow* with a suggested pattern such as `git log *`. Lasting rules are listed under the shell tools and can be added or removed there; every part of a command (`&&`, `;`, `|`, `$(…)`) must match a rule. Requests wait as long as needed (the model backends' tool timeouts are raised and an idle turn is not ended while a tool waits) and end when the person stops the turn.
- **The screen.** `computer` takes screenshots and uses the mouse and keyboard with Anthropic's `computer_20251124` action set: `screenshot`, `zoom`, `cursor_position`, `mouse_move`, `left_click`, `right_click`, `middle_click`, `double_click`, `triple_click`, `left_click_drag`, `left_mouse_down`, `left_mouse_up`, `type`, `key`, `hold_key`, `scroll` and `wait`. Screenshots of the main display are scaled to at most 1568 pixels on the long side and 1.15 megapixels, coordinates are mapped back to the screen, and every action returns a fresh screenshot. Seeing the screen asks once per conversation; clicking or typing asks separately for each app (the app under the pointer, or the focused one for typing), unless the app is on the list of apps allowed without asking. Password managers and banking, investing and crypto apps are blocked by default, and the person can edit that list. A live thumbnail with a stop button shows while it works, and on macOS it needs the Screen Recording and Accessibility permissions, which the tool card requests.
- **Tasks.** `task_create`, `task_update` and `task_list` keep promises and longer goals across conversations, with a status (open, in progress, done, cancelled), an optional due date and a history of notes. Open tasks are listed in the prompt of every conversation, and they follow the same per-person privacy as agent memory. The tasks of a conversation show live in a panel above the message box, where they can be ticked off; the **Tasks** page lists them all.
- **Triggers.** `trigger_create`, `trigger_update`, `trigger_list` and `trigger_delete` set up and change work that starts a conversation by itself: once at a local time, on a cron schedule, when a program calls the trigger's web address (`POST /hooks/{token}` on the API server, the body becoming the event) or when files change in a folder. Each trigger has a conversation of its own; the run's message says which trigger sent it and why, and the person is notified when it finishes or fails. Triggers run while BlackShard is open and someone is signed in; a run missed while it was closed happens once on the next start, and the missed times of the last seven days are recorded as skipped. A run is skipped if the previous one is still going. The **Tasks** page lists triggers with their next run and a history of every run, and can set them up, edit, pause, run or delete them.
- **Helpers.** `agent_run` works on independent parts of a job at the same time: each part runs as a separate turn of the same model with the clone's own prompt and tools (except the screen, asking questions and starting more helpers), its own shell and no conversation history. By default helpers work in the background: the turn ends, and when all of them finish their reports arrive in the conversation and the clone continues from them. `agent_wait` waits for the reports within the turn and `agent_stop` stops one helper or all. Each helper's steps are saved; the person can open them live, stop a helper, or send it a note while it works, and it carries on with the note in mind.

## How a conversation goes

These are part of the **Conversation** tool group, on by default.

- **Asking with choices.** `ask_user` asks one to four questions, each with two to four fixed choices, when an answer is one of a few clear options; the person can always write their own answer instead. Several questions appear as tabs with a review step, single-choice options can carry a preview, and the turn waits for the answers as it does for a permission request. It is offered only where the person is present: in the app's conversations, not to helpers, the API or MCP.
- **Saying nothing.** `stay_silent` lets the clone leave a message unanswered, as the person might in real life; when to do so is left entirely to the persona. The reply then holds no words: the conversation shows that the clone stayed silent, the API returns empty content, and later turns and summaries see the silence.
- **Writing first.** When the person turns it on (**Tasks** page or by asking in a conversation, which uses `proactive_update`), the clone thinks things over on its own at the interval the person sets (a number of minutes, hours, days, weeks or months) outside quiet hours. It looks at its open tasks, recent conversations and dates that matter, and sends a message with `reach_out` only when it would really write to them; otherwise it calls `stay_silent` and nothing is left behind. It does this for the unnamed user and, separately and privately, for up to three people it talked with in the last week or has open tasks for. Messages it sends this way appear in a conversation of their own for each person, with a notification.
- **Sources.** When the clone tells what it read on the web, the words that name the place are linked to the page; such links show as source chips, and the reply lists the pages it opened.
- **Notifications.** The person chooses in **Account → Notifications** whether to be notified when the clone waits for them, when triggers finish, fail or are skipped, when it writes first, and when helpers finish.

## A chat turn

```mermaid
sequenceDiagram
    participant UI as Interface
    participant Core as Rust core
    participant P as Provider (Claude Code, Codex or gateway)
    participant T as Tools (memory, agent memory, photos, documents, web, MCP)
    UI->>Core: chat_send(session, text, attachments)
    Core->>Core: render the system prompt for the user's language
    Core->>P: start the turn with prompt, history and tools
    loop While the model needs to look things up
        P->>T: search memory, view photos, read documents, search the web
        T-->>P: results (marked as untrusted data where relevant)
        Core-->>UI: chat://message (research trace updates)
    end
    P-->>Core: streamed answer
    Core-->>UI: chat://message (text as it streams)
    Core->>Core: save the message, update the title and usage
```

- **System prompt.** `src-tauri/prompts/system.<language>.md` defines who the clone is, how it remembers (by searching, never by guessing), how to talk about what it finds, and how to treat untrusted content. It is filled in with the user's name, birth date, age, the user's index names and, once Engrave has finished, the identity card. Who the clone is talking with and the latest summaries of its other conversations come after the summary of what the memory holds. Everything that changes between turns stays out of the stable part so providers can cache it: the summary of what the memory holds closes the prompt, and the current date, time and time zone travel in the hidden note sent with each message.
- **Providers.** Claude and ChatGPT subscriptions run through the official Claude Code and Codex command-line clients; API keys and local models go through the Bifrost gateway, with the core running the tool loop. The user picks the model, reasoning effort, context size and turn limit.
- **Tools.** Memory search through the OpenSearch MCP bridge (read-only, limited to the user's own indices), photo search and viewing, the agent memory tools, documents and images people showed the clone, web search and page reading, and the user's own MCP servers. The most parallel queries the clone makes on its first search (it decides how many the question needs) and how many results it reads are settings.
- **Language.** The clone speaks the user's language and switches when the other person writes in another one.
- **Speaking.** With read-aloud on, each answer is spoken with the voice clone, and the face clone can lip-sync it.

## Related documents

- [Architecture](architecture.md)
- [Data model](data-model.md#the-memory-index)
- [Security](security.md#untrusted-content-and-the-digital-clone)
