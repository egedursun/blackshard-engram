# Updates and releases

[Türkçe](../tr/updates.md) · English

Engram World is versioned, released and updated on its own, separately from BlackShard: its own version number, its own changelog, its own tags, its own signing key and its own update feed. This page covers how versions are numbered and kept in step, the changelog, how a release is published, what the app does to find and install a new version, and the licenses that ship with it.

> World has no public release yet. Today it is built from source (see the [README](../../README.md#installation)). The first public release will be 0.1.0.

## Versions

World follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html): `MAJOR.MINOR.PATCH`, optionally with a pre-release such as `0.1.0-beta.1`. While the major version is 0, a minor version may change behaviour.

### One source of truth

The version is written once, in `world/package.json`. Everything else follows it:

| Where | How it follows |
|---|---|
| `world/desktop/tauri.conf.json` | `"version": "../package.json"`, so the bundles, the installers and the updater read it from there. |
| `world/package-lock.json` | Written by `npm version`. |
| `world/server/Cargo.toml`, `world/desktop/Cargo.toml` and both `Cargo.lock` files | Written by `desktop/release/version.mjs sync`, which `npm version` runs on its own through the `version` script. The server's version goes into its user agent (`engram-world/<version>`) and its MCP server info. |
| The screen | About Engram World shows `package.json`'s version. |
| The desktop app | Its About dialog, the update offer ("you have …") and the "You have the latest version" message read the bundle's version. |

To change the version, run in `world/`:

```bash
npm version 0.1.0 --no-git-tag-version
```

`node desktop/release/version.mjs check` lists every place that disagrees with `package.json` and fails if any does, or if the version isn't SemVer. `npm run desktop:release` runs the same check and refuses to build a release from versions out of step, and `desktop/release/version.test.mjs` keeps the repository in step.

### Tags

World's releases are tagged `world-v<version>`, for example `world-v0.1.0`. BlackShard's own tags are `v<version>`, so the two never collide, and World's releases are published without the "latest" mark: BlackShard's release stays the repository's latest.

## The changelog

[`world/CHANGELOG.md`](../../CHANGELOG.md) follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). It is written for the people who use World, in plain language, and it is where the release notes and the update offer's text come from.

- Every pull request that changes something a person can see in World (the screen, the server, the desktop app, the assets or the house layout) adds a line under **[Unreleased]**, in Added, Changed or Fixed.
- A pull request that changes nothing visible carries the `changelog: internal` label or a `Changelog: internal` line in its description.
- `node desktop/release/changelog.mjs check --base origin/main`, run from `world/`, enforces this: it fails when user-facing files changed and **[Unreleased]** did not. Which paths count as user-facing is listed in `changelog.mjs`; tests, fixtures and the end-to-end harness never do. `node --test desktop/release/changelog.test.mjs` tests the check.

At release time **[Unreleased]** becomes the new version's section, and a new, empty **[Unreleased]** opens above it.

## Publishing a release

1. Set the version: `npm version 0.1.0 --no-git-tag-version` in `world/`. This writes `package.json`, `package-lock.json` and the Cargo files.
2. In `CHANGELOG.md`, rename **[Unreleased]** to the version and its date, for example `## [0.1.0] - 2027-01-05`, and open a new, empty **[Unreleased]** above it. Start the section with one sentence that sums up the release: the update dialog shows the notes' first 160 characters, as plain text.
3. Commit, then push a matching tag: `git tag world-v0.1.0 && git push origin world-v0.1.0`.
4. `.github/workflows/world-release.yml` takes over:
   - It stops if the tag and `world/package.json` disagree, or if the changelog has no section for the version.
   - It runs World CI, then builds macOS (Apple Silicon), Linux (x64) and Windows (x64) with `npm run desktop:release`.
   - It signs and notarizes the macOS app and disk image and signs every update package with World's updater key.
   - Before publishing, it proves on every platform that version N installs N+1 from a local feed and refuses a tampered package.
   - It publishes `world-v<version>` without the "latest" mark, with the version's changelog section as the release notes, and uploads `latest.json` to the fixed `world-latest` release.
   - Run by hand, the workflow builds and checks everything and publishes nothing.

### What a release publishes

| Platform | Updates itself | Also published |
|---|---|---|
| macOS 13.4 or later (Apple Silicon) | `.dmg` (the app inside) | |
| Windows 10 and 11 (x64) | `-setup.exe` | `.msi` |
| Linux (x64) | `.AppImage` | `.deb`, `.rpm` |

The macOS app is signed and notarized. The Windows installers are not code-signed yet, and the release notes say how to get past SmartScreen the first time.

### The update feed

`desktop/release/manifest.mjs` writes `latest.json` from the signed packages: one entry per installer (`darwin-aarch64`, `linux-x86_64-appimage`, `linux-x86_64-deb`, `linux-x86_64-rpm`, `windows-x86_64-nsis`, `windows-x86_64-msi` and the plain keys), each pointing at the tagged release, with the notes taken from the version's changelog section. It fails if a required platform is missing. The file lives on the `world-latest` release, so the feed address never changes:

