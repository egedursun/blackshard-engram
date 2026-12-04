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

The status (installing, starting, syncing, ready, failed) and counts are shown on the Overview page and in the navigation.

## A chat turn

```mermaid
sequenceDiagram
    participant UI as Interface
    participant Core as Rust core
    participant P as Provider (Claude Code, Codex or gateway)
    participant T as Tools (memory, photos, documents, web, MCP)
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

- **System prompt.** `src-tauri/prompts/system.<language>.md` defines who the clone is, how it remembers (by searching, never by guessing), how to talk about what it finds, and how to treat untrusted content. It is filled in with the user's name, birth date, age, the current date and time zone, a summary of what the memory holds, and the user's index names.
- **Providers.** Claude and ChatGPT subscriptions run through the official Claude Code and Codex command-line clients; API keys and local models go through the Bifrost gateway, with the core running the tool loop. The user picks the model, reasoning effort, context size and turn limit.
- **Tools.** Memory search through the OpenSearch MCP bridge (read-only, limited to the user's own indices), photo search and viewing, reading attached documents, web search and page reading, and the user's own MCP servers. How many parallel queries the clone makes and how many results it reads are settings.
- **Language.** The clone speaks the user's language and switches when the other person writes in another one.
- **Speaking.** With read-aloud on, each answer is spoken with the voice clone, and the face clone can lip-sync it.

## Related documents

- [Architecture](architecture.md)
- [Data model](data-model.md#the-memory-index)
- [Security](security.md#untrusted-content-and-the-digital-clone)
