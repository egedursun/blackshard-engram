# Manual checks

Spec requirements that no automated test can guard. Each section says what to check, where, the exact steps and the expected result. Run them before a release and after any change to the files named in a section. Every section's anchor is the requirement id in lower case, and the open entry in `spec-trace.json` points here.

Common setup: from `world/`, start the desktop app with `npm run desktop:dev` (screen on 5400, embedded server on 7741, data folder `engram-world-dev`), or a release build of `Engram World.app`. BlackShard runs on the same computer with at least one engram connected to the world.

<a id="r1-08"></a>
## R1-08: the world runs no model and keeps no personality or main memory

Spec 1: "Yapmaz: model çalıştırmaz, kişilik ve asıl hafıza tutmaz". Answers come from BlackShard's API and the profile is read from BlackShard.

Where: `server/Cargo.toml`, `package.json`, `server/src/blackshard.rs` (`stream_chat`), `server/src/profile.rs` (`refresh_profile`), `server/src/db.rs` (schema).

Steps:
1. Read the dependency lists in `server/Cargo.toml`, `desktop/Cargo.toml` and `package.json`. Look for any model runtime or model provider SDK (candle, llama, ort, onnx, tch, burn, tract, mistral, openai, anthropic, transformers, ollama and the like).
2. In `server/src`, list every outgoing HTTP call (`grep -n "http\.\(get\|post\)\|reqwest" server/src/*.rs`). Follow each one back to the URL it uses.
3. Read the `CREATE TABLE` statements in `server/src/db.rs`.
4. With the app running and signed in, stop BlackShard, then send a message from the panel.
5. Start BlackShard again. Change the engram's name or description in BlackShard, then reload the world screen (or wait for the next profile read).

Expected:
1. No model runtime and no provider SDK. `tiktoken-rs` is there only to count tokens.
2. Every chat, wake, summary and profile call goes to the connection's `base_url`, which is BlackShard. Nothing calls any other host.
3. The tables hold world state, conversations and their messages, continuity summaries (`summary_parts`), the activity log and a cached copy of the BlackShard profile (`profiles`). No table stores a personality, a system prompt or an engram memory of record.
4. The message shows the retry countdown, then fails with the "BlackShard'a ulaşılamıyor / BlackShard can't be reached" error and a retry button. No answer appears from anywhere else.
5. The world shows the new name or description. The cached profile row is replaced and is never edited in the world.

<a id="r1-09"></a>
## R1-09: the world grants no tool permissions and runs no robots or triggers

Spec 1: "araç izni vermez, robot ya da tetikleyici yürütmez. Bunlar BlackShard'dadır." The world only observes approvals, helper robots and trigger jobs through the hooks. By the owner's decision of 2026-12-24 the approval card offers BlackShard's own answers, and the world passes the person's choice to BlackShard's `POST /v1/approvals/{id}/decide`; BlackShard decides and grants.

Where: `server/src/hooks.rs` (`process`, `tool_start`, `decision`), `server/src/controls.rs` (`approval_decide`), `server/src/robots.rs`, `server/src/wake.rs` (`route_trigger`).

Steps:
1. Read `process` in `server/src/hooks.rs`. Note the answer it returns for the approval, tool end and job end hooks.
2. Read `tool_start` and `decision`. List every value the `decision` field can take, and when each one is sent.
3. In BlackShard, give the engram a task that needs a tool approval. Watch the world screen, then approve or deny the call in BlackShard. Do it again and answer it with a button on the world's approval card.
4. In BlackShard, start a helper robot task and set a trigger that fires within a minute. Watch the world screen.
5. Search `server/src` for code that starts a BlackShard robot, a trigger or a tool by itself (`grep -rn "robots\|trigger" server/src/blackshard.rs`, and any POST to a BlackShard robot or trigger endpoint).

Expected:
1. The approval, tool end and job end hooks answer `{}`. They report state and change nothing in BlackShard.
2. `decision` is `run` (the held call goes on once the character reached its item), or `deny` only when the person pressed stop for that job (`PersonStopped`) or the job is gone (`JobGone`). It never answers an approval and never grants a permission. The only other refusal is the world's own `wake_settings` MCP tool for helper robot jobs (`robot_refusal` in `server/src/robots.rs`), which is a tool of the world, not a BlackShard permission.
3. The agent walks to the approval spot and waits there. The approval is decided only in BlackShard, whether the person answered there or on the world's card. The world's card only sends the choice to BlackShard, and the world follows the verdict it gets through the hooks.
4. Robots leave the dock and walk only after BlackShard's hooks report their job. A trigger's answer shows up as a message after BlackShard ran the trigger job (`route_trigger` only delivers the final text). Robot reports reach the agent as a queued message (`robots_due`). The world never starts a robot or a trigger.
5. Nothing found. The world only reads and streams chat from BlackShard.

