import { closeSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { animations } from "../src/anim/animations";
import { EXTRA_IDS } from "../src/anim/ekb";
import { CREDIT_GROUPS, SFX_CATALOGUE, sfxCredits, sfxUrl, soundById, trimOf } from "../src/sfx/catalogue";
import { aheadHits, barTags, beverageTag, beverageTags, chordOf, putAt, scoredInstruments, sipAt } from "../src/sfx/ahead";
import { cueSounds, cuesFor, foodCues, timedMove, variantCues } from "../src/sfx/director";
import { BEVERAGES, moveOf } from "../src/items/beverages";
import { SIP, exitSeconds } from "../src/anim/kits/drinks/moves";
import { wardrobeDoor } from "../src/anim/kits/private/room";
import { timedItems } from "../src/sfx/games";
import { AHEAD, BAR, BAR_TAGS, BEVERAGE, BEVERAGE_TAGS, FLOWS, FOOD, VARIANTS, INSTRUMENTS, ITEM_CUES, MOVE_CUES, SFX_RULES, SFX_TRIM_MAX, SILENT, STEPS, type Cue } from "../src/sfx/rules";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "assets", "sfx");

const LICENCES: Record<string, { url: string; name: RegExp }> = {
  "CC0 1.0": { url: "https://creativecommons.org/publicdomain/zero/1.0/", name: /^Creative Commons Zero 1\.0 Universal$/ },
  "CC BY 3.0": { url: "https://creativecommons.org/licenses/by/3.0/", name: /^Creative Commons Attribution 3\.0/ },
  "CC BY 4.0": { url: "https://creativecommons.org/licenses/by/4.0/", name: /^Creative Commons Attribution 4\.0 International$/ },
};

function head(file: string, n: number): Buffer {
  const fd = openSync(file, "r");
  const buf = Buffer.alloc(n);
  readSync(fd, buf, 0, n, 0);
  closeSync(fd);
  return buf;
}

const timed = animations.map((a) => ({ id: a.id, item: a.item, enter: a.enter ?? 0, loop: a.turn ?? a.loop ?? 0, exit: a.exit ?? 0 }));

const moves = [...timed, ...EXTRA_IDS.filter((l) => !timed.some((m) => m.id === l.id)).map((l) => ({ id: l.id, item: l.item, enter: 0, loop: 0, exit: 0 }))];

