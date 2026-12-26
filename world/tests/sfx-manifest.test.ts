import { closeSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { animations } from "../src/anim/animations";
import { EXTRA_IDS } from "../src/anim/ekb";
import { SFX_CATALOGUE, SFX_CATEGORIES, sfxCredits, sfxUrl, soundById, trimOf } from "../src/sfx/catalogue";
import { cueSounds } from "../src/sfx/director";
import { ITEM_CUES, MOVE_CUES, SFX_RULES, SFX_TRIM_MAX, SILENT, STEPS, type Cue } from "../src/sfx/rules";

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

const moves = [...animations.map((a) => ({ id: a.id, item: a.item, enter: a.enter ?? 0, loop: a.turn ?? a.loop ?? 0, exit: a.exit ?? 0 })), ...EXTRA_IDS.map((l) => ({ id: l.id, item: l.item, enter: 0, loop: 0, exit: 0 }))];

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
      expect(SFX_CATEGORIES, s.id).toContain(s.category);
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

  it("is levelled to one loudness, and lifts a quieter recording back to it within a cap", () => {
    for (const s of SFX_CATALOGUE.sounds) {
      expect(s.peak, s.id).toBeLessThanOrEqual(SFX_CATALOGUE.peak + 1.5);
      if (s.lufs === null) expect(trimOf(s.id), s.id).toBe(1);
      else {
        expect(s.lufs, s.id).toBeLessThanOrEqual(SFX_CATALOGUE.lufs + 1);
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
      const own = MOVE_CUES[m.id];
      const byItem = m.item ? ITEM_CUES[m.item] : undefined;
      const silent = SILENT.includes(m.id) || STEPS.moves.includes(m.id);
      expect(Boolean(own || byItem) !== silent, `${m.id} must be either sounding or listed as silent`).toBe(true);
      if (own) expect(own.length, m.id).toBeGreaterThan(0);
    }
    for (const item of Object.keys(ITEM_CUES)) expect(moves.some((m) => m.item === item && !MOVE_CUES[m.id]), item).toBe(true);
  });

  it("times every once cue inside the phase it belongs to", () => {
    for (const [id, cues] of Object.entries(MOVE_CUES)) {
      const m = moves.find((x) => x.id === id)!;
      for (const c of cues) if (c.kind === "once") expect(c.at, `${id} ${c.sounds.join(",")}`).toBeLessThan(m[c.when] || Infinity);
    }
  });
});