<a id="r16-06"></a>
## R16-06: simple silhouettes and a clean white space-station look

Spec 16: "Karakter basit insan silüeti, robotlar basit humanoid silüet ... Temiz uzay istasyonu". Taste can only be judged by eye. `tests/style.test.ts` guards the shared block kit.

Where: `src/character/rig.ts`, `src/character/robot.ts`, `src/scene/theme.ts`, the running screen.

Steps:
1. Open the screen with `?view=house`, then in the follow view (no query).
2. Open the agent closely: `?view=close`, then `?view=side` and `?view=behind`.
3. Open a robot: `?anim=robot_dock_out&item=robot_bay`.
4. Open a few rooms with `?view=room:<room id>` for each room in `layout/ev-yerlesimi.json`.

Expected:
1. White and light-grey surfaces with soft shadows, a dark space backdrop with stars, coloured light only as small accents (screens, strips, glows). No textures that look like wood grain, brick or dirt.
2. The agent reads as a plain human figure made of bevelled blocks: head, torso, arms, legs, feet, with no face detail beyond the look's simple features. Its proportions look human.
3. The robot reads as a plain humanoid made of the same kind of blocks, white plates with a dark visor and two eye lights. It is clearly a robot and clearly the same family as the agent.
4. Every item is built from the same simple blocks. No item is noticeably more detailed or more realistic than the others.

<a id="r16-16"></a>
## R16-16: 60 frames per second on a mid-range laptop

Spec 16: "Hedef: orta seviye dizüstünde 60 kare". A frame-time check is not reliable on shared CI machines, so it is measured by hand.

Where: `src/main.ts` (`frameCount` writes `window.__world.frameMs`, the mean of the last 240 frame times in ms, and `drawCalls`, `triangles`).

Machine: a mid-range laptop, for example a 2020 or newer MacBook Air (M1) or a Windows laptop with an integrated GPU of that class, on battery power, external display off, browser window at 1920×1080 or the laptop's native size.

Steps:
1. Start a release build (`npm run desktop:build`, then open `Engram World.app`) or `npm run build && npm run preview` with the server running. Do not measure the dev server.
2. Open the screen in the follow view. Sign in so the panel is open. Let BlackShard run a task with several tool calls, so the agent walks and plays animations.
3. After 30 seconds, open the developer console and run `window.__world.frameMs` three times, 10 seconds apart. Note `window.__world.drawCalls` and `window.__world.triangles`.
4. Zoom out to the whole house with the mouse wheel. Wait 10 seconds and read `frameMs` again.
5. Repeat steps 3 and 4 with `?quality=medium` and `?quality=low` if step 3 or 4 is over budget.

Expected:
1. The build opens without errors.
2. The agent moves smoothly.
3. Every `frameMs` reading is at most 16.7 (60 fps). Record the draw calls and triangles with the result.
4. The whole-house view is also at most 16.7.
5. If only the default quality misses the target, the automatic quality pick (`detectQuality`) must choose a level that meets it on that machine. Otherwise this check fails.

<a id="r16.2-34"></a>
## R16.2-34: boards, pictures, mirrors and the water wall stand on their own thin legs

Spec 16.2: "İç duvardaki pano, tahta, tablo, ayna ve su duvarı duvara asılı değildir, kendi ince ayakları üstünde durur". `tests/house-models.test.ts` checks that these items are clear of every wall. The look of the legs is checked by eye.

Where: `src/items/robots.ts` (`statusBoard`), `src/items/command/komuta.ts` (kanban, switch panel), `src/items/command/atolye.ts` (whiteboard), `src/items/library.ts` (magnet board), `src/items/corridor.ts` (gallery, water wall), `src/items/private/bedroom.ts` (mirror).

Items: `mirror` (boy aynası), `kanban` (kanban panosu), `switch_panel` (zamanlayıcı şalter panosu), `whiteboard` (beyaz tahta), `magnet_board` (mıknatıslı pano), `gallery` (tablo galerisi), `water_wall` (su duvarı) and the decor `durum panosu`.

Steps:
1. For each item, find its room in `layout/ev-yerlesimi.json` and open `?view=room:<room>` with `?quality=high`.
2. Look at the item from the default angle, then drag the view so the wall behind it is in sight.
3. Open a close view of one board with `?anim=<a tool move at that board>&item=<item id>` (for example the kanban tool moves) and look at its feet while the agent works.

