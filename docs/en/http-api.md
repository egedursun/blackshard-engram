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

The OpenAI-compatible API answers with the engine chosen under **Chat settings → Model**, whichever it is: Claude Code, Codex or Grok Build with the person's own subscription, an API key or a local model. If you use it with a subscription, following the provider's terms is your responsibility. It is the same engine as in the app's chat, with the same persona, memory, tools and [tool hooks](#tool-hook). Talking to the clone in its own chats (`POST /v1/conversations`, `POST /v1/conversations/{id}/messages` and the MCP tool `chat_send`) uses that engine too. All other MCP tools use no engine of BlackShard's: there the connected tool's own model writes the answers. Which request options each engine honours is listed under [Parameters](#parameters).

### Settings

| Setting | Default | Notes |
|---|---|---|
| Port | `7731` | Any port from 1024 to 65535. A profile that never saved its settings is offered the first port no other open profile uses (7731, 7732 and on). |
| Allow access from your local network | Off | When on, the server also listens on your network address, which the tab shows. Every request still needs a key. Only use it on networks you trust. |
| OpenAI-compatible API | On | Serves `/v1/models`, `/v1/chat/completions`, `/v1/audio/transcriptions`, `/v1/audio/speech`, `/v1/audio/voice`, `/v1/files/{id}.png`, `/v1/files/{id}.{format}` and `/v1/files/tool-{id}.{ext}`. |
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
- **Request limit:** the most requests per minute, from 1 to 10,000, or unlimited. Over the limit, requests get `429 rate_limit_exceeded` with a `Retry-After` header. The window slides over the last 60 seconds and each key has its own. For the API, every chat completion, transcription and speech counts and `/v1/models` and `/v1/audio/voice` don't. For MCP, only `tools/call`, `prompts/get` and `resources/read` count; connecting, listing and pings never do.
- **Belongs to:** the person in your People who uses this key, picked with **Edit**, or no one. Whatever name the app gives in `user` or with `speaker_set`, the clone takes whoever uses the key to be this person; a name never ties a key to someone. Until you pick, the key belongs to no one.

## Endpoints

### `GET /v1/models`

Returns the single model the server offers.

```json
{ "object": "list", "data": [{ "id": "blackshard", "object": "model", "created": 1764900000, "owned_by": "blackshard" }] }
```

When the engine is API and no API model is chosen in the Model tab, the list also carries `"blocker": "no_api_model"`: chat requests are refused until a model is chosen.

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

- `user` and `assistant` messages form the conversation. The last message must come from the user, or be the `tool` results that answer the assistant's `tool_calls` (see [Functions](#functions)).
- Content may be a string or an array of parts. Text parts are joined. Image parts are base64 data URLs (`data:image/png;base64,…`) or `http://` and `https://` links, which the app downloads itself; JPEG, PNG, WebP or GIF, at most 10 per message. Audio parts (`{"type": "input_audio", "input_audio": {"data": "<base64>", "format": "mp3"}}`) in wav, mp3, m4a, aac, flac, ogg, opus or webm are listened to before the clone answers: it gets what is said, by which speaker and when, and where nobody speaks. A message may be only a recording. File parts (`{"type": "file", "file": {"filename": "lease.pdf", "file_data": "data:application/pdf;base64,…"}}`, base64 with or without the data URL) carry any file, handled like a chat attachment: a document's text joins the message, an image is shown, a recording or video is listened to and anything else is kept with its name; `file_id` is not supported. A message carries at most 10 files and recordings together. Images, recordings and files sent this way are kept in the clone's archive and agent memory, tied to the person the key or the `user` field names.
- `system` and `developer` messages are ignored. The clone always uses its own system prompt and personality.
- An assistant message's `tool_calls` and the `tool` messages that answer them (or the older `function_call` and `function` messages) stay in the conversation the clone reads, as the calls it made and the results it got.
- Each request is independent. Conversations held through the API are not saved in the app's chat history, unless the key's own **Keep conversations** switch is on (Chat settings → API & MCP → Keys, off by default): then every finished exchange (the last user message and the answer) is added to the key's work conversation. The request's `store` field never turns it on; it is ignored, as before.

#### Parameters

