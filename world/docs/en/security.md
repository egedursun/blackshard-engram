# Security

[Türkçe](../tr/security.md) · English

Engram World sees what BlackShard reports about the engram's work: tool inputs and results, which can contain private memory, and the conversations you have in the world. This page describes what World protects against, how, and where the limits are. To report a vulnerability, see [Reporting a vulnerability](#reporting-a-vulnerability).

## Principles

- **On this computer.** The server listens on `127.0.0.1` by default and talks only to BlackShard. Its records stay in its own database in the data folder.
- **No model, no memory of its own.** World never runs a model and keeps no persona or real memory. Every answer is a request to BlackShard with the signed-in person's own key, under that key's limits and BlackShard's permissions.
- **Each world is its own.** Everyone who signs in with their own key gets their own world. Queries are scoped to the signed-in world, so one person's activity log and chat history never return another's records.
- **Nothing content-bearing in the log.** Logs record events, ids and numbers, never message text, tool results or keys.
- **Fail closed.** An unknown origin, an unknown hook caller, a database made by a newer World, a feed that isn't World's own and an update with a bad signature are refused.

## Threat model

| In scope | Out of scope |
|---|---|
| A web page in a browser on the same computer trying to read or drive the local server | An attacker with administrator access to the computer or your operating-system account |
| Another person on the same computer reaching someone else's world through the server | Malware already running on the computer |
| A process on the computer pretending to be BlackShard and sending hooks | Weaknesses in BlackShard or in the chat provider you chose there |
| Oversized, malformed or flooding input to the HTTP API, the WebSocket or the hooks | Physical access to an unlocked, signed-in session |
| A tampered update package or update feed | Someone who already has your BlackShard API key |

## Signing in and keys

- **No passwords.** You sign in with a BlackShard API key, which you make in BlackShard's Chat settings → API & MCP → Keys. Your BlackShard profile password is never asked for.
- **Checked by BlackShard.** The server checks each key with BlackShard (`GET /v1/models`) at sign-in, and BlackShard checks it again on every request World makes with it. An expired, revoked or moved key is refused, and the sign-in says why.
- **Stored sealed.** Keys are kept so the engram can wake and work while no screen is open. Each is sealed with AES-256-GCM (a 12-byte random nonce per seal) under a 32-byte master key, and looked up by its SHA-256 hash.
- **The master key.** Release builds keep it in the system keychain (service "Engram World", one entry per data folder). Local builds are unsigned and never touch the keychain: they keep it in `master.key` (mode 0600) in the data folder, and so does a release build on Linux without a Secret Service. World never makes a new master key over sealed data; if the keychain entry is lost, it stops and says so instead of losing your keys silently.
- **On your screen.** The desktop app remembers your key per connection in the keychain, or, in local builds and on Linux without a Secret Service, in `screen-keys.json` (sealed with the master key, mode 0600), and signs you in quietly next time. While the connection's BlackShard profile is signed out the key is kept: the sign-in screen says so and signs you in by itself within seconds of the profile opening. A browser keeps it for the session only.
- **Rate limit.** Five failed sign-ins within 60 seconds from one address are refused with `429`.

## Sessions and the local server

- **The cookie.** A successful sign-in sets `engram_world`: `HttpOnly`, `SameSite=Strict`, and `Secure` under TLS. Sessions live in memory: a restart ends them all, and a session ends after 7 days without use.
- **Origin and host checks.** Every `/api` route and the WebSocket refuse an `Origin` other than the server's own, and, without TLS, a `Host` other than a loopback name on the same port. This stops other web pages from using your signed-in browser against the server and defeats DNS rebinding. No CORS headers are sent.
- **Listening.** The desktop app always binds `127.0.0.1`. The standalone server binds another address only with a TLS certificate and key (`--tls-cert`, `--tls-key`). Reaching World from another computer is something you set up yourself, with your own network and certificate.
- **Connection limits.** At most 512 connections at once; a request header must arrive within 15 seconds; a TLS handshake within 10.

