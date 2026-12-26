<div align="center">

<img src="../../design/logo/icon-1024.png" alt="BlackShard logo" width="128" height="128" />

# BlackShard Mobile

**BlackShard on your phone.**<br />
*The whole app in your pocket, while your data and all the work stay on your computer.*

[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-8b6cff.svg)](../../LICENSE)
[![Platforms](https://img.shields.io/badge/platforms-iPhone%20%7C%20iPad%20%7C%20Android%20%28PWA%29-22d3ee.svg)](#install-it-on-your-phone)
[![Install](https://img.shields.io/badge/install-from%20the%20website%2C%20no%20store-f472b6.svg)](#what-it-is)
[![Connection](https://img.shields.io/badge/connection-end--to--end%20encrypted-24c8db.svg)](#security)
[![Local first](https://img.shields.io/badge/data-stays%20on%20your%20computer-34d399.svg)](#what-it-is)
[![Languages](https://img.shields.io/badge/languages-English%20%7C%20T%C3%BCrk%C3%A7e-a78bfa.svg)](../../README.md#languages)
[![Part of BlackShard](https://img.shields.io/badge/part%20of-BlackShard-5b3fd6.svg)](../../README.md)

[BlackShard](../../README.md) · [Install](#install-it-on-your-phone) · [Pairing](#pairing) · [Security](#security) · [Troubleshooting](#troubleshooting) · [Türkçe](../tr/mobile.md)

</div>

BlackShard Mobile is BlackShard on your phone. It is a web app (PWA) that shows the full BlackShard interface and sends every action to the BlackShard app on your computer. Your data, the models and all the work stay on the computer; the phone only displays the result. This page covers installing it, pairing, what works on the phone, notifications, security, versions and licensing, limits and what to do when it doesn't connect.

<p align="center">
  <img src="../screenshots/mobile/en/overview.jpg" alt="The Overview page on a phone" width="24%" />
  <img src="../screenshots/mobile/en/chat.jpg" alt="A chat on a phone" width="24%" />
  <img src="../screenshots/mobile/en/pairing.jpg" alt="The phone app's first screen, ready to scan the pairing code" width="24%" />
  <img src="../screenshots/mobile/en/notifications.jpg" alt="The notification settings on a phone" width="24%" />
</p>

> The screenshots show a fictional sample user, Elif Aksoy, on an iPhone-sized screen. They come from the development preview, which lays the interface out the way the phone app does and answers with built-in sample data; no real profile is involved. Every image in them comes from BlackShard itself.

## What it is

- **The same app.** The phone runs the interface from `src/`, built a second time for the phone (`mobile.html`, `vite.mobile.config.ts`, `src/mobile/`). It has the same pages, the same languages, the same version number and the same Apache-2.0 license as the desktop app.
- **A thin client.** Every call the interface makes goes over an encrypted connection to the computer, which runs it as if the window had made it (`src-tauri/src/mobile/`). Records, media and files are never stored on the phone, unless you save a file to it yourself.
- **One computer, one profile at a time.** The phone pairs with a profile on a computer. It can be paired with several profiles on that computer and moves between them with their passwords, but it uses one at a time.
- **No store.** The app loads from the BlackShard website, `https://egedursun.github.io/blackshard-engram/m/`. A desktop built with `BLACKSHARD_MOBILE_URL` points its pairing codes at another address instead.

## Install it on your phone

You start on the computer: open the profile menu (your profile photo) and choose **Connect a mobile device**. The **New phone** tab shows a pairing code, and **Your phone** switches the steps beside it between iPhone and Android.

### iPhone and iPad

On an iPhone or iPad, BlackShard has to run from the Home Screen: that is where its pairing is kept and where notifications can arrive. Opened in Safari, it shows only the steps for adding it.

1. Point the Camera app at the code and tap the link. Safari opens BlackShard and shows **Add to the home screen first**.
2. Tap the **•••** button next to the address bar, then **Share**. If Safari shows a Share button directly, tap that.
3. Scroll down and tap **Add to Home Screen**. If it isn't in the list, add it with **Edit Actions** at the bottom.
4. If you see **Open as Web App**, keep it on, then tap **Add**.
5. Open BlackShard from the Home Screen, tap **Scan the code** and scan the code on the computer once more.

The first scan in Safari doesn't use up the code, so the same code still works from the Home Screen.

### Android

1. Point the camera or Chrome at the code and open the link.
2. The phone pairs and connects by itself.
3. If you like, choose **Add to Home screen** in Chrome's menu.

## Pairing

### The code

- The code is a link to the phone app with the pairing details after `#`. It holds a random one-time 128-bit token, the computer's addresses and the profile's UDP port, the computer's certificate hash and libp2p identity, and in Managed mode one relay address and the STUN addresses. The part after `#` stays on the phone: browsers don't send it to the website.
- **The code works once.** The first phone that uses it pairs; a new code appears right away. Closing the window drops the code.
- **Open on this computer** opens the link in this computer's browser, and **Copy the link** copies it so you can send it to your phone. Until a phone has used it, the link is as good as the code, so send it only to yourself.
- The phone app scans with its back camera, inside the frame on the screen, with a light button where the phone has a torch. It reads the code with the browser's barcode reader where there is one and with ZXing (WebAssembly) elsewhere.
- When the code is read, the phone makes its own Ed25519 device key in the browser's storage, and the computer adds the phone to the profile's **Paired phones** with a name such as "iPhone · Safari".

### Local and Managed

**Connection** in the same window chooses how the phone reaches the computer. The choice belongs to the profile: with phones already paired, switching it switches them all.

| | Local | Managed |
|---|---|---|
| Where it works | On the same network as the computer, or on your own VPN (Tailscale, WireGuard) | From any network |
| What is in between | Nothing: the phone connects straight to the computer | Obsidian Collective sets the connection up; the two talk directly whenever they can, otherwise through Collective's TURN server |
| What it needs | Nothing | Cloud Sync started on this profile and a credit balance above zero |
| What it costs | Nothing | Only traffic that goes through TURN, charged per GB from the profile's credit key |

- **Managed costs.** When the phone and the computer can't connect directly, their traffic travels encrypted through TURN and is charged at Collective's traffic price per GB. It shows in the **Credits** tab as **Phone connection traffic**. The current price is on the Collective page. Without Cloud Sync or a balance, the Managed card shows **Start setup**, and choosing Managed opens the Cloud Sync setup instead. The details are in [Obsidian Collective](collective.md#mobile-connections).
- **Managed status.** Under the Managed card the window says whether the connection is ready, or why it isn't: the balance ran out, Cloud Sync isn't started, the credit key was renewed and this profile doesn't have the new key yet, Collective can't be reached, or its relay can't be reached from this computer.
- **Local is always tried.** In both modes the phone tries the computer's local addresses too, at the same time as any relay, and uses whichever answers first. So with Managed unavailable, a phone on the same network still connects.
- **Addresses.** The code carries every address of the computer a phone can dial (loopback, link-local and multicast addresses are left out), and each connection gives the phone the computer's current addresses and routes, which it keeps. If the computer's address changes while the phone is away, tap **Scan the code again** on the phone and scan a new code: the pairing stays and only the address is updated.

### More than one profile

The phone uses one profile at a time. **Switch profile**, in the phone's profile menu or on its lock screen, lists the profiles on the computer with their photos and names. Moving to another profile always asks for that profile's password, which the computer checks with the same waits after wrong passwords as at sign-in. If the phone isn't paired with that profile yet, the computer pairs it with no code to scan. The profile you left looks locked on the phone, even while it is open on the computer, and sends the phone no notifications. The session on the computer doesn't change.

## What you can do from the phone

Every page works on the phone: chat with its Mine, Outgoing and Incoming tabs, the Engram pages, Automation, Archive, Collective and Account. The bottom bar has Chat, Automation, the Engram sheet, Archive and Collective; **What is BlackShard?** at the top opens the introduction, the guide, the FAQ and the About tab.

- **Heavy jobs** such as a voice, face or body clone or a DNA analysis start from the phone and run on the computer; the phone follows their progress.
- **Files.** Choosing a file uses the phone's own picker: the file is uploaded to a staging folder of the profile on the computer, and only the commands that take a file path accept files from there; the staged copies are deleted when the phone disconnects. Saving a file downloads it to the phone. Photos, recordings and videos stream from the computer when you open them.
- **Microphone and camera.** Recording uses the phone's microphone, and a face photo can be taken with the phone's camera. The browser asks for permission the first time.
- **Folders on the computer.** Where the desktop opens a folder picker (the computer workspace in the chat's tools, a trigger's folder), the phone gives a text field for a path on the computer.
- **Lock.** **Lock** in the profile menu locks the profile on the computer. To open it again, enter its password on the phone; the computer checks it and opens the profile.
- **After a restart.** BlackShard starts when you sign in to your computer, and a profile with a paired phone is reachable while it is still locked: the phone asks for the profile password, and the computer checks it and opens the profile. Where the system keychain isn't available, you unlock it on the computer instead; the Connect a mobile device window says so.
- **Sleep.** While a phone is paired, the computer doesn't go to sleep when idle; the screen still turns off and locks, and closing the lid or choosing sleep still puts it to sleep.

## Notifications

- **When.** When your clone writes to you on its own, and when it waits for your approval or asks you a question. These follow the **When it writes first** and **When it needs your approval or answer** switches under **Notifications** on the Account page. Triggers, helpers and Incoming conversations don't notify the phone.
- **Turning them on.** After the phone first connects, it asks once with **Allow notifications**. **Allow** brings up the system's own question; **Not now** skips it. On the phone, **On this phone** at the top of **Notifications** on the Account page shows whether notifications are on. While the system hasn't been asked or the question was skipped, its **Allow notifications** button asks again. Once they are denied, the browser won't ask again, so the row names where to turn them on: on an iPhone or iPad, **Settings → Notifications → BlackShard → Allow Notifications**; on Android from the home screen, touch and hold the BlackShard icon → **App info** → **Notifications**; in Chrome on Android, **⋮ → Settings → Site settings → Notifications**, then the app's address → **Allow**. When you come back to the page with notifications allowed, the phone registers with the computer at once; if that fails, the row offers **Try again**.
- **How they travel.** Each profile has its own VAPID key. The computer encrypts each notification with the Web Push standard (`aes128gcm`) and sends it straight to the phone's push service (Apple, Google or Mozilla); no BlackShard server is in between.
- **What they need.** The computer on and online with the profile open, the phone trusting that profile (the one it uses now), and on an iPhone or iPad, BlackShard opened from the Home Screen. A notification doesn't appear while BlackShard is open in front of you. Tapping one opens the chat.

## Security

The full threat model is in [Security](security.md#blackshard-mobile); in short:

- **End-to-end encryption.** The connection is encrypted in both modes. libp2p's Noise handshake binds it to the computer's identity from the pairing code, so nothing in between can pose as the computer; in Local mode the phone also checks the computer's certificate against the hash in the code. The computer answers only phones in the profile's **Paired phones**; anything else gets `unpaired`.
- **What Collective sees in Managed mode.** The computer asks Collective for a grant with its libp2p identity and the profile's credit key. Collective's relay carries only the encrypted setup between the phone and the computer; the data then flows over WebRTC, directly or through TURN, encrypted end to end. Collective's servers see IP addresses, connection times and, for billing, the amount of TURN traffic, never the content. When the phone can't reach the computer, it asks Collective whether Managed is available for this computer (`GET /v1/mobile/{peer}`) to tell you why.
- **What others see.** In Managed mode, the STUN servers see the addresses they are asked about. The push service sees that a notification goes to the phone, when and how large, not its content. The website that serves the app sees the phone load the app's files; it never sees the pairing code, which stays after `#` and is cleared from the address bar once the phone pairs. In Local mode the connection itself goes through no server at all.
- **What the phone can't do.** Calls from the phone go through the same command registry as the window, tagged with the phone's profile. Showing files in Finder or Explorer (archive items, an engram file, the log), desktop file dialogs, signing in, out or creating profiles, quitting, installing updates and managing phones (the code, the mode, unpairing, the firewall) are refused. The phone can read only files inside its profile's folder.
- **What the phone keeps.** Its pairing details and device key in browser storage, and the app's own files in the service worker cache. An unlocked phone opens BlackShard without a password, so use the phone's screen lock.
- **A lost phone.** Under **Paired phones**, press **Unpair**: the phone loses access at once and its open connections drop.

## Versions and updates

- **One version.** The phone app's version is the `version` in `package.json`, the same number the desktop app carries. The phone's About tab shows it, and so does the bottom of its profile menu with the build.
- **Where it comes from.** The website workflow (`.github/workflows/pages.yml`) builds the phone app with `vite.mobile.config.ts` into the site's `m/` folder whenever a change to the app reaches `main`. So the website always serves the app from `main`, which can be ahead of the desktop release you have installed.
- **How the phone updates.** The app checks for a new version each time it opens and each time it comes back to the screen. A new version installs at once and the app reloads by itself, waiting while you have unsent text in a field. Each version keeps its files in a cache named after the version and the commit, and the old cache is deleted.
- **When the versions differ.** The phone sends its version when it connects. If the computer is newer, the phone shows **Updating the app on the phone…**, fetches the latest app and reloads, once per desktop version; if the website doesn't serve that version yet, the phone carries on with the one it has. If the phone is newer, it shows **Update the desktop app**, and the computer starts looking for the update at once; when it is ready, **Restart and update** appears on the computer; after the update, tap **Try again** on the phone. Until that desktop release is published, the phone stays on that screen. Updating the desktop is described in [Updates](updates.md).

## License

BlackShard Mobile is part of BlackShard and is licensed under the [Apache License 2.0](../../LICENSE). The phone's About tab shows the license and links to the license text and to the third-party notices. The libraries only the phone app ships (js-libp2p for the connection, and zxing-wasm and jsQR for reading the code) are listed in [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).

## Limits

- The computer has to be on, awake and running BlackShard. The phone keeps no copy of your data, so with the computer off it can't show anything.
- The phone uses one profile at a time.
- Pairing, changing the mode, unpairing, the firewall permission, signing in and creating profiles, quitting and installing updates are done on the computer.
- In Local mode the phone needs the same network or the same VPN. Both modes use UDP, so on networks that block UDP entirely the phone may not connect.
- Managed needs Cloud Sync and a balance on the profile's credit key.
- On an iPhone or iPad the app works only from the Home Screen.
- Clearing the browser's data for the app, or removing it from the Home Screen, removes its pairing and its device key. The phone then pairs again as a new phone with a new code; remove the old entry with **Unpair**.

## Troubleshooting

| On the phone | What to do |
|---|---|
| **Can't reach your computer** | Make sure the computer is on and awake with BlackShard running. In Local mode, put the phone on the same network or VPN. If a firewall on the computer blocks the phone, the Connect a mobile device window says so: **Allow connections** opens the system's own permission prompt, **Firewall settings** opens the settings, and where an organisation has closed incoming connections the window offers **Switch to Managed**. Then tap **Try again**. If the computer's address changed, tap **Scan the code again**. |
| **Managed unavailable: balance ran out** | Add credits on the Collective page. The phone keeps trying the local addresses meanwhile. |
| **Managed unavailable: Cloud Sync isn't started** | Start Cloud Sync on the Collective page. |
| **Managed unavailable: the credit key was renewed** | Enter the new credit key in this profile on the computer. |
| **This QR code has been used or is no longer valid** | Open Connect a mobile device on the computer and scan the new code. |
| **This isn't a BlackShard pairing code** | Scan the code in the Connect a mobile device window. |
| **The camera couldn't be reached** | Allow camera access for the app's site in the browser's settings. |
| **This phone was unpaired** | The phone was unpaired on the computer. Scan a new code to pair again. |
| **… is locked** | Enter the profile's password. If the computer restarted where the system keychain isn't available, unlock the profile on the computer. If the profile has to change its password, change it on the computer first. |
| **Update the desktop app** | The phone app is newer than the desktop. Restart and update on the computer when it offers, then tap **Try again** on the phone. |
| **Add to the home screen first** (iPhone, iPad) | Open BlackShard from the Home Screen, not from Safari. |
| No notifications | Look at **On this phone** under **Notifications** on the Account page and follow what it says. Check that the two switches on the Account page are on, and that the profile is open on the computer and is the one the phone uses. On an iPhone, open BlackShard from the Home Screen. |

For working on the phone app (the browser preview, the phone layout checks and the development tunnel), see [Development](development.md#phone-over-a-development-tunnel).

## Related documents

- [Security](security.md#blackshard-mobile)
- [Obsidian Collective](collective.md#mobile-connections)
- [Architecture](architecture.md)
- [Updates](updates.md)
- [Engram World](../../world/README.md), your engram's home: a body and a house for your digital clone ([user guide](../../world/docs/en/user-guide.md))