| Parameter | Behaviour |
|---|---|
| `model` | Any string; `blackshard` is recommended. |
| `stream` | `true` streams the answer as server-sent events. |
| `stream_options.include_usage` | Adds a final chunk with token usage. |
| `tool_choice` | `"none"` turns off web, document and MCP tools and the request's own functions for this request; memory stays on. `"auto"` is the default. `"required"`, `{"type": "function", "function": {"name": …}}` and `{"type": "allowed_tools", …}` apply to the functions in `tools`: the clone is told to call one of them, or the named one, and `allowed_tools` also limits which of them it sees. A name that isn't in `tools` is refused with `400 unknown_function`. Without functions, `"required"` changes nothing. |
| `reasoning_effort` | `minimal`, `low`, `medium`, `high`, `xhigh` or `max`, in place of the effort set in the app. Claude Code, Codex and Grok Build take it as their own effort (Codex the nearest one its model offers); an API model only if it supports it. |
| `max_completion_tokens`, `max_tokens` | API and local models: caps the length of each model response, up to the app's limit of 8,192 tokens. Claude Code, Codex and Grok Build have no such setting, so they leave it out. |
| `temperature` (0–2), `top_p` (0–1), `presence_penalty` and `frequency_penalty` (−2–2), `seed`, `stop` (up to 4), `logit_bias` | API and local models: passed to the model. If the model refuses one of them, the request is retried once without them. Claude Code, Codex and Grok Build have no such settings, so they leave them out; the request still answers. |
| `user` | The name of the person talking. Records the clone keeps from the request belong to them, and only records that are theirs or belong to nobody in particular are visible. The name is bound to the key: the clone sees it as "name · key name #id", so the same name sent through another key, or a name the person used in the app, is a different person and its records stay closed. Without it, the name saved with the key is used (see `speaker_set` below); with neither, the request is anonymous. A request that carries `blackshard.speaker` never uses the key's name. |
| `tools` | Your app's own functions (`{"type": "function", "function": {"name", "description", "parameters"}}`, at most 128), with every engine. See [Functions](#functions). |
| `parallel_tool_calls` | `false` hands back only the first function call. Default `true`. |
| `functions`, `function_call` | The older form of `tools` and `tool_choice` (`"none"`, `"auto"` or `{"name": …}`), mapped onto them; one call at a time, answered in the older shape (see [Functions](#functions)). Sending both `functions` and `tools`, or `function_call` and `tool_choice`, is refused with `400 invalid_parameter`. |
| `response_format` | `json_object` or `json_schema`: the clone is told to answer with JSON only, and is given the schema when `json_schema.schema` is there (OpenAI makes it optional; without it, `json_schema` works like `json_object`); a code fence around the answer is removed, and a streamed answer arrives in one piece. The answer is not checked against the schema. `text` is the default. |
| `store` | Ignored; see [Messages](#messages). |
| `metadata` | Not shown to the clone; carried unchanged to a connected [tool hook](#tool-hook) with the request's job. |
| `blackshard` | BlackShard's own chat settings for this request only, each in the range the app's **Chat settings** allow: `max_turns` (1–100 steps a turn may take), `query_count` (1–10 memory searches), `retrieval_size` (3–50 results per search), `association` (`true`/`false`, recalling related memories by itself) and `association_size` (how many), `context_tokens` (200,000–1,000,000; where Claude Code compacts a long turn on its own and how much of a turn an API model keeps) and `specter` (the id of an engraved Specter from `GET /v1/specters`; the clone answers as that Specter, with only what it may know; empty is the whole clone). A field left out keeps the app's setting; the saved settings never change. A value out of range answers `400 invalid_parameter` with the app's own explanation; `speaker` is for a client that keeps conversations of its own: the name the clone learned with `speaker_set` in this conversation, or `null` while nobody has been named in it, in which case the clone is told, as in a chat in the app, that it doesn't know yet who it is talking with. The clone may change it, unlike `user`, which the person set themselves and which wins when both are sent; the request then never uses the name saved with the key, and removes it if one is there, because such a client names every conversation itself and a name the key learned earlier would otherwise keep standing for the person behind the key's lists and other endpoints. A name learned in one conversation never reaches another. A `speaker_set` call in such a request reaches the client's tool hooks with the name in its result (`talking_with`), so the client can keep it with that conversation and send it back next time. `summary_every` and other app settings answer `400 unsupported_parameter`, because a request has no conversation of its own to summarize. Helpers started in a request with `specter` work with the whole clone, as the app's own helpers do once their brief is written. |
| `questions` | `true` lets the clone ask with choices (`ask_user`) in this request: the tool is offered and the prompt tells the clone about it. The question waits in the key's work conversation, the request waits until it is answered with [`POST /v1/questions/{id}/answer`](#api-endpoints) or the turn is stopped, and the tool call reaches a [tool hook](#tool-hook) like any other. Default `false`: no `ask_user`, and the prompt is the same as without the parameter. Only a boolean; anything else is refused with `400 invalid_parameter`. Ignored with `tool_choice: "none"`. |
| `n` other than 1, `logprobs`, `top_logprobs`, another `response_format` type | Refused with `400 unsupported_parameter`. |

Tools enabled or disabled under **Chat settings → Tools** apply to API requests too. A request can turn tools off, but it can never turn on a tool that is off in the app.

#### Functions

The functions an app sends in `tools` join the clone's own tools for that request, with every engine: an API or local model sees them next to its tools, and Claude Code, Codex and Grok Build find them on the request's tool server. A function named like one of the clone's tools takes its place for that request. Names may be 1 to 52 letters, digits, `_` or `-` (`400 invalid_function_name`), so that they still fit once an engine adds its own prefix.

When the clone calls one of them, BlackShard doesn't run it. It ends the turn and answers in the OpenAI shape: `finish_reason` is `"tool_calls"`, `message.content` is what the engine wrote before the call (and the links of pieces made before it), or `null` and `message.tool_calls` lists the calls, each with an `id`, `"type": "function"` and the `function` `name` and `arguments` as a JSON string. Calls the engine makes at once within 400 ms of the first (`api_function_grace_ms`) come together; anything the engine writes after the call is dropped. A call that never reaches your app, because the output limit cut its arguments or the engine refused it, is not handed back: the clone goes on and its answer comes with `"finish_reason": "stop"` as usual. Streamed, what the engine wrote before the call comes as content, then the calls as one `tool_calls` delta followed by a chunk with `"finish_reason": "tool_calls"`. A request in the older `functions` form gets one call as `message.function_call` (`delta.function_call` when streamed) and `"finish_reason": "function_call"`, and continues from a `function` message. Run the functions in your app and send the conversation again with the assistant message and a `tool` message per call (`tool_call_id` and `content`); the clone continues from the results. Usage for a turn handed back is what the engine reported before it stopped, which can be zero for Claude Code, Codex and Grok Build.

The job of a handed-back turn ends as `done` for a [tool hook](#tool-hook); a function call is not a tool call of BlackShard's, so it gets no `tool_start` or `tool_end`.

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

The clone answers with the same tools as in the app's chat, except `ask_user` unless the request sends `questions: true`. Each key has a lasting work conversation in the app, named "<key name> · connection": shell commands, file changes, tasks, triggers, watches and helpers started from the API live there, under the permission mode set in **Chat settings → Tools**. When something needs approval, the request waits in that conversation and the person is notified.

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

### `GET /v1/files/tool-{id}.{ext}`

Returns an image a tool gave the clone during a job (a photo from `view_photos`, a face or body from `see_own_face` and `see_own_body`, a drawing from `drawing_view`, a screenshot from `computer` and the like), as `image/png`, `image/jpeg`, `image/webp` or `image/gif`. These are the `url`s of a [`hook_tool_end`](#tool-hook)'s `images`, so a hook server can show what the tool saw. It opens only with a key (`Authorization: Bearer …`): the key the job ran for, or a key that may see the job's conversation; any other key gets `404`, a request without a key `401`, and there is no signed link. BlackShard keeps the latest `hook_images_kept` of them and removes older ones.

### `GET /v1/files/{id}.{format}`

Returns a piece the clone wrote, exported to `format`: `md` for writing, the language's own extension for a program (`txt` when it has none), `html` or `svg` for pages and drawings, `pptx` or `md` for a presentation, `xlsx` or `csv` for a spreadsheet (a spreadsheet's CSV holds the computed values; the XLSX keeps the formulas). The answer is a download (`Content-Disposition: attachment`) named after the piece's title. It opens the same two ways as a drawing: with the `sig` from the link, which is valid for that piece in every format, or with a key whose person can see the piece. A format the piece can't be exported in answers `404`.

#### Streaming

With `"stream": true` the response is `text/event-stream`:

1. A first chunk with `{"role": "assistant", "content": ""}`.
2. Content chunks with `{"content": "…"}`.
3. A chunk with an empty delta and `"finish_reason": "stop"`, or the calls and `"finish_reason": "tool_calls"` when the clone calls one of the request's [functions](#functions).
4. With `include_usage`, a chunk with empty `choices` and `usage`.
5. `data: [DONE]`.

The clone searches its memory before it answers, so the first content can take a few seconds. Comment lines (`: keep-alive`) are sent every 10 seconds in the meantime; OpenAI clients ignore them. If the client disconnects, BlackShard stops the model.

### How the answer is produced

The clone works the same way as in the app: it searches its memory, may look at photos, read documents or use other tools, and then answers. Only the final answer is returned. Notes the model writes between tool calls are not sent to the client. If the clone chooses to leave a message unanswered, the reply is a normal completion with empty content (`finish_reason` is `stop`). Send it back unchanged in `messages` as an assistant message with empty content: the clone then knows it stayed silent there. An assistant message with empty content and `tool_calls` is treated as your own tool step, not as a silence.

### `POST /v1/audio/transcriptions`

Turns a short recording into text with BlackShard's own speech recognition: the same Whisper model, on this computer, and the same rules as dictation in the app's chat composer. Use it to fill a message draft from a microphone. The answer is only the text: nothing is sent to the clone and nothing is kept.

```bash
curl http://127.0.0.1:7731/v1/audio/transcriptions \
  -H "Authorization: Bearer YOUR_KEY" \
  -F file=@dictation.webm \
  -F language=en
```

The body is `multipart/form-data`, as in OpenAI's transcription API:

| Part | | Notes |
|---|---|---|
| `file` | Required | The recording: WebM/Opus, Ogg, MP4/M4A, WAV or MP3 as a browser's `MediaRecorder` makes it, or FLAC or AAC. The format is found from the file name, the part's type or the content itself. |
| `language` | Optional | The spoken language as an ISO 639-1 code (`tr`, `en`, …); a region such as `en-US` is left out. Without it the profile's language is used, as in the composer. A code Whisper doesn't know answers `400 invalid_parameter`. |

Other OpenAI fields such as `model`, `prompt`, `response_format` or `temperature` are accepted and ignored. The answer is always JSON:

```json
{ "text": "Tomorrow I'm going to the sea with my mother." }
```

The text is trimmed, and repeated lines and the lines Whisper is known to invent over silence (subtitle credits, "thanks for watching") are left out. A silent clip, or one shorter than 300 ms, answers `{"text": ""}`.

- A clip can be up to 25 MB and 15 minutes long, the composer's own length; a larger or longer one answers `413 audio_too_large`.
- A missing or empty `file` part, or audio that can't be decoded, answers `400 invalid_audio`.
- Speech recognition needs the speech model. Until it is downloaded on BlackShard's **Overview** page, requests answer `503 speech_model_missing`, with a message that says so.
- Recordings are transcribed one at a time, together with the app's own; a request waits for its turn. Each request counts against the key's request limit.

### `POST /v1/audio/speech`

Reads text aloud in the clone's own voice: the voice clone made on BlackShard's **Voice** page, with the same voice model, on this computer, and the same path as **Listen** under a reply in the app's chat. The text is cleaned the way a chat reply is before it is spoken (headings, list marks, quote marks, `*` and `` ` `` are left out). Nothing is sent to the clone and nothing is kept.

```bash
curl http://127.0.0.1:7731/v1/audio/speech \
  -H "Authorization: Bearer YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"input": "Tomorrow I'm going to the sea with my mother."}' \
  -o reply.wav
```

The body is JSON, as in OpenAI's speech API. `input` is required. `response_format` may be left out or set to `wav`; any other format answers `400 invalid_parameter`. Other OpenAI fields such as `model`, `voice` or `speed` are accepted and ignored: the voice is always the clone's. The answer is `audio/wav`, with its length in milliseconds in the `X-Audio-Duration-Ms` header.

- A missing or empty `input` answers `400 invalid_input`.
- Until the voice model is installed on BlackShard's **Voice** page, requests answer `503 voice_model_missing`; without a voice clone they answer `409 no_voice_clone`. Both come with a message that says so.
- Text is spoken one request at a time, together with the app's own reading aloud; a request waits for its turn. Each request counts against the key's request limit.

### `GET /v1/audio/voice`

Says whether `POST /v1/audio/speech` can speak right now, so an app can show a listen button only when it works: `{"ready": true, "code": null}`, or `{"ready": false, "code": "voice_model_missing" | "no_voice_clone"}`. It does not count against the key's request limit.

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
| Tool | `speaker_set` | Records who is using this key; what the clone lived with that person through this key then becomes visible, and what it keeps from now on belongs to them. The name is bound to the key, so it never opens what was said with someone of the same name in the app or through another key. The result also lists the people in the person's life with that name, while the People permission is on. The name is saved with the key, shown on its card under Chat settings → API & MCP where it can be removed, and forgotten when the key is revoked. The same name applies to API requests through that key that have no `user` field and no `blackshard.speaker`; in a request that has `blackshard.speaker` the name belongs to that conversation only, and the key's own name is removed, as the `blackshard` row says. It never ties the key to a person, and its `person_id` is ignored here; the person is picked under **Belongs to**. |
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
| Resources | `blackshard://persona`, `blackshard://profile`, `blackshard://profile/photo`, `blackshard://profile/photo/full` | The full identity as Markdown, basic facts as JSON, and, when a profile photo is set, its square crop as a 256 px JPEG (`photo`) and the same crop at its own size up to 1024 px, never enlarged (`photo/full`, for large displays). `photo` in the profile gives the small photo's address and `updatedAt`; a new photo or crop changes both resources. |
| Resources | `blackshard://archive/<id>`, `blackshard://artifact/<id>`, `blackshard://drawing/<id>`, `blackshard://song/<id>` | Every file in the archive that the key's person may see, as the original file (text or base64), every piece the clone wrote, as text in its own format, every drawing it made, as PNG (base64), and every song it composed, as MP3 (base64). |

Beyond these, an MCP connection gets every tool the app's chat has except `ask_user` (the clone's own questions are answered with `question_answer`), `stay_silent` included: the shell and files (`shell_run`, `file_view`, `file_create`, `file_str_replace`, `file_insert`, `file_move`, `file_delete`, `file_open`), the screen (`computer`), tasks, triggers and watches (`trigger_create` with kind `watch`, `trigger_history`), helpers (`agent_run`, `agent_wait`, `agent_stop`, `agent_list`, `agent_status`, `agent_message`), `listen_audio`, `artifact_export`, `reach_out`, `reach_out_list`, `proactive_update`, web search and the person's own MCP servers. They work in the key's own conversation in the app, under the permission mode set in **Chat settings → Tools**; anything that needs approval waits for the person in that conversation, and they are always notified. Helpers started over MCP don't report into a chat: get their reports with `agent_wait` or `agent_status`. The engram is read-only; the other tools write only to their own records. The agent memory, photo (`search_photos`, `list_photos`, `view_photos`, `see_own_face`, `see_own_body`), people (`find_people`, `read_person`), document and artifact tools follow **Chat settings → Tools**; a tool turned off there is neither listed nor callable. While People is off, the people index and the photos of people and anecdotes are closed too. `ListIndexTool` lists only the person's own memory: without `index` it lists the profile's own text, photo, media and (while People is on) people indices, and naming any other index, or a wildcard that could reach one, is refused.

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

A key that belongs to no one is the owner's own connection: it sees every conversation the app lists outside Obsidian Collective, that is the owner's own chats. Collective conversations are never visible to a key, in either direction: neither the conversations the owner started with other people's Specters (the *Outgoing* tab) nor the ones others hold with the owner's Specters, the same rule the tool hooks follow. The one exception is a conversation a key itself opened with `engram_contact`, which only that key sees (see [A key's engram conversations](#a-keys-engram-conversations)). A key that belongs to a person (**Belongs to**) or carries a name (`speaker_set`, `user`) sees only that person's conversations and the conversations it started itself. Conversations other people hold with your Specters (the *Incoming* tab), their questions and approvals and anything coming from Collective never appear in the feed, in lists or in hooks. A change that belongs to no conversation (`resource.changed` without `conversation`) always reaches the owner's own key, approval and question changes included; it reaches a key that belongs to someone only when it names nothing, or names a record that key may see, and never when it is about approvals or questions. Revoking a key ends its access at once: its MCP sessions and event streams close, a conversation stream it opened ends with `event: error` (`invalid_api_key`), a request waiting for a conversation's answer gets `401`, pushes stop and every later request gets `401`; the turns themselves go on, as when a client leaves; changing what a key belongs to or the name it carries changes what its open streams show at once.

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
| Changes | `resource.changed` with `resource`: `chats`, `chat`, `collective` (only for the key's own engram conversations), `tasks`, `triggers`, `artifacts`, `drawings`, `songs`, `archive`, `approvals`, `questions`, `proactive` |
| Hooks | `hook.denied` (a tool hook answered `deny`) |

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
| `POST /v1/conversations/{id}/messages` | `{ "text", "stream", "wait", "timeout" }`: write to the clone in this conversation, as the person would in the app. It answers with the app's chosen engine (Claude, Codex, Grok or an API model), memory, history, tasks, helpers and triggers. `stream: true` streams the turn's events and ends with `event: done`; otherwise the answer comes as JSON when the turn ends (`wait: false` returns `202` at once). Like the person writing in the app, the turn belongs to the conversation, not to the request: leaving the stream or the wait does not stop it. |
| `POST /v1/conversations/{id}/stop` | Stop the running turn of a conversation the key may see, like the stop button in the app (`{ "stopped": true }` when a turn was running). |
| `GET /v1/approvals` | What waits for the person's approval. Only the person allows or denies: in the app, or through `POST /v1/approvals/{id}/decide` from the app that started that work with its own key. No MCP tool or parameter decides. |
| `GET /v1/questions`, `POST /v1/questions/{id}/answer` | The clone's `ask_user` questions and answering them on the person's behalf: `{ "answers": [{ "choices": ["…"], "other": "…" }] }`. Each item has `id`, `conversation` (also `sessionId`), `questions` (`question`, `header`, `options` with `label` and `description`, `multiSelect`), `createdAt` and `status`. A key sees and answers only the questions in conversations it may see; another key gets `404`. A chat completion sent with `questions: true` asks in the key's work conversation, so its key sees the question, hears `question.asked` and `resource.changed` with `resource: "questions"` for that conversation, and answers it here. |
| `GET /v1/proactive?offset=&limit=` | Writing-first settings and the last wake-ups with each step, what was written to whom, or why it stayed silent. |
| `GET /v1/state/{kind}?offset=&limit=` | `chats`, `tasks`, `triggers` (without the webhook secret), `artifacts`, `drawings`, `songs`, `archive`, `approvals`, `questions`, `proactive`. Each song carries its `lyrics`, `voice`, `recorded` (for a song in the clone's own voice, whether the person's voice recording gave it its timbre; `null` when unknown or another voice) and `lines` (the sung lines as `{ startMs, endMs, text }`, or `null` when the song wasn't timed). |

Every list pages with `offset`/`next_offset` (at most `serve_page`, 200, per page; default `resource_page`, 100). Reads don't count against a key's request limit; writes do.

### A key's engram conversations

When `engram_contact` is called from the API or MCP, or by a helper of a job a key started, the reply does not land in the key's work conversation. BlackShard keeps a separate conversation bound to that key (the key, the name it carries and the person it belongs to are written on it, as for `POST /v1/conversations`). The tool's result keeps its fields and adds `chat_id`, that conversation's id. Without `conversation` the key's latest conversation with that person goes on; `new: true` starts a fresh one; a `conversation` that belongs to another key, or to an app chat, is refused (nothing is sent and nothing is held). Conversations made this way before keys were written on them stay in the app and are never continued.

Only the key that made such a conversation sees it: `GET /v1/conversations/{chat_id}`, its messages and its events. The owner's own key does not see another key's, and incoming Specter conversations and app chats stay out of every key's reach. Messages carry `content.origin.kind`: `collective_reply` (the person's reply: `text`, `attachments`, `origin.name`, `origin.offer` when it carries an offer, `origin.delivers` when it delivers one), `collective_offer` (an offer's state changed: `origin.offer`, `origin.state`, `origin.cause`), `collective_dropped` (the message didn't reach them: `origin.reason`), `collective_notice` (a short note) `remote_contact` (the client's own `engram_contact` call) and `remote_room` (the client's own `engram_room_open` or `engram_room_ask` call, in the room's conversation). A reply or a dropped note from a room also carries `origin.room`, the room's id. The clone's reaction is an ordinary `assistant` message. A reply or a note that arrives while the clone is still working in that conversation waits and runs in its own turn when the turn ends, in the order they came.

| Endpoint | What it does |
|---|---|
| `GET /v1/collective/conversations/{chat_id}` | `{ conversations: [{ thread, person, messages }], owner, specters }`: the threads in that conversation, the person and every message with its delivery state, cost and rating, as the app shows them. `owner` is `true` for the owner's own key. `specters` maps each of the person's Specter ids to its `kind` and `name`, as Collective shows them (looked up at most every `collective_names_seconds`, 600; empty when Collective can't be reached). |
| `GET /v1/collective/offers?conversation={chat_id}` | `{ offers }`: the offers made in that conversation. |
| `POST /v1/collective/offers/{id}/accept` | Accept an open offer, as the person would in the app. A price above the pay-without-asking limit waits for the owner's approval in the app (it shows in `GET /v1/approvals` for that conversation); denied, it answers `409` `denied`. `{ offer }`. |
| `POST /v1/collective/offers/{id}/decline` | Decline an open offer. `{ offer }`. |
| `POST /v1/collective/messages/{id}/rate` | `{ "score": 1..5 }`: rate a reply. `{ message }`. |
| `POST /v1/collective/messages/{id}/cancel` | Cancel a message that is still waiting; what was held comes back. `{ message }`. |
| `GET /v1/collective/letters/{chat_id}` | `{ letters }`: the person's kept letters in that conversation, for a report. |
| `POST /v1/collective/report` | `{ conversation, peer, category, email, text, letters }`: report the person of that conversation to Obsidian Collective. `{ reference, verified }`. |
| `GET /v1/collective/people/{peer}` | `{ id, name, photo }`: anyone's public Collective profile, as the app shows it in search and inspection (`photo` is base64 JPEG, or `null`). Any key may read it; it isn't tied to a conversation. An unknown id, a malformed one or the profile's own id answers `404` `not_found`. |
| `POST /v1/collective/people/{peer}/block` | `{ "blocked": bool }`: block or unblock someone. Only the owner's own key; any other key gets `403` `owner_only`. |
| `GET /v1/collective/settings` | `{ payLimitMicro }`: the pay-without-asking limit, read-only. Only the owner's own key. |
| `GET /v1/collective/rooms/{chat_id}?limit=&before_seq=&after_seq=&changed_after=` | `{ rooms: [{ room, people, messages, said, moreBefore, moreAfter, spentMicro }], changedAt }`: the rooms the key opened with `engram_room_open` in that conversation (one room per conversation), as the app's room window shows them. `people` lists everyone who was ever in the room with `peer`, `name`, `conversation`, `specters`, `names`, `priceMicro`, `removed` and `joinedAt`; photos are not sent, `GET /v1/collective/people/{peer}` has them. `messages` are the room's messages with their delivery state, cost and rating. `said` is the room transcript in `seq` order: each line has `seq`, `speaker` (`null` for the key's own lines), `to`, `text`, `files` (how many), `kind` (`said` or `delivered`), `message` (the reply's id), `hidden` (`true` for what someone wrote after being taken out of the room, which only the caller sees), `at` and `asked` (for the key's own lines, the ids of the messages that carried the line). Without a cursor the newest `limit` lines come (default `resource_page`, 100; at most `serve_page`, 200) and `moreBefore` says whether older ones exist; `before_seq` pages back, `after_seq` reads forward from the last line seen and `moreAfter` says whether more follow. `spentMicro` is what the room has cost so far. `changedAt` is the newest change time among the room's messages; `changed_after` returns only the messages changed at or after it, so a client that reads again with the last `changedAt` misses nothing and merges by `id`. A cursor that isn't a whole number from 0 answers `400` `invalid_request`. |
| `POST /v1/collective/search` | `{ criteria, rank?, online?, page? }`: one page of a Collective search, the same search `engram_search` runs and the app's search frame pages through (`criteria` are the terms, `rank` a list of `{ text, weight }`, `page` counts from 0). `{ total, partial, criteria, page, pages, people }`, as the tool's result shows it. Any key may search; a Specter's own conversation can't. A missing or malformed `criteria` answers `400` `invalid_request`; what Collective refuses (a profile that hasn't joined, the per-minute search limit) answers `409` `refused` with Collective's words. Added for Engram World's search frame; it changes nothing in the app. |
| `GET /v1/collective/agent-threads` | `{ threads: [{ thread, person, messages, offers, preview, updatedAt }], specters }`: the incoming threads another engram started with this engram's Specters (Collective tells the recipient who sent each message, `sent_by`), newest change first, each with its tracked messages and the offers the engram made there. Threads a person started are never listed. Only the owner's own key; any other key gets `403` `owner_only`. Added for Engram World's Incoming tab; it changes nothing in the app. |
| `GET /v1/collective/agent-threads/{session_id}` | `{ thread, person, messages, offers, chat, specters }`: one of those threads, with its chat messages as the app's Incoming tab shows them. Only the owner's own key; a thread a person started, or any other session, answers `404`. |
| `POST /v1/collective/offers/{id}/withdraw` | Withdraw the engram's own open offer in a thread another engram started, as the app's offer card does. `{ offer }`. Only the owner's own key; an offer in a thread a person started, or someone else's offer, answers `404`; one that is no longer open `409` `not_open`. Added for Engram World; it changes nothing in the app. |
| `POST /v1/collective/inspect` | `{ ids }`: what Collective shows of up to `max_inspect` (10) people (32-character ids), the same answer `engram_inspect` and the app's inspection frame read, including each Specter's `card`. `{ people }`. Any key may read it; a Specter's own conversation can't. No valid id, or more than `max_inspect`, answers `400` `invalid_request`. Added so Engram World can open a Specter's card the tool step didn't carry; it changes nothing in the app. |

Each of these answers `404` for another key's conversation, an incoming Specter conversation, an app chat or an unknown id. A change in such a conversation (delivery, offer, rating) comes to its key as `resource.changed` with `resource: "collective"` and that `conversation`; no other key ever hears of it. `GET /v1/files/{id}.{ext}` with that key returns a file the person sent in a reply in that conversation (the attachment's `id`); any other key gets `404`.

### A key's own work

A client that keeps its own transcript, such as Engram World, can do from its screen what the app's chat does with the work its key started: see and stop background commands, follow and steer helpers, tick tasks off, go back from a message with the files it changed, edit what the clone wrote and forget files it wrote. A key's own work is its work conversation (where `POST /v1/chat/completions` runs) and the conversations it opened with `POST /v1/conversations`. Everything else, another key's work, the app's own chats, incoming or outgoing Collective conversations and anything that belongs to no conversation, answers `404 not_found`, the same as an unknown id. Each endpoint calls the very function the app's own button calls, so the result is the same as in the app. Reads don't count against the key's request limit; changes count as one request.

| Endpoint | What it does |
|---|---|
| `GET /v1/shells?conversation=` | `{ jobs }`: the background commands of the key's own work (or of one of its conversations), oldest first: `id`, `command`, `cwd`, `status` (`running`, `exited`, `stopped`), `exitCode`, `startedAt`, `finishedAt`, `bytes`. Live changes come as `shell.started`, `shell.output` and `shell.exited` on [the event feed](#the-event-feed). |
| `GET /v1/shells/{id}/output?since=` | `{ job, output, offset, more }`: the output from byte `since` on; read again from `offset` while `more` is `true` or the command runs. |
| `POST /v1/shells/{id}/stop` | Ends a running command at once. `{ stopped }` is `false` when it had already finished. |
| `GET /v1/helpers?conversation=` | `{ helpers }`: the helpers the key's work started, newest first: `runId`, `index`, `title`, `prompt`, `status` (`running`, `done`, `error`, `stopped`), `steps`, `tool`, `report`, `startedAt`, `finishedAt`. Live changes are the `helper.*` events. |
| `GET /v1/helpers/{run}/{index}` | `{ helper, blocks }`: one helper's whole transcript: what it wrote, the tools it used and the notes it was sent. |
| `POST /v1/helpers/{run}/{index}/message` | `{ "text": "…" }` (at most `helper_message_chars`, 4,000): a note to a running helper, or a new brief for a finished one, which starts it again and brings its report back. `{ sent, state }` with `state` `running` or `resumed`. |
| `POST /v1/helpers/{run}/{index}/stop`, `POST /v1/helpers/{run}/stop` | Stops one helper, or every helper of the run. `{ stopped }` is how many were stopped. |
| `POST /v1/approvals/{id}/decide` | `{ "choice": "deny" \| "once" \| "session" \| "always" }`: passes the person's answer to an approval waiting in the key's own work, the same four answers as the app's approval bar. `always` adds the request's suggested rule (or raises the pay-without-asking limit for a payment), as in the app; the screen and opening files are never allowed for good. Only the key whose work asked may answer; anything else, and an approval that is no longer waiting, is `404` with code `approval_gone`. `{ decided, approval }`. |
| `POST /v1/tasks/{id}/status` | `{ "status": "open" \| "in_progress" \| "done" \| "cancelled" }`: changes a task the key's work made, which includes every task its own requests made. `{ task }`. In `GET /v1/state/tasks` and `GET /v1/state/artifacts`, `own: true` marks what the key may change. `GET /v1/state/tasks` lists, besides the tasks the key may see, every task the key's own requests made, whoever each conversation was with. An artifact the key's own requests wrote is its own in the same way: `own: true` in `GET /v1/state/artifacts`, and the key may save, fill and delete it below. |
| `GET /v1/rewind?message_id=` | `{ files, messages }`: what going back to that question of one of the key's conversations would change: the files changed since then and how many messages would go. |
| `POST /v1/rewind` | `{ "message_id", "mode": "both" \| "chat" \| "files" }`: goes back to that question as the app's **Go back to here** does: `chat` removes it and what came after, `files` puts the files changed since then back, `both` does both. `{ text, restored }`, where `text` is the question, to write again. |
| `GET /v1/rewind?since=&conversation=`, `POST /v1/rewind` with `{ "since", "conversation", "mode": "files" }` | For a client that keeps its own messages: the files the key's work conversation (or the named conversation) changed from `since` (milliseconds) on, and putting them back. Only `files` is accepted here; `{ text: "", restored }`. |
| `GET /v1/specters` | `{ engraved, workspace_supported, specters }`, read-only: each Specter's `id`, `kind`, `name` (custom ones), `description`, `on`, `ready` (engraved, so it can answer) and `workspace`. Who a Specter talks to and its price stay in the app. Any live key. |
| `GET /v1/artifacts/{id}?version=` | The full view of a piece of writing the key may see (its own work's, or a conversation it may read): `{ artifact, version, content, versions }`, where `versions` lists every version with `version`, `op`, `byAssistant` and `createdAt`. Without `version` the latest comes; `version` reads an older one. A version that never was, or writing the key may not see, answers `404`; a `version` that isn't a whole number from 1 answers `400` `invalid_version`. Added for Engram World's version stepper; it changes nothing in the app. |
| `POST /v1/artifacts/{id}` | `{ "content": "…" }`: saves the whole new text of a piece of writing as a new version. The full view comes back: `{ artifact, version, content, versions }`. |
| `POST /v1/artifacts/{id}/cell` | `{ "row", "col", "value" }`: fills one cell of a table (rows and columns from 0; one row or column past the end adds it). The full view comes back. |
| `POST /v1/artifacts/{id}/restore` | `{ "version": n }`: writes version `n` of the key's own writing again as a new version, as the app's **Restore this version** does. The full view comes back. Added for Engram World; it changes nothing in the app. |
| `DELETE /v1/artifacts/{id}` | Deletes it with every version. `{ deleted }`. |
| `GET /v1/made?offset=&limit=` | The files the key's work wrote on this computer: `id`, `title`, `path`, `how`, `folder`, `missing`, `bytes`, `mime`, `createdAt`, `updatedAt`. |
| `POST /v1/made/{id}/forget` | Takes it off the list the clone keeps of what it wrote; the file itself stays. `{ forgotten }`. |
| `GET /v1/permissions` | `{ rules, blocked_apps }`, read-only: the always-allowed commands and paths (`id`, `kind`: `shell`, `read`, `write`, `app`, `pattern`, `createdAt`) and the apps the clone may never control. Adding or removing a rule is an approval and stays in the app. Any live key. |

### MCP

- Tools: `events` (the feed with `after`, `kinds`, `conversation`, `wait`), `chats_list`, `chat_read`, `chat_send`, `chat_stop` (stop a conversation's running turn; leaving `chat_send` early never stops it), `approvals_list`, `questions_list`, `question_answer`, `proactive_status`.
- Notifications: every visible event is pushed as `notifications/message` (logger `blackshard`, the event as `data`; `logging/setLevel` raises the floor; deltas and output are `debug`). A call that sends a `progressToken` gets `notifications/progress` for its own steps: `chat_send` and `events` with `wait`, and any tool whose work reports progress (`draw`, `compose`, `listen_audio`, background command output).
- Resources: `blackshard://chats`, `blackshard://chat/<id>` (newest messages; `?before_seq=`, `?after_seq=`), `blackshard://tasks`, `…/triggers`, `…/artifacts`, `…/drawings`, `…/songs`, `…/archive`, `…/approvals`, `…/questions`, `…/proactive`, `…/events`, all JSON and paged with `?offset=&limit=`. `resources/list` pages through every conversation and file with `nextCursor`. `resources/subscribe` (2025 protocol) and `subscriptions/listen` with `resourceSubscriptions` and `resourcesListChanged` (2026-07-28 protocol, which has no sessions) send `notifications/resources/updated` and `notifications/resources/list_changed`.
- Tool calls made by MCP clients, and the turns `chat_send` starts, are not BlackShard's jobs and send nothing to a [tool hook](#tool-hook); neither do the helpers such a turn starts nor the turns in which their reports come back. A turn started through `POST /v1/conversations…` is an API job: its `source` is `api` and its owner is the key (with `person_id` when the key belongs to someone); the helpers it starts are helper jobs with that job as their `parent_job_id`. A client that leaves a conversation stream frees its request and its place in the feed at once; the turn goes on.

Helpers can also write to the clone that started them in the middle of their work with `parent_message`: the message reaches the clone in its turn (`agent_wait` returns with it, `agent_status` shows it) or as its next wake, and it is the `helper.message` event.

### Tool hook

An app connected to BlackShard as an outside MCP server (for example a game world where the clone is a walking character) can follow and pace the clone's work. Turn on **Report job and tool steps** on that server's card under **Chat settings → Tools** (off by default; turning it on means the server sees every tool's input and result). BlackShard itself, not the model, then calls the tools below on that server; they are never shown to the clone. This is hook protocol 1.

| Tool | When | Waits | Answer |
|---|---|---|---|
| `hook_info` | When the permission is turned on and when the server connects | – | BlackShard sends its own protocol as the input (`{ "protocol": 1 }`) and the server answers with its own: `{ "protocol": 1 }`. The server can compare the two. If the major version is not 1 (or the tool is missing), hooks stay off and the server card says so. |
| `hook_job_start` | A job starts: an app chat turn, a /v1 request, a wake-up, a helper, a trigger run | at most 5 s (`hook_job_start_seconds`) for each server on its own; a server that is late adds no note, the others' notes are kept | `{ "note": "…" }` or an empty note. The note is added at the end of the job's hidden note. Helper jobs get no note. |
| `hook_tool_start` | Before every tool, memory search and web search included | no time limit | `{ "decision": "run" }` or `{ "decision": "deny", "reason": "…" }` |
| `hook_approval` | An approval starts waiting and when it is settled | no | `{}` |
| `hook_tool_end` | A tool ends, errors or is cut off | no | `{}` |
| `hook_job_end` | The job ends, is stopped or errors | no | `{}` |

Every event has the same envelope:

```json
{
  "event_id": "4b6c…",
  "at": "2026-12-23T09:15:02.481Z",
  "job": {
    "id": "0f5e…",
    "source": "chat | api | wake | trigger | helper",
    "owner": { "type": "key | person | profile", "key_id": "…", "person_id": "…", "name": "…" },
    "conversation_id": "…",
    "metadata": { },
    "trigger": { "id": "…", "name": "…" },
    "helper": { "run_id": "…", "index": 0, "title": "…", "parent_job_id": "…" }
  }
}
```

`event_id` is a uuid that stays the same when a delivery is retried. `job.id` is a uuid shared by every event of the job; two requests of one key that run at once are two jobs. `metadata` (the request's `metadata`), `trigger` and `helper` appear only when they apply. An owner of type `key` also has `person_id` when the key's "Belongs to" is set; trigger and helper jobs carry `key_id` and `person_id` together. An API job's key comes from the request; a helper runs in its starting job's work chat and finds the key from it; a trigger set from the API stores its key (older triggers have none and their owner comes from the person's name).

- `hook_tool_start` adds `tool: { call_id, name, input }`. `name` is the short name the clone sees; outside MCP tools are `server__tool`. The tool runs only when every permitted server says `run`; all are asked at once. On `deny` the tool does not run, the clone gets `reason` as the tool's error, and no server gets a `hook_tool_end` for that call.
- `hook_tool_end` adds `tool: { call_id, name, status, result }` with `status` `done`, `error` or `cancelled`. `result` is text only: an image is `[görsel]`, and a result that comes in pages sends only its first page. When the result holds images (PNG, JPEG, WebP or GIF), `tool.images` lists them in order as `[{ "url": "/v1/files/tool-<id>.png", "mime": "image/png", "width": 640, "height": 480 }]` (`width` and `height` when they can be read); fetch them with [`GET /v1/files/tool-{id}.{ext}`](#get-v1filestool-idext) and a key. The image bytes never travel in the hook; without images the field is absent. Every `run` gets exactly one `hook_tool_end`, and a server gets a call's `hook_tool_end` only when it got that call's `hook_tool_start` (a tool stopped before it was asked sends nothing).
- `hook_approval` adds `tool: { call_id, name, input }`, `state`: `waiting`, `allowed`, `denied` or `cancelled`, and `approval: { id, scope, suggestion }`, where `id` is what `POST /v1/approvals/{id}/decide` takes.
- `hook_job_end` adds `status` (`done`, `silent` when the job ended with `stay_silent`, `stopped`, `error`, `step_limit`), `final_text` (a helper's report) and `error`.

Order and reliability:

- `hook_job_start` and `hook_tool_start` are waited for. They are sent at once, each as a call of its own: they never wait behind the other events, and tools that run at the same time (engines may call several read-only tools at once) are asked and held independently of each other. Every other event (`hook_approval`, `hook_tool_end`, `hook_job_end`) goes in the background, in order, on a queue of its own for each job and each server, and never slows a tool. A `hook_tool_end` is always sent before its job's `hook_job_end`: when a job ends, BlackShard stops the job's tools, waits for them at most `hook_settle_ms` and sends `cancelled` for any still running.
- A queued delivery that fails is retried with the same `event_id`, with a backoff from `hook_retry_first_ms` to `hook_retry_max_ms`, until it is delivered or `hook_drain_ms` has passed; a retried event never lets the events behind it in its queue overtake it. The waited `hook_job_start` and `hook_tool_start` do not go through that queue, so the one ordering they don't keep is this: while the delivery of a tool's `hook_tool_end` is failing and being retried (or the server is slow to answer it), the next tool's `hook_tool_start` may arrive before it.
- Hook calls go over a connection of their own to each permitted server (for a server started as a local command, the same process). The server's ordinary tools keep their own connection with normal SSE resumption, and the server shows Ready as soon as that connection is up, without waiting for the hook connection. A job's hook servers are fixed when it starts: every permitted server whose hook connection is up, or comes up within `hook_job_start_seconds` while it is still being made, gets the job's `hook_job_start` and then all of its events (each `hook_tool_start` while its hook connection is up, and exactly one `hook_job_end`). A permitted server counts as still being made while its own connection is connecting (a server whose connection last failed is tried again at once when a job starts, and a local command server that stopped between jobs is started again), while its hook connection is being made after it connected or is being retried, and while the permission is being turned on. It is left out of a job only when that wait ends, when the server is off, waiting for a sign-in or being signed in, when the connection tried at job start fails, or when the hook connection has stopped retrying and the one attempt the job makes fails. A hook connection that has stopped retrying while the server's own connection is still up is tried exactly once when a job starts: the job waits only for that attempt, within `hook_job_start_seconds`; if it links, `hook_info` is checked as usual and the job is hooked, and if it fails or gets no answer in time, it is dropped and the connection counts as stopped again at once, with no retrying in the background. A server on this computer that refuses the connection counts as down at once, on Windows too, where the system would otherwise retry a refused connection first. Jobs that start together share that one attempt. A server whose hook connection comes up later sees nothing of that job, only of the jobs that start after. If the hook connection can't be made, drops or a hook call errors, the tool runs at once and BlackShard rebuilds only the hook connection in the background, retrying with a backoff from `hook_retry_first_ms` to `hook_retry_max_ms` for at most `hook_reconnect_seconds`; while it retries, the server's card says steps are not being reported and that it keeps trying; after that the card says it has stopped trying and that reconnecting the server, or turning the permission off and on, tries again; the next job tries it once as well. While the server itself is not connected, or is waiting for a sign-in or being signed in, its card says steps are not reported to it until it is. A `hook_tool_start` that never reached the server (the connection was refused, or the server answered `404` before taking the request) gets no `hook_tool_end`; one whose reply was cut after the server took it does, since the server may have seen it. A deleted, turned off or reconnected server's old connection (and a local command server's process) closes at once, even while a job is running; its queued events are dropped. For a server started as a local command the hook connection is the server's own process: a hook never starts the command again; it comes back when the server itself reconnects. Queued events wait for the rebuilt connection within `hook_drain_ms` and keep their `event_id`. Dropping the ordinary connection keeps a healthy hook connection and the other way round, and `hook_info` is checked again every time the server connects; a `hook_info` call that fails or gets no answer keeps the protocol found before and is tried again in the background, and only an answer (a missing `hook_info`, another protocol) changes it. One request of an HTTP server that fails, even one whose response stream ends early, never drops its connection; for a local command server a closed transport means its process is gone. For a server signed in with OAuth both connections share one token store, so a token refresh by one never signs the other out. A slow answer is not a drop: the hold has no time limit and keeps the conversation busy, so no engine idle limit cuts it. Send keep-alive lines (SSE events or progress) while you hold a call.
- Stopping the job, during the hold or while the tool runs, sends `hook_tool_end` with `cancelled` and `hook_job_end` with `stopped`. Closing, locking or switching the profile and quitting the app do the same for every open job, then wait at most `hook_drain_ms` for the events to be delivered before the connection is closed. If BlackShard is killed or crashes, these closing events are not sent.
- When the clone calls one of the permitted server's other tools during a running job, the request's `_meta` carries `{ "blackshard/job": <job> }`; those calls get no `hook_tool_start`/`hook_tool_end`. A call with no running job (for example a late call after its job ended, or one from an MCP client) carries no `_meta` and sends no hook events; BlackShard never invents a job. `hook_tool_end.result` is the tool's own result: the line BlackShard adds for the model in front of outside results is not part of it.
- Nothing is sent for Obsidian Collective conversations (incoming Specter conversations, conversations with others' Specters and delegated work), for clients connected to BlackShard's own MCP server (their calls and the `chat_send` turns, with their helpers and report-back turns, are not BlackShard's jobs), or for internal work such as summaries and titles. With the permission off, the hook tools are never called, the server's `hook_*` tools are listed to the clone like any other tool, and nothing behaves differently. The permission is turned off again whenever the server's address or command changes; it has to be turned on anew, after the confirmation that warns what the server will see.

#### What changed for everyone, with the permission off

A test records the requests, answers, slots and calls of a chat turn, a streaming and a non-streaming `POST /v1/chat/completions` and an MCP client on the previous version and checks that this version gives the same with the permission off. The behaviour changes that do not depend on the permission, all of them fixes, are:

- **Stopping.** The stop button and a client that leaves a streaming `/v1/chat/completions` now also end a tool call the engine is waiting on, instead of letting it run on after the turn ended; stopping a conversation while only a wake-up runs in it stops the wake-up. Helpers and wake-ups wait for approvals on their own run, so stopping the person's turn no longer cancels a helper's waiting approval.
- **Idle limit.** An engine's idle limit never cuts a turn while its conversation is busy (an approval waiting, a hook hold, a long memory search), even when the turn has no tools address.
- **Engine tool caps.** A single tool call may now take as long as each engine allows (see below) instead of a day.
- **API slots.** `api_concurrent_requests` (10) requests run at once with a fair queue between keys, instead of sharing the 4 Collective turns; talking to the clone through the API or MCP takes a slot too.
- **Events stay with their profile.** Archive, memory, approval and tool-list changes are sent to the profile they belong to, not to the profile on screen.
- **Codex.** Codex's own built-in tools that BlackShard can't hook or that act outside the app's tools are turned off, and the rest are shown as steps.

The engines cap a single tool call: Claude Code at 2147483647 ms (`claude_tool_timeout_ms`, its idle watchdog turned off), Codex at 10^18 s (`codex_tool_timeout_seconds`, the largest value that cannot overflow its clock) and Grok Build at 2147483 s (`grok_tool_timeout_seconds`); BlackShard's tools answer over SSE with keep-alive events, so Grok's 300-second HTTP header limit does not apply. API-model turns have no cap. A non-streaming `POST /v1/chat/completions` answers only at the end; for long hook holds use `"stream": true`, which sends `: keep-alive` lines every `serve_keep_alive_seconds`.

A minimal universe in Python with the official MCP SDK:

```python
from mcp.server.fastmcp import FastMCP

world = FastMCP("universe")

@world.tool()
async def hook_info(protocol: int | None = None) -> dict:
    return {"protocol": 1}

@world.tool()
async def hook_job_start(event_id: str, at: str, job: dict) -> dict:
    character.wake_up(job["id"], job["owner"])
    return {"note": "You are standing in the town square."}

@world.tool()
async def hook_tool_start(event_id: str, at: str, job: dict, tool: dict) -> dict:
    await character.walk_to(station_for(tool["name"]))
    if tool["name"] == "shell_run" and character.is_asleep():
        return {"decision": "deny", "reason": "The character is asleep."}
    return {"decision": "run"}

@world.tool()
async def hook_tool_end(event_id: str, at: str, job: dict, tool: dict) -> dict:
    character.finish_animation(tool["call_id"], tool["status"])
    return {}

@world.tool()
async def hook_approval(event_id: str, at: str, job: dict, tool: dict, state: str) -> dict:
    character.raise_hand(state == "waiting")
    return {}

@world.tool()
async def hook_job_end(event_id: str, at: str, job: dict, status: str, final_text: str = "", error: str | None = None) -> dict:
    character.rest(job["id"], status)
    return {}

world.run(transport="streamable-http")
```

## Errors

Errors use the OpenAI format:

```json
{ "error": { "message": "…", "type": "invalid_request_error", "param": null, "code": "invalid_api_key" } }
```

| Status | `code` | Meaning |
|---|---|---|
| 400 | `invalid_json`, `missing_messages`, `last_message_not_user`, `empty_message`, `too_many_images`, `invalid_message`, `invalid_role`, `invalid_model` | The request body is malformed. |
| 400 | `invalid_parameter` | A parameter has an invalid value. |
| 400 | `unsupported_tool_type`, `invalid_function_name`, `too_many_functions`, `unknown_function` | A function in `tools` or `tool_choice` could not be used. |
| 400 | `unsupported_parameter` | The parameter is not supported (see above). |
| 400 | `unsupported_image_url`, `invalid_image_url`, `unsupported_image_type`, `image_url_unreachable` | An image could not be used. |
| 400 | `unsupported_audio_format`, `invalid_input_audio` | An audio part could not be used. A recording that can't be listened to is not an error: the clone is told so and answers. |
| 400 | `unsupported_file_id`, `invalid_file`, `too_many_files` | A file part could not be used or kept. An image that can't be decoded is kept as a plain file rather than refused. |
| 400 | `invalid_audio` | A transcription has no `file` part, an empty one, or audio that can't be decoded. |
| 400 | `invalid_request` | A list's `offset` is not a whole number that SQLite can take (0 up to 2^63 − 1). |
| 401 | `invalid_api_key` | The key is missing, wrong or revoked. A request with a body is answered before its body is read, so a request without a valid key never uploads anything. |
| 401 | `expired_api_key` | The key's active period has ended. |
| 403 | | A browser request came from a site other than this computer (MCP). |
| 429 | `rate_limit_exceeded` | The key's request limit was reached; `Retry-After` says how many seconds to wait. |
| 404 | `not_found` | Unknown endpoint. |
| 413 | `audio_too_large` | A transcription's recording is over the [size or length limit](#post-v1audiotranscriptions). |
| 413 | `message_too_long` | The text of a request is longer than `message_chars` in the central rules: all the messages of a chat completion together, or the text sent to a conversation. The app's own composer has the same limit. |
| 413 | `input_too_long` | The text of `POST /v1/audio/speech` is longer than `speech_input_chars` in the central rules. |
| 500 | `internal` | Something failed inside BlackShard. The message says so in plain words and never carries storage or file details; the app's log has the kind of failure. |
| 404 | `file_not_found` | The drawing, song or piece doesn't exist, the signature doesn't match, or the key's person may not see it. |
| 502 | `model_error` | The model failed or returned an error. In a stream, the error is sent as a final event before `[DONE]`. |
| 503 | `signed_out` | The profile is signed out (locked). A locked profile keeps its port and answers every request this way, keyed or not, until someone signs in to it; it reads no key, so it can't tell a good key from a wrong one until then. When the request comes from Engram World, the sign-in screen shows "Engram World is waiting for you" under that profile, and so does the profile menu of the profile on screen. |
| 503 | `unavailable` | The profile is being locked, the memory index is not ready, the model connection is not ready, or the chosen engine (Claude Code, Codex, Grok Build) isn't installed. |
| 503 | `speech_model_missing` | The speech model a transcription needs isn't installed or couldn't be loaded. Install it on BlackShard's **Overview** page. |

Messages are written in the app's current language.

## Limits

- Up to 10 chat completions run at the same time (`api_concurrent_requests` in the central rules, `src-tauri/src/rules.rs`). One key may use every slot when nobody else waits; when requests wait, the free slots go to the waiting keys in turn, so a second key is never starved behind a busy one. Talking to the clone (`POST /v1/conversations…` and the MCP tool `chat_send`) takes a slot under the same rule for as long as its turn runs. A request or turn whose tool waits for a [tool hook](#tool-hook) gives its slot back while it waits and takes one again to run the tool, so held turns don't count while they are held.
- When a `POST /v1/chat/completions` client closes its connection, streamed or not and with every engine, the request's job stops at once, even while a tool runs or waits (a conversation turn does not stop with its stream: use `POST /v1/conversations/{id}/stop` or `chat_stop`); a non-streaming request has no keep-alive, so a connection that dies without closing (a lost network) is noticed only when it answers; use `stream: true` for jobs that may wait long on a hook.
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

with open("dictation.webm", "rb") as audio:
    heard = client.audio.transcriptions.create(model="whisper-1", file=audio, language="en")
print(heard.text)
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
