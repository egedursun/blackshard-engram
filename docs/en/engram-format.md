# Engram format

An engram is a single file with the `.blackshard` extension that holds everything one user has put into BlackShard. It is encrypted with a file password chosen while exporting, compressed, and verified chunk by chunk, so it can be stored anywhere and moved between computers. The implementation is `src-tauri/src/engram.rs`.

## Layers

```
.blackshard file
└── header (57 bytes, plaintext)
└── encrypted stream (XChaCha20-Poly1305, 1 MiB chunks)
    └── zstd stream (level 3)
        └── tar archive
            ├── manifest.json
            ├── profile.db
            ├── files/…
            └── made/…
```

## Header

All integers are little-endian.

| Offset | Size | Field | Value |
|---|---|---|---|
| 0 | 8 | Magic | `BSENGRAM` in ASCII |
| 8 | 2 | Format version | `3` |
| 10 | 4 | Argon2id memory cost (KiB) | `262144` (256 MiB) |
| 14 | 4 | Argon2id passes | `3` |
| 18 | 4 | Argon2id lanes | `1` |
| 22 | 16 | Salt | Random |
| 38 | 19 | Nonce prefix | Random |

## Encryption

- **Key.** `key = Argon2id(password, salt, m, t, p)`, version 0x13, 32 bytes, using the cost parameters from the header. On import the parameters are capped (at most 1 GiB of memory, 16 passes and 16 lanes) so a crafted file cannot exhaust the computer.
- **Stream.** The compressed archive is cut into 1 MiB plaintext chunks. Each chunk is sealed with XChaCha20-Poly1305 using a 24-byte nonce made of the 19-byte prefix, a 4-byte big-endian chunk counter and a final byte that is `1` for the last chunk and `0` otherwise. Each sealed chunk is the ciphertext followed by its 16-byte tag.
- **Associated data.** The entire 57-byte header is authenticated with every chunk, so changing any header field breaks decryption.
- **Integrity.** Reordering, dropping, truncating or appending chunks is detected: the counter fixes each chunk's position and only the last chunk carries the final flag. A wrong password fails on the first chunk.

This construction follows the STREAM pattern for online authenticated encryption.

## Archive contents

| Entry | Contents |
|---|---|
| `manifest.json` | Always the first entry, at most 1 MiB. Describes the engram (see below). |
| `profile.db` | A consistent copy of the user's database, made with `VACUUM INTO` while the app keeps running. |
| `files/<path>` | Everything in the user's folder: recordings, photos, the profile photo, voice and face files, chat attachments and the search features of videos and recordings (`media-features/`, `chat/memory-features/`). The live database files and the API gateway folder are excluded. |
| `made/<id>/<name>` | Each file or folder the clone created in its workspace folder and that is listed in Artifacts, under the id of its record. Folders come whole, empty subfolders included. Items whose file is gone are left out. |

### Manifest

```json
{
  "format": 3,
  "appVersion": "0.1.0",
  "dbVersion": 20,
  "exportedAt": 1764850000000,
  "profileId": "5f0c2a9e8b7d4c13a6e1f4b2d9c8a7e6",
  "name": "Deniz Leyla Aksu",
  "birthDate": "1988-11-17",
  "createdAt": 1764000000000,
  "language": "tr",
  "gender": "female",
  "credentials": { "kdf": "argon2id-v19-m65536-t3-p1", "salt": "…", "nonce": "…", "wrapped": "…" },
  "ancestors": ["a1b2c3d4e5f60718293a4b5c6d7e8f90"],
  "stats": { "answers": 1400, "memories": 1000, "writings": 0, "experiences": 0, "photos": 0, "chats": 0, "voice": false, "face": false, "bytes": 14680064, "files": 0 }
}
```

`credentials` is the user's data key, wrapped again with the file password at export. It lets import open the encrypted secrets, such as API keys, so the new profile keeps them without re-entering anything; the new profile then gets a data key of its own and never carries this one.

`ancestors` is the source profile's ancestor chain, from its direct parent to its oldest ancestor. The imported profile's chain is the source id followed by this list. Engrams made before format 3 have no chain and count as having an empty one.

The profile's identity key pair is never written to an engram.

## Export

1. Take a snapshot: hard-link (or copy) the user's files into a temporary folder and write the database with `VACUUM INTO`, so export never blocks the app.
   Unless the person chooses to include the life after the clone, the copy of the database is then emptied of everything the clone lived after the person was cloned (chats and their messages, the after-the-clone tables, what people sent, artifacts, drawings, songs, Collective conversations) and the `chat/` folder is left out. The style labels and profiles (`style_labels`, `style_profiles`) come only from the engram and always stay.
2. Confirm the account password, check that the file password meets the password rules, and wrap the data key again with the file password.
3. Check that the destination has room for the estimated size plus a margin.
4. Stream `manifest.json`, `profile.db`, `files/` and `made/` through tar, zstd and the sealer, keyed by the file password, into a temporary file next to the destination.
5. Re-open the finished file with the file password and read it end to end, checking every entry and their count. Only then is it renamed into place; a file that fails is deleted.
6. Record the export time, which the Overview page and the brain show.

Progress is reported through the `engram://progress` event and the export can be cancelled at any time.

## Import

1. Decrypt and read `manifest.json` with the file password. Refuse the file if it is not an engram, was made by a newer format or database version, or its id, ancestor ids, name or dates are invalid.
2. Open the wrapped data key in `credentials` with the same password. An engram is always added as a new profile, so there is nothing to choose: the source profile on this computer, if there is one, stays as it is.
3. Extract into a temporary folder. Only regular files under `files/`, files and folders under `made/<id>/`, `profile.db` and the manifest are accepted; absolute paths, `..` components, links and duplicate entries are rejected, and the total size and file count may not exceed what the manifest declares plus a margin, with every folder entry counted against it. Entries for the folders that export leaves on the computer (`engines`, `bifrost`, `sync`, `specter-work`, `dna/work`, `dna/incoming`) are skipped, whatever their letter case.
4. Check the database: `PRAGMA integrity_check` must pass, it may contain no triggers or views, and its schema version may not be newer than the app's. Then migrate it to the current version.
5. Put back what the clone made. An item whose recorded file is still there with the same content (the same computer) is left as it is. Anything else goes into the default workspace folder (`Documents/BlackShard`), never the folder named in the engram's own settings, under a free name if one is taken, and its record is updated to the new place. Records whose item did not arrive are dropped.
6. Switch off everything that could run something on this computer or open it to others, the way Specters arrive off: the API and MCP server and its local network access, every API key (it is marked expired), the computer tools (shell, files and screen are turned off, the permission mode goes back to asking before every step, network in the sandbox goes off and the workspace becomes `Documents/BlackShard`), every MCP server the person added, and every trigger (paused). Lasting permissions are kept but counted. What was switched off is shown once after the first sign-in, with where to turn each back on.
7. Give the new profile a new id, a new data key and a new identity key pair, re-encrypt every secret with the new data key, and wrap it with the file password, which becomes the new profile's password. Its ancestor chain is the source id followed by the manifest's `ancestors`. If the name is taken, ` (2)` is added to it. Register the profile and move the folder into place.

Temporary folders left by an interrupted export or import are removed at the next launch.

## Compatibility

The format version changes only when the layout above changes. Format 2 added `made/`. Format 3 locks the file with its own file password and adds `ancestors`; in older engrams the file password is the account password of the day it was exported. Newer apps import older engrams; older apps refuse engrams made by a newer format or database version instead of guessing.
