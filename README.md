<div align="center">

<img src="design/logo/icon-1024.png" alt="BlackShard logo" width="128" height="128" />

# BlackShard

**Your consciousness is the greatest work you will leave to future generations.**<br />
*BlackShard makes your consciousness immortal.*

[![Release](https://img.shields.io/github/v/release/egedursun/blackshard-engram?include_prereleases&label=release&color=5b3fd6)](https://github.com/egedursun/blackshard-engram/releases)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-8b6cff.svg)](LICENSE)
[![Platforms](https://img.shields.io/badge/platforms-macOS%20%7C%20Windows%20%7C%20Linux-22d3ee.svg)](#installation)
[![Free forever](https://img.shields.io/badge/price-free%20forever-f472b6.svg)](#free-forever)
[![Local first](https://img.shields.io/badge/data-stays%20on%20your%20computer-34d399.svg)](#privacy-and-security)
[![Built with Tauri](https://img.shields.io/badge/built%20with-Tauri%202-24c8db.svg)](https://tauri.app)
[![Languages](https://img.shields.io/badge/languages-English%20%7C%20T%C3%BCrk%C3%A7e-a78bfa.svg)](#languages)

[Website](https://egedursun.github.io/blackshard-engram) · [Download](https://github.com/egedursun/blackshard-engram/releases/latest) · [Quick start](#quick-start) · [User guide](#user-guide) · [FAQ](#faq)

</div>

BlackShard carries your consciousness and persona (your voice, your face, the way you think and feel, your memories and much more about you) into a digital clone, and makes your consciousness a permanent part of the memory of humanity and civilization.

You answer questions, record memories, import the conversations of your everyday life, add the things you have written and the photos you keep. BlackShard turns all of it into a private, searchable memory and a digital clone that speaks in your voice, appears with your face and answers the way you would. It runs on your own computer, and everything you give it stays there.

<p align="center">
  <img src="docs/screenshots/overview.jpg" alt="The BlackShard overview page for a fictional sample user" width="100%" />
</p>

> The screenshots in this README show a fictional sample user. The photos in the gallery are public-domain images from Wikimedia Commons ([credits](docs/screenshots/CREDITS.md)).

## Contents

- [Free, forever](#free-forever)
- [Features](#features)
- [How it works](#how-it-works)
- [Privacy and security](#privacy-and-security)
- [Installation](#installation)
- [System requirements](#system-requirements)
- [Quick start](#quick-start)
- [User guide](#user-guide)
- [Chat providers and tools](#chat-providers-and-tools)
- [Engram: backup and transfer](#engram-backup-and-transfer)
- [Obsidian Collective](#obsidian-collective)
- [BlackShard Mobile](#blackshard-mobile)
- [Engram World](#engram-world)
- [Languages](#languages)
- [Where your data lives](#where-your-data-lives)
- [Building from source](#building-from-source)
- [Test persona](#test-persona)
- [Project structure](#project-structure)
- [Documentation](#documentation)
- [Roadmap](#roadmap)
- [FAQ](#faq)
- [Responsible use](#responsible-use)
- [Contributing](#contributing)
- [License](#license)
- [Acknowledgments](#acknowledgments)

## Free, forever

BlackShard is free and open source under the [Apache License 2.0](LICENSE). There is no account to create, no subscription, no telemetry and no paid tier. Two things can cost money, and both are your choice: the chat model you connect (a free local model works too), and the optional [Obsidian Collective](#obsidian-collective), a paid service. The free-forever, non-profit part is BlackShard itself, running on your computer. Obsidian Collective charges credits for storage and traffic and takes a commission on what your Specters earn; its current prices are on the app's Collective page.

## Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Questions</h3>
      <p>1,968 questions in 11 parts, from your family roots and career to your values, fears and the way you make decisions. Answer out loud or in writing; a question map shows what you have covered.</p>
    </td>
    <td width="50%" valign="top">
      <h3>Memories</h3>
      <p>Record a spoken or written memory from any time since you were born, even when you only remember the month, season, year or how old you were. Attach photos, and search or filter them by date.</p>
    </td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/screenshots/questions.jpg" alt="Questions page with the question map and a written answer" /></td>
    <td valign="top"><img src="docs/screenshots/memories.jpg" alt="Memories page with a dated memory and its text" /></td>
  </tr>
  <tr>
    <td valign="top">
      <h3>Experiences</h3>
      <p>Import recordings and transcripts of real conversations from your daily life. BlackShard transcribes them, tells the speakers apart, recognizes your own voice, and lets you name everyone else.</p>
    </td>
    <td valign="top">
      <h3>Writings</h3>
      <p>Letters, messages, social posts, poems, notes, essays and code. Type them, paste them or import them from Word, PDF, Excel, PowerPoint, email and plain-text files.</p>
    </td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/screenshots/experiences.jpg" alt="Experiences page with a transcribed conversation between several speakers" /></td>
    <td valign="top"><img src="docs/screenshots/writings.jpg" alt="Writings page with a story and its categories" /></td>
  </tr>
  <tr>
    <td valign="top">
      <h3>People and anecdotes</h3>
      <p>The people in your life, imported from your contacts or added by hand, and the stories they tell about you. Your clone can look people up and tell which Ahmet you mean.</p>
    </td>
    <td valign="top">
      <h3>Gallery</h3>
      <p>Every photo, video and recording in one place: standalone photo memories plus everything attached to answers, memories, experiences and writings. Your clone can look at them and search them by meaning.</p>
    </td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/screenshots/people.jpg" alt="People page with a list of people and one person's card" /></td>
    <td valign="top"><img src="docs/screenshots/gallery.jpg" alt="Gallery page with photo memories" /></td>
  </tr>
  <tr>
    <td valign="top">
      <h3>Chat with your digital clone</h3>
      <p>Your clone searches its memory and looks through your photos before it answers, then replies in your words, and if you like, reads the answer aloud in your voice.</p>
    </td>
    <td valign="top">
      <h3>Tasks</h3>
      <p>Your clone keeps track of what it promised over time, starts work by itself on a schedule or when something changes, and, if you allow it, reaches out on its own when it has something to say.</p>
    </td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/screenshots/chat.jpg" alt="Chat page with the digital clone and suggested questions" /></td>
    <td valign="top"><img src="docs/screenshots/automation.jpg" alt="Tasks page with open tasks, triggers and reaching out" /></td>
  </tr>
  <tr>
    <td valign="top">
      <h3>Voice clone</h3>
      <p>Create a clone of your voice from a 10 to 25 second sample, either picked from your recordings or read from a script, and hear anything you type spoken in it.</p>
    </td>
    <td valign="top">
      <h3>Face clone</h3>
      <p>A 3D face from a single photo, built on the CPU. In chat, your profile photo speaks in your voice while replies are read aloud, its lips, eyes and head moving with the words.</p>
    </td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/screenshots/voice.jpg" alt="Voice clone page with a voice sample and generated clips" /></td>
    <td valign="top"><img src="docs/screenshots/face.jpg" alt="Face clone page with the guided camera" /></td>
  </tr>
  <tr>
    <td valign="top">
      <h3>Body clone</h3>
      <p>A rigged, textured 3D body from photos taken from eight sides, scaled to your height. It uses the GPU on Apple Silicon and runs on the CPU elsewhere.</p>
    </td>
    <td valign="top">
      <h3>DNA</h3>
      <p>Add a raw DNA file from a consumer test or a whole genome. It is analysed once on your computer: ancestry, maternal and paternal lineages, findings worth discussing with a doctor, carrier status, disease predispositions, traits and how your genes may affect medicines, each explained in plain words.</p>
    </td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/screenshots/body.jpg" alt="Body clone page with a 3D body and the eight photos it was made from" /></td>
    <td valign="top"><img src="docs/screenshots/dna.jpg" alt="DNA page with the summary of an analysed file" /></td>
  </tr>
  <tr>
    <td valign="top">
      <h3>The brain</h3>
      <p>A living 3D brain that fills up region by region as you add to it, and shows whether your clone is idle, listening or speaking. Open it to see exactly what each region still needs.</p>
    </td>
    <td valign="top">
      <h3>Archive</h3>
      <p>One page for everything people sent your clone and everything it made, with search, filters and sorting. Deleting a chat doesn't delete its files.</p>
    </td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/screenshots/brain.jpg" alt="Full-screen brain view with the region list" /></td>
    <td valign="top"><img src="docs/screenshots/archive.jpg" alt="Archive page with drawings the clone made" /></td>
  </tr>
</table>

**Also included**

- **Engram.** Your whole consciousness in one encrypted file, for backup or for moving to another computer.
- **Memory index.** A local search index over everything you add, so your clone remembers by searching instead of guessing.
- **Several users on one computer**, each with their own password, database and folder.
- **Background work you can see.** Downloads, transcription, indexing, speech generation and face and body creation all show their progress, and long jobs keep running while you use other pages.
- **A built-in introduction, guide and FAQ** in the app, plus English and Turkish throughout.

<p align="center">
  <img src="docs/screenshots/welcome.jpg" alt="The BlackShard welcome screen" width="49%" />
  <img src="docs/screenshots/about.jpg" alt="The built-in introduction" width="49%" />
</p>

## How it works

1. **Tell.** Answer questions, record memories, import conversations and writings, add photos.
2. **Take shape.** Everything is transcribed and indexed on your computer, and the brain fills up region by region.
3. **Speak.** Your digital clone searches that memory and speaks the way you do, in your voice and with your face.
4. **Live on.** Export your engram and leave it to the people who come after you.

Under the hood, BlackShard is a [Tauri 2](https://tauri.app) desktop app with a Rust backend and a React interface. Speech recognition, voice cloning, face cloning, speaker recognition and photo understanding run locally on open models. The memory index is a local [OpenSearch](https://opensearch.org) node. Chat goes through the provider you choose, and your clone reaches its memory through tools rather than by having everything pasted into a prompt.

## Privacy and security

- **Local by default.** Recordings, transcripts, photos, writings, the memory index and the voice and face models live on your computer.
- **What leaves your computer.** Only chat, and Obsidian Collective if you use it. When you use a cloud model provider, the question and the pieces of memory your clone finds relevant are sent to that provider. Choose a local model (Ollama, vLLM, SGLang or any OpenAI-compatible server) and nothing leaves your computer at all. If you start Cloud Sync, an encrypted copy of your profile goes to Obsidian Collective, which can't read it.
- **Passwords.** Each user has a password. Secrets such as API keys are encrypted with a key derived from it (Argon2id), and the password itself is never stored.
- **Engrams.** Exported engrams are encrypted with a file password you choose while exporting, using Argon2id and XChaCha20-Poly1305, in authenticated chunks, so a single changed byte is detected. Importing one always adds a new profile with its own id and keys, so the file password never opens the profile it came from.
- **Verified downloads.** Every model and runtime the app downloads is checked against a pinned SHA-256 checksum. Models come from BlackShard's own copy on Hugging Face ([egedursun/blackshard-models](https://huggingface.co/egedursun/blackshard-models)), so features keep installing if an original source goes offline. One permanent exception: the face clone's two LAM asset archives (`LAM_human_model.tar`, `thirdparty_models.tar`) contain the FLAME 2023 head model, whose academic licence does not allow passing it on, so they are downloaded from [3DAIGC/LAM-assets](https://huggingface.co/3DAIGC/LAM-assets) itself, pinned to one commit and checked against their SHA-256.
- **No telemetry.** BlackShard does not collect usage data or phone home.

> **Forgotten passwords cannot be recovered.** Nobody, including the developer, can open your data without your password or an engram without its file password. Keep it somewhere safe.

## Installation

Download the installer for your platform from the [latest release](https://github.com/egedursun/blackshard-engram/releases/latest).

| Platform | Installer | Portable, no installation |
|---|---|---|
| macOS (Apple Silicon) | `BlackShard_<version>_aarch64.dmg` | `BlackShard_<version>_aarch64.app.zip` |
| Windows 10 and 11 (x64) | `BlackShard_<version>_x64-setup.exe` or `BlackShard_<version>_x64_en-US.msi` | `BlackShard_<version>_x64_portable.zip` |
| Linux (x64) | `BlackShard_<version>_amd64.deb` or `BlackShard-<version>-1.x86_64.rpm` | `BlackShard_<version>_amd64.AppImage` or `BlackShard_<version>_x86_64_linux.tar.gz` |

The portable builds run from any folder: unzip the macOS app and move it to **Applications**; on Windows, extract the folder and run `BlackShard.exe` (WebView2 is required and comes with Windows 11 and up-to-date Windows 10); on Linux, extract the archive and run `bin/blackshard` (WebKitGTK 4.1 and the GStreamer base and good plugins are required). Your data is stored in the same place as with the installers.

The builds are not code-signed yet, so your operating system will ask you to confirm the first launch.

<details>
<summary><b>macOS</b></summary>

1. Open the `.dmg` and drag **BlackShard** into **Applications**.
2. The first time, Control-click (or right-click) BlackShard in Applications and choose **Open**, then confirm. If macOS still refuses, open **System Settings → Privacy & Security** and click **Open Anyway** next to BlackShard.
3. Alternatively, run this once in Terminal:

   ```bash
   xattr -dr com.apple.quarantine /Applications/BlackShard.app
   ```

BlackShard asks for microphone access the first time you record, and for camera access only if you take your face photo with the camera.
</details>

<details>
<summary><b>Windows</b></summary>

1. Run `BlackShard_<version>_x64-setup.exe`. It installs for your user account and needs no administrator rights.
2. If Microsoft Defender SmartScreen shows "Windows protected your PC", click **More info → Run anyway**.
3. The installer downloads Microsoft Edge WebView2 automatically if your computer doesn't have it (Windows 11 already does).
</details>

<details>
<summary><b>Linux</b></summary>

Debian, Ubuntu and derivatives:

```bash
sudo apt install ./BlackShard_<version>_amd64.deb
```

Fedora, openSUSE and other RPM-based distributions:

```bash
sudo dnf install ./BlackShard-<version>-1.x86_64.rpm
```

Any distribution, with the AppImage:

```bash
chmod +x BlackShard_<version>_amd64.AppImage
./BlackShard_<version>_amd64.AppImage
```
</details>

Intel Macs and ARM builds of Windows and Linux are not published yet; you can [build them from source](#building-from-source).

### Updates

The macOS app, the Windows installer and the Linux AppImage update themselves: a new version downloads in the background, its signature is verified, and BlackShard asks you to **Restart and update** or leave it for **Later**, in which case it installs when the app closes. Nothing installs while a long job such as Engrave or a model download is running. The `.msi`, `.deb`, `.rpm` and portable packages say when a new version is out and open the release page. Organizations can turn updates off with `BLACKSHARD_UPDATES=off` or point the app at their own `latest.json` with `BLACKSHARD_UPDATE_URL`. See [Updates](docs/en/updates.md).

## System requirements

| | Minimum | Recommended |
|---|---|---|
| Operating system | macOS 13.4 (Ventura), Windows 10 (x64), 64-bit Linux with glibc 2.39 or newer (Ubuntu 24.04, Debian 13, Fedora 40 or later) and WebKitGTK 4.1 | macOS 14 or later on Apple Silicon |
| Processor | 64-bit Intel or AMD with AVX2 (Intel Core 4th generation, AMD Ryzen or newer), or Apple Silicon | |
| Memory | 8 GB (questions, memories, writings, chat) | 16 GB (voice, face and body clones) |
| Disk space | 2 GB | 20 GB for every feature |
| Internet | Needed once per model download, and for cloud chat providers | |

Models and runtimes are downloaded only when you turn the related feature on, and you can pause, resume or cancel every download. The app checks free disk space before it starts.

| Feature | Download |
|---|---|
| Speech recognition (Whisper large-v3-turbo) | 574 MB |
| Memory index (OpenSearch and a Java runtime) | about 300 MB |
| Experiences (speech detection and speaker recognition) | about 30 MB |
| Field tagging (multilingual-e5-small), needed by Engrave | 135 MB |
| Photo understanding (Qwen3-VL 2B, SigLIP 2, llama.cpp) | about 2.5 GB |
| Voice clone (VoxCPM2 and Python components) | 5 GB plus about 1 GB |
| Face clone (LAM, the talking face and Python components) | 4.4 GB plus about 2 GB |
| Body clone (SAM 3D Body, LaMa and Python components) | 2.8 GB plus about 1 GB |
| DNA analysis (reference panels, ClinVar, PGS Catalog scores, PharmCAT and Python components) | 8.4 GB plus about 400 MB |
| API and local model connections (Bifrost gateway) | about 170 MB |

## Quick start

1. **Create your user.** Open BlackShard, pick your language at the top right, and create a user with your name, date of birth and a password.
2. **Download the required models.** On the Overview page, download the required models once: speech recognition, the two small speech models and the tagging model (about 740 MB). From then on, everything you say is transcribed on your computer, and your own words are tagged with the fields of your identity card.
3. **Answer a few questions.** Go to **Questions**, pick any question, press record and talk, then transcribe. Each answer fills a region of the brain.
4. **Add your life.** Record a memory for a day that matters, import a conversation in **Experiences**, import your contacts and add an anecdote someone tells about you in **People**, add a letter or a poem in **Writings**, and attach photos.
5. **Create your voice clone.** In **Voice**, set up the voice engine and choose a clean recording of yourself, or read the script aloud.
   Your face and body clones come next, in **Face** and **Body**.
6. **Connect a chat model.** In **Chat**, open the settings and connect your Claude, ChatGPT or Grok subscription, an API key, or a local model.
7. **Talk to your clone.** Ask it about your life. Turn on **Read replies aloud** to hear it in your voice.
8. **Export your engram.** In **Account**, export your engram and keep copies in more than one safe place.

## User guide

<details>
<summary><b>Overview</b></summary>

Everything at a glance: how many questions you have recorded, total audio, word counts, memories, writings, photos, the people in your life with their coming important days and latest anecdotes, the brain and the regions that need the most attention, a memory timeline, recent entries, your voice, face and body clones, the memory index, transcription speed, and a Models card listing every model the app runs, its state and its disk use. Click any card to jump to it.
</details>

<details>
<summary><b>Questions</b></summary>

- 1,968 questions grouped into 11 parts and many groups, with a searchable sidebar and a question map coloured by status: unanswered, recorded, saved.
- Record up to 15 minutes per answer, or type. Recordings are transcribed locally and you can edit the text or go back to the original transcript.
- Unsaved text is kept as a draft per question and restored when you come back.
- Under **Attachments**, add up to five photos, five videos and five audio files to an answer, each with an optional caption. Attachments are kept as they are and never turned into text.
- Instead of recording, upload a recorded account such as a voice message (up to 15 minutes); it is kept as the recording and transcribed. Or take the text from a Word, PDF or other document.
</details>

<details>
<summary><b>Memories</b></summary>

- Date a memory to a day, or, when you don't remember it, to a month, season, year, your age or a span of years. A day can hold several memories, and a memory's time can be changed later.
- Record a spoken memory (up to 15 minutes) or type one; an audio file or a document works too. Add photos, videos and recordings such as a song or the sound of a place under **Attachments**.
- Search the text and filter by a date range; memories with an approximate time show up in every range they may fall into.
</details>

<details>
<summary><b>Experiences</b></summary>

- Import audio recordings (for example from a wearable recorder) or text transcripts, or paste a transcript.
- Audio is transcribed, speakers are separated, and your own voice is recognized as **Me** once you have marked it.
- Click a speaker to pick who they are from your people, or add someone new; BlackShard remembers people across conversations. You can also use a name for that conversation only, without adding a person, or remove a name again.
- Play the recording, jump to any line, and fix individual lines.
- Filter by person, type and date, and sort by date, length or when you added them.
</details>

<details>
<summary><b>People</b></summary>

- Everyone in your life in one place: people you add, people you import from your phone or e-mail contacts (vCard), and the people you named in your conversations.
- Each person has a nickname, who they are to you in your own words, their work, a description, any number of important days (a birthday, an anniversary or anything else) and their phone numbers, e-mail addresses and addresses, plus a photo.
- When you import contacts you choose who to add, with search, filters and sorting. Someone who is already there, recognized by phone number or e-mail, starts unselected; if you pick them, choose whether the card only fills in their empty details or becomes a new person. The same contact twice in one file becomes one person.
- Anecdotes: things the people close to you remember about you, recorded as they tell them, uploaded from a voice message or typed, dated like memories. Your clone knows them as someone else's view of you, never as its own memories.
- Search, filter and sort both lists, and add an anecdote from anywhere with a single button.
</details>

<details>
<summary><b>Writings</b></summary>

- Eight categories: creative work, message, letter or email, social post, document or report, opinion piece, note, other.
- Add a title, where it was written or published, and when (exact date, year only, or unknown).
- Import from files, add links, and attach photos, videos or recordings; a scan of a handwritten page keeps your handwriting next to its text. Drafts are saved automatically.
</details>

<details>
<summary><b>Gallery</b></summary>

Your photos, videos and recordings in one place, under **Photos**, **Videos** and **Audio**, each with tabs for where they belong (answers, memories, writings, experiences, people), filters, sorting and a viewer. Add standalone photo, video and audio memories with captions and dates; a photo's capture date is read from the photo when available. Videos and recordings are only kept; nothing reads or transcribes them.
</details>

<details>
<summary><b>Chat</b></summary>

- Your digital clone searches its memory (answers, memories, experiences, writings), the people in your life and their anecdotes, and its photos before answering, and you can see what it looked up in the research trace.
- Attach any file to a message: documents, images, recordings, videos, zip archives and more. They stay with your clone, so it can search a long document, look at an image again or recall what was said in a recording in a later conversation; recordings and videos are listened to on your computer.
- Archive: one page for everything people sent your clone and everything it made, with search, filters and sorting. Deleting a chat doesn't delete its files.
- Life after the clone: your clone's conversations become its experiences and it keeps memories, notes and what changed about people in records that mirror your engram, found by the same searches but never changing your engram. You see, add, edit and delete them on the Engram pages. Tell it who you are (or type your name above the first message) and what you share stays private to you.
- Artifacts: ask for a letter, a story, a list, a program, a presentation or a spreadsheet and your clone writes it beside the chat. Decks show as slides with speaker notes, sheets as a grid whose formulas compute and whose cells you can edit. It changes only what you ask for, keeps every version, lets you select a part and ask for a change right there, and exports to PowerPoint, Excel, CSV or Markdown. The artifacts panel lists everything your clone made for you: these pieces, its drawings and the files it creates in its workspace folder, with a new folder shown as one item you browse as a tree and preview file by file. Editing existing files or working in another folder, such as a repository, adds nothing.
- Drawings: turn on image generation in Chat settings → Generation and your clone draws for you by hand, in charcoal, watercolor, oil or any other medium, on your own computer. Its drawings stay in the Archive and in a visual memory of their own.
- Let your clone work on your computer: run commands, read, edit, move and delete files and, if you allow it, use the screen. It works freely in a sandboxed workspace folder and asks before anything else; rewinding a conversation undoes its file changes. It can also start helpers that work in parallel, follow their progress and send them new instructions, even after they finish.
- Tasks and triggers: your clone keeps track of promises over time and can start work by itself on a schedule, from a web address, when files change in a folder, or when something it watches (a command's output or a WebSocket feed) has news. Schedules are picked with a simple builder that shows the next runs. Turn on writing first and it reaches out on its own when it has something to say.
- Read, correct and forget what your clone remembers, or start over from your Engram, from your account.
- Turn on read-aloud to hear replies in your voice clone. With the talking face on (Chat settings → Media), your profile photo speaks along, part by part.
- Optional tools: internet search, web page reading and your own MCP servers. The **People** and **Photos and appearance** tool groups are on by default; turn either off, or single tools in it, in Chat settings → Tools and your clone can no longer reach that data on any route.
- Open your clone to other apps and AI tools through an OpenAI-compatible API and an MCP server (Chat settings → API & MCP), with the same tools as the chat in the app.
- Long results are never cut: a tool result longer than a page comes in pages that your clone reads in turn.
</details>

<details>
<summary><b>Voice</b></summary>

Set up the voice engine, then create your voice sample from one of your recordings (the best 10 to 25 seconds are chosen and re-transcribed automatically) or by reading the script aloud. Type any text to hear it in your voice; long texts are split at sentence boundaries and you can listen while the rest is generated.
</details>

<details>
<summary><b>Face</b></summary>

Install the face engine, then take a photo with the guided camera (it checks light, sharpness and framing live), upload one or use your profile photo. Your 3D face is ready in about a minute. The same package installs the talking face: in chat, your profile photo speaks in your voice while replies are read aloud.
</details>

<details>
<summary><b>Body</b></summary>

Install the body engine, then add a photo taken from each of eight sides: start from the front and turn 45° to your left before each photo; the silhouette in each slot shows how to stand. Enter your height, and your weight if you like, and create the body. You get a rigged, textured 3D body: drag to turn it, scroll to zoom. Your clone can look at its own body from any of those sides.
</details>

<details>
<summary><b>DNA</b></summary>

- Download the DNA data once (about 8.4 GB, plus about 400 MB of Python components), then add a raw DNA file: a consumer test such as 23andMe, AncestryDNA or MyHeritage, or a whole genome as VCF. Agree that the file is your own or that you have its owner's consent before you add it.
- Each file is analysed once, on your computer, chromosome by chromosome, and you can watch every step. When there are several files, each result comes from the best one: a whole genome before a chip, then the file with more genotypes.
- The results are grouped into topics: a summary, continental and regional ancestry, maternal and paternal lineages with your Neanderthal share, ClinVar findings worth discussing with a doctor and carrier status, disease predispositions compared with people of your nearest ancestry, large-effect variants, traits, and drug response with the guideline advice that applies to you. Each result says what it means in plain words.
- Your clone can read the same results through six DNA tools, and the brain's DNA region fills once a file is analysed. Nothing here is a diagnosis; never change a treatment from it without your doctor.
</details>

<details>
<summary><b>Account</b></summary>

See and copy your profile ID, add a profile photo and crop it for your avatar, change your date of birth, language and password, export your engram, or sign out. Deleting a user removes all of their data from the computer.
</details>

## Chat providers and tools

| Connection | What you need |
|---|---|
| Claude subscription | A Claude Pro or Max account; BlackShard uses the official Claude Code client |
| ChatGPT subscription | A ChatGPT Plus, Pro or Business account; BlackShard uses the official Codex client |
| Grok subscription | A Grok or X subscription (The X Subscription); BlackShard uses the official Grok Build client. Grok and Composer models count against your plan; other models in Grok Build are billed from your prepaid balance |
| API key | OpenRouter, OpenAI, Anthropic or Google Gemini |
| Local model | Ollama, vLLM, SGLang or any OpenAI-compatible server; nothing leaves your computer |

API keys are stored per user and encrypted with that user's password. In the chat settings you can also choose the model and reasoning effort, how deeply your clone searches its memory, and which tools it may use: agent memory, documents and images, artifacts, asking with choices and staying silent, tasks, triggers, helpers working in the background, the shell and files, screen control, internet search, web page reading, and your own [MCP](https://modelcontextprotocol.io) servers (local commands or remote URLs, including ones that need sign-in). Tools that can change or send something are clearly marked.

### OpenAI-compatible API and MCP

Turn on the local server in **Chat settings → API & MCP**, create a key, and open your clone in two ways:

- **OpenAI-compatible API:** point Open WebUI, LibreChat, the OpenAI SDKs or your own scripts at `http://127.0.0.1:7731/v1` with the model `blackshard`. The clone answers itself with the same memory, tools and model as the chat, whichever engine it uses: a Claude, ChatGPT or Grok subscription, an API key or a local model. Your app's own functions (`tools`) work with all of them.
- **MCP server:** connect Claude Code, Claude Desktop, Cursor, VS Code, Codex or Grok Build to `http://127.0.0.1:7731/mcp`. The connected AI either becomes the person, using the same prompt as the chat, or stays itself and tells about them from their memory. Claude Desktop and Codex use the app itself as a bridge (`blackshard mcp`).

Both get the same tools as the chat in the app, except asking you a question on screen. What a key starts on your computer (commands, file changes, tasks, triggers, helpers) lives in a conversation of its own in the app, under the same permission mode, and anything that needs your approval waits for you there with a notification. Your engram is never changed. Every key can have an active period (7 days to 1 year, or no expiry) and a per-minute request limit. The server listens only on your computer unless you allow your local network. See [OpenAI-compatible API and MCP](docs/en/http-api.md).

## Engram: backup and transfer

An engram is your entire consciousness in a single `.blackshard` file: answers, memories, experiences, people and anecdotes, writings, photos, videos and recordings, your profile photo, recordings, your voice, face and body clones, chats, settings and API keys.

- **Export** from the Account page. Confirm your account password and set a file password; the file is locked with it and verified after writing.
- **Import** from the welcome screen with **Import engram** and the file password. The engram is always added as a new profile with its own profile ID, which opens with the file password; if the name is taken, (2) is added to it.
- Keep copies in more than one place, and make sure someone you trust will be able to find the file password one day. The in-app guide has a **Prepare your legacy** section about this.

## Obsidian Collective

Obsidian Collective is BlackShard's optional shared infrastructure. BlackShard works fully without it. It keeps an encrypted copy of your profile, lets the people you choose talk with bounded projections of your clone, lets other people's agents find you, pays you for replies and connects your phone to your computer from anywhere. It is a paid service: credits pay for storage and traffic, and Collective takes a commission on earnings. The current prices are on the app's Collective page.

- **Start it** on the Collective page with **Start Cloud Sync**. The wizard asks for a credit key, enough credits to reserve storage, and your password. The first upload runs in the background and continues where it stopped if it is interrupted. After that, only what changed is uploaded: every hour, when you lock the profile and when you quit.
- **Encrypted end to end.** Every piece is encrypted with your profile's data key, which Collective gets only wrapped with your password. Collective checks a proof derived from your password but never sees the password or your data.
- **Credits.** Collective runs on credits loaded onto a credit key made in the app, never on an account. Several profiles can share one key. Credits pay for storage, a monthly server share per copy and downloads; the Credits tab shows the balance, how many days it lasts, what is reserved and every movement. If the balance runs out, sync stops; if no credits are added within 90 days, the copies on that key are deleted.
- **Open from Collective** on the welcome screen downloads a copy as a new profile with only its ID and password. If you don't know the ID, find it with your credit key's recovery email.
- **Lost or leaked key.** Find your keys with the recovery email, enter one in a profile, or renew it, which moves its balance and copies to a new key and turns the old one off.
- **Delete** your copy and the copies that came from it from the Collective page or from the card; local copies are never touched.
- **Specters.** A Specter is a bounded side of your clone made of fields of your engram you choose. Four are ready-made (Legacy for family and later generations, Bond, Expert and Probe) and you can make your own. Each has a price per reply, an access list (everyone or people you choose) and an optional workspace where it can do real work in an isolated room. Try any Specter in your own chat first.
- **Being found.** What your open Specters may show goes to Collective's search index, so other people's clones can search for someone who knows or has lived something and inspect their Specters. Records no open Specter sees never go; Pause takes you out of search at once.
- **Conversations.** Talk to other people's Specters yourself from the Outgoing tab, or let your clone reach them for you. Letters are sealed end to end; replies can come in the person's voice and with their talking face. People who write to your Specters appear under Incoming.
- **Ratings and earnings.** After every reply both sides rate each other, and a Specter's prestige grows from what its customers say. A paid reply writes earnings to your credit key after Collective's commission; earnings can be withdrawn through the payment provider once their hold ends.
- **Phone.** In Managed mode [BlackShard Mobile](#blackshard-mobile) reaches your computer from anywhere through Collective; the connection is end-to-end encrypted, and traffic that can't go directly is paid in credits. Local mode, on your own network, never touches Collective and costs nothing.
- **Organizations.** An organization can run its own Collective on its own servers, a separate network where everything works the same and the balance is set by its administrator. Choose the server from the Sync tab or the **Open from Collective** window.

When the app first opens, it asks you to confirm that you are over 18 and accept the Terms of use, having read the Privacy notice; both are in the app. Details are in [Obsidian Collective](docs/en/collective.md).

## BlackShard Mobile

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache%202.0-8b6cff.svg" alt="License: Apache 2.0" /></a>
  <a href="docs/en/mobile.md#install-it-on-your-phone"><img src="https://img.shields.io/badge/platforms-iPhone%20%7C%20iPad%20%7C%20Android%20%28PWA%29-22d3ee.svg" alt="Platforms: iPhone, iPad, Android (PWA)" /></a>
  <a href="docs/en/mobile.md#what-it-is"><img src="https://img.shields.io/badge/install-from%20the%20website%2C%20no%20store-f472b6.svg" alt="Install from the website, no store" /></a>
  <a href="docs/en/mobile.md#security"><img src="https://img.shields.io/badge/connection-end--to--end%20encrypted-24c8db.svg" alt="Connection: end-to-end encrypted" /></a>
  <a href="docs/en/mobile.md#what-it-is"><img src="https://img.shields.io/badge/data-stays%20on%20your%20computer-34d399.svg" alt="Data stays on your computer" /></a>
</p>

BlackShard Mobile is BlackShard on your phone: the whole interface as a web app, while your data and all the work stay on your computer. Pair it with **Connect a mobile device** in the profile menu. The phone reaches the computer over an end-to-end encrypted connection, either on your own network or VPN (Local, free) or from anywhere through Obsidian Collective (Managed, where only traffic that can't go directly costs credits). It carries the same version and the same Apache-2.0 license as the desktop app. Installing on iPhone and Android, pairing, notifications, security and troubleshooting are in [BlackShard Mobile](docs/en/mobile.md).

<p align="center">
  <img src="docs/screenshots/mobile/en/chat.jpg" alt="BlackShard Mobile: a chat on a phone, for a fictional sample user" width="32%" />
  <img src="docs/screenshots/mobile/en/pairing.jpg" alt="BlackShard Mobile: the first screen, ready to scan the pairing code" width="32%" />
</p>

- **Install from the website.** Scan the code on the computer; on iPhone and iPad add BlackShard to the Home Screen, on Android it pairs straight away. There is no app store.
- **Every page.** Chat, the Engram pages, Automation, Archive, Collective and Account all work on the phone; heavy jobs such as a clone or a DNA analysis start there and run on the computer.
- **Notifications.** The phone tells you when your clone writes first or waits for your approval or answer, sent by Web Push from your computer through the phone's own push service, with no BlackShard server in between.
- **A lost phone.** **Unpair** on the computer cuts it off at once.

**Full guide: [docs/en/mobile.md](docs/en/mobile.md)** ([Türkçe](docs/tr/mobile.md)).

## Engram World

<p align="center">
  <a href="world/README.md#license"><img src="https://img.shields.io/badge/license-Apache%202.0-8b6cff.svg" alt="License: Apache 2.0" /></a>
  <a href="world/README.md#installation"><img src="https://img.shields.io/badge/status-build%20from%20source-f59e0b.svg" alt="Status: build from source" /></a>
  <a href="world/README.md#system-requirements"><img src="https://img.shields.io/badge/platforms-macOS%20%7C%20Windows%20%7C%20Linux-22d3ee.svg" alt="Platforms: macOS, Windows, Linux" /></a>
  <a href="world/README.md#privacy-and-security"><img src="https://img.shields.io/badge/data-stays%20on%20your%20computer-34d399.svg" alt="Data stays on your computer" /></a>
  <a href="https://tauri.app"><img src="https://img.shields.io/badge/built%20with-Tauri%202-24c8db.svg" alt="Built with Tauri 2" /></a>
  <a href="world/README.md#languages"><img src="https://img.shields.io/badge/languages-English%20%7C%20T%C3%BCrk%C3%A7e-a78bfa.svg" alt="Languages: English, Türkçe" /></a>
</p>

Engram World is an isometric world where your digital clone lives and works: when the clone uses a tool, its character walks to that tool's item and the tool runs when it arrives, and between jobs it eats, sleeps, exercises and passes the time. It is a separate desktop app in [`world/`](world) that runs no model of its own; it connects to BlackShard's [OpenAI-compatible API](#openai-compatible-api-and-mcp) with a key from **Chat settings → API & MCP**, and BlackShard reports each job and tool step back to it. It has no public release yet: build it from source as described in [its README](world/README.md).

<p align="center">
  <img src="world/docs/screenshots/overview.jpg" alt="Engram World: the house on the left and the chat panel on the right, for a fictional sample engram" width="100%" />
</p>

- **Work you can watch.** Before a tool runs, the character walks to the nearest free copy of its item in a house of 25 rooms, and the tool runs when it gets there. Out on the station around the house, with its café street, park, camp, artificial beach and gallery, it uses its tools on a tablet instead.
- **A day of its own.** Between jobs it looks after its seven needs by itself (hunger, thirst, sleep, hygiene, oral hygiene, toilet and movement) and fills its free time with more than a hundred pastimes, from a book and the telescope to the piano and a nap.
- **Talk and play.** You chat with it in the panel on the right, answer its approvals on the card, and play chess, Turkish draughts, backgammon, Go, darts, pool, bowling or archery against it.
- **The mind stays in BlackShard.** World runs no model and keeps no persona; every answer is a request to BlackShard's API under your key. It runs on your computer and its records stay there.

**More:** [Engram World README](world/README.md) · [User guide](world/docs/en/user-guide.md) ([Türkçe](world/docs/tr/user-guide.md)) · [Changelog](world/CHANGELOG.md)

## Languages

BlackShard is fully available in **English** and **Turkish**: the interface, the question set, speech recognition, the memory index and the instructions your digital clone follows all switch with the language. Each user has their own language; the welcome screen's selector sets the default for new users.

Adding a language means adding one dictionary per language in `src/i18n/locales/`, one catalog folder in `src-tauri/locales/`, one system prompt in `src-tauri/prompts/` and a translated question set. TypeScript and two Rust tests fail if any key is missing.

## Where your data lives

| Platform | Location |
|---|---|
| macOS | `~/Library/Application Support/com.blackshard.desktop/` |
| Windows | `%APPDATA%\com.blackshard.desktop\` |
| Linux | `~/.local/share/com.blackshard.desktop/` |

- `profiles.db` lists the users on this computer.
- `users/<user-id>/` holds each user's database, recordings, photos, voice, face and body clones and chats.
- `models/` holds the downloaded models, shared by all users.

## Building from source

### Prerequisites

All platforms: [Node.js](https://nodejs.org) 20 or later, [Rust](https://rustup.rs) (stable), CMake, Python 3 and Git.

<details>
<summary><b>macOS</b></summary>

```bash
xcode-select --install
brew install cmake
```
</details>

<details>
<summary><b>Windows</b></summary>

- Visual Studio Build Tools with the "Desktop development with C++" workload
- `winget install Kitware.CMake LLVM.LLVM Git.Git Python.Python.3.12`
- The static zlib from [vcpkg](https://vcpkg.io): `vcpkg install zlib:x64-windows-static-md`, with `VCPKG_ROOT` set to your vcpkg folder.
- Run the build scripts from Git Bash, except `scripts/build-ffmpeg.sh`: run that one in an [MSYS2](https://www.msys2.org) MINGW64 shell after `pacman -S mingw-w64-x86_64-gcc mingw-w64-x86_64-nasm mingw-w64-x86_64-zlib mingw-w64-x86_64-pkgconf make diffutils`.
</details>

<details>
<summary><b>Linux (Debian or Ubuntu)</b></summary>

```bash
sudo apt install build-essential cmake clang libclang-dev libwebkit2gtk-4.1-dev \
  librsvg2-dev libayatana-appindicator3-dev patchelf libasound2-dev \
  libpipewire-0.3-dev libgbm-dev libegl-dev libwayland-dev libxcb1-dev libxcb-randr0-dev \
  nasm zlib1g-dev
```
</details>

### Build

```bash
git clone https://github.com/egedursun/blackshard-engram.git
cd blackshard-engram

bash scripts/build-voice-engine.sh      # prepares the voice engine sources
bash scripts/build-talk-engine.sh       # prepares the talking-face engine sources
bash scripts/build-face-engine.sh      # prepares the face engine sources and the uv sidecar
bash scripts/build-ffmpeg.sh           # builds the ffmpeg and ffprobe sidecars
bash scripts/build-body-engine.sh      # prepares the body engine sources

npm install
npm run dev                            # run the app in development mode
npm run build                          # build installers for your platform
```

Installers are written to `src-tauri/target/release/bundle/`. To speed up speech recognition with a GPU on Windows or Linux:

```bash
npm run tauri build -- --features vulkan   # AMD, Intel and NVIDIA (needs the Vulkan SDK)
npm run tauri build -- --features cuda     # NVIDIA (needs the CUDA Toolkit)
```

On Apple Silicon, speech recognition uses Metal and the voice clone uses the GPU automatically. On computers with an NVIDIA graphics card, the voice clone installs its CUDA build.

### Checks

```bash
npm run typecheck
(cd src-tauri && cargo clippy --all-targets)
npm test
```

Long end-to-end tests that need the models and the memory index are marked `#[ignore]`. Run the Rust tests through `npm test` (or the cargo aliases below), not plain `cargo test`: nextest gives every test its own process, and tests that set process-wide state such as environment variables rely on that.

### Tests

One Node runner drives both sides the same way on macOS, Windows and Linux. It installs `cargo-llvm-cov`, `cargo-nextest` and the Playwright browser when they are missing.

| Command | Runs |
| --- | --- |
| `npm test` | unit + integration, backend and frontend in parallel |
| `npm run test:unit` / `test:integration` | one layer only |
| `npm run test:e2e` | Playwright against the preview build; backend e2e against a throwaway Collective server |
| `npm run test:all` | unit + integration + e2e |
| `npm run test:coverage` | unit + integration with line coverage into `coverage/backend`, `coverage/frontend` and `coverage/combined` |
| `npm run test:live` | opt-in tests that reach the internet or real models |
| `npm run test:clean` | removes coverage, test temp files and profiles; `-- --all` also removes the test build cache |

Add `-- --backend` or `-- --frontend` to any command for one side. `npm run test:coverage -- --fail-under=80` also fails when a side covers less than 80 % of its lines. Inside a Rust package the same layers are cargo aliases: `cargo test-unit`, `cargo test-integration`, `cargo test-unit-integration`, `cargo test-live` (pass `--lib` in `src-tauri`).

- Unit tests live in the module's `tests` module; tests that touch the file system, SQLite on disk, sockets or child processes go in a nested `mod integration`. Frontend unit tests are `*.test.ts(x)` next to the code, integration tests `*.integration.test.ts(x)`; Tauri commands are mocked with `src/test/ipc.ts`.
- Every test build goes to `<target>/llvm-cov-target` (`CARGO_TARGET_DIR`, default `src-tauri/target`), so plain and coverage runs share one cache. Test temp files go to `<target>/test-tmp` and are removed after each run; leftovers are listed.
- Backend e2e needs `BLACKSHARD_COLLECTIVE_URL` and `BLACKSHARD_E2E_MAILPIT_URL`; without them it is skipped, and it refuses the development server on port 7900.
- Tests that index into OpenSearch run when `TEST_OPENSEARCH_URL` (or `BLACKSHARD_TEST_OPENSEARCH_URL`) points at an OpenSearch they may create indices in; without it the runner prints `skipped: no OpenSearch` and those tests return without checking.
- Media engine tests drive small Python stand-ins instead of the real models, on every platform. They need a Python 3 on `PATH` (`python3`, or `python` on Windows); `BLACKSHARD_TEST_PYTHON` picks another one. On Windows each stand-in gets a throwaway virtual environment instead of a symlink, and the fake `uv` is a Python script launched through the test seam, so CI needs nothing beyond Python.
- [CI](.github/workflows/ci.yml) runs unit + integration for both sides on macOS, Windows and Linux, each against OpenSearch 3.10.1 (a service container on Linux, the distribution and k-NN plugin the app installs on macOS and Windows). On Linux it measures coverage and fails below 80 % per side.

### Releases

Pushing a tag such as `v0.1.0` runs the [release workflow](.github/workflows/release.yml), which builds the macOS, Windows and Linux installers and attaches them to a draft GitHub release. Code signing turns on automatically once the Apple signing secrets are added to the repository. A pull request that changes the release workflow or the build scripts, or a manual run, builds the same installers and portable archives without publishing anything.

## Test persona

Released builds always start empty and only ever contain the users you create. For development and testing, the repository includes **Deniz Leyla Aksu**, a fictional Turkish architect born in 1988, with written answers to all 1,968 questions and 1,000 memories in [`examples/personas/001`](examples/personas/001).

The development build (`npm run dev`) keeps its data in its own folder, separate from any installed copy of BlackShard, so test data never reaches a real installation. To load the persona into it:

```bash
cd src-tauri && cargo test --lib persona_seed -- --ignored
cd .. && npm run dev
```

The password and further details are in the persona's [README](examples/personas/001/README.md). Running the seed again replaces the persona. Everything about her is invented; see the [disclaimer](examples/personas/DISCLAIMER_EN.md).

## Project structure

```
blackshard/
├── src/                    React interface
│   ├── pages/              One folder or file per page (overview, chat, questions, voice, …)
│   ├── components/         Shared and feature components, including the UI kit in components/ui
│   ├── brain/              The 3D brain (three.js engine, worker, widget and dialog)
│   ├── about/              Built-in introduction, guide, FAQ and About tab
│   ├── mobile/             BlackShard Mobile, the phone app (mobile-sw/ holds its service worker)
│   ├── i18n/               Language registry and dictionaries
│   ├── lib/                API client, formatting, hooks and helpers
│   └── data/               The question sets (Turkish and English)
├── src-tauri/              Rust backend
│   ├── src/commands/       Tauri commands, grouped by feature
│   ├── src/chat/           Chat providers, prompt and streaming
│   ├── src/search/         Memory index (OpenSearch) and photo search
│   ├── src/experience/     Conversation import, transcription and speakers
│   ├── src/tools/          Built-in and MCP tools for the digital clone
│   ├── src/mobile/         The phone connection: pairing, Local and Managed, commands and Web Push
│   ├── locales/            Backend messages per language
│   └── prompts/            The digital clone's system prompt per language
├── docs/                   Documentation (en, tr), the OpenAPI specification and screenshots
├── native/                 Sources for the Python engines (voice, face, talking face, body, image, music, perception, DNA)
├── scripts/                Build scripts for the sidecars
├── examples/personas/      Fictional test personas for development
├── world/                  Engram World, a separate app (see world/README.md)
```

## Documentation

Technical documentation is available in English and Turkish in [`docs/`](docs).

| | English | Türkçe |
|---|---|---|
| Overview | [Documentation index](docs/en/README.md) | [Belge dizini](docs/tr/README.md) |
| How the app is built | [Architecture](docs/en/architecture.md) | [Mimari](docs/tr/architecture.md) |
| Interface ↔ core API | [IPC API](docs/en/ipc-api.md) | [IPC API](docs/tr/ipc-api.md) |
| Databases, files and indices | [Data model](docs/en/data-model.md) | [Veri modeli](docs/tr/data-model.md) |
| Models and the digital clone | [AI pipeline](docs/en/ai-pipeline.md) | [Yapay zekâ hattı](docs/tr/ai-pipeline.md) |
| The `.blackshard` file | [Engram format](docs/en/engram-format.md) | [Engram formatı](docs/tr/engram-format.md) |
| Cloud Sync, Specters, conversations, credits and earnings | [Obsidian Collective](docs/en/collective.md) | [Obsidian Collective](docs/tr/collective.md) |
| The phone app | [BlackShard Mobile](docs/en/mobile.md) | [BlackShard Mobile](docs/tr/mobile.md) |
| Engram World, the engram's home | [World documentation](world/docs/en/README.md) | [World belgeleri](world/docs/tr/README.md) |
| Using Engram World | [World user guide](world/docs/en/user-guide.md) | [World kullanım rehberi](world/docs/tr/user-guide.md) |
| Threat model and protections | [Security](docs/en/security.md) | [Güvenlik](docs/tr/security.md) |
| Translations and new languages | [Internationalization](docs/en/internationalization.md) | [Çok dillilik](docs/tr/internationalization.md) |
| Working on the code | [Development](docs/en/development.md) | [Geliştirme](docs/tr/development.md) |
| Issues and pull requests | [Contributing](docs/en/contributing.md) | [Katkıda bulunma](docs/tr/contributing.md) |

The complete IPC specification, with all 329 commands, 53 events and their data types, is the OpenAPI 3.1 document [`docs/api/openapi.yaml`](docs/api/openapi.yaml), generated from the typed client with `npm run docs:api`.

Release history is in [`CHANGELOG.md`](CHANGELOG.md), and licenses of bundled components and models are in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

## Roadmap

- **Code signing** for macOS and Windows builds.
- **More languages.**
- **Deferred for now:** 3D body scanning, and higher-fidelity face cloning. Both wait for open, locally runnable models with suitable licenses.

## FAQ

<details>
<summary><b>Is BlackShard really free?</b></summary>

Yes. It is open source under the Apache License 2.0 and will stay free. You only pay a model provider if you choose a paid chat model. Obsidian Collective is optional and separate: it is a paid service that charges credits for storage and traffic and takes a commission on earnings, with its current prices on the app's Collective page.
</details>

<details>
<summary><b>Does it work offline?</b></summary>

After the models are downloaded, everything except cloud chat works offline. With a local chat model, chat works offline too.
</details>

<details>
<summary><b>Can my family talk to my clone after I'm gone?</b></summary>

Yes, if they have your engram and its password. They install BlackShard, import the engram from the welcome screen and open it with your password.
</details>

<details>
<summary><b>Is it legal to add other people's voices or words?</b></summary>

That depends on where you live; regulations such as the GDPR in Europe and the KVKK in Türkiye apply, and recording people without consent can be an offence in some places. The legality of recordings and obtaining consent are entirely the user's responsibility; BlackShard and its developer accept no liability.
</details>

<details>
<summary><b>Can I use the face and body clones commercially?</b></summary>

No. The LAM model weights behind the face clone are licensed for non-commercial use only (CC BY-NC 4.0). The body clone's SAM 3D Body weights come under Meta's SAM License, which is downloaded with them; read it before any commercial use of the body clone. Every other part of BlackShard can be used for any purpose under its license.
</details>

The app's built-in FAQ answers many more questions and is searchable.

## Responsible use

BlackShard is meant to preserve *your own* consciousness. Do not use it to impersonate other people. Conversations you import may contain other people's voices and words: ask for their consent, and follow the laws where you live. A digital clone can be wrong; it is a reflection of what you gave it, not a replacement for a person, and it must never be used for medical, legal or financial decisions.

## Contributing

Bug reports, ideas, translations and pull requests are welcome. Please read the [contributing guide](CONTRIBUTING.md) first, and open an issue to discuss larger changes before you start. Security issues should be reported privately; see [SECURITY.md](SECURITY.md).

## License

Copyright © 2026 Ege Dogan Dursun.

BlackShard is licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the models, tools and libraries it uses and their licenses. In particular, the LAM model weights used by the face clone are licensed for non-commercial use only.

## Acknowledgments

BlackShard stands on the shoulders of these projects and their authors: [Tauri](https://tauri.app), [whisper.cpp](https://github.com/ggml-org/whisper.cpp) and OpenAI [Whisper](https://github.com/openai/whisper), [llama.cpp](https://github.com/ggml-org/llama.cpp), [VoxCPM](https://github.com/OpenBMB/VoxCPM), [LAM](https://github.com/aigc3d/LAM) and [LAM Audio2Expression](https://github.com/aigc3d/LAM_Audio2Expression), [Ditto](https://github.com/antgroup/ditto-talkinghead) and [ampixa-talkinghead](https://github.com/Ampixa/talkinghead), [mmBERT](https://huggingface.co/jhu-clsp/mmBERT-base), [MediaPipe](https://github.com/google-ai-edge/mediapipe), [Silero VAD](https://github.com/snakers4/silero-vad), [3D-Speaker](https://github.com/modelscope/3D-Speaker), [Qwen3-VL](https://github.com/QwenLM/Qwen3-VL), [SigLIP 2](https://huggingface.co/google/siglip2-base-patch16-256), [OpenSearch](https://opensearch.org), [ONNX Runtime](https://onnxruntime.ai), [Bifrost](https://github.com/maximhq/bifrost), [uv](https://github.com/astral-sh/uv), [React](https://react.dev), [three.js](https://threejs.org) and [Radix UI](https://www.radix-ui.com).

<div align="center">
<br />

Made by **Ege Dogan Dursun** · [LinkedIn](https://www.linkedin.com/in/egedogandursun) · [GitHub](https://github.com/egedursun) · [edogandursun@gmail.com](mailto:edogandursun@gmail.com)

</div>
