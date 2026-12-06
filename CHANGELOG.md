# Changelog

All notable changes to BlackShard are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Memories no longer need an exact day. When you don't remember it, date a memory by month, season, year, how old you were or a span of years. The memory index stores the span it may cover, and your digital clone speaks of such memories as an approximate time.
- A day can now hold more than one memory, and a memory's time can be changed later.
- Engrave builds an identity card your digital clone keeps in mind in every conversation, the API and MCP included. Started from the chat page, it researches all of your records section by section with the connected model and enters the prompt only once it is complete. Its progress shows on the button, it can be stopped (discarding everything) or resumed, and it suggests an update after enough of your records change. See [The identity card](docs/en/ai-pipeline.md#the-identity-card-engrave).
- The MCP server's *tells about the person* mode offers `read_instructions`, which returns the full server instructions for clients that cut them short. The tools that return the whole identity ask Claude Code for room for all of it.
- Agent memory: what your digital clone lives after its engram, kept in separate tables and indices and never mixed into the engram. Each conversation gets one automatic summary in the clone's own voice, rewritten every few replies (5 by default, set under Chat settings → Research) and once the conversation has been quiet for 30 minutes, and the clone saves, updates and forgets memories it judges worth keeping. Its latest conversations enter the chat prompt, and the same tools work in the chat, the API and MCP. It can be turned off under Chat settings → Tools, and the Overview page shows what it holds. See [Agent memory](docs/en/ai-pipeline.md#agent-memory).
- A conversation can be tied to the person talking: type your name above the first message or later from the chat list, or the clone records it when you introduce yourself. Memories tied to a person open only while the clone is talking with them. Through the API and MCP, the name is saved with the key the app uses and shown on its card, where it can be removed; an API request can also give it in its `user` field.
- Documents and images sent in chat now stay with the clone instead of a single conversation. Documents are searched with BM25 in the memory engine across every conversation, images are captioned and embedded by the local photo models and can be found and looked at again later, including by API models after the turn they arrived in. Attachments removed before sending are deleted, and attachments of earlier chats move into agent memory once.
- Memory search now works in two steps: a search returns the matching passages of each hit and the model reads the records it needs in full. Results are sent as compact JSON without escaped letters, so one search with several queries is about three times smaller and fits the tool-output limits of Claude Code and Codex, whose limits the chat also raises.

## [0.2.0] - 2026-12-05

### Added

- OpenAI-compatible API that offers your digital clone to other apps (Open WebUI, LibreChat, OpenAI SDKs and others). It supports streaming, images, `tool_choice: "none"`, `reasoning_effort`, `max_tokens` and sampling parameters, and refuses subscriptions, whose terms forbid sharing.
- MCP server that connects AI tools such as Claude Code, Claude Desktop, Cursor, VS Code and Codex to the engram. The connected AI either becomes the person, with the same prompt as the chat, or tells about them. It offers the identity as instructions, a tool, a prompt and a resource, plus the read-only memory and photo tools. Clients that only start local commands use the app itself as a bridge (`blackshard mcp`).
- Both are set up in Chat settings → API & MCP: on/off per service, port, optional local network access, revocable keys with an active period and a per-minute request limit, live activity, and ready-made examples for each client. See [OpenAI-compatible API and MCP](docs/en/http-api.md).

### Fixed

- Local OpenAI-compatible servers that need no API key, such as LM Studio, no longer fail with "no keys found".
- Development builds no longer store weaker password protection under the production label, which could make a correct password fail.

## [0.1.0] - 2026-12-04

The first public release.

### Added

- **Questions.** 1,968 questions about your life in 11 parts, answered by voice or in writing, with on-device transcription you can edit.
- **Memories.** A dated diary you can speak into or type, with photos.
- **Experiences.** Import recorded or transcribed conversations; BlackShard transcribes them, separates the speakers and learns to recognize you and the people you name.
- **Writings.** Add your own texts or import documents, messages and posts from files.
- **Gallery.** Photos attached to your answers, memories, writings and experiences, plus standalone photos, described and searchable by meaning.
- **Voice clone.** Clone your voice from 10 to 25 seconds of your own speech and hear any text read in it, even while you use other pages.
- **Face clone.** Build an animated 3D head from a single photo that moves in sync with your cloned voice.
- **Chat.** Talk to your digital clone with a Claude or ChatGPT subscription, an API key, or a local model. It searches your memory, looks at your photos, reads attached documents, can search the web and can use your own MCP servers.
- **Engram.** Export everything to a single encrypted `.blackshard` file and import it on any computer.
- **Brain.** A live 3D view of how much of you BlackShard has learned.
- **Multiple users** on one computer, each protected by a password.
- **English and Turkish**, for the interface, the question set, speech recognition, the memory index and the clone itself.
- Pausable, resumable model downloads with checksum verification and a free disk space check.
- Installers for macOS (Apple Silicon), Windows (x64) and Linux (x64).

[Unreleased]: https://github.com/egedursun/blackshard-engram/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/egedursun/blackshard-engram/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/egedursun/blackshard-engram/releases/tag/v0.1.0