Expected:
1. Every item stands on the floor on its own supports: thin posts on small feet or pads, castors for the whiteboard, a low base under the gallery and a basin under the water wall.
2. There is a visible gap between the item and the wall behind it. Nothing is fixed to the wall, and no bracket or hook reaches the wall.
3. The supports stay planted on the floor and the panel does not move while the agent uses it.

## Server-side checks

<a id="r10-01"></a>
### R10-01: wakes follow BlackShard's agent/proactive.rs scheme and ai.json proactive wording

Re-check whenever `src-tauri/src/agent/proactive.rs` or the `proactive` section of
`src-tauri/locales/{tr,en}/ai.json` changes.

1. Rhythm. Compare `world/server/src/wake.rs` `after` and `gap_ms` with
   `src-tauri/src/agent/proactive.rs` `after` and `next_slot`.
   Expected: same unit handling (minute, hour, day, week, calendar month via `Months`, not 30 days),
   the next slot is counted from the moment given, and the error back-off (3 errors in a row -> 30
   minutes until a success) matches BlackShard's.
2. Quiet hours. Compare `world/server/src/continuity.rs` `quiet` with proactive.rs `quiet`.
   Expected: same wrap past midnight (22-09 covers 23:00 and 08:59, not 09:00), equal start and end
   means no quiet hours, local time of the person.
3. Text that looks like a tool call. Compare `world/server/src/wake.rs` `written_call` and `spoken`
   with proactive.rs `written_call`. Expected: the same patterns are caught and such a text is never
   delivered as a message.
4. Prompt assembly. Compare `world/server/src/wake.rs` `wake_prompt` with proactive.rs `run`,
   `last_line`, `earlier` and `talks`. Expected: the same pieces in the same order (now, person,
   last talk, latest conversation with its memory and unsummarised tail, earlier self-started
   texts). Allowed, documented differences (spec 10 and 11): the world asks "what would you like to
   do now" and gives the write/quiet rule instead of `send_tool`/`send_text`/`quiet_tool`; the count
   of other conversations points to `chat_history` instead of the memory index; only persons who
   wrote in the last 7 days are woken (BlackShard also wakes persons with open tasks).
5. Adapted wording. Read side by side, in Turkish and English, `WakeWords::Prompt`, `Question`,
   `Rule`, `QuietRule` and `TalksMore` in `world/server/src/text.rs` against `proactive.prompt`,
   `proactive.send_text`, `proactive.quiet_tool` and `proactive.talks.more` in ai.json.
   Expected: same voice and meaning, only the world differences of item 4 are new, both languages
   say the same thing and have the same `{slots}`.
6. Silence. Expected as in proactive.rs: an empty answer or `stay_silent` writes nothing to the
   conversation; the wake message itself is never stored.


<a id="r11-01"></a>
### R11-01: chat memory follows BlackShard's agent/summary.rs scheme and ai.json agent.summary wording

Re-check whenever `src-tauri/src/agent/summary.rs` or `agent.summary` in ai.json changes.

1. Summary trigger. Compare `world/server/src/memory.rs` `due_after_turn`, `finished_since`,
   `idle` and `memory_sweep` with summary.rs `due_after_turn`, `finished_cycles`, `idle_sessions`
   and `sweep`. Expected: only the part after the last summary is summarised, after 5 finished
   answers or 15 quiet minutes, a written part is never changed, one summary job per conversation.
2. Compaction plan. Compare memory.rs `plan` with summary.rs `plan`. Expected: the first message
   stays, the cut is near 35 % of the middle once the size passes 80 % of the context, it lands on
   the end of an answer, it prefers the end of an existing summary part, a large old compact is only
   rewritten; persona and tool share learnt from the first tool-free answer's `prompt_tokens`
   (60 000 until then).
3. Merge. Compare memory.rs `compact` with summary.rs `compact` and `replace_compact`.
   Expected: the previous compact text goes into `compact_input` together with the transcript after
   it, and the result becomes the one summary sent from then on (the original messages stay).
4. Transcript and cleaning. Compare memory.rs `transcript`, `sent_text`, `kept` and `clean` with
   summary.rs `transcript`, `message_body`, `speaker_line` and `clean`. Expected: the same speaker
   labels, `(gösterdi: ...)` / `(showed: ...)` lines for files, `(sessiz kaldı, cevap vermedi)` for
   silent answers, and the same trimming of a written memory.
5. Request. Expected: `world_kind: summary`, `tool_choice: "none"` and the no-tools instruction
   (`Code::SummaryNoTools`) are sent; no retry on failure, the next sweep tries again.
