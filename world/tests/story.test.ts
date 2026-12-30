import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { house } from "../src/house";
import { playerTracks } from "../src/music/catalogue";
import { ACTIVITIES, ITEMS, TOOLS } from "../src/names";
import { namesFor } from "../src/panel/activity";
import { argOf, byDay, dayLabel, effectOf, placeOf, ROOMS, roomOf, storyOf } from "../src/panel/story";
import { CHANNELS } from "../src/tv/channels";

const tool = (name: string, input: unknown, actor = "agent") => ({ kind: "tool", name, input: typeof input === "string" ? input : JSON.stringify(input), actor });
const life = (kind: "life" | "leisure", name: string, input: unknown = { type: name }) => ({ kind, name, input: JSON.stringify(input), actor: "agent" });

describe("an activity record told as a sentence", () => {
  it("says what the agent did with the most meaningful part of the input, in Turkish and English", () => {
    const memory = tool("SearchIndexTool", { index: "deniz-text", query: { bool: { must: [{ match: { content: "Kapadokya balon" } }] } } });
    expect(storyOf(memory, "tr")).toBe("Hafızada aradı: “Kapadokya balon”");
    expect(storyOf(memory, "en")).toBe("Searched memory for “Kapadokya balon”");
    expect(storyOf(tool("find_people", { query: "Ayşe" }), "en")).toBe("Looked up “Ayşe” in People");
    expect(storyOf(tool("find_people", { query: "Ayşe" }), "tr")).toBe("Kişilerde aradı: “Ayşe”");
    expect(storyOf(tool("web_fetch", { url: "https://example.com/balon?x=1" }), "en")).toBe("Read a web page: example.com");
    expect(storyOf(tool("file_create", { path: "/Users/deniz/notes/plan.md", content: "x" }), "tr")).toBe("Dosya oluşturdu: plan.md");
    expect(storyOf(tool("artifact_create", { kind: "slides", title: "Gezi" }), "tr")).toBe("Sunum oluşturdu: “Gezi”");
    expect(storyOf(tool("artifact_create.whiteboard", { kind: "code", title: "Plan" }), "en")).toBe("Created a code: “Plan”");
    expect(storyOf(tool("agent_run", { tasks: [{ title: "a" }, { title: "b" }, { title: "c" }] }), "en")).toBe("Sent out 3 robots");
    expect(storyOf(tool("agent_run", { tasks: [{ title: "Kaynak bul" }] }), "tr")).toBe("Bir robot gönderdi: “Kaynak bul”");
  });

  it("falls back to a plain sentence without an argument, and never shows an id", () => {
    expect(storyOf(tool("web_search", {}), "tr")).toBe("Web'de arama yaptı");
    expect(storyOf(tool("notion__search", { query: "x" }), "en")).toBe("Used an outside service: Notion");
    expect(storyOf(tool("brand_new_tool", { a: 1 }), "tr")).toBe("Bir araç kullandı");
    for (const id of Object.keys(TOOLS)) {
      const line = storyOf(tool(id, {}), "en");
      if (/[_.A-Z0-9]/.test(id)) expect(line, id).not.toContain(id);
      expect(line, id).not.toContain("{");
    }
  });

  it("names the snack or fruit that was eaten in the kitchen, and keeps the old line without one", () => {
    const delight = { ...life("leisure", "snack", { type: "snack", snack: "turkish_delight" }), status: "done" };
    expect(storyOf(delight, "tr")).toBe("Mutfakta lokum yedi");
    expect(storyOf(delight, "en")).toBe("Ate Turkish delight in the kitchen");
    const apple = { ...life("leisure", "fruit", { type: "fruit", fruit: "apple" }), status: "running" };
    expect(storyOf(apple, "tr")).toBe("Mutfakta elma yiyor");
    expect(storyOf(apple, "en")).toBe("Eating an apple in the kitchen");
    expect(storyOf({ ...life("leisure", "snack"), status: "done" }, "en")).toBe("Had a snack from the fridge");
    expect(storyOf({ ...life("leisure", "fruit", { type: "fruit", fruit: "potato_chips" }), status: "done" }, "en")).toBe("Ate some fruit");
  });

  it("names the book of a reading with the point it reached, in its own language", () => {
    const book = { title: "Suç ve Ceza", title_en: "Crime and Punishment", author: "Fyodor Dostoyevski", genre: "klasikler" };
    const done = { ...life("leisure", "read", { type: "read", book }), status: "done", result: JSON.stringify({ status: "done", affects: "none", book: { ...book, from: 20, point: 40 } }) };
    expect(storyOf(done, "tr")).toBe("Kitap okudu: “Suç ve Ceza” · %40");
    expect(storyOf(done, "en")).toBe("Read a book: “Crime and Punishment” · 40%");
    const running = { ...life("leisure", "read", { type: "read", book: { title: "Benim Romanım" } }), status: "running", result: null };
    expect(storyOf(running, "tr")).toBe("Kitap okuyor: “Benim Romanım”");
    expect(storyOf(running, "en")).toBe("Reading a book: “Benim Romanım”");
    expect(storyOf(life("leisure", "read"), "tr")).toBe("Kitap okudu");
  });

  it("puts a robot as the subject", () => {
    expect(storyOf(tool("web_search", { query: "balon" }, "robot"), "en")).toBe("A robot searched the web for “balon”");
    expect(storyOf(tool("web_search", { query: "balon" }, "robot"), "tr")).toBe("Bir robot web'de aradı: “balon”");
    expect(storyOf(tool("dna_overview", {}, "robot"), "tr")).toBe("Bir robot DNA özetine baktı");
  });

  it("tells needs and pastimes as things it did", () => {
    expect(storyOf(life("life", "shower"), "en")).toBe("Took a shower");
    expect(storyOf(life("life", "shower"), "tr")).toBe("Duş aldı");
    expect(storyOf(life("life", "exercise", { type: "exercise", exercise: "jump_rope" }), "tr")).toBe("İp atladı");
    expect(storyOf(life("life", "exercise.treadmill"), "en")).toBe("Ran on the treadmill");
    expect(storyOf(life("leisure", "coffee"), "en")).toBe("Made a coffee");
    expect(storyOf(life("leisure", "coffee"), "tr")).toBe("Kahve yaptı");
  });

  it("reads the need a life record met and how much it gained", () => {
    expect(effectOf({ kind: "life", result: '{"status":"done","affects":"hygiene","gained":40.5}' })).toEqual({ need: { tr: "Temizlik", en: "Hygiene" }, gained: 40.5, none: false });
    expect(effectOf({ kind: "leisure", result: '{"status":"done","affects":"none"}' })).toEqual({ need: null, gained: null, none: true });
    expect(effectOf({ kind: "tool", result: '{"affects":"hygiene"}' })).toBeNull();
  });

  it("picks the argument by the listed keys and shortens long text", () => {
    expect(argOf('{"query":"' + "a".repeat(200) + '"}', ["query"])!.length).toBeLessThanOrEqual(64);
    expect(argOf('{"index":"x","limit":5}', ["query"])).toBeNull();
    expect(argOf("not json at all", ["query"])).toBe("not json at all");
  });
});

