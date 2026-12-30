# BlackShard documentation

[Türkçe](../tr/README.md) · English

This is the technical documentation for BlackShard. To install and use the app, start with the [README](../../README.md).

| Document | What it covers |
|---|---|
| [Architecture](architecture.md) | How the interface, the Rust core and the helper processes fit together, and where the code lives. |
| [IPC API](ipc-api.md) | How the interface calls the core, error codes, events, and how to add a command. The full specification is [`openapi.yaml`](../api/openapi.yaml). |
| [Data model](data-model.md) | The data folder, both databases, files on disk and the memory index. |
| [OpenAI-compatible API and MCP](http-api.md) | Opening the digital clone to other apps and AI tools: endpoints, parameters, MCP modes, keys with validity and limits, errors and security. |
| [AI pipeline](ai-pipeline.md) | Every model, the experience pipeline, the memory index and how a chat turn works. |
| [Engram format](engram-format.md) | The encrypted `.blackshard` export file, byte by byte. |
| [Obsidian Collective](collective.md) | Cloud Sync, credits and credit keys, earnings and withdrawals, opening and downloading a copy, recovery, Specters, the Discovery Index, conversations, ratings, the phone connection, organizations' own servers, the requests the app sends and the terms it asks you to accept. |
| [BlackShard Mobile](mobile.md) | The phone app: installing it on iPhone and Android, pairing, Local and Managed and what Managed costs, what works on the phone, notifications, security, versions and license, limits and troubleshooting. |
| [Updates](updates.md) | How the app finds, verifies and installs a new version, which installations update themselves, the organization variables `BLACKSHARD_UPDATES` and `BLACKSHARD_UPDATE_URL`, and how releases publish `latest.json`. |
| [Security](security.md) | Threat model, passwords and secrets, the IPC surface, untrusted content, reporting vulnerabilities. |
| [Internationalization](internationalization.md) | How translation works in the interface and the core, and how to add a language. |
| [Development](development.md) | Setup, the browser preview, conventions, checks, test data and releases. |
| [Contributing](contributing.md) | How to report issues and send pull requests. |

Engram World, the home where the digital clone lives and works, is a separate app in [`world/`](../../world/README.md) with its own [documentation](../../world/docs/en/README.md).