```
https://github.com/egedursun/blackshard-engram/releases/download/world-latest/latest.json
```

### Music

The music is not bundled. A release uploads each track in `assets/music.json` once, named by its sha256 (`<sha256>.opus`), to the `world-music` prerelease (`desktop/release/music.mjs`; only missing files go up). An app built locally from a checkout fills `music/` in the data folder from that checkout's `assets/music` at start, checking every sha256 and linking the files where it can, so it plays without any network. A released app downloads them on first launch in the background into `music/` in the data folder: a cut file resumes with Range, a file whose sha256 does not match is thrown away, and while offline it quietly tries again every minute. An unchanged track is never downloaded again. Until the music is in, the Music section in Settings shows the progress and the music stays silent; dev mode plays straight from `assets/music/`.

### One-time setup

Before the first release, the repository needs:

- an updater key pair, made with `npx tauri signer generate -w ~/.tauri/engram-world.key` (outside the repository);
- the repository variable `ENGRAM_WORLD_UPDATER_PUBKEY`, holding the public key; it is compiled into release builds;
- the repository secrets `ENGRAM_WORLD_UPDATER_PRIVATE_KEY` and `ENGRAM_WORLD_UPDATER_PRIVATE_KEY_PASSWORD`;
- the Apple signing secrets BlackShard's release already uses: `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` and `APPLE_TEAM_ID`.

## What the app does

The desktop app uses Tauri's updater (`tauri-plugin-updater`) with World's own public key and feed.

- **When.** 90 seconds after the app opens, then every 12 hours, and whenever you choose **Check for Updates…** in the app menu or the tray menu.
- **Never in the way.** It never asks while the engram is working (it looks again every 5 minutes) or while the window is closed (it waits until the window is shown).
- **The offer** names the new version and the one you have and starts with what's new, before anything is downloaded, with **Install and restart** and **Later**. **Install and restart** downloads the package, checks its signature, installs it and restarts the app: the server stops for a moment and the world closes and opens again. **Later** asks again at the next check.
- **Failures** are explained in plain words: no internet, the update server, a bad signature, the disk, or the install itself. A check you started says so; a background check that fails stays quiet and is written to the log.
- **Which packages.** The `.dmg` app, the `-setup.exe` and the AppImage update themselves. A `.deb`, `.rpm` or `.msi` install updates only from its own kind of signed package, so it never downloads one it can't install.
- **Only World's feed.** The app refuses any feed that isn't an `https` `.json` address with a `world-` part in its path, so it can never read BlackShard's feed (`/releases/latest/`).
- **Signatures.** `requireSignedVersion` is on: the version in `latest.json` must match the version bound into the package's signature. A package that fails the check is never installed.
- **Builds without updates.** Development builds and local builds (`npm run desktop:build`) have no updater key compiled in. **Check for Updates…** then says this copy was built without the update service.

## Licenses in each release

World is licensed under the [Apache License 2.0](../../../LICENSE), like BlackShard. Every bundle carries, in its `licenses` folder:

| File | What it is |
|---|---|
| `LICENSE` | The Apache License 2.0, the repository's root `LICENSE`. |
| `NOTICE` | The desktop app's notice ([`world/desktop/NOTICE`](../../desktop/NOTICE)). |
| `SERVER-NOTICE` | The world server's notice, naming the parts adapted from BlackShard ([`world/server/NOTICE`](../../server/NOTICE)). |
| `SCREEN-NOTICE` | The screen's notice for BlackShard's design kit ([`world/src/ui/NOTICE`](../../src/ui/NOTICE)). |
| `THIRD_PARTY_NOTICES.md` | Every Rust crate and JavaScript package with its version and license and the license texts, and every music track with its artist, license and source ([`world/desktop/THIRD_PARTY_NOTICES.md`](../../desktop/THIRD_PARTY_NOTICES.md)). |

`npm run desktop:licences` regenerates the third-party notices from `desktop/Cargo.lock`, `package-lock.json` and `assets/music.json`. `desktop/tests/licences.rs` fails when a shipped crate or package is missing from them, and `desktop/release/licences.test.mjs` when a music track is. In the app, About Engram World shows the license, the notices, the music credits and links to the full third-party notices; the desktop app's About dialog says the notices ship with the app.

## Tests

- `world/desktop/tests/release.rs`: the schedule, waiting for the engram and the window, the package kinds and World-only feeds. `world/desktop/tests/update_flow.rs`: the offer and its notes, failures in plain words in both languages, and the start-up refusals (a newer, damaged or unwritable data folder, a full disk).
- `world/desktop/release/*.test.mjs`: the changelog check, the feed and its notes, signatures, the version check and the third-party notices.
- The release workflow's **Updater end to end** job builds version N and N+1 with a throwaway key on Linux, Windows and macOS, serves N+1 from a local feed with `updater-e2e.mjs`, and checks that N installs it and refuses a tampered package.
