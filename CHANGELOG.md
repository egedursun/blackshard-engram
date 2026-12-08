# Changelog

All notable changes to BlackShard are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Presentations and spreadsheets: your clone can write a slide deck (in Markdown, with speaker notes) or a spreadsheet (CSV with formulas such as SUM, AVERAGE and IF) as an artifact. Decks show as slides with thumbnails, sheets as a grid whose cells you can edit in place, and both export from the app: decks as PowerPoint (.pptx) or Markdown, sheets as Excel (.xlsx, formulas kept) or CSV. The clone can export any piece into its workspace with `artifact_export` and hand the file on.
- Watches: a new kind of trigger keeps something under watch, as Claude Code's Monitor does. A command or script runs in the background and every line it prints is an event (a log line with an error, a changed web page or price, a finished build), or a WebSocket feed is listened to; events wake your clone at most once a minute, and it hears how the watch ended. Watches start again when the app opens, and `trigger_history` shows every run with the event it carried. Folder triggers and watches now wait for a busy conversation instead of skipping the event.
- Helpers can be managed: `agent_list` and `agent_status` show what each helper is doing without waiting, and `agent_message` steers a working helper or picks up a finished one from where it left off, with everything it found. You can do the same from the helper panel.
- `reach_out` works from any of your clone's work in the app, not only when it writes first: a task, a trigger, a watch or a helper's job can tell you something right away, with a notification. `reach_out_list` lets it see what it already told you.
- `file_move` and `file_delete` move, rename and delete files and folders; rewinding the conversation undoes them, even for large files and whole folders.
- The OpenAI-compatible API and MCP get every tool the app's chat has, except `ask_user`: the shell and files, the screen, tasks, triggers and watches, helpers, listening, `artifact_export`, `reach_out` and the presentation and spreadsheet tools. Each key has a lasting work conversation in the app, named after the key, where what it starts lives and where approvals wait for you, with a notification. Over the API each piece the clone writes gets download links under the reply, in every format it exports to, served by the new `GET /v1/files/{id}.{format}`.
- The development build signs in by itself when `src-tauri/.dev-signin.json` (ignored by git) names a test profile and its password.
- Drawings: with image generation turned on in the new **Generation** tab of the chat settings (off by default), your clone draws pictures by hand when asked or of its own accord in a message it writes first: charcoal, watercolor, oil and more, or a realistic painting when someone asks for a photo. Turning it on shows the download size and where it will run before anything downloads, the download can be paused, resumed and cancelled, and **Remove model** frees the space. Drawings appear under the message, in **Archive → Made → Images** with their prompt and seed, and in a visual memory of their own that the clone searches with `drawing_search` and `drawing_view`, kept apart from the engram. Over the OpenAI-compatible API a signed image link is added to the reply, served by the new `GET /v1/files/{id}.png`; over MCP `draw` returns the image and every drawing is a `blackshard://drawing/<id>` resource. It runs on the GPU of Apple Silicon Macs and on NVIDIA cards on Windows and Linux, otherwise on the processor; see [Drawings](docs/en/ai-pipeline.md#drawings).
- People: a new page in the Engram group, between Experiences and Writings, keeps everyone in your life in one place: people you add, import from a vCard contacts file or named in your conversations. Each person has a nickname, who they are to you in your own words, their work, a description, any number of important days, phone numbers, e-mail addresses, addresses and a photo. Importing contacts lets you choose who to add, with search, filters, sorting and select all; someone who is already there only gets their empty details filled in, unless you choose to add the card as a new person, and the same contact twice in one file becomes one person. The Overview has a People card with coming important days and the latest anecdotes, the Gallery a People tab, and the brain a new People region.
- Anecdotes: what the people close to you remember about you, recorded as they tell it, uploaded from a voice message or typed, and dated like a memory. They are kept apart from your own memories so that your clone knows them as someone else's view of you. Add one from the People page, from a person's card or from any person in the list.
- Your clone can look people up with `find_people` and read everything about one person with `read_person`, in the app, for helpers, over MCP and through the OpenAI-compatible API. When someone tells it their name, it also sees the people in your life with that name and what tells them apart. A new **People** group in Chat settings → Tools turns all of this off at once, including the people index and the photos of people and anecdotes.
- Answers, memories and anecdotes accept an audio file, such as a voice message, in place of a recording (it is kept and transcribed), and can take their text from a Word, PDF or other document.
- Attachments: answers, memories, anecdotes, writings and experiences can hold up to five videos and five audio files beside their photos, each with an optional caption: a song, the sound of a place, a moment on video. They are kept as they are and never transcribed, captioned or indexed. The Gallery has Photos, Videos and Audio tabs, and standalone video and audio memories can be added there like photo memories. The brain has two new regions for them: videos in the lateral occipital cortex, where motion is seen (taken from the photo region), and audio along the upper edge of the temporal lobe, where the auditory cortex lies. They fill up at 30 videos and 100 audio files. The People region now sits in both temporal poles, where knowledge of familiar people is kept, instead of a patch of the right frontal lobe. Choosing a region in the brain shows all of it, filled and in grey, so its full extent is easy to see.
- The clone can look at its whole body with `see_own_body`, choosing one of the eight sides its body clone was photographed from, so it can talk about its build, height and posture. The answer carries the height and weight you entered. It works in the app, for helpers, over MCP and through the OpenAI-compatible API.
- Body clone: a new Body page, right under Face, builds a rigged, textured 3D body from eight photos taken from eight sides. Each photo slot shows the A-pose to stand in from that side, the photos are kept with your engram, and the body is scaled to the height you enter (weight is optional and stored for information only). The model can be turned and zoomed in the app, fills the body area of your clone's brain, and appears on the Overview with its own card and in the Models list. Everything runs on your computer; see [Body clone](docs/en/ai-pipeline.md#body-clone).
- The Gallery shows a banner to download the photo analysis models ahead of time, and the Experiences page one for the speech models that transcribe recordings and tell speakers apart. Both downloads can be paused, resumed and cancelled like the voice and face models, and they still start on their own when they are first needed.
- A Models card near the bottom of the Overview lists every model the app runs on this computer, whether it is ready, downloading or paused, and how much disk it uses; each row opens the page where it is installed.
- The app notices when another process, such as a development seed, writes to the signed-in user's data, and reloads what it shows by itself.
- The in-app guide and FAQ cover the body clone, People and anecdotes, contact import and audio or document import.

### Fixed

- Saving an API connection, an MCP server or a server card no longer leaves its spinner turning forever in the development build: the form now notices that it is still open and shows the result. A connection that was saved but returned no models is shown as a warning, not as a success.
- `SearchIndexTool` returns as many hits as asked for, up to OpenSearch's own limit of 10,000, instead of stopping at 100 without saying so, and a `size` written inside the query is honoured. A search too large to return at once explains how to read it in parts.
- No tool result is cut any more. A result longer than a page comes in pages that the clone reads with the new `result_page` tool; this covers every tool, the person's own MCP servers and MCP clients, including `become_persona`. Shell output, background command output, long lines in files, folder listings, helper reports, messages to helpers, reached-out messages, trigger history and webhook and watch events were cut before; they are now kept whole. `file_view`, `artifact_view`, `doc_read`, `web_fetch` and `shell_output` read one page at a time and say where to continue, and the activity panel reads a background command's output to the end.
- With document tools turned off, an attached document is given to the clone whole instead of being cut at 300,000 characters, and a web page larger than 10 MB says that only its first 10 MB were downloaded instead of ending silently.
- The context size in Chat settings can't be set below 200,000 tokens; a lower saved value is raised instead of resetting the other chat settings. Claude Code compacts at the same size, and its own error note is no longer shown twice: a full context is explained in the app's language.
- `drawing_search` returns at most 24 drawings, as its description says.
- The Gallery's photo, video and audio cards now share one card design with the Archive, and audio cards line up in the same grid with their players aligned. The source filters have icons, and empty ones are dimmed.
- In an experience's transcript, the border under each speaker's last line is no longer cut off.
- Triggers: commands are shown and edited with shell syntax colours, a schedule is picked with a simple builder (every day, weekdays, chosen days, every hour or every month) or typed as a cron expression with each field labelled, and the next three runs, or what is wrong with the expression, show as you type. A web address trigger shows its address with the method, the secret part shortened and a copy button, and a ready-to-run curl example.
- Web search no longer answers with an empty list when the search engine returns only ads or redirect links; such results are unwrapped or skipped, other engines are tried, and when nothing usable is found the clone is told so.
- Over the API and MCP, the clone still answers after it sends you a message with `reach_out`, instead of returning an empty reply.
- `file_send` over MCP reads a relative path from the workspace folder, like the file tools.
- An ended watch shows as ended rather than paused, its source is labelled as what it watches, and its history shows what your digital twin was told.
- A finished helper can be picked up again from its window by writing to it, as the clone can with `agent_message`.
- An API or MCP key's work conversation is marked in the chat list and explains what it is when it is empty.
- A spreadsheet written with semicolons between cells, as Turkish Excel does, now computes its formulas instead of showing every row in one cell, and reads decimal commas as numbers.
- Creating the first face clone no longer downloads a 1.2 GB DINOv2 file from the internet behind the scenes. The face model's own weights already replace it, so the clone is unchanged, and the face clone now works fully offline once it is installed.
- Searching photos by meaning no longer waits forever when the photo analysis models are missing; the search now starts their download and reports its progress.

### Changed

- The Archive's Sent and Made tabs now share one set of categories: Documents, Code, Images, Audio, Videos, Packages and Other. A code file someone sends is filed under Code, like the code your clone writes, and the clone's writings are under Documents.
- The recording section of answers, memories and anecdotes is now called Spoken account, and its upload button Upload a recorded account, so it can't be confused with attachments.
- Speakers in Experiences are named by picking from your people or adding someone new; a name can still be used for that conversation alone without adding a person, or removed again. Two people with the same name stay two people, and a transcript that names one of them is not linked to either until you pick.
- Only the Engram group of the sidebar scrolls when the window is short, with a soft fade and an arrow at the edge that has more; Chat and the other pages above it always stay in reach.
- The brain's Relationships region gives its anterior islands (the temporal poles and the inferior frontal gyrus) to the new People region; no other region changes.

- The photo tools (searching and looking at your photos, your face and your body) now form their own **Photos and appearance** group in Chat settings → Tools. It is on by default; turned off, as a group or one tool at a time, the tools disappear from every chat model, helper, the MCP server and the OpenAI-compatible API, and the clone's instructions stop mentioning them. With a cloud chat model this keeps your photos from being sent to the provider.
- The sidebar no longer lists Account separately: the profile picture at its bottom opens the account page, as it already did, and is highlighted while that page is open.
- Models now download from BlackShard's own copy on Hugging Face ([egedursun/blackshard-models](https://huggingface.co/egedursun/blackshard-models)), so speech, photo, voice and face features keep installing if an original source goes offline. The files are unchanged, so models you already have are not downloaded again.
- Chats your digital clone started on its own carry a small pink orb before their title in the chat list, so you can tell them apart from the ones you started.
- A new **Archive** page under Tasks gathers everything people sent your digital twin (Sent: documents, images, recordings, videos, packages and other files) and everything it made (Made: writings, code and drawings), with search, filters by person and source, sorting and paging; it updates the moment something is sent, listened to or removed, and opens each item with its preview, transcript or contents. The Overview shows it too.
- Files sent in chat now stay when their chat is deleted; they go only when you delete them from the Archive or clear **Sent** under Delete data, which is now separate from the agent memory.
- Recordings and videos sent in chat or through the API are listened to in the background, so your digital twin remembers what was said in them and can find it later; the names of other files and of the files inside zip and tar archives can be found too.
- Images and recordings sent through the OpenAI-compatible API are kept in the Archive instead of being thrown away after the reply, and a message can now carry any file as a standard `file` part, handled like a chat attachment.
- Documents and images you send keep their original file in the Archive, next to the text and the resized image your digital twin reads; Save a copy gives you the original back. What your twin writes is also kept as a real file in its own format, so Show file works for it too.
- An agent connected over MCP can now hand your digital twin a file with `file_send`, the way you attach one in chat, and read the files in the Archive back as MCP resources.
- You can attach any file in chat, up to 500 MB, such as a zip archive: what can't be read as text or images is kept as it is, and your clone gets its name, size and path to open it with its tools.
- Your clone now decides how many searches its first look into memory needs, up to the **Query limit** in Chat settings → Research and context (formerly Parallel queries), instead of always running that many. With an API model it is no longer pushed to search on every message of four or more words; it follows its instructions like the other engines.
- Your clone can listen to audio and video files, such as the ones you attach in chat: it hears what is said, who says it and when, and where nobody speaks, with the same speech models as Experiences. A new **Audio and video** group in Chat settings → Tools turns it off. Through the OpenAI-compatible API, a message can carry a recording (`input_audio`) that your clone listens to before it answers.
- The app now includes FFmpeg and FFprobe, so your clone can look into videos and sound files you attach in chat without anything else to install, on macOS, Windows and Linux.
- Long conversations are compacted instead of losing their oldest messages. Once a conversation fills 80% of the context size in Chat settings, the oldest part after the first message is rewritten, together with any earlier one, into the clone's own memory of it, and the clone sees the first message, that memory and the rest of the conversation as it was. See [Compaction](docs/en/ai-pipeline.md).
- Conversation summaries grow piece by piece instead of being rewritten each time: every few replies, and after 15 quiet minutes instead of 30, only the new turns are added. They have no length limit, also when they appear in the instructions of other conversations.

## [0.3.0] - 2026-12-07

### Added

- The clone can look at its own face with `see_own_face`: the real photo its face was made from and its profile photo, so it can say what it looks like. It works in the app, for helpers, over MCP and through the OpenAI-compatible API.
- Memories no longer need an exact day. When you don't remember it, date a memory by month, season, year, how old you were or a span of years. The memory index stores the span it may cover, and your digital clone speaks of such memories as an approximate time.
- A day can now hold more than one memory, and a memory's time can be changed later.
- Engrave builds an identity card your digital clone keeps in mind in every conversation, the API and MCP included. Started from the chat page, it researches all of your records section by section with the connected model and enters the prompt only once it is complete. Its progress shows on the button, it can be stopped (discarding everything) or resumed, and it suggests an update after enough of your records change. See [The identity card](docs/en/ai-pipeline.md#the-identity-card-engrave).
- The MCP server's *tells about the person* mode offers `read_instructions`, which returns the full server instructions for clients that cut them short. The tools that return the whole identity ask Claude Code for room for all of it.
- Agent memory: what your digital clone lives after its engram, kept in separate tables and indices and never mixed into the engram. Each conversation gets one automatic summary in the clone's own voice, rewritten every few replies (5 by default, set under Chat settings → Research) and once the conversation has been quiet for 30 minutes, and the clone saves, updates and forgets memories it judges worth keeping. Its latest conversations enter the chat prompt, and the same tools work in the chat, the API and MCP. It can be turned off under Chat settings → Tools, and the Overview page shows what it holds. See [Agent memory](docs/en/ai-pipeline.md#agent-memory).
- A conversation can be tied to the person talking: type your name above the first message or later from the chat list, or the clone records it when you introduce yourself. Memories tied to a person open only while the clone is talking with them. Through the API and MCP, the name is saved with the key the app uses and shown on its card, where it can be removed; an API request can also give it in its `user` field.
- Documents and images sent in chat now stay with the clone instead of a single conversation. Documents are searched with BM25 in the memory engine across every conversation, images are captioned and embedded by the local photo models and can be found and looked at again later, including by API models after the turn they arrived in. Attachments removed before sending are deleted, and attachments of earlier chats move into agent memory once.
- Artifacts: when you ask your digital clone for something worth keeping, such as a letter, a story, a list or a program, it writes it beside the chat instead of inside its reply. It edits only the part that needs to change, writes and reads long pieces in parts with no size limit, and every change is kept as a version you can step through and restore. It opens beside the chat as soon as the clone starts writing and fills in live. Edit the text yourself, select a part and ask the clone to change just that, find everything it wrote in the library, and copy or save any of it as a file. Documents render as Markdown, code with line numbers, drawings and pages as they look. MCP clients get the same tools, while OpenAI-compatible API answers carry the writing in the reply itself, and the Overview page counts them. See [Artifacts](docs/en/ai-pipeline.md#artifacts).
- Your digital clone can work on your computer: it runs commands in a shell that stays open, reads and edits files (pictures and documents included) and, when you allow it, sees the screen and uses the mouse and keyboard. By default commands run without asking in a sandbox limited to a workspace folder; changing anything outside it waits for your permission, shown with the exact command or file. You can also choose to be asked every time or give full access. See [The computer, tasks, triggers and helpers](docs/en/ai-pipeline.md#the-computer-tasks-triggers-and-helpers).
- Tasks: your clone keeps promises and longer goals across conversations, with a status, a due date and notes, and keeps the open ones in mind every time. The tasks of a conversation show live above the message box, and a new **Tasks** page lists them all.
- Triggers: your clone can set up and change work that starts by itself once at a time, on a schedule, when a program calls a web address or when files change in a folder. Each runs in its own conversation and notifies you; the **Tasks** page shows the next run and every past run, including missed ones, and lets you edit, pause, run or delete them.
- Helpers: for big jobs with independent parts, your clone puts helpers to work in the background and picks up their reports when they're done. You can open each helper's steps live, stop it or send it a note while it works.
- Long commands can run in the background, with their live output and a stop button above the message box.
- Going back: return to any of your messages and undo the conversation, the file changes made after it, or both. Writing a reply again offers to put changed files back too.
- Lasting permissions: choose *Always allow* on a request to stop being asked for commands like `git status *`; manage the rules in the Tools settings. Screen control now asks for each app and never touches blocked apps such as password managers and banking apps.
- Your clone can ask you questions with choices, several at once if needed, and can choose to say nothing, as you might in real life.
- Writing first: turn it on and your clone thinks things over on its own at the interval you set, such as every 3 hours, every 2 days or once a week, writing only when there's something it would really say, such as a promise that's due or an important day. It thinks of you and of the people it talked with in the last week separately, and what it writes to each stays in that person's own conversation.
- Replies that use the web link the pages they come from and list the sources.
- **Account** shows the agent memory as a searchable, paged list where each record opens in full to be corrected or forgotten, a **Delete data** section that deletes each kind of data or everything except the Engram after showing exactly what goes and what stays, and the notifications you want.
- The **Tasks** page shows tasks, triggers and reaching out side by side as summary tiles; each opens a searchable, paged list with the chosen item's details, actions and history next to it.
- Profile photo: add a passport-style photo under **Account**, from the camera or a file, and crop it for your avatar. The whole photo is kept upright and without its metadata, travels with your engram, and can be used for the face clone with the new **Profile photo** source on the **Face** page. The crop only changes the avatar, which replaces your initial in the app after you sign in.
- Icon buttons everywhere show what they do when you point at them or reach them with the keyboard, and stopping a helper or a command or cancelling a task asks first.
- Code in chat replies, artifacts and the API & MCP setup snippets is syntax highlighted with Shiki, off the main thread.
- Tool steps appear in the chat the moment the model starts them instead of once their input is complete.
- Memory search now works in two steps: a search returns the matching passages of each hit and the model reads the records it needs in full. Results are sent as compact JSON without escaped letters, so one search with several queries is about three times smaller and fits the tool-output limits of Claude Code and Codex, whose limits the chat also raises.

### Fixed

- Linux builds and packages now include the screen capture libraries (PipeWire, Wayland, GBM, EGL and XCB) that the screen tool needs.
- On Linux systems where the bubblewrap sandbox is installed but not allowed to run, such as Ubuntu 24.04 with its default restrictions, the shell no longer closes on every command; it asks before each command as it does where there is no sandbox.
- Photos uploaded for the face clone are turned the way the camera held them, so phone photos are no longer read sideways.
- Leaving a page no longer loses work in progress. A face clone being created keeps its progress and shows the new face when it is done; a chat reply that is still being written shows everything written so far when you come back, and the chat list keeps marking conversations that are still answering; text and attachments you haven't sent stay with their conversation; importing several experiences carries on in the background, with its progress above the list; pasted conversation text waits for you; and text taken from a file into a writing arrives even if you went elsewhere meanwhile.
- Explaining why a memory matched a search now works for every record, including those whose id ends in a part number such as `#0`.
- The section map of a document your clone reads follows the document's own kind: headings of Word, PDF, ODT, RTF, EPUB, presentations and spreadsheets, Markdown, reStructuredText, AsciiDoc, Typst, Org, LaTeX and HTML pages are found, bold lines used as headings count too, and CSS rules, code comments and table rows are no longer taken for headings.
- Old Word (.doc) files with Turkish or other non-English letters are read without garbled characters, and text converted from web pages no longer starts with converter metadata.
- Going back to an earlier message and writing a reply again no longer freeze the app, and checking the identity card's freshness no longer holds up everything else while it fingerprints your records.
- A new web address trigger now shows its address right after it is set up, and says only when the server is really off that the address needs it.
- Local model servers work again through the model gateway. An OpenAI-compatible server such as LM Studio at its suggested address ending in `/v1` no longer gets requests at `/v1/v1`, Ollama, vLLM and SGLang list their models and answer instead of failing with "no valid keys", and a server on another computer in your home network is no longer refused as a private address.
- Claude Code no longer shows your clone the email address of the account it is signed in with; a small mod BlackShard passes to it drops that context before the model sees it.
- After your clone stays silent, the next reply no longer remembers words it wrote before choosing silence.
- The face engine no longer fails with a missing model file. A face model now counts as installed only while every file it placed is on disk at its full size; anything missing or cut short is downloaded again instead of leaving the engine broken. Moving data from the old `com.blackshard.app` folder no longer deletes the downloaded face models, and the compressed face assets unpack correctly.

## [0.2.0] - 2026-12-05

### Added

- OpenAI-compatible API that offers your digital clone to other apps (Open WebUI, LibreChat, OpenAI SDKs and others). It supports streaming, images, `tool_choice: "none"`, `reasoning_effort`, `max_tokens` and sampling parameters, and refuses subscriptions, whose terms forbid sharing.
- MCP server that connects AI tools such as Claude Code, Claude Desktop, Cursor, VS Code and Codex to the engram. The connected AI either becomes the person, with the same prompt as the chat, or tells about them. It offers the identity as instructions, a tool, a prompt and a resource, plus the read-only memory and photo tools. Clients that only start local commands use the app itself as a bridge (`blackshard mcp`).
- Both are set up in Chat settings → API & MCP: on/off per service, port, optional local network access, revocable keys with an active period and a per-minute request limit, live activity, and ready-made examples for each client. See [OpenAI-compatible API and MCP](docs/en/http-api.md).

### Fixed

- Local OpenAI-compatible servers that need no API key, such as LM Studio, no longer fail with "no keys found".
- Development builds no longer store weaker password protection under the production label, which could make a correct password fail.

## [0.1.0] - 2026-12-04

The first public release.

### Added

- **Questions.** 1,968 questions about your life in 11 parts, answered by voice or in writing, with on-device transcription you can edit.
- **Memories.** A dated diary you can speak into or type, with photos.
- **Experiences.** Import recorded or transcribed conversations; BlackShard transcribes them, separates the speakers and learns to recognize you and the people you name.
- **Writings.** Add your own texts or import documents, messages and posts from files.
- **Gallery.** Photos attached to your answers, memories, writings and experiences, plus standalone photos, described and searchable by meaning.
- **Voice clone.** Clone your voice from 10 to 25 seconds of your own speech and hear any text read in it, even while you use other pages.
- **Face clone.** Build an animated 3D head from a single photo that moves in sync with your cloned voice.
- **Chat.** Talk to your digital clone with a Claude or ChatGPT subscription, an API key, or a local model. It searches your memory, looks at your photos, reads attached documents, can search the web and can use your own MCP servers.
- **Engram.** Export everything to a single encrypted `.blackshard` file and import it on any computer.
- **Brain.** A live 3D view of how much of you BlackShard has learned.
- **Multiple users** on one computer, each protected by a password.
- **English and Turkish**, for the interface, the question set, speech recognition, the memory index and the clone itself.
- Pausable, resumable model downloads with checksum verification and a free disk space check.
- Installers for macOS (Apple Silicon), Windows (x64) and Linux (x64).

[Unreleased]: https://github.com/egedursun/blackshard-engram/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/egedursun/blackshard-engram/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/egedursun/blackshard-engram/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/egedursun/blackshard-engram/releases/tag/v0.1.0