describe("the sound effect manifest", () => {
  it("ships only CC0 and CC BY sounds, each with the licence's own link and name", () => {
    expect(SFX_CATALOGUE.sounds.length).toBeGreaterThan(0);
    for (const s of SFX_CATALOGUE.sounds) {
      expect(s.licence, s.id).toMatch(SFX_RULES.licence);
      expect(Object.keys(LICENCES), s.id).toContain(s.licence);
      expect(s.licence_url, s.id).toBe(LICENCES[s.licence].url);
      expect(s.licence_name, s.id).toMatch(LICENCES[s.licence].name);
      expect(`${s.licence} ${s.licence_url} ${s.licence_name}`, s.id).not.toMatch(/\b(NC|ND|SA)\b|-nc|-nd|-sa|noncommercial|nonderiv|sharealike|share-alike|sampling/i);
      expect(s.attribution, s.id).toBe(s.licence.startsWith("CC BY"));
    }
  });

  it("names for every sound where it came from, who made it, when its licence was checked, on what evidence and what was changed", () => {
    for (const s of SFX_CATALOGUE.sounds) {
      if (s.source === SFX_RULES.synthesised) expect(s.licence, s.id).toBe("CC0 1.0");
      else {
        expect(new URL(s.source).protocol, s.id).toBe("https:");
        expect(SFX_RULES.hosts.some((h) => new URL(s.source).hostname === h || new URL(s.source).hostname.endsWith(`.${h}`)), s.id).toBe(true);
        expect(new URL(s.origin).protocol, s.id).toBe("https:");
      }
      expect(s.checked, s.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(s.evidence.length, s.id).toBeGreaterThan(10);
      expect(s.changes.length, s.id).toBeGreaterThan(10);
      expect(s.title.trim().length, s.id).toBeGreaterThan(0);
      expect(s.author.trim().length, s.id).toBeGreaterThan(0);
      expect(s.what.trim().length, s.id).toBeGreaterThan(0);
      expect(CREDIT_GROUPS, s.id).toContain(s.category);
      if (s.category === "music") expect(typeof s.pitch, s.id).toBe("number");
      else expect(s.pitch ?? null, s.id).toBeNull();
    }
  });

  it("keeps every sound as an Opus file of the listed size, and no file outside the list", () => {
    const listed = new Set(SFX_CATALOGUE.sounds.map((s) => `${s.id}.opus`));
    expect(listed.size).toBe(SFX_CATALOGUE.sounds.length);
    expect(readdirSync(dir).filter((f) => !f.startsWith(".")).sort()).toEqual([...listed].sort());
    for (const s of SFX_CATALOGUE.sounds) {
      const file = join(dir, `${s.id}.opus`);
      expect(statSync(file).size, s.id).toBe(s.bytes);
      const h = head(file, 64);
      expect(h.subarray(0, 4).toString("latin1"), s.id).toBe("OggS");
      expect(h.includes(Buffer.from("OpusHead")), s.id).toBe(true);
      expect(sfxUrl(s)).toBe(`/sfx/${s.id}.opus`);
      expect(s.id).toMatch(SFX_RULES.idPattern);
      expect(s.seconds, s.id).toBeGreaterThan(0);
    }
  });

  it("is levelled to one loudness, and lifts a quieter recording back to it within a cap; instrument notes keep their peak level and are levelled at playback", () => {
    for (const s of SFX_CATALOGUE.sounds) {
      expect(s.peak, s.id).toBeLessThanOrEqual(SFX_CATALOGUE.peak + 1.5);
      if (s.lufs === null) expect(trimOf(s.id), s.id).toBe(1);
      else {
        if (s.category !== "music") expect(s.lufs, s.id).toBeLessThanOrEqual(SFX_CATALOGUE.lufs + 1);
        expect(trimOf(s.id), s.id).toBeCloseTo(Math.min(SFX_TRIM_MAX, 10 ** ((SFX_CATALOGUE.lufs - s.lufs) / 20)), 9);
      }
      if (s.loop) expect(s.loop_seconds, s.id).toBeGreaterThan(0);
      else expect(s.loop_seconds, s.id).toBeNull();
    }
  });

  it("joins every loop without a click: the seam is no rougher than the loop's own roughest moments", () => {
    for (const s of SFX_CATALOGUE.sounds) {
      if (!s.loop) {
        expect(s.seam_db, s.id).toBeNull();
        continue;
      }
      expect(typeof s.seam_db, s.id).toBe("number");
      expect(s.seam_db!, s.id).toBeLessThanOrEqual(SFX_RULES.seamDb);
    }
  });

  it("stays small next to the music", () => {
    expect(SFX_CATALOGUE.sounds.reduce((a, s) => a + s.bytes, 0)).toBeLessThanOrEqual(SFX_RULES.totalBytes);
  });

  it("credits every sound once, every CC BY one included, grouped by its mix category and by source", () => {
    const listed = sfxCredits().flatMap((g) => g.credits.flatMap((c) => c.ids));
    expect(new Set(listed).size).toBe(listed.length);
    expect(listed.length).toBe(SFX_CATALOGUE.sounds.length);
    for (const g of sfxCredits()) {
      expect(g.sounds).toBe(g.credits.reduce((n, c) => n + c.ids.length, 0));
      for (const c of g.credits) for (const id of c.ids) expect(soundById(id)!.category).toBe(g.key);
    }
  });
});

describe("what makes a sound in the world", () => {
  it("maps every sound the world can play to a shipped file, loops to loops and one-shots to one-shots", () => {
    for (const id of cueSounds()) expect(soundById(id), id).not.toBeNull();
    const all: Cue[] = [...Object.values(MOVE_CUES), ...Object.values(ITEM_CUES)].flat();
    for (const c of all) {
      if (c.kind === "bed") expect(soundById(c.sound)!.loop, c.sound).toBe(true);
      else for (const s of [...c.sounds, ...c.layer]) expect(soundById(s)!.loop, s).toBe(false);
    }
    const eaten = (id: string) => MOVE_CUES[id].flatMap((c) => (c.kind === "bed" ? [c.sound] : c.sounds)).filter((s) => s.startsWith("chew"));
    for (const id of ["fruit", "snack"]) expect(eaten(id), id).toEqual(["chew-crunch"]);
    for (const id of ["eat", "ice_cream"]) expect(eaten(id), id).toEqual(["chew-soft"]);
    for (const s of [...STEPS.wood, ...STEPS.tile, ...STEPS.carpet]) expect(soundById(s)!.category, s).toBe("footsteps");
    for (const s of STEPS.robot) expect(soundById(s)!.category, s).toBe("robots");
  });

  it("decides for every move whether it makes a sound, and gives every sounding one at least one cue", () => {
    const known = new Set(moves.map((m) => m.id));
    for (const id of [...Object.keys(MOVE_CUES), ...SILENT, ...STEPS.moves]) expect(known, id).toContain(id);
    for (const m of moves) {
      const sounding = cuesFor(m.id).length > 0 || timedMove(m.id);
      const silent = SILENT.includes(m.id) || STEPS.moves.includes(m.id);
      expect(sounding !== silent, `${m.id} must be either sounding or listed as silent`).toBe(true);
      if (MOVE_CUES[m.id]) expect(MOVE_CUES[m.id].length, m.id).toBeGreaterThan(0);
    }
    for (const item of Object.keys(ITEM_CUES)) expect(moves.some((m) => m.item === item && !MOVE_CUES[m.id]), item).toBe(true);
    for (const item of timedItems()) expect(moves.some((m) => m.item === item), item).toBe(true);
  });

  it("knows for every snack and fruit whether it crunches or chews softly, once those moves exist", () => {
    expect(FOOD.crunch.filter((f) => FOOD.soft.includes(f))).toEqual([]);
    expect(new Set([...FOOD.crunch, ...FOOD.soft]).size).toBe(FOOD.crunch.length + FOOD.soft.length);
    for (const food of ["potato_chips", "apple", "carrot_sticks"]) expect(FOOD.crunch, food).toContain(food);
    for (const food of ["pudding", "banana", "yogurt", "mochi"]) expect(FOOD.soft, food).toContain(food);
    expect(foodCues("snack.potato_chips")).toBe(FOOD.crunchy);
    expect(foodCues("fruit.banana")).toBe(FOOD.softly);
    expect(foodCues("snack.unknown_food")).toBeNull();
    expect(foodCues("coffee")).toBeNull();
    const family = moves.filter((m) => FOOD.families.some((f) => m.id.startsWith(`${f}.`)));
    if (family.length > 0) {
      const named = new Set(family.map((m) => m.id.slice(m.id.indexOf(".") + 1)));
      for (const food of [...FOOD.crunch, ...FOOD.soft]) expect(named, `${food} is listed but no move eats it`).toContain(food);
    }
  });

  it("keeps the cues prepared for moves still on their way in step with those moves' kits", () => {
    const byId = new Map(moves.map((m) => [m.id, m]));
    for (const [id, a] of Object.entries(AHEAD)) {
      expect(MOVE_CUES[id], `${id} is decided twice`).toBeUndefined();
      expect(a.cues.length > 0 || FLOWS[id] !== undefined, id).toBe(true);
      for (const c of a.cues) {
        if (c.kind === "once") expect(c.at, `${id} ${c.sounds}`).toBeLessThan(a[c.when]);
        if (c.kind === "beats") {
          expect(c.len, `${id} ${c.sounds}`).toBe(a.loop);
          for (const x of c.times) expect(x, `${id} ${c.sounds}`).toBeLessThan(c.len);
          if (c.span > 0) expect(soundById(c.sounds[0])!.loop, c.sounds[0]).toBe(true);
          else for (const s of c.sounds) expect(soundById(s)!.loop, s).toBe(false);
        }
      }
      const m = byId.get(id);
      if (m) expect([m.enter, m.loop, m.exit], `${id} changed its timing in its kit`).toEqual([a.enter, a.loop, a.exit]);
    }
    for (const c of Object.values(BAR_TAGS)) for (const s of c.sounds) expect(soundById(s)!.loop, s).toBe(c.span);
    const tags = barTags();
    if (tags) for (const tag of tags) expect([...Object.keys(BAR_TAGS), ...BAR.quiet], `bar tag ${tag} has no sound decision`).toContain(tag);
    const scored = scoredInstruments();
    if (scored) expect(scored).toEqual(Object.keys(INSTRUMENTS).sort());
    for (const [name, i] of Object.entries(INSTRUMENTS)) for (const id of i.samples) expect(soundById(id)?.category, `${name} ${id}`).toBe("music");
    expect(chordOf(57)).toEqual([57, 60, 64]);
    expect(chordOf(53)).toEqual([53, 57, 60]);
  });

  it("times every once cue inside the phase it belongs to, and every beat cue on its move's own loop", () => {
    for (const [id, cues] of Object.entries(MOVE_CUES)) {
      const m = moves.find((x) => x.id === id)!;
      for (const c of cues) if (c.kind === "once") expect(c.at, `${id} ${c.sounds.join(",")}`).toBeLessThan(m[c.when] || Infinity);
      for (const c of cues) if (c.kind === "beats") expect(c.len, `${id} ${c.sounds.join(",")}`).toBe(m.loop);
    }
  });

  it("slides the wardrobe door sound as the door starts to move, opening and closing", () => {
    const w = moves.find((m) => m.id === "wardrobe")!;
    const first = (phase: "enter" | "exit", moving: (v: number) => boolean) => {
      for (let t = 0; t <= w[phase]; t += 0.005) if (moving(wardrobeDoor({ move: "wardrobe", phase, t, cut: false } as Parameters<typeof wardrobeDoor>[0]))) return t;
      return Infinity;
    };
    const [open, close] = MOVE_CUES.wardrobe.filter((c) => c.kind === "once" && c.sounds[0] === "wardrobe") as { at: number; when: string }[];
    expect(open.when).toBe("enter");
    expect(close.when).toBe("exit");
    expect(Math.abs(open.at - first("enter", (v) => v > 1e-3))).toBeLessThan(0.02);
    expect(Math.abs(close.at - first("exit", (v) => v < 1 - 1e-3))).toBeLessThan(0.02);
  });

  it("gives every served variant of a meal or wine its base move's cues, on the same timing", () => {
    for (const m of moves) {
      const dot = m.id.indexOf(".");
      const base = dot > 0 ? VARIANTS[m.id.slice(0, dot)] : undefined;
      if (!base) continue;
      expect(variantCues(m.id), m.id).toBe(MOVE_CUES[base]);
      const b = moves.find((x) => x.id === base)!;
      expect([m.enter, m.loop, m.exit], m.id).toEqual([b.enter, b.loop, b.exit]);
    }
    expect(moves.filter((m) => m.id.startsWith("eat.")).length).toBeGreaterThan(0);
    expect(moves.filter((m) => m.id.startsWith("wine.")).length).toBeGreaterThan(0);
    expect(variantCues("eat.not_a_meal")).toBeNull();
  });

  it("plays every drink's preparation at the beats its ritual tags, sips at the lips and sets the glass down", () => {
    for (const tag of beverageTags()) expect([...Object.keys(BEVERAGE_TAGS).map((k) => k.slice(k.lastIndexOf(".") + 1)), ...BEVERAGE.quiet], `drink tag ${tag} has no sound decision`).toContain(tag);
    for (const c of Object.values(BEVERAGE_TAGS)) for (const s of c.sounds) expect(soundById(s)!.loop, s).toBe(c.span);
    for (const id of BEVERAGE.fizzy) expect(BEVERAGES.some((b) => b.id === id), id).toBe(true);
    expect(sipAt()).toBe(SIP.marks[3]);
    expect(putAt()).toBeLessThan(exitSeconds());
    for (const b of BEVERAGES) {
      const m = moves.find((x) => x.id === moveOf(b))!;
      expect(m, moveOf(b)).toBeDefined();
      const enter = aheadHits(m.id, "enter")!;
      expect(enter.length, m.id).toBeGreaterThan(0);
      for (const h of enter) expect(h.t + (h.span ?? 0), `${m.id} ${h.sounds}`).toBeLessThanOrEqual(m.enter + 1e-9);
      expect(aheadHits(m.id, "loop")!.map((h) => h.t)).toEqual([sipAt()]);
      expect(aheadHits(m.id, "exit")![0].sounds).toEqual(BEVERAGE.put[b.served].sounds);
    }
    const cola = BEVERAGES.find((b) => b.id === "cola")!;
    expect(beverageTag(cola, "pour")!.sounds).toEqual(["pour-fizzy"]);
    expect(beverageTag(BEVERAGES.find((b) => b.id === "orange_juice")!, "pour")!.sounds).toEqual(["pour-glass"]);
    expect(beverageTag(BEVERAGES.find((b) => b.id === "latte")!, "pour")!.sounds).toEqual(["pour-cup"]);
    const ice = aheadHits(moveOf(cola), "enter")!.find((h) => h.sounds[0] === "ice-glass")!;
    expect(ice.t).toBeCloseTo(1.45, 5);
  });
});
