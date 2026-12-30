# Engram World documentation

[Türkçe](../tr/README.md) · English

This is the documentation for Engram World, the home where a [BlackShard](../../../README.md) engram lives and works. To install and use it, start with the [README](../../README.md).

| Document | What it covers |
|---|---|
| [User guide](user-guide.md) | The house and its 25 rooms, the station around it and its five venues, the tablet outside, needs, pastimes, waking and cryo, seasons, robots, maintenance drones and mop robots, the chat and its approval cards, games with you, looks and the wardrobe, music and sound, and settings. |
| [Architecture](architecture.md) | How the world server, the screen and the desktop app fit together with BlackShard, how a tool step becomes a walk, and where the code lives. |
| [Chores and robot hand-offs](chores.md) | The states of a chore and of a robot hand-off, what moves each one, the reminders and the takeover by an idle robot, and the test behind every move. |
| [HTTP API and protocol](http-api.md) | The screen and setup endpoints, the WebSocket messages, the hooks and world tools BlackShard calls, and what World calls in BlackShard. |
| [Security](security.md) | Threat model, keys and sessions, the origin checks, the hooks, input limits, data at rest, reporting vulnerabilities. |
| [Updates and releases](updates.md) | Versions and the one source of truth, the changelog, publishing a release, the update feed, what the app does, and the licenses in each release. |
| [Development](development.md) | Setup, running beside BlackShard, ports and folders, checks and tests, conventions, and the internal documents for contributors. |

Release history is in [`world/CHANGELOG.md`](../../CHANGELOG.md), and the licenses of everything World ships are in [`world/desktop/THIRD_PARTY_NOTICES.md`](../../desktop/THIRD_PARTY_NOTICES.md).
