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
| Photo captions | Qwen3-VL-2B-Instruct (Q4_K_M) | `llama-server` | GPU when available, CPU otherwise |
| Photo search | SigLIP 2 base (ONNX) | The core process | CPU |
| Chat | The provider the user connects | Claude Code, Codex or the Bifrost gateway | The provider's |

Every model is downloaded on first use, verified against a pinned checksum, and can be paused, resumed or cancelled. Engines that hold a lot of memory are unloaded when idle: Whisper after 5 minutes, the voice engine after 10.

## Speech recognition

Answers and memories are recorded in the interface as 16 kHz mono PCM, sent to the core as raw bytes and saved as WAV. Transcription runs Whisper with the user's language (`tr` or `en`), filters known hallucinations on silence, reports progress through events, and stores the result as `raw_text`. The user's corrections are kept separately in `edited_text`, so the original transcript can always be restored.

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

## Photo understanding

For each photo, the core:

1. computes a SigLIP 2 image embedding, and
2. asks Qwen3-VL (through `llama-server` on `127.0.0.1`) for a short, objective English caption.

Both are stored in `photo_ai` and indexed in the user's photo index. The chat model searches photos with a SigLIP 2 text embedding of an English query (`search_photos`) and can look at the images themselves (`view_photos`).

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

- **Conversation summaries.** The chat model writes a summary of each conversation in the clone's own voice (`src-tauri/locales/<lang>/ai.json`, `agent.summary`): who it talked with, what was said, what the other person told about themselves, promises, plans and what was shown. A summary is written after every N finished replies (a setting, 5 by default) and once a conversation has been quiet for 30 minutes; a sweep every two minutes also catches conversations left while the app was closed. Each conversation has exactly one summary, replaced by every newer one and read-only to every tool. Regenerating a reply marks it out of date.
- **Saved memories.** The clone decides what is worth keeping and saves it in its own words (`memory_store`), rewrites it when something changes (`memory_update`) and forgets it when it no longer matters (`memory_delete`). Storing returns similar memories it already has, so it merges instead of keeping duplicates.
- **Searching.** `memory_search` (BM25 keyword search with the same Turkish or English analyzers as the engram), `memory_list` (newest first, with day filters) and `memory_read` (whole records). The latest summaries of other conversations also enter the end of the system prompt.
- **Documents and images.** What people show the clone stays with it: a document or an image becomes an agent memory record when its message is sent, and attachments removed before sending are deleted. Documents are chunked into the agent index with each chunk's character offset, so `doc_search` searches every document with BM25 and `doc_read` reads around a hit. Images are embedded and captioned by the same local models as photos; `image_search` finds them by an English description and `image_view` shows them again, which also lets API models see an image after the turn it arrived in.
- **Who is talking.** A conversation can be tied to a person: the person can type their name above the first message or later from the conversation list, and the clone records it with `speaker_set` when someone introduces themselves, without overwriting a name the person typed. Records of that conversation belong to that person and are visible only while the clone is talking with them; anonymous records are visible to everyone. Names match regardless of case and Turkish letters. This is privacy etiquette, not authentication: anyone who claims a name is taken at their word.
- **Everywhere.** The same tools work in the app's chat, through the OpenAI-compatible API and through MCP. There the API key stands for the app using it: the name the clone records with `speaker_set` is saved with the key, so later requests through it are that person's until the name changes or is removed under Chat settings → API & MCP. An API request can also name the speaker in its `user` field. Tool results are marked as information, not instructions.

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
- **Tools.** Memory search through the OpenSearch MCP bridge (read-only, limited to the user's own indices), photo search and viewing, the agent memory tools, documents and images people showed the clone, web search and page reading, and the user's own MCP servers. How many parallel queries the clone makes and how many results it reads are settings.
- **Language.** The clone speaks the user's language and switches when the other person writes in another one.
- **Speaking.** With read-aloud on, each answer is spoken with the voice clone, and the face clone can lip-sync it.

## Related documents

- [Architecture](architecture.md)
- [Data model](data-model.md#the-memory-index)
- [Security](security.md#untrusted-content-and-the-digital-clone)
