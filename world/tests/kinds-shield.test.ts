import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import table from "../src/protocol/kinds.json";
import { EK_B, EXTRA_IDS } from "../src/anim/ekb";
import { animations } from "../src/anim/animations";
import { ACTIVITIES } from "../src/names";
import { CHORE_NAMES } from "../src/panel/chores-words";
import { HANDED, WORKED } from "../src/panel/chore-work";
import { INFO } from "../src/panel/info-copy";
import { HOUSE_STATS } from "../src/panel/rooms-data";
import { storyOf, TOLD_KINDS } from "../src/panel/story";
import { ACTIVITY_PHRASES, STATES, phraseOf } from "../src/presence/phrases";
import { cuesFor, timedMove } from "../src/sfx/director";
import { SILENT, STEPS } from "../src/sfx/rules";

type Row = { name: string; table: string; item: string; moves: string[] };

const KINDS: Row[] = table.kinds;
const NAMES = new Set(KINDS.map((k) => k.name));
const MOVES = new Set(KINDS.flatMap((k) => k.moves));
const LANGS = ["tr", "en"] as const;
const FALLBACK = { tr: "Bir araç kullandı", en: "Used a tool" };
const root = join(__dirname, "..");
const stem = (id: string) => id.split(".")[0];
const logKind = (k: Row) => (k.table === "need" ? "life" : k.table === "chore" ? "chore" : "leisure");

type Place = { name: string; file: string; wants: (k: Row) => boolean; has: (k: Row) => boolean };

const told = (k: Row, status: "done" | "running", lang: "tr" | "en") =>
  storyOf({ kind: logKind(k), name: k.name, input: JSON.stringify({ type: k.name }), actor: "agent", status, result: null }, lang);

const PLACES: Place[] = [
  {
    name: "a name in Turkish and English",
    file: "src/names.ts ACTIVITIES",
    wants: () => true,
    has: (k) => LANGS.every((l) => !!ACTIVITIES[k.name]?.[l]?.trim()),
  },
  {
    name: "a done line in the activity log",
    file: "src/panel/story.ts LIFE_LINES",
    wants: () => true,
    has: (k) => TOLD_KINDS.has(k.name) && LANGS.every((l) => told(k, "done", l).trim() !== "" && told(k, "done", l) !== FALLBACK[l]),
  },
  {
    name: "a doing line in the activity log, apart from the done line",
    file: "src/panel/story.ts LIFE_NOW",
    wants: () => true,
    has: (k) => LANGS.every((l) => told(k, "running", l) !== told(k, "done", l) && told(k, "running", l) !== FALLBACK[l]),
  },
  {
    name: "a presence phrase for every move it plays",
    file: "src/presence/phrases.ts ACTIVITY_PHRASES",
    wants: () => true,
    has: (k) => k.moves.every((m) => LANGS.every((l) => !!phraseOf(m, l) && phraseOf(m, l) !== STATES.working[l])),
  },
  {
    name: "every move it plays in the shipped move list",
    file: "src/anim/ekb.ts EK_B or EXTRA_IDS",
    wants: () => true,
    has: (k) => k.moves.every((m) => animations.some((a) => a.id === m)),
  },
  {
    name: "a sound plan for every move: cues or an explicit SILENT",
    file: "src/sfx/rules.ts MOVE_CUES, ITEM_CUES or SILENT",
    wants: () => true,
    has: (k) => k.moves.every((m) => cuesFor(m).length > 0 || timedMove(m) || SILENT.includes(m) || STEPS.moves.includes(m)),
  },
  {
    name: "a chore label",
    file: "src/panel/chores-words.ts CHORE_NAMES",
    wants: (k) => k.table === "chore",
    has: (k) => LANGS.every((l) => !!CHORE_NAMES[k.name]?.[l]),
  },
  {
    name: "a worked-part line",
    file: "src/panel/chore-work.ts WORKED",
    wants: (k) => k.table === "chore",
    has: (k) => LANGS.every((l) => !!WORKED[k.name]?.[l]),
  },
  {
    name: "a robot hand-off line",
    file: "src/panel/chore-work.ts HANDED",
    wants: (k) => k.table === "chore",
    has: (k) => LANGS.every((l) => !!HANDED[k.name]?.[l]),
  },
];

