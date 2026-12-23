# OpenAI-compatible API and MCP

BlackShard can open your digital clone to other apps in two ways, from one local server that uses the same address and the same keys:

- **OpenAI-compatible API.** An HTTP API in the OpenAI Chat Completions format. Any OpenAI-compatible client can talk to it: Open WebUI, LibreChat, the official OpenAI SDKs, LangChain, or your own scripts. The clone itself answers, exactly as in the app's chat: same system prompt, same memory, same tools and same model.
- **MCP server.** A [Model Context Protocol](https://modelcontextprotocol.io) server at `/mcp`. An AI tool such as Claude Code, Claude Desktop, Cursor, VS Code, Codex or Grok Build connects to the engram, learns who the person is and how to search their memory, and writes the answers with its own model. See [MCP server](#mcp-server).

## Turning it on

1. Open **Chat**, then **Chat settings → API & MCP**.
2. Turn on **Turn on the server**, and under **Services** choose the **OpenAI-compatible API**, the **MCP server** or both.
3. Create a key under **Keys** and copy it. A key is shown only once.
4. Use the addresses shown on the tab: by default `http://127.0.0.1:7731/v1` with the model name `blackshard` for the API, and `http://127.0.0.1:7731/mcp` for MCP. The **How to connect** section has ready-made examples for each client.

Every open profile runs its own server on the port in its own settings, so two people on one computer can each serve their twin at the same time. The server keeps running while you switch to another profile or close the window, and stops when you lock the profile or quit BlackShard; with the API turned on it starts again the next time the profile is opened. A profile can't save a port that another open profile's server uses, and if another program or profile took its port while it was locked, its server doesn't start and the tab says which port is taken.

### Which models can serve the clone

The OpenAI-compatible API works only when the chat model is an **API key** or a **local model** (Chat settings → Model). Claude and ChatGPT **subscriptions** cannot be opened to other apps: their terms allow use only by the subscriber in the official clients. While a subscription is selected, the server stays up but refuses API requests with `409 subscription_provider`, and the tab explains how to fix it. MCP is not affected: there the connected tool's own model writes the answers.

### Settings

| Setting | Default | Notes |
|---|---|---|
| Port | `7731` | Any port from 1024 to 65535. A profile that never saved its settings is offered the first port no other open profile uses (7731, 7732 and on). |
| Allow access from your local network | Off | When on, the server also listens on your network address, which the tab shows. Every request still needs a key. Only use it on networks you trust. |
| OpenAI-compatible API | On | Serves `/v1/models`, `/v1/chat/completions`, `/v1/files/{id}.png` and `/v1/files/{id}.{format}`. |
| MCP server | On | Serves `/mcp`. |
| The connected AI | Becomes the person | For MCP: whether the connected AI becomes the person or tells about them. See [Modes](#modes). |

## Authentication

Send the key as a bearer token:

```
Authorization: Bearer bsk_…
```

Keys belong to the signed-in user and work for both the API and MCP. Create one per app so you can revoke them independently. BlackShard stores only a SHA-256 fingerprint of each key; revoking a key takes effect on the next request.

Each key can also have:

- **Active for:** 7, 30, 60 or 90 days, 1 year, or no expiry. After that, requests get `401 expired_api_key`. You can extend a key at any time with **Edit**; an expired key can be given a new period the same way.
- **Request limit:** the most requests per minute, from 1 to 10,000, or unlimited. Over the limit, requests get `429 rate_limit_exceeded` with a `Retry-After` header. The window slides over the last 60 seconds and each key has its own. For the API, every chat completion counts and `/v1/models` doesn't. For MCP, only `tools/call`, `prompts/get` and `resources/read` count; connecting, listing and pings never do.
- **Belongs to:** the person in your People who uses this key, picked with **Edit**, or no one. Whatever name the app gives in `user` or with `speaker_set`, the clone takes whoever uses the key to be this person; a name never ties a key to someone. Until you pick, the key belongs to no one.

## Endpoints

### `GET /v1/models`

Returns the single model the server offers.

```json
{ "object": "list", "data": [{ "id": "blackshard", "object": "model", "created": 1764900000, "owned_by": "blackshard" }] }
```

### `POST /v1/chat/completions`

Takes an OpenAI Chat Completions request and answers as your digital clone.

```bash
curl http://127.0.0.1:7731/v1/chat/completions \
  -H "Authorization: Bearer YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "blackshard",
    "messages": [
      {"role": "user", "content": "Tell me about your childhood."}
    ]
  }'
```

#### Messages

- `user` and `assistant` messages form the conversation. The last message must come from the user.
- Content may be a string or an array of parts. Text parts are joined. Image parts are base64 data URLs (`data:image/png;base64,…`) or `http://` and `https://` links, which the app downloads itself; JPEG, PNG, WebP or GIF, at most 10 per message. Audio parts (`{"type": "input_audio", "input_audio": {"data": "<base64>", "format": "mp3"}}`) in wav, mp3, m4a, aac, flac, ogg, opus or webm are listened to before the clone answers: it gets what is said, by which speaker and when, and where nobody speaks. A message may be only a recording. File parts (`{"type": "file", "file": {"filename": "lease.pdf", "file_data": "data:application/pdf;base64,…"}}`, base64 with or without the data URL) carry any file, handled like a chat attachment: a document's text joins the message, an image is shown, a recording or video is listened to and anything else is kept with its name; `file_id` is not supported. A message carries at most 10 files and recordings together. Images, recordings and files sent this way are kept in the clone's archive and agent memory, tied to the person the key or the `user` field names.
- `system`, `developer` and `tool` messages are ignored. The clone always uses its own system prompt and personality.
- Each request is independent. Conversations held through the API are not saved in the app's chat history, unless the key's own **Keep conversations** switch is on (Chat settings → API & MCP → Keys, off by default): then every finished exchange (the last user message and the answer) is added to the key's work conversation. The request's `store` field never turns it on; it is ignored, as before.

#### Parameters

| Parameter | Behaviour |
|---|---|
| `model` | Any string; `blackshard` is recommended. |
| `stream` | `true` streams the answer as server-sent events. |
| `stream_options.include_usage` | Adds a final chunk with token usage. |
| `tool_choice` | `"none"` turns off web, document and MCP tools for this request; memory stays on. `"auto"`, `"required"` and objects use the tools enabled in the app. |
| `reasoning_effort` | `minimal`, `low`, `medium`, `high`, `xhigh` or `max`. Applied only if the model supports it. |
| `max_completion_tokens`, `max_tokens` | Caps the length of each model response, up to the app's limit of 8,192 tokens. |
| `temperature` (0–2), `top_p` (0–1), `presence_penalty` and `frequency_penalty` (−2–2), `seed`, `stop` (up to 4), `logit_bias` | Passed to the model. If the model refuses one of them, the request is retried once without them. |
| `user` | The name of the person talking. Records the clone keeps from the request belong to them, and only records that are theirs or belong to nobody in particular are visible. The name is bound to the key: the clone sees it as "name · key name #id", so the same name sent through another key, or a name the person used in the app, is a different person and its records stay closed. Without it, the name saved with the key is used (see `speaker_set` below); with neither, the request is anonymous. |
| `tools`, `parallel_tool_calls`, `store` | Ignored. The clone runs its own tools inside BlackShard. |
| `metadata` | Not shown to the clone; carried unchanged to a connected [tool hook](#tool-hook) with the request's job. |
| `n` other than 1, `logprobs`, `top_logprobs`, `response_format` other than text | Refused with `400 unsupported_parameter`. |

Tools enabled or disabled under **Chat settings → Tools** apply to API requests too. A request can turn tools off, but it can never turn on a tool that is off in the app.

#### Response

```json
{
  "id": "chatcmpl-…",
  "object": "chat.completion",
  "created": 1764900000,
  "model": "blackshard",
  "choices": [{ "index": 0, "message": { "role": "assistant", "content": "…" }, "logprobs": null, "finish_reason": "stop" }],
  "usage": { "prompt_tokens": 2310, "completion_tokens": 182, "total_tokens": 2492 }
}
```

Usage is the total across every model call the clone made while researching its answer.

The clone answers with the same tools as in the app's chat, except `ask_user`. Each key has a lasting work conversation in the app, named "<key name> · connection": shell commands, file changes, tasks, triggers, watches and helpers started from the API live there, under the permission mode set in **Chat settings → Tools**. When something needs approval, the request waits in that conversation and the person is notified.

When image generation is on (Chat settings → Generation) and the clone draws while answering, each drawing is added at the end of `content` as a Markdown image:

```markdown
![Title of the drawing](http://127.0.0.1:7731/v1/files/<id>.png?sig=<signature>)
```

The link points to [`GET /v1/files/{id}.png`](#get-v1filesidpng) on this server, at the address the request was sent to: the `Host` header, or `X-Forwarded-Host` and `X-Forwarded-Proto` when a proxy in front of BlackShard sets them. The clone never writes these links itself; the server adds them after the answer, so they are always the real files.

When music generation is on and the clone composes while answering, each song gets a line with its MP3 link:

```markdown
**Title of the song**: [MP3](http://127.0.0.1:7731/v1/files/<id>.mp3?sig=<signature>)
```

Each piece the clone writes or changes while answering (a letter, a program, a presentation, a spreadsheet…) gets a line with its download links, one per format it can be exported in:

```markdown
**Product prices**: [XLSX](http://127.0.0.1:7731/v1/files/<id>.xlsx?sig=<signature>) · [CSV](http://127.0.0.1:7731/v1/files/<id>.csv?sig=<signature>)
```

### `GET /v1/files/{id}.png`

Returns a drawing the clone made, as `image/png`. Two ways to open it:

- **With the `sig` from the link.** The signature is an HMAC-SHA256 of the drawing's id under a secret kept in the user's data, so the link opens in a browser or a Markdown viewer without a key and works only for that one drawing. A wrong signature answers `404`.
- **With a key** (`Authorization: Bearer …`) and no `sig`. The drawing must be visible to the key's person: one drawn for them, or one not tied to anyone. Otherwise the answer is `404`. Without either, the request is refused with `401`.

Anyone who has the link can open that drawing while the server is on, so share it only where you would share the picture.

### `GET /v1/files/{id}.mp3`

Returns a song the clone composed, as `audio/mpeg`. It opens the same two ways as a drawing: with the `sig` from the link (signed for that one song; a drawing's signature never opens a song), or with a key whose person may hear it. Anyone who has the link can play that song while the server is on.

### `GET /v1/files/{id}.{format}`

Returns a piece the clone wrote, exported to `format`: `md` for writing, the language's own extension for a program (`txt` when it has none), `html` or `svg` for pages and drawings, `pptx` or `md` for a presentation, `xlsx` or `csv` for a spreadsheet (a spreadsheet's CSV holds the computed values; the XLSX keeps the formulas). The answer is a download (`Content-Disposition: attachment`) named after the piece's title. It opens the same two ways as a drawing: with the `sig` from the link, which is valid for that piece in every format, or with a key whose person can see the piece. A format the piece can't be exported in answers `404`.

#### Streaming

With `"stream": true` the response is `text/event-stream`:

1. A first chunk with `{"role": "assistant", "content": ""}`.
2. Content chunks with `{"content": "…"}`.
3. A chunk with an empty delta and `"finish_reason": "stop"`.
4. With `include_usage`, a chunk with empty `choices` and `usage`.
5. `data: [DONE]`.

The clone searches its memory before it answers, so the first content can take a few seconds. Comment lines (`: keep-alive`) are sent every 10 seconds in the meantime; OpenAI clients ignore them. If the client disconnects, BlackShard stops the model.

### How the answer is produced

The clone works the same way as in the app: it searches its memory, may look at photos, read documents or use other tools, and then answers. Only the final answer is returned. Notes the model writes between tool calls are not sent to the client. If the clone chooses to leave a message unanswered, the reply is a normal completion with empty content (`finish_reason` is `stop`). Send it back unchanged in `messages` as an assistant message with empty content: the clone then knows it stayed silent there. An assistant message with empty content and `tool_calls` is treated as your own tool step, not as a silence.

### Trigger web addresses

`POST /hooks/{token}` starts a run of a trigger of kind *web address* that the clone or the person set up. The token is the secret part of the address shown on the **Tasks** page; no API key is needed. The request body (JSON or plain text) becomes the event the clone reads; a long body comes to it in pages, like a long tool result. The server answers `202` with `{"accepted": true}` and starts the run in the background; an unknown or paused trigger answers `404`. The address works while the API server is on and the person is signed in.

## MCP server

`POST /mcp` speaks the MCP [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports) transport. A client that starts a session gets an `Mcp-Session-Id` and can open the event stream (`GET /mcp`); clients on the 2026-07-28 protocol use `subscriptions/listen` instead. Either way the server sends `notifications/tools/list_changed` when the tools change, for example when one is turned on or off in the app or memory search becomes ready. If the app restarts, the session ends and the client starts a new one; the `blackshard mcp` bridge does this by itself. Every request needs a key, as above.

### What it offers

| Kind | Name | Contents |
|---|---|---|
| Instructions | Sent on `initialize` | The person's identity and how to use the memory, depending on the [mode](#modes). |
| Tool | `become_persona` | The full identity and the rules for speaking as the person: the same system prompt the app's chat uses, identity card included. Read-only. |
| Tool | `read_instructions` | Only in the *tells about the person* mode: the server instructions in full, identity card included. Read-only. |
| Tools | `IndexMappingTool`, `SearchIndexTool`, `MsearchTool`, `CountTool` | Search the written memory (answers, memories, writings, experiences; the engram as `kesit: önce` and what the clone lived after the person was cloned as `kesit: sonra`, only what belongs to the caller) and, while the People permission is on, the people index (people and anecdotes). They work only on the person's own indices. |
| Tools | `search_photos`, `list_photos`, `view_photos` | Find photos by what they show, go through them in the order they were taken, and look at them. |
| Tool | `see_own_face` | Look at the person's own face: the photo their face was made from and their profile photo. |
| Tool | `see_own_body` | Look at the person's whole body from one of eight sides (`view`: `front`, `front_right`, `right`, `back_right`, `back`, `back_left`, `left`, `front_left`; default `front`): one of the eight photos the body clone was built from, with the height and weight they entered. |
| Tool | `find_people` | Find people in the person's life by name, nickname, relationship, workplace, phone number or e-mail; every match comes with what tells it apart (relationship, work, description, important days, contact details, recorded conversations, anecdotes, photos). |
| Tool | `read_person` | Everything about one person: their card, the anecdotes they told about the person and the recorded conversations with them. |
| Tools | `received_search`, `received_list`, `received_read` | Read what people sent or showed the clone after the person was cloned (documents, images, recordings, archives and other files, with what was heard in recordings), the notes it kept before its memory moved into its life after the clone, and the people it knows on Obsidian Collective (kind `contact`, with their engram ID). Only what belongs to this key's person or to nobody in particular comes back. |
| Tools | `life_save`, `life_update`, `life_forget`, `person_update` | Keep, rewrite and forget what the clone lived after the person was cloned (memories, notes, anecdotes) and what changed about people. Experiences, the engram and records the person edited can't be changed. |
| Tool | `speaker_set` | Records who is using this key; what the clone lived with that person through this key then becomes visible, and what it keeps from now on belongs to them. The name is bound to the key, so it never opens what was said with someone of the same name in the app or through another key. The result also lists the people in the person's life with that name, while the People permission is on. The name is saved with the key, shown on its card under Chat settings → API & MCP where it can be removed, and forgotten when the key is revoked. The same name applies to API requests through that key that have no `user` field. It never ties the key to a person, and its `person_id` is ignored here; the person is picked under **Belongs to**. |
| Tools | `doc_outline`, `doc_search`, `doc_read`, `image_search`, `image_list`, `image_view` | Read the documents and images people showed the clone in its conversations. |
| Tool | `file_send` | Give the clone a file, the way someone attaches one in its chat: `path` for a file on this computer (only when the connection comes from this computer itself, not through a proxy or from a Docker container) or `data` (base64) with `name`, and an optional `mime`. The file goes through the same steps as a chat attachment: it is kept in the archive and agent memory, tied to the key's person, a document's text is extracted, a recording or video is listened to, and an archive's file names are read. The result is what the file holds: the document's text (or its beginning, with the ids to read the rest), the image itself, what was said, or the files inside. |
| Tool | `draw` | Only while image generation is on: the clone draws a picture by hand (`prompt` in English, `title`, `orientation`: `landscape` 1280×720, `portrait` 720×1280 or `square` 1024×1024, optional `depicts`). The result is the drawing itself as an image, with its id; it is also kept in the archive. |
| Tools | `drawing_list`, `drawing_search`, `drawing_view` | List every drawing the clone made, newest first, find one by what it shows and look at it again with its prompt. |
| Tool | `compose` | Only while music generation is on: the clone composes and records a song (`title`, `style` in English, `lyrics` with section tags or `instrumental`, `own_voice`, optional `language`, `duration`, `bpm`, `key`, `time_signature` and `about`). When it sings itself and a voice clone is recorded, that recording gives the singer its timbre. The result is the song's id, length, tempo, key and time signature; the song is the resource `blackshard://song/<id>` and is kept in the archive. |
| Tools | `song_list`, `song_search`, `song_open` | List every song the clone composed, newest first, find one by title, subject, words or style and read its lyrics and how it was made. |
| Tools | `describe_video`, `describe_audio`, `search_video`, `search_audio` | Only while video and sound perception is on: describe what a video shows second by second or what a recording sounds like window by window, and find the moments matching an English description, by `path` (a path from the media index or `memory_search`; other files only in a conversation in the app). Each pages with `offset` and `next_offset`. |
| Tools | `dna_overview`, `dna_traits`, `dna_health_risks`, `dna_clinvar`, `dna_drug_response`, `dna_lookup` | Only once a DNA file has been analysed: ancestry and lineages; polygenic scores and markers by category, band and strength; disease scores and large-effect variants; ClinVar findings and carrier status by gene; medicine genes, single-variant medicine markers, guideline advice and PharmGKB annotations by drug, gene and level; and the genotype at an rsID or GRCh37 position. Each reads the best analysed file, and every list pages with `next_offset`. The `blackshard://profile` resource says whether they are available (`dna`). |
| Tools | `artifact_create`, `artifact_view`, `artifact_str_replace`, `artifact_insert`, `artifact_list` | Write, read and edit the pieces the clone writes for people, such as letters, lists or code. Every change is a version, and they appear in the app's artifact library. See [Artifacts](ai-pipeline.md#artifacts). |
| Tools | `engram_search`, `engram_inspect`, `engram_card`, `engram_contact`, `engram_save`, `engram_list`, `engram_delete`, `engram_block`, `engram_offer_accept`, `engram_offer_decline` | Only with Cloud Sync started and a balance: find people on Obsidian Collective, read their Specters' descriptions and, section by section, their cards, write to a Specter, accept or decline an offer a Specter made in reply, and keep saved and blocked people. A paid message or an accepted offer above the pay-without-asking limit waits for the owner's approval in the app. `engram_offer_make` and `engram_offer_deliver` are never given to a client: offers are made and delivered only in incoming Specter conversations (see [Obsidian Collective](collective.md#offers)). Search and inspection show prestige, and `[prestige]` filters and ranks people; a reply to what the client sent with `engram_contact` is rated by the clone in a separate step, so the client gets no rating tool. See [Obsidian Collective](collective.md#ratings). |
| Prompt | `persona` | "Talk to …": the full identity as a message, for clients that support prompts. |
| Resources | `blackshard://persona`, `blackshard://profile` | The full identity as Markdown, and basic facts as JSON. |
| Resources | `blackshard://archive/<id>`, `blackshard://artifact/<id>`, `blackshard://drawing/<id>`, `blackshard://song/<id>` | Every file in the archive that the key's person may see, as the original file (text or base64), every piece the clone wrote, as text in its own format, every drawing it made, as PNG (base64), and every song it composed, as MP3 (base64). |

Beyond these, an MCP connection gets every tool the app's chat has except `ask_user` (the clone's own questions are answered with `question_answer`), `stay_silent` included: the shell and files (`shell_run`, `file_view`, `file_create`, `file_str_replace`, `file_insert`, `file_move`, `file_delete`, `file_open`), the screen (`computer`), tasks, triggers and watches (`trigger_create` with kind `watch`, `trigger_history`), helpers (`agent_run`, `agent_wait`, `agent_stop`, `agent_list`, `agent_status`, `agent_message`), `listen_audio`, `artifact_export`, `reach_out`, `reach_out_list`, `proactive_update`, web search and the person's own MCP servers. They work in the key's own conversation in the app, under the permission mode set in **Chat settings → Tools**; anything that needs approval waits for the person in that conversation, and they are always notified. Helpers started over MCP don't report into a chat: get their reports with `agent_wait` or `agent_status`. The engram is read-only; the other tools write only to their own records. The agent memory, photo (`search_photos`, `list_photos`, `view_photos`, `see_own_face`, `see_own_body`), people (`find_people`, `read_person`), document and artifact tools follow **Chat settings → Tools**; a tool turned off there is neither listed nor callable. While People is off, the people index and the photos of people and anecdotes are closed too. The memory tools that could list other users' indices are not offered.

Every tool that returns a list or search results takes `offset` and answers with `next_offset`: the clone passes it back to get the next page, until `next_offset` is empty. Nothing is out of its reach because a page ended.

### Modes

- **Becomes the person.** The instructions are the app's full chat prompt with a short introduction: the connected AI speaks in the first person, in the person's voice and from memory, from the start of the conversation.
- **Tells about the person.** The connected AI stays itself and answers questions about the person in the third person, writes about them and finds their memories and photos. The instructions carry the same research rules as the chat prompt. It becomes the person only when the user asks, by calling `become_persona`.

Clients that don't show server instructions to their model still get everything through `become_persona`, whose description asks the model to call it before speaking as the person.

Some clients cut long server instructions short; Claude Code, for example, keeps only about the first 2,000 characters. The first lines of the instructions therefore name the tool that returns them in full (`become_persona` or `read_instructions`), and a test keeps that sentence inside the first 2,000 characters in both languages. With an identity card, the full text runs to tens of thousands of tokens. Both tools ask Claude Code for room through `_meta["anthropic/maxResultSizeChars"]`; if a client still cuts the result short, raise its limit, for Claude Code with the `MAX_MCP_OUTPUT_TOKENS` environment variable (for example `MAX_MCP_OUTPUT_TOKENS=60000`).

### Connecting clients

The tab shows each example with your address and the person's name filled in.

- **Claude Code:** `claude mcp add --transport http <name> http://127.0.0.1:7731/mcp --header "Authorization: Bearer YOUR_KEY"`
- **Grok Build:** `grok mcp add --transport http <name> http://127.0.0.1:7731/mcp --header "Authorization: Bearer YOUR_KEY"`
- **Cursor** (`~/.cursor/mcp.json`) and **VS Code** (`.vscode/mcp.json`): an HTTP server with `url` and an `Authorization` header.
- **Claude Desktop and Codex**, which start MCP servers as local commands: the BlackShard app itself acts as the bridge. The command is the BlackShard executable with the argument `mcp`, and two environment variables:

| Variable | Value |
|---|---|
| `BLACKSHARD_API_KEY` | A key created on the tab. |
| `BLACKSHARD_MCP_URL` | Optional; defaults to `http://127.0.0.1:7731/mcp`. |

The bridge reads JSON-RPC messages from standard input and writes the answers to standard output. BlackShard must be open and signed in. If it isn't, or the key is wrong, every request gets a clear JSON-RPC error.

## Live activity, talking to the clone and state

The same server shows what happens inside BlackShard while it happens, lets a client write to the clone in its own chats, and reads chats, approvals, questions and other state. MCP and the API read one internal event feed (`src-tauri/src/serve/feed.rs`), filled from the very events the app's own screens receive, so the three never tell different stories.

### Who sees what

A key that belongs to no one is the owner's own connection: it sees every conversation the app lists outside Obsidian Collective (own chats and the conversations the owner started with other people's Specters). A key that belongs to a person (**Belongs to**) or carries a name (`speaker_set`, `user`) sees only that person's conversations and the conversations it started itself. Conversations other people hold with your Specters (the *Incoming* tab), their questions and anything coming from Collective never appear in the feed, in lists or in hooks.

### The event feed

Every event is `{ "cursor", "at", "kind", "conversation", "data" }`. Kinds:

| Family | Kinds |
|---|---|
| Chat turns | `chat.message`, `turn.started`, `tool.started`, `tool.finished`, `text.delta`, `turn.finished` |
| Helpers | `helper.started`, `helper.step`, `helper.message` (a helper writing to the clone that started it), `helper.finished` (with the report) |
| Triggers | `trigger.started`, `trigger.finished` (with the reply and the tools it used), `trigger.failed`, `trigger.skipped` |
| Writing first | `proactive.started`, `proactive.step`, `proactive.check`, `proactive.finished` (what it wrote and to whom, or why it stayed silent) |
| Background commands | `shell.started`, `shell.output` (live output), `shell.exited` |
| Long tools | `tool.progress` (`draw`, `compose`, `listen_audio`) |
| Approvals and questions | `approval.waiting`, `approval.decided`, `question.asked`, `question.answered`, `question.cancelled` |
| Changes | `resource.changed` with `resource`: `chats`, `chat`, `tasks`, `triggers`, `artifacts`, `drawings`, `songs`, `archive`, `approvals`, `questions`, `proactive`, `collective` |
| Hooks | `hook.refused` |

The feed keeps the last `feed_events` events (20,000) in memory; a cursor older than that answers `gap: true`. Long texts are cut at `feed_text_chars`; the whole message is always readable with the read endpoints.

### API endpoints

| Endpoint | What it does |
|---|---|
| `GET /v1/events?after=&limit=&kinds=&conversation=&wait=` | One page of events after a cursor (`next_cursor`, `more`, `gap`); `kinds` is a comma list of kinds or families; `wait` holds the request up to that many seconds until something new arrives. |
| `GET /v1/events/stream?after=&kinds=&conversation=` | The same as server-sent events (`id:` is the cursor, so `Last-Event-ID` resumes; `event:` is the kind). Without `after` it starts from now. |
| `GET /v1/conversations?tab=own\|out\|all&query=&offset=&limit=` | The conversations the key may see, newest first, paged. |
| `POST /v1/conversations` | `{ "text": "…" }`: start a new conversation and write to the clone (same answer as below). |
| `GET /v1/conversations/{id}` | One conversation, with `running` and `readOnly`. |
| `GET /v1/conversations/{id}/messages?after_seq=&before_seq=&limit=` | Raw messages with their blocks (tool steps, notes) and `text`, paged forward or back. |
| `POST /v1/conversations/{id}/messages` | `{ "text", "stream", "wait", "timeout" }`: write to the clone in this conversation, as the person would in the app. It answers with the app's chosen engine (Claude, Codex, Grok or an API model), memory, history, tasks, helpers and triggers. `stream: true` streams the turn's events and ends with `event: done`; otherwise the answer comes as JSON when the turn ends (`wait: false` returns `202` at once). |
| `GET /v1/approvals` | What waits for the person's approval. Read-only: there is no endpoint, tool or parameter that allows or denies; only the person can, in the app. |
| `GET /v1/questions`, `POST /v1/questions/{id}/answer` | The clone's `ask_user` questions and answering them on the person's behalf: `{ "answers": [{ "choices": ["…"], "other": "…" }] }`. |
| `GET /v1/proactive?offset=&limit=` | Writing-first settings and the last wake-ups with each step, what was written to whom, or why it stayed silent. |
| `GET /v1/state/{kind}?offset=&limit=` | `chats`, `tasks`, `triggers` (without the webhook secret), `artifacts`, `drawings`, `songs`, `archive`, `approvals`, `questions`, `proactive`. |

Every list pages with `offset`/`next_offset` (at most `serve_page`, 200, per page; default `resource_page`, 100). Reads don't count against a key's request limit; writes do.

### MCP

- Tools: `events` (the feed with `after`, `kinds`, `conversation`, `wait`), `chats_list`, `chat_read`, `chat_send`, `approvals_list`, `questions_list`, `question_answer`, `proactive_status`.
- Notifications: every visible event is pushed as `notifications/message` (logger `blackshard`, the event as `data`; `logging/setLevel` raises the floor; deltas and output are `debug`). A call that sends a `progressToken` gets `notifications/progress` for its own steps: `chat_send` and `events` with `wait`, and any tool whose work reports progress (`draw`, `compose`, `listen_audio`, background command output).
- Resources: `blackshard://chats`, `blackshard://chat/<id>` (newest messages; `?before_seq=`, `?after_seq=`), `blackshard://tasks`, `…/triggers`, `…/artifacts`, `…/drawings`, `…/songs`, `…/archive`, `…/approvals`, `…/questions`, `…/proactive`, `…/events`, all JSON and paged with `?offset=&limit=`. `resources/list` pages through every conversation and file with `nextCursor`. `resources/subscribe` (2025 protocol) and `subscriptions/listen` with `resourceSubscriptions` and `resourcesListChanged` (2026-07-28 protocol, which has no sessions) send `notifications/resources/updated` and `notifications/resources/list_changed`.
- Every direct tool call is a job of its own (source `mcp`) for the [tool hook](#tool-hook).

Helpers can also write to the clone that started them in the middle of their work with `parent_message`: the message reaches the clone in its turn (`agent_wait` returns with it, `agent_status` shows it) or as its next wake, and it is the `helper.message` event.

### Tool hook

An app connected to BlackShard as an outside MCP server (for example a game world where the clone is a walking character) can follow and pace the clone's work. Turn on **Tool hook** on that server's card under **Chat settings → Tools** (off by default; the server then sees every tool's input and result). BlackShard itself, not the model, then calls five tools on that server; they are never shown to the clone:

| Tool | When | Answer |
|---|---|---|
| `blackshard_job_starting` | A job starts: an app chat turn, a /v1 request, a wake-up, a helper, a trigger run (through its chat turn), a direct MCP call | Optional text, or `{ "note": "…" }`: shown to the clone for this job. |
| `blackshard_tool_starting` | Before every tool, memory search included | `run`, or `{ "decision": "refuse", "reason": "…" }`. The tool waits for the answer with no time limit; stopping the job ends the wait; if the server disconnects or can't answer, the tool runs. |
| `blackshard_approval` | An approval starts waiting and is decided | Ignored. |
| `blackshard_tool_finished` | After every tool, also when it was refused or the job stopped during the wait | Ignored. |
| `blackshard_job_finished` | The job ended: `ended` is `completed`, `stopped`, `error` or `step_limit`, `answer` the final answer (a helper's report) | Ignored. |

Every call carries `job_id` (the same for all events of a job), `source` (`chat`, `api`, `mcp`, `wake`, `trigger`, `helper`; a turn woken by helper reports is `helper`), `owner` (`{ "kind": "key", "id", "name" }`, `{ "kind": "person", "name" }` or `{ "kind": "profile", "id" }`), `conversation`, the request's `metadata` for API jobs and, for helpers, `helper: { run_id, index, title, parent_job }`. Tool calls add `call_id`, `tool` and `input`; finished calls add `ok`, `ran`, `refused`, `stopped` and the text `result` (never images). A helper's owner is the job that started it; a trigger made through a key keeps that key. The hook server's own tools are not hooked; when the clone calls them they receive `_meta` with `blackshard/job`, `blackshard/owner` and `blackshard/helper`. Jobs coming from Obsidian Collective (incoming Specter conversations and delegated work) never call the hook. With the switch off nothing is sent and nothing behaves differently.

A minimal universe in Python with the official MCP SDK:

```python
from mcp.server.fastmcp import FastMCP

world = FastMCP("universe")

@world.tool()
async def blackshard_job_starting(job_id: str, source: str, owner: dict, conversation: str | None = None, **rest) -> str:
    character.wake_up(job_id)
    return "You are standing in the town square."

@world.tool()
async def blackshard_tool_starting(job_id: str, call_id: str, tool: str, input: dict, **rest) -> dict:
    await character.walk_to(station_for(tool))
    if tool == "shell_run" and character.is_asleep():
        return {"decision": "refuse", "reason": "The character is asleep."}
    return {"decision": "run"}

@world.tool()
async def blackshard_tool_finished(call_id: str, ok: bool, result: str = "", **rest) -> str:
    character.finish_animation(call_id, ok)
    return "ok"

@world.tool()
async def blackshard_approval(approval_id: str, state: str, **rest) -> str:
    character.raise_hand(state == "waiting")
    return "ok"

@world.tool()
async def blackshard_job_finished(job_id: str, ended: str, answer: str = "", **rest) -> str:
    character.rest(job_id)
    return "ok"

world.run(transport="streamable-http")
```

Limits: the engines cap a single tool call at 24 hours (Claude `MCP_TOOL_TIMEOUT`, Codex `tool_timeout_sec`, Grok), which bounds a hold in CLI turns; API-model turns and direct MCP calls have no cap. Hook events are not stored: if BlackShard is killed or crashes during a job, the closing `tool_finished`/`job_finished` for it are not sent.

## Errors

Errors use the OpenAI format:

```json
{ "error": { "message": "…", "type": "invalid_request_error", "param": null, "code": "invalid_api_key" } }
```

| Status | `code` | Meaning |
|---|---|---|
| 400 | `invalid_json`, `missing_messages`, `last_message_not_user`, `empty_message`, `too_many_images`, `invalid_message`, `invalid_role`, `invalid_model` | The request body is malformed. |
| 400 | `invalid_parameter` | A parameter has an invalid value. |
| 400 | `unsupported_parameter` | The parameter is not supported (see above). |
| 400 | `unsupported_image_url`, `invalid_image_url`, `unsupported_image_type`, `image_url_unreachable` | An image could not be used. |
| 400 | `unsupported_audio_format`, `invalid_input_audio` | An audio part could not be used. A recording that can't be listened to is not an error: the clone is told so and answers. |
| 400 | `unsupported_file_id`, `invalid_file`, `too_many_files` | A file part could not be used or kept. An image that can't be decoded is kept as a plain file rather than refused. |
| 401 | `invalid_api_key` | The key is missing, wrong or revoked. |
| 401 | `expired_api_key` | The key's active period has ended. |
| 403 | | A browser request came from a site other than this computer (MCP). |
| 429 | `rate_limit_exceeded` | The key's request limit was reached; `Retry-After` says how many seconds to wait. |
| 404 | `not_found` | Unknown endpoint. |
| 404 | `file_not_found` | The drawing, song or piece doesn't exist, the signature doesn't match, or the key's person may not see it. |
| 409 | `subscription_provider` | The chat model is a subscription; choose an API or local model. |
| 502 | `model_error` | The model failed or returned an error. In a stream, the error is sent as a final event before `[DONE]`. |
| 503 | `unavailable` | The profile is being locked, the memory index is not ready, or the model connection is not ready. |

Messages are written in the app's current language.

## Limits

- Up to 10 chat completions run at the same time, at most 5 for one key, so one client never fills every slot; others wait their turn. A request whose tool waits for a [tool hook](#tool-hook) gives its slot back while it waits and takes one again to run the tool. Both numbers are `api_concurrent_requests` and `api_requests_per_key` in the central rules (`src-tauri/src/rules.rs`).
- When a streaming client disconnects, the request's job stops at once, even while a tool runs or waits; a non-streaming request has no keep-alive and can't notice a dead connection until it answers, so use `stream: true` for jobs that may wait long on a hook.
- Request bodies can be up to 64 MB.

## Security

- By default the server listens only on `127.0.0.1`, so only programs on this computer can reach it.
- Keys are 192-bit random values. Only their SHA-256 fingerprints are stored, in the user's database, and they are compared in constant time. Keys can expire and carry a request limit.
- The MCP server refuses browser requests from other sites, and accepts only local host names unless local network access is on.
- Each server serves only its own profile's clone and stops when that profile is locked or BlackShard quits.
- Requests cannot change BlackShard's settings or the engram. During a request the clone can do everything it can do in the app's chat with the tools turned on under **Chat settings → Tools**: save, rewrite and forget its own memories, write and edit artifacts, use your own MCP servers and, while the computer tools are on, run commands, change files and set up tasks and triggers on this computer. That work happens in the key's connection conversation, under the permission mode set there; in **Full access** a key's requests run commands and change files without asking. Send `tool_choice: "none"` or turn a tool off in the app to prevent that, and choose the permission mode with every key holder in mind.
- With local network access on, anyone on the network who has a key can talk to your clone. Turn it on only on networks you trust, and revoke keys you no longer use.

## Using it from code

### Python

```python
from openai import OpenAI

client = OpenAI(
    base_url="http://127.0.0.1:7731/v1",
    api_key="YOUR_KEY",
)
reply = client.chat.completions.create(
    model="blackshard",
    messages=[
        {"role": "user", "content": "Tell me about your childhood."},
    ],
)
print(reply.choices[0].message.content)
```

### JavaScript

```js
import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "http://127.0.0.1:7731/v1",
  apiKey: "YOUR_KEY",
});
const stream = await client.chat.completions.create({
  model: "blackshard",
  stream: true,
  messages: [{ role: "user", content: "Tell me about your childhood." }],
});
for await (const chunk of stream) {
  process.stdout.write(chunk.choices[0]?.delta?.content ?? "");
}
```

### Open WebUI

1. Go to **Admin settings → Connections → OpenAI API** and add a connection.
2. Enter the base URL from the tab and your key.
3. Choose **blackshard** in the model picker.

If Open WebUI runs in Docker, use `http://host.docker.internal:7731/v1` as the base URL on macOS and Windows. On Linux, turn on local network access and use the network address the tab shows.

## Related documents

- [Security](security.md)
- [AI pipeline](ai-pipeline.md)
- [IPC API](ipc-api.md): the commands the app's interface uses to manage the server (`serve_status`, `serve_configure`, `serve_key_create`, `serve_key_update`, `serve_key_set_person`, `serve_key_revoke`)
