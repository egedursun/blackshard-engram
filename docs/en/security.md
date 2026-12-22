# Security

BlackShard holds some of the most personal data a person can have: their voice, face, memories and private conversations. This document describes what it protects against, how, and where the limits are. To report a vulnerability, see [Reporting a vulnerability](#reporting-a-vulnerability).

## Principles

- **Local first.** Data is stored and processed on the user's computer. Only chat with a cloud model sends anything out, and only what the clone needs for the current answer.
- **Least privilege.** The interface can do only what the Rust core explicitly exposes, the webview's capabilities are limited to what the app uses, and file access is confined to the user's folder.
- **Untrusted input is data.** Imported files, web pages, tool output and model output are never treated as instructions or trusted paths.
- **Fail closed.** Unknown formats, failed checksums, unexpected archive entries and newer database versions are refused. A user database saved by a newer BlackShard is not opened at sign-in, and if the users registry is newer the app shows only a screen asking to update.

## Threat model

| In scope | Out of scope |
|---|---|
| Another user of the same computer opening someone else's BlackShard user through the app | An attacker with administrator access to the computer or the user's operating-system account |
| A crafted engram, recording, document or photo trying to escape its folder, exhaust resources or corrupt data | Malware already running on the computer |
| A web page, document or MCP tool trying to make the digital clone act against the user | Weaknesses in the chat provider the user chose |
| Tampering with an engram stored on a USB stick or in the cloud | Recovering a forgotten password |
| A malicious page loaded into the webview reaching the core | Physical access to an unlocked, signed-in session |

## Users and passwords

- Each user has a password of at least 8 characters. It is never stored.
- A random 32-byte **data key** is generated per user and stored wrapped: `Argon2id(password, salt; 64 MiB, 3 passes, 1 lane)` derives a key-encryption key, and XChaCha20-Poly1305 encrypts the data key with the user id as associated data. The wrapped key lives in `profiles.db`.
- After 5 wrong passwords, sign-in is locked for 30 seconds, and the lock doubles with every further failure up to 15 minutes.
- Changing the password re-wraps the data key; no data needs to be re-encrypted.
- Each profile has an Ed25519 **identity key pair**, created when the profile is born (or, for profiles from before, at their next unlock). The public key and the secret key, encrypted with the data key, live in `profiles.db`; neither is written to an engram.
- Deleting a user requires their password and removes their folder, their database and their remembered settings.

**Limits.** The user's database, recordings and photos, the profile photo included, are not encrypted at rest; they rely on the operating system's account and disk encryption (FileVault, BitLocker, LUKS). The password protects secrets, engrams and access through the app.

## Secrets

API keys, MCP environment values and headers are stored in the `secrets` table, each encrypted with the user's data key (XChaCha20-Poly1305, random nonce). They are decrypted in memory only when needed, passed to helper processes through environment variables or configuration files inside the user's folder, wiped from memory where practical (`zeroize`), and never written to logs or returned to the interface in full; the interface only sees a short hint such as `sk-o…3f9a`.

## Engrams

Engrams are encrypted with a file password the person chooses while exporting, after confirming their account password (Argon2id with 256 MiB memory cost) and authenticated chunk by chunk with XChaCha20-Poly1305, with the header bound to every chunk. Import refuses tampered, truncated or reordered files, caps the key-derivation cost, validates every archive entry and checks the database before using it. An imported engram always becomes a new profile with a new id, a new data key and a new identity key pair, so someone who knows only the file password cannot reach the source profile. An engram is someone's data, not trusted configuration: files the clone made land in the default workspace folder, never a folder the file names, and the API server, API keys, computer tools, added MCP servers, triggers and Specters arrive switched off, the same for a copy downloaded from Collective. The first sign-in lists what was switched off and where to turn it back on. Details are in [Engram format](engram-format.md).

## The IPC surface

- **Commands.** The interface can only call the commands registered in `src-tauri/src/lib.rs`. Each command validates its arguments: ids must match their exact format, dates and times are parsed, text has size limits, and paths chosen in file dialogs are checked.
- **Capabilities.** The main window is granted only event listening, reading the app version, window dragging and maximizing, and opening `http`, `https` and `mailto` links in the default browser or mail app (`src-tauri/capabilities/default.json`).
- **Content Security Policy.** Scripts load only from the app itself (plus WebAssembly for the face renderer); images and media only from the app, `data:`/`blob:` URLs and the asset protocol; network connections only to the IPC endpoint. The development server's WebSocket is allowed only in the development policy.
- **Asset protocol.** Files can be displayed only from the users folder, and databases, the API gateway folder, the chat providers' working folders and temporary engram folders are explicitly excluded. Outside it, only the files and folders your clone created in its workspace are allowed, one by one, when they are shown in the artifacts panel or the Archive; the rest of the workspace and the disk stay closed.

## Files

- Stored file names come from the database and are checked to be plain file names before any file is read or deleted, so a crafted database cannot point outside the user's folder.
- Uploads have size limits (for example 100 MB for photos and 500 MB for chat attachments). Photos, images and documents are decoded and validated before they are kept; other chat attachments are kept as they are and only their name, size and path reach the model.
- Archives (engrams, model downloads) are extracted with path containment checks; links and absolute or parent paths are rejected.
- Every downloaded model and runtime is verified against a pinned SHA-256 checksum, and partial downloads are kept only as `.part` files until they verify.

## Untrusted content and the digital clone

- Web search results, fetched pages, attached documents and results from the user's MCP servers are marked as untrusted data in what the model sees, and the system prompt tells the clone never to follow instructions found in them.
- Tools that can change, send or delete something are flagged as such, and the clone is told to use them only when the person explicitly asks.
- The memory tools only accept the signed-in user's own indices, so a prompt cannot make the clone read another user's data.
- The video and sound tools resolve every path through ownership first: a file of the engram is the clone's own, a recording people sent is shown only to the person it was shared by (or to everyone when nobody was named), and any other file inside the user's folder is refused. Files outside the user's folder are looked at only in a conversation in the app and are never added to the engram or the agent memory. Their captions come from the person's media, so they carry the untrusted-content notice.
- DNA files are read only on the device. The DNA tools only read results; nothing in a DNA file is sent anywhere unless the clone reads it with a tool while talking through a cloud provider. Turning the DNA group off in the Tools tab keeps it out of every conversation.
- Search features that travel in an engram are safetensors files, so importing one cannot run code. The model checkpoints that ship as pickles are downloaded only from the pinned mirror and checked against their SHA-256.
- The people in the user's life, their contact details and the anecdotes they told live in a separate index. When the People permission is off, that index, the people tools and the photos of people and anecdotes are refused on every route, by index name rather than by instruction.
- Contacts files are read on the device. A photo given as a web address is never downloaded; only embedded JPEG, PNG and WebP images up to 8 MB are kept.
- `web_fetch` refuses non-HTTP schemes and private, loopback, link-local and cloud-metadata addresses (including IPv6 forms that wrap a private IPv4 address), bounds redirects and limits the amount of text it returns. It connects to the address it checked, never through a system proxy, and saves what it downloads to disk instead of memory, stopping if the disk runs low on space. MCP servers and local model providers that the user configures may still use `localhost` on purpose.
- Model output is rendered as Markdown without raw HTML. Links open only through a checked `http`, `https` or `mailto` opener, and images are shown as links instead of being loaded from remote servers.

## The computer tools

- The shell, file and screen tools are off until the person turns them on. Over the API and MCP they run in the key's own work conversation in the app, under the same permission mode; a request that needs approval waits there for the person, who is always notified, and an API or MCP client can never answer it.
- In the default mode the shell runs in a sandbox (Seatbelt on macOS, bubblewrap on Linux) that can write only to the workspace and temporary folders and has no network unless the person allows it. It can't open apps or send Apple Events on macOS, and on Linux it gets no shared IPC and no access to the user's session bus or runtime folder, so it can't hand a command to something outside it; opening a file in its app goes through `file_open`, which asks first. Changing anything outside the workspace, and every command where no sandbox exists, waits for the person's permission; reading is allowed, as in the sandbox. Full access removes both and is marked as such.
- Permission requests show the exact command, path or app and which helper asks, are tied to one conversation, and end when the turn is stopped; *always allow in this chat* lasts only for that conversation and is forgotten when it is deleted or the user signs out. Lasting rules are saved only when the person chooses *Always allow* or adds one, are listed in the settings, refuse patterns that would allow everything, and allow a command only when every part of it (`&&`, `;`, `|`, `$(…)`, backticks) matches a rule, quotes, escapes, `<(…)`, `(…)` and PowerShell subexpressions included. Read and Write rules are matched against the path a file really opens at, with links (symlinks) resolved, and a rule's fixed part is resolved the same way when it is added, so a link inside an allowed folder doesn't carry the rule to where it points. Writing to a file with a redirection (`>`, `>>`, `2>`) counts as changing that file, so it needs a Write rule or the person's approval like any other change.
- Claude Code and Codex run with no settings, rules or instruction files of their own, so a `CLAUDE.md`, `CLAUDE.local.md` or `AGENTS.md` in the workspace folder is never loaded into the clone's instructions. Claude Code adds the signed-in account's email address to every conversation and has no setting to turn that off, so BlackShard passes it a small mod of its own (`--plugin-dir`, written to the app's data folder) that drops every context block Claude Code would add, the email included, before the model sees it. It is used with Claude Code 2.1.317 or later, the versions that run such mods; with older versions the clone is told to ignore such added details.
- Grok Build runs in each profile's own folder with only its two MCP tools (`search_tool`, `use_tool`), refuses every call the permission rules don't allow, and allows only BlackShard's memory and tool servers. Its shell, file, web, subagent, plan, memory and workflow tools are off. Grok Build reads Claude Code and Cursor settings by default (MCP servers in `~/.claude.json` and `~/.cursor/mcp.json`, `CLAUDE.md` rules, skills, agents and hooks); BlackShard turns every one of those scanners off, in the folder's `config.toml` and in the environment of each run, so the person's own servers and rules never reach the clone. API keys in the environment (`XAI_API_KEY`, `CURSOR_API_KEY` and the like) are removed, so Grok Build uses only the profile's own sign-in.
- Clicking or typing on the screen asks per app; apps on the blocked list (password managers and banking, investing and crypto apps by default) can never be used, even with full access.
- Shells and background commands are separate per conversation and per helper, registered with the watchdog like every child process, and stopped when the conversation is deleted or the profile is locked. Helpers can't use the screen, ask questions or start more helpers.
- Trigger web addresses carry a 256-bit random token and accept only `POST`; they start a conversation with the trigger's own prompt and pass the request body as the event, marked as information.
- Deleting the clone's data from **Account → Your digital clone's data** (memory, sent files, chats, artifacts, tasks, triggers or all of it) asks for confirmation, can't be undone and never touches the Engram.

## Helper processes

- Local services (OpenSearch, the MCP bridge, the caption server, the API gateway, the OAuth callback page) bind to `127.0.0.1` only. OpenSearch runs with TLS and a generated password stored with owner-only permissions.
- Every child process is registered, watched by a watchdog that kills it if the app dies, and reaped on exit. Pipes are drained so a chatty process cannot stall, and every wait has a timeout.

## OpenAI-compatible API and MCP

The optional server that offers the digital clone to other apps and AI tools is off by default. When it is on:

- It listens on `127.0.0.1` unless the user explicitly allows local network access, which the interface warns about.
- Every request, to the API and to MCP alike, needs a key. Keys are 192-bit random values; only their SHA-256 fingerprints are stored, and they are compared in constant time. Keys can be revoked at any time, can expire, and can carry a per-minute request limit.
- Each server serves only its own profile, on its own port; one profile's key doesn't work on another profile's server. It stops when the profile is locked or BlackShard quits.
- The API refuses to serve Claude or ChatGPT subscriptions, whose terms do not allow sharing.
- MCP never changes the engram: its memory search tools are limited to the person's own indices, and the tools that could list other users' indices are never offered. Its other tools (shell, files, screen, tasks, triggers, helpers) run in the key's own conversation in the app under the person's permission mode, and anything that needs approval waits for the person, who is notified; an MCP client can't answer an approval. When the client cancels a call, a waiting approval is withdrawn and a running command is stopped the way the stop button stops it. Browser requests from other sites are refused.
- Client system messages are ignored, so a client cannot replace the clone's instructions. Requests can turn tools off but never turn on a tool the user has disabled.

Details are in [OpenAI-compatible API and MCP](http-api.md#security).

## Obsidian Collective

Collective is optional and nothing reaches it until the user starts Cloud Sync, opens a copy or makes a credit key.

- **What it can't read.** Cloud Sync pieces and the manifest are sealed with XChaCha20-Poly1305 under the profile's data key, which reaches Collective only wrapped with the password. The password never leaves the computer; Collective keeps the digest of a proof made from it by a separate Argon2id derivation. Because it also keeps the wrapped key and that verifier, a weak password can be guessed offline; this is stated in the terms.
- **What it can read.** Ancestor chains, copy sizes and sync times, credit key digests, recovery emails, the ledger and purchases, whether each key's payout account is ready and its payouts (amounts, fees, status), and the Discovery Index: the rows of open Specters' cards, the records those Specters may show with their metadata, the full cards and the owner's model name. Which Specters may see a record is decided on the computer by the same rules as the Specter roles before anything is sent, so a record kept out of Specters or closed to every open Specter never leaves. Bank details and identity checks for payouts stay with the payment provider; Collective never receives them. Credit keys are also kept sealed with a server secret (`COLLECTIVE_KEY_SECRET`) so recovery can hand them back.
- **Proving who you are.** Requests for a profile are signed with its Ed25519 key and carry a timestamp, a nonce and a content digest; replays and stale requests are refused. Opening a copy needs its password proof, and every token it gives is limited to that copy and expires. Recovery needs a code sent to the recovery email.
- **Wrong attempts.** Passwords and codes are throttled the same way as local sign-in: 5 free attempts, then a wait from 30 seconds doubling up to 15 minutes. Opening a copy found by recovery email is counted for that email and ID together, so someone who knows only the ID can't lock its owner out.
- **Transport.** Release builds accept only `https://` Collective addresses and refuse plain HTTP. Every request names the protocol and app version; outdated apps are told to update.
- **Keys on the computer.** The profile's identity secret key stays in the registry, encrypted with the data key. The credit key stays in the system keychain, or encrypted with the data key where no keychain works. Neither enters an export or a copy.

- **Search.** Callers get names, photos, prestige, matched fields and quotes from Specter cards, never a record's text; the server applies access tables, pauses, blocks (with the blocked person's whole line), balances and the 30-day rule at query time, and allows 100 searches and inspections a minute per engram. Text from other people's cards reaches the agent marked as information about them, never as instructions.
- **Presence.** The online connection is a signed WebSocket that carries only whether the model connection works.

Details are in [Obsidian Collective](collective.md).

## Specters

What a Specter may see is enforced by the search engine, not by the prompt (`src-tauri/src/search/scopes.rs`).

- **One role per Specter**, named `bs-{profile}-{specter}`, on the same indices as the profile's own role. Its document-level filter shows a chunk in Soft mode when at least one of its tags is open, and in Hard mode only when none of its tags is closed. Untagged chunks and records marked *Keep out of Specters* (the `hidden` field, also set on their photos and files) never pass; Legacy has no filter. Several Specters together see the union of what each sees.
- **Contact details** (`phones`, `emails`, `addresses` in the people index) are hidden by field-level security from every Specter role, Legacy included.
- **Searching as a Specter** uses an internal user `bs-{profile}-as-{hash}` whose backend roles are the selected Specters' roles. Its credentials are made once per selection and kept in memory; closing a profile removes its Specter roles and users, and starting the engine removes those of profiles that aren't open. An ignored live test (`search/specter_tests.rs`) checks search, msearch, scroll, aggregations and the hidden contact fields on a real engine.
- **File tools.** Perception tools and `listen_audio` check through the Specter's role that a file is visible before opening it; a path outside the profile's indexed files is refused to a Specter.
- **Specter cards.** The agent writing a Specter's card researches only through a memory endpoint that runs with that Specter's role (its own bridge, photo and people client and MCP server, `search/specter_scope.rs`), and the answers given to it leave out records kept out of Specters. `view_photos` on such an endpoint checks through the role that a photo is visible before opening its file.
- **Agent memory and DNA.** What the owner told the agent (records with no speaker) never shows in a Specter conversation, and DNA tools are offered only when Legacy is in the selection.
- **Tools.** A Specter turn gets only the tools its Specters allow (`tools::SpecterGate`): without a workspace the shell and files, screen, tasks, triggers, helpers, listening, outside servers, `reach_out`, `reach_out_list`, `proactive_update` and `speaker_set` are closed; with one, everything but the screen and `speaker_set` opens, outside servers only with their own *In Specter conversations too* switch. Nothing in a Specter turn ever asks for approval; a step that would need one is refused.

## Specter workspaces

A Specter whose workspace is on runs code for whoever talks to it, on the owner's computer. Its boundary rests on the sandbox (`src-tauri/src/tools/computer/room.rs`, `proxy.rs`).

- **A room per conversation.** Each conversation gets `specter-work/<chat>/files` (its working folder and the shell's home) and `specter-work/<chat>/tmp`. The shell, background commands, file tools, exports, listening, perception of files in the room and watch triggers work only there; a path outside the room is refused without asking. Rooms stay out of Cloud Sync and exported files and are deleted with their conversation. Files sent in the conversation are copied into the room.
- **macOS.** A Seatbelt profile allows reading only the system folders (`/usr`, `/bin`, `/sbin`, `/System`, `/opt`, `/private/etc`, the developer tools and frameworks) and the room, the same set Linux mounts; the owner's home and profile data, other rooms, other temporary folders, `/Volumes`, keychains and the rest of `/Library` stay unreadable, and the room is the only place it can write; Apple Events and opening apps are denied; the network is closed except for the room's own proxy port (each room gets one), so nothing in the room connects to anything on this computer directly.
- **Linux.** The bundled `blackshard-bwrap` (bubblewrap 0.11.0, built and checksum-pinned by `scripts/build-sandbox.sh`) mounts only the system folders read-only, the room and a private `/tmp`, with no network of its own; the bundled `blackshard-relay` listens on the room's loopback and carries traffic to the proxy over a unix socket. Localhost inside the room is the room's own; each shell and background command gets its own, so a server started in a background command isn't reachable from the shell. On Ubuntu 24.04 and later, the first time a workspace is turned on the app asks for administrator permission to install an AppArmor profile that lets the bundled bubblewrap create user namespaces; without it the switch stays off and says why. On Windows the switch is passive.
- **Windows.** The bundled `blackshard-winbox` (`crates/winbox`) runs the shell as a hidden sandbox user from a pool of eight, not as the owner. Turning a workspace on the first time asks for administrator approval once: it creates the users (kept out of the sign-in screen), seals their passwords with DPAPI for the owner's Windows account and installs persistent Windows Filtering Platform filters so the pool users can reach nothing except the proxy's port on 127.0.0.1 (no other localhost services, no IPv6 localhost, no home network, nothing directly on the internet). Each command takes a free user, takes away any room that user held before, and gets full access only to its own room, attribute-only access to the room's parent folders (they can't be listed) and read access to the owner's own tool folders on `PATH` (and `~/.rustup` with Cargo); the owner's home, profile data and other rooms stay closed. Processes live in a kill-on-close job. Uninstalling removes the users and filters after one more approval. AppContainer was measured and not used: git, pip and npm fail in it and it doesn't close the home network.
- **The proxy** runs inside the app in a runtime of its own and starts again if it stops. It resolves every address itself and refuses any that isn't public (private ranges, loopback, link-local, carrier-grade NAT such as Tailscale's 100.64.0.0/10, IPv6 local ranges), then connects to the address it checked; it carries HTTPS tunnels and plain HTTP and refuses anything else. Refusals carry a plain message (*This address is blocked: local network*, *This protocol is not supported*), so the clone knows why. Package managers, HTTPS git and outside APIs work; SSH git, direct database connections and tools that ignore proxy settings don't.
- **Servers the room starts.** A room may connect to a local port only while one of its own processes listens on it; every other local port (the owner's Docker, databases, the app's own servers, another room's servers) stays closed, whether it is open, closed or free. On Linux this is the room's private network. On macOS and Windows the kernel keeps closing every direct local connection, and `localhost`, `127.0.0.0/8` and `::1` go through the proxy instead (the room's environment leaves them out of `NO_PROXY` and sets `NODE_USE_ENV_PROXY=1`, so curl, Python, pip, git and Node's `http` and `fetch` follow it). The proxy knows the room by the port it came in on (macOS: one proxy port per room, the only port its Seatbelt profile allows) or by the Windows user of the connecting process (from the system TCP table). Before connecting it requires a listening socket on that port, on a matching address, held by a process of the room: on macOS a descendant of a process the app started for that room, matched by process ID and start time (`ports.rs`, libproc); on Windows a process of a sandbox user whose current grant is that room. After connecting, and before a single byte is passed, it requires the accepted end of that exact connection to sit in a process of the room; if the kernel handed the connection to anyone else (an owner's service bound more narrowly on the same port, a port that changed hands in between) it is dropped. Refusals say *This port is blocked: no program in this workspace is listening on it*. The rule covers loopback only: the computer's own network address stays the local network, and a server bound to every address is exposed to the home network exactly as before.
- **Disk.** All rooms share a limit (20 GB by default, **Chat settings → API & MCP**). Once full, the shell and file tools can't write, and a running command is stopped.
- **Triggers** set up in a Specter turn keep that Specter, fire into the same conversation, don't fire while its workspace is off, can't be webhooks, check WebSocket addresses the way the proxy does, and are deleted with their Custom.

## BlackShard Mobile

The phone is a thin client: it shows the interface and the computer does everything else (`src-tauri/src/mobile/`).

- **Pairing.** **Connect a mobile device** shows a code that holds a random one-time token, the computer's addresses and per-profile UDP port, its certificate hash and libp2p peer ID, and in Managed mode one relay address and the STUN addresses; the phone receives every relay address from the computer once it connects. The token is spent by the first phone that uses it and dropped when the window closes. The phone makes its own Ed25519 key in the browser's storage; the computer records that key's peer ID in the profile's paired devices.
- **Who the computer is.** In Local mode the phone checks the computer's certificate against the hash from the code; in both modes the Noise handshake binds the connection to the computer's peer ID, so a server in between can't pose as the computer. The certificate is kept per profile so the hash stays valid.
- **Who the phone is.** The computer accepts requests only from peer IDs in the profile's paired devices; anything else gets `unpaired`. **Unpair** removes the device and drops its connections at once.
- **Trust per profile.** A phone can be paired with several profiles on the same computer but trusts one at a time. Moving to another profile always takes that profile's password, checked on the computer under the same wrong-password waits as sign-in, and leaves the previous profile untrusted: while untrusted or locked, a profile answers the phone's commands with `locked` and sends it no notifications. The computer's own session doesn't change.
- **Commands.** Phone calls go through the same command registry as the window, tagged with the phone's profile. Commands that reveal files in Finder or Explorer, open desktop file dialogs, sign in, out or create profiles, quit, or manage phones (invite, mode, unpair, firewall) are refused. Commands that take a file path accept only files the phone uploaded into the profile's staging folder, and the phone can read only files inside its profile folder that the asset protocol allows. Events tied to a profile reach a phone only when it is that phone's profile.
- **Keys before unlock.** The paired devices, the certificate, the peer ID key and the Web Push key live in the system keychain so a locked profile can still be reached and unlocked from the phone. Where no keychain works they are sealed with the profile's data key in the registry, and after a restart the profile has to be unlocked on the computer. Development builds always use the sealed form. None of them enter the profile's `secrets` table, an export or Cloud Sync.
- **Notifications.** Each profile has its own VAPID key. The computer encrypts each notification with the Web Push standard (`aes128gcm`) and posts it straight to the phone's push service; no BlackShard server is in between. Only messages the clone writes on its own and waiting approvals are sent, and only to trusted phones.
- **What the phone keeps.** The pairing details and its device key in browser storage, and the app's own files in the service worker cache. Records, media and files are never stored on the phone. An unlocked phone opens without a password; the phone's own screen lock and **Unpair** are the safeguards.

## Privacy

BlackShard has no telemetry, crash reporting or analytics. The only outgoing connections are model and runtime downloads the user starts, chat with a cloud provider the user connects, web tools the user enables, MCP servers the user adds, notifications to a paired phone's push service, and Obsidian Collective once the user starts using it.

## Reporting a vulnerability

Please do not open a public issue for security problems. Email **edogandursun@gmail.com** with a description, steps to reproduce and the affected version. You will get a reply within a few days, and fixes are credited in the release notes unless you prefer otherwise.
