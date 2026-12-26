# Updates

[Türkçe](../tr/updates.md) · English

BlackShard updates itself with Tauri's official updater (`tauri-plugin-updater`). This page covers when the app looks for a new version, how a package is verified and installed, which installations can update themselves, how organizations control updates, and how releases publish what the app reads.

## What the user sees

- The app checks 1 minute after it starts and then every 6 hours while it stays open. It also checks at once when Collective answers that this version is too old, and when a paired phone reports that it runs a newer version than the desktop.
- A new version downloads in the background. When it is ready, a notice shows the version, its release notes, **Restart and update** and **Later**. Later hides the notice; the package then installs when the app quits or, if the app was closed another way, the next time it opens.
- Nothing installs while a long job runs: Engrave, a model or engine download, making a voice, face or body clone, the talking face, an import (experiences, engrams, media analysis), image or song generation or a DNA analysis. The notice names the job and offers the restart again once it ends. Downloading may go on during those jobs.
- The **Updates** row in the About tab shows the last check, a progress bar while downloading, a restart button when a package is ready, and **Check for updates**.
- The **Update now** button on the screen shown when the data on this computer was saved by a newer version runs the whole flow and restarts into the new version.
- Failures in the background (offline, the server not answering, no disk space, a bad signature) stay quiet. They are explained, with a retry, only when the user asked: from the Updates row, from **Restart and update** or from **Update now**.

## Signatures

Every update package is signed with BlackShard's updater key (minisign, through `tauri signer`). The public key is in `src-tauri/tauri.conf.json` under `plugins.updater.pubkey`; the private key and its password are the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

- `requireSignedVersion` is on: the version in `latest.json` must match the version bound into the signature, so a tampered manifest can't pair a new version number with an older package.
- A package is verified after download, again before it is kept for later, and again right before it is installed. A package that fails is deleted and never installed.
- Apple and Windows code signing are separate and not needed for updates.

## Which installations update themselves

| Installation | Updates itself | What happens instead |
|---|---|---|
| macOS app (from the `.dmg` or the zipped `.app`) | yes | |
| Windows installer (NSIS `-setup.exe`) | yes, in passive mode, then reopens | |
| Linux AppImage | yes, the AppImage file is replaced | |
| Windows `.msi`, Windows portable zip | no | "A new version is out" with a button that opens the release page |
| Linux `.deb`, `.rpm`, portable tar.gz | no | the same |

The app tells these apart from the bundle type Tauri writes into each package (`tauri::utils::platform::bundle_type`) and, for an AppImage, from the `APPIMAGE` variable its runtime sets. A raw binary from a portable archive has no bundle type.

## Organizations

Updates follow the same order as the Collective address: an environment variable set by the organization comes first, then the build default.

| Variable | Effect |
|---|---|
| `BLACKSHARD_UPDATES=off` | Turns updates off entirely: no checks, no downloads, no installs, and a package saved before is discarded. The Updates row and the update screens say the organization manages updates. Any other value leaves updates on. |
| `BLACKSHARD_UPDATE_URL` | The organization's own `latest.json`. Packages from it are verified with the same public key, so an organization mirrors BlackShard's signed packages; it can't sign its own. The address must be `https://` (a loopback `http://127.0.0.1`, `localhost` or `[::1]` address is accepted for local mirrors and tests). An invalid address is reported as such in the Updates row. |
| none | The build default: `BLACKSHARD_DEFAULT_UPDATE_URL` at build time. Official builds use `https://github.com/egedursun/blackshard-engram/releases/latest/download/latest.json`. Builds without it, such as development builds, don't update themselves, and their Updates row and update screen say the build has no update address. |

When the address is the organization's own, the "A new version is out" notice of a package that can't update itself asks the user to contact IT instead of opening BlackShard's release page.

## Where things are kept

In the data folder, under `updates/`:

| File | Content |
|---|---|
| `pending.bin` | The verified package waiting to be installed. |
| `pending.json` | The `latest.json` it came from, used to restore and verify it at the next start. |
| `state.json` | `lastCheck` (milliseconds) and `lastFailure`. |

## Snapshot before a database migration

On its first start, a new version takes a `VACUUM INTO` snapshot of a database (a profile database or the profile list) before migrating it: `blackshard.db.before-update`. If the migration or the backfill after it fails, the database is put back from that snapshot exactly as it was and the app shows the error; the data stays as the previous version left it. Only the latest snapshot is kept; the next update replaces it. The snapshot is never exported or synced. The snapshot is taken whenever any step is missing, also when only a lower step that arrived late is missing; a fresh database and one whose steps are all applied take none.

## Releases

The release workflow (`.github/workflows/release.yml`) builds the update packages when the signing key is present: it adds `src-tauri/tauri.updater.conf.json` (`bundle.createUpdaterArtifacts: true`) to the build and passes the key to `tauri build`, which signs each package with its version. A tag build stops if the key is missing. Pull request builds without the secret skip the update packages and still build every installer.

tauri-action uploads the packages and their `.sig` files with the installers and writes `latest.json` (`includeUpdaterJson`, NSIS preferred over MSI). A last job, **Assemble and check the updater manifest**, then rewrites `latest.json` from the signed packages of all three platforms in one place, so the parallel builds can't overwrite each other's entries, takes the release notes from the version's section of `CHANGELOG.md`, and fails if a platform is missing. The manifest has `darwin-aarch64` and `darwin-aarch64-app`, `windows-x86_64` and `windows-x86_64-nsis`, `linux-x86_64` and `linux-x86_64-appimage`, each pointing at the tagged release. `latest/download/latest.json` only resolves once the draft release is published.

`scripts/release/updater-manifest.mjs` also writes a manifest for a local folder of packages (`--dir`, `--base`, `--out`), which is how the end-to-end check serves a release to an older build.

## Tests

- `src-tauri/src/updater/`: the schedule with a paused clock (the first check, the periodic checks, immediate triggers), the environment order, the state machine (download, ready, deferred, waiting for a job, failures shown only when asked), the package kinds, and real checks against a local server with a test key: a signed package is kept, a tampered one or one announced under another version is rejected, a saved package is restored at start only while its signature holds.
- `src/components/update-notice.test.tsx`, `src/components/update-row.test.tsx` and `src/app.integration.test.tsx`: every state in Turkish and English.
- The release workflow's **Updater end to end** job (pull requests and manual runs) builds version N and N+1 with a throwaway key and a test identifier on Linux (AppImage), Windows (NSIS) and macOS (app), serves N+1 from a local server with `scripts/release/updater-e2e.mjs`, and checks that a tampered package is refused and left out, that N installs N+1 when it quits (Linux, macOS), and that a package left by a killed app installs at the next launch and the app reopens as N+1. Windows has no headless way to quit the app gracefully (closing the window keeps it in the tray), so its install-on-quit path is covered by the same code as the other platforms but not driven there.