describe("where and when", () => {
  it("names the room of every item in the house", () => {
    expect(placeOf("hacker_station", "tr")).toBe("Hacker konsolu · Komuta");
    expect(placeOf("coffee_machine", "en")).toBe("Coffee machine · Living room");
    expect(placeOf("phone", "en")).toBe("Phone");
    expect(placeOf("tablet", "en")).toBe("Tablet");
    expect(placeOf(null, "en")).toBe("");
    const placed = Object.keys(ITEMS).filter((k) => !["in_place", "phone", "tablet"].includes(k));
    expect(placed.filter((k) => !roomOf(k))).toEqual([]);
  });

  it("groups records by the day they started, keeping their order", () => {
    const at = (d: number, h: number) => new Date(2026, 11, d, h).getTime();
    const days = byDay([{ id: 1, started_at: at(24, 9) }, { id: 2, started_at: at(24, 1) }, { id: 3, started_at: at(23, 22) }, { id: 4, started_at: at(20, 10) }]);
    expect(days.map((d) => d.items.map((r) => r.id))).toEqual([[1, 2], [3], [4]]);
    const now = at(24, 12);
    expect(dayLabel(at(24, 9), now, "tr")).toBe("Bugün");
    expect(dayLabel(at(23, 22), now, "en")).toBe("Yesterday");
    expect(dayLabel(at(20, 10), now, "en")).toBe("Sunday 20 December");
    expect(dayLabel(new Date(2025, 4, 2).getTime(), now, "tr")).toBe("2 Mayıs 2025");
  });
});

