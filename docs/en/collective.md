# Obsidian Collective

[Türkçe](../tr/collective.md) · English

Obsidian Collective is BlackShard's optional shared infrastructure. BlackShard works fully without it. This document covers the part that exists today: Cloud Sync, credits and credit keys, opening a copy from Collective, recovery, and the terms the app asks you to accept. Specters, the Discovery Index, A2A and H2A conversations and the Managed mobile connection come later.

The pieces live in three places:

| Piece | Where |
|---|---|
| The desktop side | `src-tauri/src/collective/` (client, sync, open, setup, keys, recovery) and `src-tauri/src/commands/collective.rs`; the interface is `src/pages/collective/` and `src/components/profile/collective-open-dialog.tsx` |
| The contract | `crates/collective-protocol`: request signing, paths, request and response types, error codes. The server pins it by git revision |
| The server | The separate `blackshard-obsidian-collective` repository (Rust, axum, Postgres, S3-compatible storage, SMTP) |

## Identity

There are no accounts. A profile's ID (32 hexadecimal characters) is its identity on Collective, and the only identity on the money side is the credit key.

- Every birth makes a new ID and a new data key: creating a profile, importing a file and downloading a copy. The new profile's ancestor chain is the source's ID followed by the source's own chain. The chain is kept in the users registry, in the export manifest and in the Cloud Sync manifest, and is reported to Collective at the first sync.
- Every profile has its own Ed25519 key pair. The secret key stays in the registry, encrypted with the data key, and never travels with an export or a sync. Collective binds the ID to the public key sent with the first upload; every later request is signed with it (see [Requests](#requests)).
- The credit key is kept in the operating system's keychain (Keychain, Credential Manager, Secret Service). Where no keychain works, it is kept in the registry, encrypted with the data key. It never travels with an export or a copy, so a new birth enters its key again.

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

- **Enter in this profile**: enters that key here.
- **Renew**: makes a new key and moves everything to it: balance, reservations, pending purchases, the recovery email and the billing of copies. The old key is refused from then on. Profiles still using it stop syncing until the new key is entered; their copies aren't deleted, because they are billed to the new key.

The recovery email is changed in the Credits tab with a code sent to the current address. Adding credits to a key gives no recovery rights over it. Code attempts are throttled like passwords.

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