## The setup API

Adding, changing or removing connections needs three things at once: a request from this computer (loopback), the admin token in the `x-engram-world-admin` header, and the origin check. The token is 64 hexadecimal characters in `admin.token` (mode 0600) in the data folder, compared in constant time. The desktop app hands it only to its own window; a browser tab never has it.

## The hooks

- BlackShard reports job and tool steps to World's `/mcp` endpoint with a per-connection secret, sent as `Authorization: Bearer <secret>`. World keeps only the secret's SHA-256 hash. A caller without it gets `401` and a log note.
- `/mcp` refuses any request that carries an `Origin` header, so a browser can't call it.
- The secret is shown once, when the connection is made or renewed. Renewing it stops the old one at once.
- Events are idempotent: an event replayed with the same id gets the stored answer instead of acting twice.
- Only `hook_tool_start` may hold BlackShard while the body walks. The other hooks are answered within a second, or get an empty answer, so World can never stall BlackShard's jobs.
- World's own chats, wakes and robot reports may not use BlackShard's reaching-out tools, and robots may not change the waking settings.

## Input limits

| Input | Limit |
|---|---|
| API request body | 1 MiB |
| Attachment | 45 MiB each, 10 per message |
| Dictation recording | 25 MiB, 120 seconds |
| MCP request | 64 MiB |
| WebSocket frame | 4 MiB |
| Message | 200,000 characters |
| Conversation name | 200 characters |
| Connection name | 60 characters |
| API key | 4096 characters |
| Engram photo | 2 MiB, JPEG, PNG or WebP by its first bytes |
| Streamed answer | 8 MiB per line, 32 MiB in all; it ends if no stream opens within 120 seconds or it stalls for 60 |

Your screen converts photos when needed (HEIC, TIFF, AVIF and BMP) and scales large ones down before they are uploaded, and the server checks every upload's type by its first bytes. A per-world cap on stored files guards against runaway use.

## Data at rest

- **The data folder** (`engram-world` in the application data folder) is created for your user only (0700), and its files are 0600.
- **The database** is SQLite in WAL mode. Message texts are compressed, not encrypted; the folder's permissions protect them, as with BlackShard's own data. API keys and secrets are sealed or hashed as described above.
- **Backups.** A daily `VACUUM INTO` copy (`world.db.daily.bak`), and a copy before each migration (the last three are kept). They sit next to the database with the same permissions.
- **Newer data.** A database made by a newer World is refused and left untouched, so an older version can't damage it.
- **Deleting.** Deleting a conversation removes its attachments, the files in its replies and its summary. Clearing the activity log removes its records. Nothing here touches BlackShard's memory.

## What leaves the server

- **To BlackShard:** chats, wakes, summaries and robot reports, as requests with your key; and reads of the profile's name, birth date, gender, language and photo.
- **To your screen:** your own world only. The engram's photo is sent only to a screen signed in to that connection or to a trusted local caller, with a sandboxing CSP. The birth date never leaves the server; screens get only the age.
- **To the internet:** nothing from the server. The desktop app checks World's own update feed on GitHub in release builds.

## The desktop app

- **Fixed content security policy.** Scripts come only from the app itself; connections only to the app and the local server. The policy is in `world/desktop/tauri.conf.json`.
- **Links.** The world's own pages stay in the app. Other `http`, `https` and `mailto` links open in the system browser, and every other scheme is refused.
- **Narrow bridge.** The screen can call a small set of app commands (keys, notifications, the admin token, the language, start at login, bringing BlackShard to the front), and only from the app's own origins.
- **Downloads** go to the Downloads folder without overwriting anything.
- **Updates** are signed with World's own updater key and checked before they are installed; see [Updates and releases](updates.md).

## Reporting a vulnerability

Please report security problems privately, as described in the repository's [SECURITY.md](../../../SECURITY.md), not in a public issue. Include the World version (About Engram World shows it), what you did and what happened.
