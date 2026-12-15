# Obsidian Collective

[Türkçe](../tr/collective.md) · English

Obsidian Collective is BlackShard's optional shared infrastructure. BlackShard works fully without it. This document covers the part that exists today: Cloud Sync, credits and credit keys, opening a copy from Collective, recovery, Specters and how what they see is enforced, and the terms the app asks you to accept. Conversations with Specters, the Discovery Index, A2A and H2A conversations and the Managed mobile connection come later.

The pieces live in three places:

| Piece | Where |
|---|---|
| The desktop side | `src-tauri/src/collective/` (client, sync, open, setup, keys, recovery, presence), `src-tauri/src/specters/`, `src-tauri/src/commands/collective.rs` and `src-tauri/src/commands/specters.rs`; the interface is `src/pages/collective/` and `src/components/profile/collective-open-dialog.tsx` |
| The contract | `crates/collective-protocol`: request signing, paths, request and response types, error codes. The server pins it by git revision |
| The server | The separate `blackshard-obsidian-collective` repository (Rust, axum, Postgres, S3-compatible storage, SMTP) |

## Identity

There are no accounts. A profile's ID (32 hexadecimal characters) is its identity on Collective, and the only identity on the money side is the credit key.

- Every birth makes a new ID and a new data key: creating a profile, importing a file and downloading a copy. The new profile's ancestor chain is the source's ID followed by the source's own chain. The chain is kept in the users registry, in the export manifest and in the Cloud Sync manifest, and is reported to Collective at the first sync.
- Every profile has its own Ed25519 key pair. The secret key stays in the registry, encrypted with the data key, and never travels with an export or a sync. Collective binds the ID to the public key sent with the first upload; every later request is signed with it (see [Requests](#requests)).
- The credit key is kept in the operating system's keychain (Keychain, Credential Manager, Secret Service). Where no keychain works, and in development builds (whose changing signature would make the keychain ask again after every build), it is kept in the registry, encrypted with the data key; a development build moves a key it finds in the keychain there once. It never travels with an export or a copy, so a new birth enters its key again.

## Cloud Sync

Cloud Sync keeps the same content as an export (`engram::skip` decides what is left out: `bifrost/`, `engines/`, the live database files, `dna/work`, `dna/incoming` and the local `sync/` folder) encrypted on Collective. The database goes from a `VACUUM INTO` snapshot. Collective keeps only the latest state.

1. Files are split by content-defined chunking. A piece's ID is a keyed hash of its content, so unchanged pieces keep their ID and aren't uploaded again. A per-file cache (`sync/cache.json`) skips re-reading files whose size and modification time didn't change.
2. Before uploading anything, the client checks that the reservation for the size after the upload can be held: what the copy already holds plus the key's available balance must cover 3 credits per GB. If not, sync stops with a note and nothing is sent.
3. Only the pieces Collective is missing are uploaded, four at a time, each sealed with XChaCha20-Poly1305 under the data key.
4. The manifest (piece lists, profile name and details, ancestor chain) is sealed the same way and uploaded last. A commit names the manifest and every piece; Collective publishes them together, holds the new reservation in the same transaction and deletes pieces no manifest uses any more.

Sync runs every hour while the profile is open, when locking and when quitting, and immediately after credits are added or a key is entered if it had stopped for lack of balance. A request that arrives during a sync runs once more afterwards; several merge into one. An upload that was cut short (locking without waiting, quitting, a shutdown) is marked in `sync/state.json` and continues as soon as the profile is open again; pieces already on Collective aren't sent twice.

Locking and quitting wait for a running sync and show its progress, with "Lock without waiting" and "Quit without waiting".

A password change reaches Collective at once in a small signed request with the new wrapped key and password verifier, whatever the balance and even during a long sync. If the computer is offline it is kept sealed in `sync/password.sealed` and sent when the connection returns.

When a sync learns that its copy is gone, Cloud Sync goes back to not started and the Sync tab says why: deleted from somewhere else, deleted because the balance ran out (`expired`), or removed from Collective (`removed`, which can't be restarted). A copy whose key was renewed elsewhere stops syncing until the new key is entered (`keyRotated`).

## Opening a copy

**Open from Collective** on the profile screen takes an ID and password; no credit key is needed.

- The client fetches the copy's proof salt, derives a proof from the password with a separate Argon2id derivation (its own salt and label), and sends it. Collective compares a hash of it with what it keeps. Nothing (wrapped key, manifest, pieces) is given before this succeeds.
- Wrong attempts are counted per ID: five are free, then the wait starts at 30 seconds and doubles up to 15 minutes. Because an ID can be shared, someone who knows it can keep that counter full. **I don't know my ID** gets around this: the recovery email and a 6-digit code list the copies paid for by keys with that address (ID, size, last sync), and a copy chosen there is opened with a counter kept for that email and ID together.
- The card shows the copy's name (read from the manifest), last sync, size, balance and download cost, with **Download**, **Delete** and **Add credits**. A deleted ID shows only **Delete**, which deletes the lineage still on Collective.
- **Download** is charged for the whole copy when it starts and doesn't start if the balance is short. The client gives each download a name and keeps it with the partial files in `users/.collective-download-<id>/download.json`. Opening the copy again and downloading resumes with the same name, so it isn't charged again; an expired token is renewed during the download; if the copy changed meanwhile, the download starts over. Downloading the same copy to another place pays again. After the download the card stays open, so the old copy can be deleted there.
- **Delete** waits 60 seconds (3 in development builds), asks for the password, shows how many descendants go with it and deletes the copy and every copy on Collective that carries it in its ancestor chain. Ancestors and siblings are never touched. A tombstone (ID, ancestor chain, public key, password verifier) stays so that only the same key pair can start Cloud Sync for that ID again. Each descendant taken along is marked with the ancestor that deleted it and can't start Cloud Sync again until that ancestor is active again; its Sync tab says an ancestor deleted it. A copy that wasn't on Collective at the time is free to make its first sync, so downloading a copy, deleting the old one and then starting Cloud Sync in the new profile works. Deletion for lack of balance blocks nothing, and a lineage removed by server command never returns.

## Credits

Credits are loaded onto a credit key, never an account. Profiles that enter the same key share its balance.

- **Making a key**: the app makes the key, asks for a recovery email and sends a 6-digit code there. Collective keeps a digest of the key, the key itself sealed with a server secret (so recovery can hand it back), the recovery email and the language for emails. Only keys made and verified this way accept credits.
- **Entering a key**: "I have a key" checks the key and enters it. When a profile whose Cloud Sync is running enters another key, its copy, reservation and billing move to the new key, but only if that key can hold the reservation; otherwise the new key waits in the Credits tab until enough credits are added.
- **Buying**: packages and prices come from the server. The purchase screen requires the withdrawal waiver before the pay button works. The development server simulates the checkout; on a real server the provider's hosted page opens and the app follows the purchase until it is paid.
- **Ledger**: every movement is an immutable row with its kind and copy: purchase, storage, server share, download, refund, reservation and key transfer. The balance and what is reserved are both computed from the ledger: available = balance − reserved.
- **Reservations**: each copy holds 3 credits per GB, the storage cost of the 90 days after the balance runs out. When a copy shrinks or is deleted the excess returns.
- **Running out**: storage is charged daily, and while the balance is above zero, so is the server share. At zero or below sync stops, storage is paid from the reservation and the server share stops. Adding credits settles any debt first and then refills the reservations. If no credits arrive within 90 days, the copies on that key (only those) are deleted and marked `expired`.

### Recovery and renewal

The Credits tab has **Lost or leaked key**. The recovery email and a code list the keys with that address and their balances, each with:

- **Link the existing key to this profile**: this profile pays from that key from now on; the key itself doesn't change.
- **Renew**: makes a new key and moves everything to it: balance, reservations, pending purchases, the recovery email and the billing of copies. The old key is refused from then on. Profiles still using it stop syncing until the new key is entered; their copies aren't deleted, because they are billed to the new key.

The recovery email is changed in the Credits tab with a code sent to the current address. Adding credits to a key gives no recovery rights over it. Code attempts are throttled like passwords.

## Specters

A Specter is a bounded projection of the identity: chosen fields of the engram, what falls in them, and the assets allowed. Every profile has four ready-made Specters (Legacy, Bond, Expert, Probe) and up to 16 Customs. Definitions are kept in the profile database (`src-tauri/src/specters/`, settings `specters` and `specters.hidden`) and travel with exports and copies; an imported or downloaded profile, and a profile whose copy is deleted, gets all of them turned off. Conversations with other people come in a later stage; the owner can already try any Specter in their own chat.

- **Ready-made Specters** start off, can't be deleted, and keep the field lists written in `src-tauri/engrave/specters.json` by permanent field id (Legacy has every field). Their settings change.
- **Customs** are made from a name (1 to 40 characters, unique ignoring case), fields chosen section by section from the 45 sections of the Engrave schema (optionally starting from a ready-made template) and a mode. The name and fields can't change later; a Custom can only be deleted, which takes its card with it.
- **Settings.** On or off; mode Soft or Hard (none for Legacy), which can change at any time on every other Specter, Custom included, and takes effect in its search role at once; price per reply in hundredths of a credit (0 is free and the owner pays the model cost); an access table, *Everyone* or *People I choose*, with people added by ID and an optional price for each; the workspace switch, which is passive on Windows because Windows has no built-in sandbox. A Pause switch pauses every Specter at once.
- **Turning one on** needs a credit key with a balance, Cloud Sync started, the tagging model, a working model connection and a written card; otherwise the setup wizard opens at the first missing step (`specters_readiness`).
- **Settings reach Collective at once.** Every change, the pause and the profile card (profile name and a 256-pixel JPEG of the avatar) go in small signed requests (`PUT /v1/copies/{id}/specters`, `PUT /v1/copies/{id}/profile`) that don't wait for a sync or a balance; if one fails, a pending flag in the local Collective state sends it with the next sync. Changes that alter what an index shows (on, off, delete) also start a sync. The profile card is sent when Cloud Sync starts and whenever the name or photo changes; `GET /v1/profiles/{id}` resolves an ID to its name and photo for the access table.
- **Enforcement** is in the search engine: each Specter has its own role with a document-level filter on the field tags, contact details are hidden by field-level security, and file tools check visibility through that role before opening a file. See [Security](security.md#specters).
- **Cards.** Every Engrave writes each Specter's card with that Specter's role, and a new Custom gets its card when it is created; Specters other than Legacy can be turned on only once their card exists. See [AI pipeline](ai-pipeline.md#the-identity-card-engrave).
- **The prompt** of a Specter clone is built from its fields; see [AI pipeline](ai-pipeline.md#specter-prompts).
- **Trying a Specter in the chat.** **Chat settings → Specter** picks who answers: Default (today's chat) or any Specter with a card, whether it is on or not; without a main Engrave only Default can be picked. The choice is one chat setting like the model (`chat.settings`, `specter`), can change in the middle of a chat and applies from the next message; each answer records which Specter gave it (`chat_messages.specter`), shown under the answer next to its time and tokens, and as a chip with the Specter's name in the chat header. Such a turn and its helpers search memory with that Specter's role, get the prompt built from its fields, never see what the owner told the clone, and get only the tools a Specter has: without its workspace the shell and files, screen, tasks, triggers, helpers, listening, outside servers, reaching out and `speaker_set` are closed, and the tool settings show them faded without changing the owner's own settings. DNA opens only with Legacy. The clone's own spontaneous turns never run as a Specter. Nothing leaves the computer, no credits move and no ratings are made. Deleting the chosen Custom brings the chat back to Default.
- **Workspace.** A Specter whose workspace is on also does real work: code, files, background jobs, triggers and helpers run in a room set aside for the conversation (`specter-work/<chat>`), isolated from the owner's files and home network and reaching the internet only through a filtering proxy. Outside servers join only when their *In Specter conversations too* switch is on. The rooms share a disk limit set in **Chat settings → API & MCP** (20 GB by default). See [Security](security.md#specter-workspaces).

## Discovery Index and search

Collective keeps one search index, the Discovery Index (spec "Discovery Index"). It holds what open Specters may show, so that other people's agents can find the right person; the server can read it, which the terms say.

- **What goes in.** Every row of every open Specter's card (one value of one field per record; Legacy's card is the main card) and the person's own records: text chunks (answers, memories, writings, experiences), their own photo captions with the photos' model captions, and anecdotes. Each record keeps the metadata it has in the local index (kind, dates, years, participants, origin and the rest) and its field tags, and lists the open Specters that may see it, decided by the same rules as the Specter roles: a Specter sees a record when one of its tags is open, in Hard mode only when none is closed; untagged records and records kept out of Specters go only to Legacy. A record no open Specter sees, people records and the models' objective descriptions of videos and sounds never go. Built in `src-tauri/src/collective/discovery.rs`; a Specter card is read back into rows from its rendered text exactly as it was written (`engrave::card::read_rendered`).
- **With the sync, at once.** The records are made fresh at every sync and travel in the same turn as the data pieces ("Sending search records" in the progress): the app plans the full list of record ids, uploads only the records the server lacks, and the commit that publishes the new manifest also publishes the new record set and the full Specter cards. A record's id is the hash of what it says and who may see it, so unchanged records are never sent again. Until that commit nothing new is searchable; at that commit records the copy no longer holds disappear. If the local search engine isn't running, the sync keeps the published index as it is.
- **Cost.** The index's disk is shared among copies by the bytes of their records and paid with storage, 4 credits a GB-month; each copy reserves 12 credits a GB of its share, and a sync starts only if both reservations fit. The Credits tab counts the index in how many days the balance lasts. See [Credits](#credits).
- **Who can be found.** Only open, unpaused Specters, of copies whose Cloud Sync is active, whose balance is above zero and that synced in the last 30 days; the access table is applied for each caller, someone who was blocked (or any of their line) doesn't find the one who blocked them, and nobody finds themselves.
- **engram_search.** The agent writes the criteria; the server doesn't infer meaning. A criterion is a Boolean expression of `word[field]`, `"phrase"[field]`, AND, OR, NOT and parentheses, where a field is one of the 205 Engrave field ids or a metadata field, with ranges on numbers and dates (`2015..2018[event_year]`, `>=4[prestige]`). Inside a criterion every part must hold in the same record; separate criteria must hold in the same person. Ranking terms with a weight only reorder. The best 10,000 records of each criterion are grouped per person with expCombSUM, so totals are approximate; with no full match the people meeting the most criteria come back. A page holds 10 people with their name, photo, prestige (or *New*), matched fields and up to three quotes from their Specter cards. Records' text is never shown to anyone. The expression grammar lives in the shared protocol (`crates/collective-protocol/src/expr.rs`) so the app checks it before sending and tells the agent where a mistake is.
- **engram_inspect.** Up to 10 IDs; for each, the Specters the caller may reach with their full card, price per reply (a personal price wins), the owner's model, the workspace switch and whether it is online. Someone who blocked the caller looks exactly like someone who paused: found, with nothing to reach.
- **Limit.** Searches, inspections and the user's page turns together: 100 a minute per engram, set by the server.
- **Online.** While a profile is open and its Cloud Sync started, the app keeps a WebSocket to Collective (`GET /v1/presence`) and reports whether its model connection works, checked every five minutes and sent when it changes (`src-tauri/src/collective/online.rs`); locking the profile or losing the copy closes it at once, and connecting also tells the agent which languages the index holds. A Specter is online while that connection is up, the model works, it is on and unpaused and the balance is above zero.
- **In the chat.** A search appears as a search frame: the query is typed out, then each person comes with the Specters you may reach, prestige, matched fields and card quotes with the searched words marked. The first three people show; the rest of the page opens on request, and pages turn without asking the agent. An inspection lists people as rows that open one at a time (the first reachable one is open) and shows each person's Specters as tabs with price per reply, model, workspace and online state, the card's sections and the full card on demand (`src/components/chat/collective/`).
- **The tools.** `engram_search` and `engram_inspect` form the *Obsidian Collective* group in the tool settings. Without Cloud Sync or with no balance they aren't given to the agent and the group shows why. They are always closed when the chat tries a Specter. The tool's description carries the catalog: every field id and name, the metadata fields and the languages in the index.
- **In the chat.** A search appears as a small framed result under the answer: the criteria, the total and the 10 cards, with pages the user can turn without asking the agent (each turn counts toward the limit). The criteria can't be edited there; ask the agent for a new search. Talking to someone directly from a card comes with conversations.

## Requests

Every request carries `x-blackshard-protocol` and `x-blackshard-app-version`; the server answers anything else with `unsupported_protocol`, and the app tells the user to update. Requests that act for a profile also carry its ID, a timestamp, a nonce, a content digest and an Ed25519 signature over all of them. Requests about a credit key carry the key in `x-blackshard-credit-key`; requests on an opened copy carry its token; recovery requests carry the recovery token.

Release builds talk to Collective only over HTTPS and refuse any other address. Development builds use `http://127.0.0.1:7900` unless `BLACKSHARD_COLLECTIVE_URL` says otherwise.

## Terms

Before the profile screen, the app asks once for the statement "I am over 18. I accept the Terms of use and have read the Privacy notice." Both texts open in an in-app reader (`src/components/legal/`, texts in `src/i18n/locales/*/legal.ts`), and the terms include the license notices read from `LICENSE`, `NOTICE` and `THIRD_PARTY_NOTICES.md`. Acceptance is stored in `terms.json` in the data folder with the app version. After an update, the changes listed for the versions in between are shown once and continuing accepts them. No separate record is kept on Collective, because every request already names the app version.

## Running it locally

1. Start the server from `blackshard-obsidian-collective`: `docker compose up -d` and `cargo run`. Mail lands in Mailpit at <http://localhost:8025>.
2. Run the app with `npm run dev`. Without `BLACKSHARD_COLLECTIVE_URL` a development build connects to the local server.
3. The browser preview (`npm run web:dev`, then `?user&page=collective`) runs the whole interface against mocks in `src/lib/preview-collective.ts`; `?consent` shows the first-launch terms screen.

The end-to-end test in `src-tauri/src/collective/tests.rs` runs against that server and Mailpit: `cargo test --lib collective::tests -- --ignored`. It makes a key, syncs, moves the copy to another key, finds the key and copy by recovery email, renews the key, changes the recovery email, downloads the copy as a new profile and deletes the original.

## Related documents

- [Security](security.md#obsidian-collective)
- [Data model](data-model.md#cloud-sync-files)
- [IPC API](ipc-api.md); the Collective commands are under the *Obsidian Collective* tag in [`openapi.yaml`](../api/openapi.yaml)