const rust = (file: string) => readFileSync(join(__dirname, "../server/src", file), "utf8");
const LIFE_RS = rust("life.rs");
const CONSTS = Object.fromEntries([...[LIFE_RS, rust("anims.rs"), rust("living.rs"), rust("tools.rs")].join("\n").matchAll(/pub const (\w+): &str = "([^"]+)";/g)].map((m) => [m[1], m[2]]));

function list(source: string, name: string): string[] {
  const body = new RegExp(`pub const ${name}: [^=]+= \\[([\\s\\S]*?)\\];`).exec(source)?.[1];
  if (!body) throw new Error(`no ${name}`);
  return [...body.matchAll(/"([^"]+)"|\b([A-Z][A-Z_]+)\b(?!\[)/g)].map((m) => m[1] ?? CONSTS[m[2]]).filter((x): x is string => !!x);
}

function firsts(source: string, name: string): string[] {
  const body = new RegExp(`pub const ${name}: [^=]+= \\[([\\s\\S]*?)\\];`).exec(source)?.[1];
  if (!body) throw new Error(`no ${name}`);
  return [...body.matchAll(/\(\s*(?:"([^"]+)"|([A-Z_]+))/g)].map((m) => m[1] ?? CONSTS[m[2]]);
}

const FALLBACKS = ["Bir araç kullandı", "Used a tool", "Dış bir hizmet kullandı", "Used an outside service"];
const RAW = /[a-z]+_[a-z_]+|\b[a-z]+\.[a-z_]+\b|[{}]/;

type Case = { name: string; input: Record<string, unknown>; result?: Record<string, unknown>; shown?: { tr: string; en: string } };

function lifeCases(): Case[] {
  const needs = firsts(LIFE_RS, "LIFE");
  const pastimes = [...firsts(LIFE_RS, "LEISURE"), ...firsts(LIFE_RS, "ASKED")];
  const exercises = firsts(LIFE_RS, "EXERCISES");
  const seats = list(rust("rules.rs"), "NAP_SEATS");
  const spots = list(rust("rules/books.rs"), "SPOTS");
  const robots = Object.values(CONSTS).filter((v) => v.startsWith("robot_"));
  const cases: Case[] = [...needs, ...pastimes, CONSTS.CRYO_IN, CONSTS.CRYO_OUT, ...robots].map((name) => ({ name, input: { type: name } }));
  for (const e of exercises) cases.push({ name: "exercise", input: { type: "exercise", exercise: e } }, { name: `exercise.${e}`, input: { type: "exercise" } });
  for (const seat of seats) cases.push({ name: "nap", input: { type: "nap", exercise: seat } });
  for (const spot of spots) cases.push({ name: "read", input: { type: "read", exercise: spot } });
  for (const t of playerTracks()) cases.push({ name: "listen_music", input: { type: "listen_music", track: t.id }, shown: { tr: t.title, en: t.title } });
  for (const c of CHANNELS) for (const p of c.programs) cases.push({ name: "tv", input: { type: "tv", channel: c.id }, result: { status: "done", affects: "none", channel: c.id, program: p.id }, shown: p.name });
  return cases;
}

describe("every kind World logs is told as a sentence", () => {
  it("has a past and a present line in both languages for every need, pastime, variant, track and programme on the server, with no id and no tool fallback", () => {
    const cases = lifeCases();
    expect(cases.length).toBeGreaterThan(60);
    const bad: string[] = [];
    for (const c of cases) {
      for (const lang of ["tr", "en"] as const) {
        const kind = firsts(LIFE_RS, "LIFE").includes(c.name.split(".")[0]) ? "life" : "leisure";
        const base = { kind, name: c.name, input: JSON.stringify(c.input), actor: "agent" };
        const done = storyOf({ ...base, status: "done", result: c.result ? JSON.stringify(c.result) : null }, lang);
        const now = storyOf({ ...base, status: "running", result: null }, lang);
        const tag = `${c.name} ${JSON.stringify(c.input)} ${lang}`;
        for (const line of [done, now]) {
          const plain = c.shown ? line.replace(c.shown[lang], "") : line;
          if (!line.trim() || FALLBACKS.some((f) => line.startsWith(f)) || RAW.test(plain)) bad.push(`${tag}: ${line}`);
        }
        if (done === now) bad.push(`${tag}: no present line, “${done}”`);
        if (c.shown && c.result && !done.includes(c.shown[lang])) bad.push(`${tag}: does not name “${c.shown[lang]}”: ${done}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("never tells a variant with the line of another kind that shares its name", () => {
    const kinds = new Set([...firsts(LIFE_RS, "LIFE"), ...firsts(LIFE_RS, "LEISURE"), ...firsts(LIFE_RS, "ASKED")]);
    const bad: string[] = [];
    for (const c of lifeCases()) {
      const variant = c.input.exercise;
      if (typeof variant !== "string" || !kinds.has(variant) || c.name.startsWith("exercise")) continue;
      for (const lang of ["tr", "en"] as const) {
        const line = storyOf({ kind: "leisure", name: c.name, input: JSON.stringify(c.input), actor: "agent" }, lang);
        const other = storyOf({ kind: "leisure", name: variant, input: JSON.stringify({ type: variant }), actor: "agent" }, lang);
        if (line === other) bad.push(`${c.name}.${variant} ${lang}: ${line}`);
      }
    }
    expect(bad).toEqual([]);
    expect(storyOf({ kind: "leisure", name: "nap", input: '{"type":"nap","exercise":"window_seat"}', actor: "agent" }, "en")).toBe("Napped in the window seat");
  });

  it("tells every tool World maps, and World's own tools under any server prefix, without the tool fallback", () => {
    const tools = rust("tools.rs");
    const items = /pub const ITEM_TOOLS[^=]+= &\[([\s\S]*?)\n\];/.exec(tools)![1];
    const mapped = [...items.matchAll(/&\[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]));
    const own = [CONSTS.LIVE, CONSTS.ACTIVITY, CONSTS.CHAT_HISTORY, CONSTS.WAKE_SETTINGS];
    const names = [...new Set([...mapped, ...list(tools, "ARTIFACT_TOOLS"), ...list(tools, "PHONE_TOOLS"), ...own, ...own.map((t) => `engram_world__${t}`), ...Object.keys(TOOLS)])].filter((t) => t !== CONSTS.EXTERNAL_ANIM);
    expect(mapped.length).toBeGreaterThan(50);
    const bad: string[] = [];
    for (const name of names)
      for (const lang of ["tr", "en"] as const) {
        const line = storyOf({ kind: "tool", name, input: "{}", actor: "agent" }, lang);
        if (FALLBACKS.some((f) => line.startsWith(f)) || RAW.test(line)) bad.push(`${name} ${lang}: ${line}`);
      }
    expect(bad).toEqual([]);
  });

  it("names every room and every item of the house in both languages, and variant labels use the item's own name", () => {
    const rooms = new Set([...Object.keys(house.rooms), ...house.items.map((i) => i.room)]);
    for (const r of rooms) for (const lang of ["tr", "en"] as const) expect(ROOMS[r]?.[lang], r).toBeTruthy();
    for (const i of house.items) for (const lang of ["tr", "en"] as const) expect(ITEMS[i.item]?.[lang], i.item).toBeTruthy();
    for (const [id, name] of Object.entries(ACTIVITIES)) {
      const item = id.split(".")[1];
      if (!item || !ITEMS[item] || id.startsWith("exercise.")) continue;
      for (const lang of ["tr", "en"] as const) expect(name[lang], id).toMatch(new RegExp(` · ${ITEMS[item][lang]}$`));
    }
  });

  it("offers in the name filter only the needs and pastimes the log can hold, every one of them", () => {
    const games = rust("minigames.rs");
    const tool = /pub const TOOL: &str = "([^"]+)";/.exec(games)![1];
    const played = [.../pub fn as_str\(self\)[^{]*\{\s*match self \{([\s\S]*?)\n\s*\}/.exec(games)![1].matchAll(/=> "([^"]+)"/g)].map((m) => `${tool}_${m[1]}`);
    expect(played.length).toBeGreaterThan(0);
    const logged = [...firsts(LIFE_RS, "LIFE"), ...firsts(LIFE_RS, "LEISURE"), ...firsts(LIFE_RS, "ASKED"), ...firsts(LIFE_RS, "STAGED"), ...played, ...firsts(rust("rules/chores.rs"), "CHORE_ITEMS")];
    const offered = namesFor("leisure", "en").map((o) => o.value);
    expect(offered.filter((v) => !logged.includes(v) && v !== CONSTS.CRYO_IN && v !== CONSTS.CRYO_OUT)).toEqual([]);
    expect(logged.filter((v) => !offered.includes(v))).toEqual([]);
  });

  it("names the seat of a nap from the item the log keeps, and offers every name in the filter once", () => {
    const seats = [.../pub const NAP_SEATS: [^=]+= \[([^\]]*)\]/.exec(rust("rules.rs"))![1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    expect(seats.length).toBeGreaterThan(0);
    for (const seat of seats) {
      const copy = house.items.find((i) => i.item === seat);
      if (!copy) continue;
      for (const lang of ["tr", "en"] as const) {
        const plain = storyOf({ kind: "leisure", name: "nap", input: "{}", actor: "agent" }, lang);
        expect(storyOf({ kind: "leisure", name: "nap", input: "{}", actor: "agent", item: copy.item }, lang), `${seat} ${lang}`).not.toBe(plain);
      }
    }
    for (const lang of ["tr", "en"] as const) {
      const labels = namesFor("", lang).map((o) => o.label);
      expect(labels.filter((l, i) => labels.indexOf(l) !== i), lang).toEqual([]);
    }
  });
});

describe("the person's own actions", () => {
  const controls = rust("controls.rs");
  const routes = rust("minigames/routes.rs");
  const named = [...controls.matchAll(/person_did\(\s*(?:session\.world_id|world),\s*"([a-z_]+)"/g)].map((m) => m[1]);
  if (controls.includes("person_did(session.world_id, crate::robots::AGENT_MESSAGE")) named.push("agent_message");
  const verbs = [...routes.slice(routes.indexOf("async fn act("), routes.indexOf("async fn answer(")).matchAll(/^\s+"([a-z-]+)" => /gm)].map((m) => m[1]);
  const plays = [...routes.matchAll(/played\(app, world, "([a-z_]+)"\.into\(\)/g)].map((m) => m[1]);
  const offers = [...routes.slice(routes.indexOf("async fn answer(")).matchAll(/"(accept|decline)" => /g)].map((m) => `offer_${m[1]}`);

  it("finds every panel action the server logs", () => {
    expect(named.length).toBeGreaterThanOrEqual(9);
    expect(plays).toEqual(["start", "move", "discard"]);
    expect(verbs.length).toBeGreaterThanOrEqual(10);
    expect(offers).toEqual(["offer_accept", "offer_decline"]);
  });

  it("tells each one in both languages, addressed to you, never as a raw key", () => {
    const rows = [
      ...named.map((name) => ({ kind: "tool", name, input: JSON.stringify({ title: "Plan", message: "acele etme" }), actor: "person" })),
      ...[...plays, ...verbs, ...offers].map((action) => ({ kind: "tool", name: "game", input: JSON.stringify({ action, game: "chess" }), actor: "person" })),
    ];
    for (const r of rows) {
      const tr = storyOf(r, "tr");
      const en = storyOf(r, "en");
      expect(tr, `${r.name} ${r.input}`).not.toBe("Panelden bir şey yaptın");
      expect(en, `${r.name} ${r.input}`).not.toBe("You did something in the panel");
      expect(en.startsWith("You "), en).toBe(true);
      expect(RAW.test(tr) || RAW.test(en), `${tr} / ${en}`).toBe(false);
    }
    expect(storyOf({ kind: "tool", name: "game", input: JSON.stringify({ action: "start", game: "chess" }), actor: "person" }, "tr")).toBe("Satranç oyununu başlattın");
    expect(storyOf({ kind: "tool", name: "game", input: JSON.stringify({ action: "start" }), actor: "person" }, "en")).toBe("You started a game");
  });
});
