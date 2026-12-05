# Changelog

All notable changes to BlackShard are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