describe("every activity kind on the server is handled everywhere on the screen", () => {
  it("has every place filled for every kind in the server's table", () => {
    expect(KINDS.length).toBeGreaterThan(0);
    const missing: string[] = [];
    for (const k of KINDS) for (const p of PLACES) if (p.wants(k) && !p.has(k)) missing.push(`kind \`${k.name}\` is missing ${p.name} (${p.file})`);
    expect(missing, `\n${missing.join("\n")}\n`).toEqual([]);
  });

  it("names no kind that the server's table does not have", () => {
    const general = new Set(EK_B.filter((l) => l.group === "general" || l.group === "robot").map((l) => l.id));
    const games = [...readFileSync(join(root, "src/protocol/GameKind.ts"), "utf8").matchAll(/"([^"]+)"/g)].map((m) => `game_${m[1]}`);
    const bare = KINDS.flatMap((k) => k.moves.filter((m) => m.startsWith(`${k.name}.`)).map((m) => m.slice(k.name.length + 1))).filter((v) => !NAMES.has(v));
    const life = new Set(EK_B.filter((l) => l.group === "activity").map((l) => l.id).filter((id) => !NAMES.has(stem(id))));
    const known = (id: string) => NAMES.has(id) || MOVES.has(id) || NAMES.has(stem(id)) || general.has(id) || games.includes(id) || life.has(id);
    const lists: [string, string[]][] = [
      ["src/names.ts ACTIVITIES", Object.keys(ACTIVITIES)],
      ["src/presence/phrases.ts ACTIVITY_PHRASES", Object.keys(ACTIVITY_PHRASES)],
      ["src/panel/story.ts LIFE_LINES", [...TOLD_KINDS].filter((id) => !bare.includes(id))],
      ["src/panel/chores-words.ts CHORE_NAMES", Object.keys(CHORE_NAMES)],
      ["src/panel/chore-work.ts WORKED", Object.keys(WORKED)],
      ["src/panel/chore-work.ts HANDED", Object.keys(HANDED)],
      ["src/anim/ekb.ts EXTRA_IDS", EXTRA_IDS.filter((l) => l.group !== "tool").map((l) => l.id)],
    ];
    const stray = lists.flatMap(([file, ids]) => ids.filter((id) => !known(id)).map((id) => `${file} names \`${id}\`, which is not in the server's kinds table`));
    for (const file of ["src/panel/chores-words.ts CHORE_NAMES", "src/panel/chore-work.ts WORKED", "src/panel/chore-work.ts HANDED"]) {
      const ids = lists.find(([f]) => f === file)![1];
      for (const id of ids) if (KINDS.find((k) => k.name === id)?.table !== "chore") stray.push(`${file} names \`${id}\`, which is not a chore in the server's kinds table`);
    }
    for (const l of EK_B.filter((x) => x.group === "idle_time" || x.group === "chore")) if (!NAMES.has(stem(l.id))) stray.push(`src/anim/ekb.ts names \`${l.id}\`, which is not in the server's kinds table`);
    expect(stray, `\n${stray.join("\n")}\n`).toEqual([]);
  });

  it("counts the pastimes in the Info guide, the house stats and the docs from the server's table", () => {
    const n = table.pastimes;
    expect(n).toBe(KINDS.filter((k) => k.table === "pastime" || k.table === "asked").length);
    expect(HOUSE_STATS.pastimes).toBe(n);
    for (const lang of LANGS) {
      expect(INFO[lang].intro.facts.pastimes.value, `${lang} Info facts`).toBe(String(n));
      const said = [...JSON.stringify(INFO[lang]).matchAll(/(\d+) (küçük an|small moments|oyalanma|pastimes)/g)].map((m) => Number(m[1]));
      expect(said.length, `${lang} Info names the count`).toBeGreaterThan(0);
      expect(said.filter((x) => x !== n), `${lang} Info pastime counts`).toEqual([]);
    }
    for (const file of ["README.md", "docs/en/user-guide.md", "docs/tr/user-guide.md"]) {
      const said = [...readFileSync(join(root, file), "utf8").matchAll(/(\d+) (pastimes|oyalanma)/g)].map((m) => Number(m[1]));
      expect(said.length, `${file} names the count`).toBeGreaterThan(0);
      expect(said.filter((x) => x !== n), `${file} pastime counts`).toEqual([]);
    }
  });
});
