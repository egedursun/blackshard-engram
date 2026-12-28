import { describe, expect, it } from "vitest";
import { move } from "../../src/anim/kits";
import { DRESS_FAMILY, DRESS_KEYS, EXTRA_FAMILY, EXTRA_SLOT, WARDROBE, WEAR_HELD, WEAR_PROP, beatOf, familyOf } from "../../src/anim/kits/private/room";
import { DRESSING, swapAt } from "../../src/anim/dress";
import { BEARD_STYLES, BUILDS, HAIR_STYLES, OUTFITS, SERVED, lookFor, outfitOf, type BodyType } from "../../src/character/outfit";
import type { DressView, Look, Worn } from "../../src/protocol";
import wardrobe from "../../src/protocol/wardrobe.json";
import { bodiesFor, itemsFor, runFor, sweep } from "./harness";
import { loopPlaces, problems, type Variant } from "./clip";
import { quality, QUALITY } from "./quality";

const m = move("wardrobe");
const worn = (piece: string, colour: string): Worn => ({ piece, colour, pattern: "plain", tone: null });

function plan(): DressView {
  const from = SERVED.female;
  const steps: [string, Partial<Look>][] = [
    ["top", { top: worn("sweater", "black") }],
    ["outer", { outer: null }],
    ["bottom", { bottom: worn("trousers", "grey") }],
    ["shoes", { shoes: worn("trainers", "white") }],
    ["hair", { hair: { style: "bun", colour: "brown", tone: null } }],
    ["beard", { beard: { style: "goatee", colour: "brown", tone: null } }],
    ["outer", { outer: worn("jacket", "navy") }],
    ["eyewear", {}],
    ["extra", {}],
    ["shoes", { shoes: { piece: "barefoot", colour: null, pattern: "plain", tone: null } }],
  ];
  let look: Look = from;
  return {
    beats: steps.map(([slot, change]) => {
      look = { ...look, ...change };
      return { slots: [slot], look };
    }),
  };
}

const PLAN = plan();
const ITEM = itemsFor(m)[0];

describe("dressing at the wardrobe: one visible beat per changed place", () => {
  it("gives every place a motion of its own and the hair and beard theirs", () => {
    expect(Object.keys(DRESS_FAMILY).sort()).toEqual([...wardrobe.dressing.order].sort());
    expect(new Set([...Object.values(DRESS_FAMILY), ...Object.values(EXTRA_FAMILY)]).size).toBe(Object.keys(DRESS_KEYS).length);
    expect(m.loop).toBe(WARDROBE.loop);
    expect(WARDROBE.loopMarks[WARDROBE.loopMarks.length - 1]).toBeCloseTo(DRESSING.browse * WARDROBE.loop, 6);
  });

  it("swaps each piece behind the door at its own beat, mid-motion, never during the walk", () => {
    const run = runFor(m, ITEM, { body: "female", loops: PLAN.beats.length, dress: PLAN });
    const play = { move: m, start: 0 };
    for (let n = 0; n < PLAN.beats.length; n++) {
      const at = swapAt(play, n);
      expect(at).toBeGreaterThan(m.enter + n * m.loop);
      expect(at).toBeLessThan(m.enter + (n + 1) * m.loop);
      expect(run.actor.at(at - 0.05).worn ?? null).toBe(n === 0 ? null : PLAN.beats[n - 1].look);
      expect(run.actor.at(at + 0.05).worn).toBe(PLAN.beats[n].look);
      const af = run.actor.at(at);
      expect(af.phase).toBe("loop");
      expect(af.items.find((i) => i.id === ITEM)?.move).toBe("wardrobe");
    }
    expect(run.actor.at(m.enter * 0.5).worn ?? null).toBeNull();
    expect(run.actor.at(run.end).worn).toBe(PLAN.beats[PLAN.beats.length - 1].look);
  });

  it("a dressing cut short keeps the pieces already put on and nothing after", () => {
    const cutAt = swapAt({ move: m, start: 0 }, 1) + 0.2;
    const run = runFor(m, ITEM, { body: "female", stop: cutAt, cut: true, dress: PLAN });
    expect(run.actor.at(run.end).worn).toBe(PLAN.beats[1].look);
  });

  it("holds the new piece in its own colour while it is taken from the rail and lets it go as it goes on", () => {
    const run = runFor(m, ITEM, { body: "female", loops: 1, dress: PLAN });
    const taken = run.actor.at(m.enter + 0.6).frame.held;
    expect(taken.map((h) => [h.kind, h.tint])).toEqual([["jacket", wardrobe.colours.find((c) => c.id === "black")!.tone]]);
    expect(run.actor.at(m.enter + 2.4).frame.held).toEqual([]);
  });

  it("stays clear, continuous, on target and within human limits through every beat on both bodies", () => {
    const out: string[] = [];
    for (const body of bodiesFor(m)) {
      const r = sweep(m, runFor(m, ITEM, { body, loops: PLAN.beats.length, dress: PLAN }));
      out.push(...r.hits.slice(0, 6).map((h) => `${body} hit ${h.body}/${h.part} at ${h.t.toFixed(2)}`));
      out.push(...r.jumps.slice(0, 4).map((j) => `${body} jump ${j.joint} ${j.d.toFixed(3)} at ${j.t.toFixed(2)}`));
      out.push(...r.reach.slice(0, 4).map((x) => `${body} reach ${x.side} ${x.e.toFixed(3)} at ${x.t.toFixed(2)}`));
      out.push(...r.limits.slice(0, 4).map((x) => `${body} limit ${x.what} at ${x.t.toFixed(2)}`));
      const q = quality(m, ITEM, body, PLAN);
      out.push(...q.limits.map((x) => `${body} ${x}`));
      if (q.seam > QUALITY.seam) out.push(`${body} seam ${q.seam.toFixed(3)}`);
      if (q.frames > 0 && q.occluded / q.frames > QUALITY.face) out.push(`${body} face hidden in ${q.occluded} of ${q.frames}`);
    }
    expect(out).toEqual([]);
  });

  it("keeps every hair style, beard and top clear of the body and the room on all six bodies while dressing", () => {
    const HAIR = /^body\.(hair|beard|stubble)/;
    const variants = (body: BodyType): Variant[] => {
      const base = OUTFITS[body];
      const out: Variant[] = [];
      for (const build of BUILDS) {
        for (const style of HAIR_STYLES) out.push({ name: `${style} hair ${build}`, look: lookFor(body, { ...base, hair: { ...base.hair, style } }, build), only: HAIR });
        for (const style of BEARD_STYLES) out.push({ name: `${style} ${build}`, look: lookFor(body, { ...base, beard: { style, color: base.hair.color, stubble: base.skin.shade } }, build), only: HAIR });
      }
      for (const top of ["tshirt", "long_sleeve", "shirt", "sweater", "hoodie", "tank_top", "swim_shirt"]) out.push({ name: `${top} alone`, look: lookFor(body, outfitOf({ ...SERVED[body], top: worn(top, "grey"), outer: null }, body), "medium") });
      return out;
    };
    const out: string[] = [];
    for (const body of bodiesFor(m)) out.push(...problems(body, variants(body), (build) => loopPlaces(m, ITEM, body, build, undefined, PLAN), ITEM ?? "in place"));
    expect(out.slice(0, 12)).toEqual([]);
  });
});

const ACCESSORIES: [string, string, Partial<Look>][] = [
  ["head", "hat", { head: worn("hat", "brown") }],
  ["head", "beanie", { head: worn("beanie", "red") }],
  ["head", "cap", { head: worn("cap", "grey") }],
  ["eyewear", "glasses", { eyewear: worn("glasses", "black") }],
  ["eyewear", "sunglasses", { eyewear: worn("sunglasses", "black") }],
  [EXTRA_SLOT + "scarf", "scarf", { extras: [worn("scarf", "red")] }],
  [EXTRA_SLOT + "tie", "tie", { extras: [worn("tie", "navy")] }],
  [EXTRA_SLOT + "necklace", "necklace", { extras: [worn("necklace", "yellow")] }],
  [EXTRA_SLOT + "earrings", "earrings", { extras: [worn("earrings", "yellow")] }],
  [EXTRA_SLOT + "watch", "watch", { extras: [worn("watch", "black")] }],
  [EXTRA_SLOT + "backpack", "backpack", { extras: [worn("backpack", "green")] }],
  [EXTRA_SLOT + "headphones", "headphones", { extras: [worn("headphones", "black")] }],
];

const FAMILY: Record<string, string> = { hat: "head", beanie: "head", cap: "head", glasses: "eyes", sunglasses: "eyes", scarf: "neck", tie: "neck", necklace: "neck", earrings: "ears", headphones: "ears", watch: "wrist", backpack: "back" };

function accessories(body: BodyType): DressView {
  let look: Look = { ...SERVED[body], head: null, eyewear: null, extras: [] };
  return {
    beats: ACCESSORIES.map(([slot, , change]) => {
      look = { ...look, ...change };
      return { slots: [slot], look };
    }),
  };
}

describe("putting on each accessory at the wardrobe", () => {
  it("brings each accessory itself out of the wardrobe, never a garment, and moves it to its own place on the body", () => {
    expect([...WEAR_HELD].sort()).toEqual(ACCESSORIES.map(([, piece]) => piece).sort());
    const plan = accessories("female");
    const run = runFor(m, ITEM, { body: "female", loops: plan.beats.length, dress: plan });
    const play = { move: m, start: 0 };
    ACCESSORIES.forEach(([slot, piece], n) => {
      expect(familyOf(slot), piece).toBe(FAMILY[piece]);
      const beat = beatOf({ dress: plan }, n)!;
      expect([beat.family, beat.kind, beat.off], piece).toEqual([FAMILY[piece], WEAR_PROP + piece, false]);
      const start = m.enter + n * m.loop;
      const taken = run.actor.at(start + 0.6).frame.held;
      expect(taken.map((h) => h.kind), piece).toEqual([WEAR_PROP + piece]);
      const at = swapAt(play, n);
      expect(run.actor.at(at - 0.3).frame.held.map((h) => h.kind), piece).toEqual([WEAR_PROP + piece]);
      expect(run.actor.at(at + 0.05).worn, piece).toBe(plan.beats[n].look);
      expect(run.actor.at(at + 0.4).frame.held, piece).toEqual([]);
    });
  });

  it("takes an accessory off into the same hand and puts it away as its own piece", () => {
    const plan = accessories("male");
    const off: DressView = { beats: [...plan.beats, { slots: [EXTRA_SLOT + "headphones"], look: { ...plan.beats[plan.beats.length - 1].look, extras: [] } }] };
    const b = beatOf({ dress: off }, off.beats.length - 1)!;
    expect([b.family, b.kind, b.off]).toEqual(["ears", WEAR_PROP + "headphones", true]);
  });

  it("stays clear, on target and within human limits for every accessory on both bodies", () => {
    const out: string[] = [];
    for (const body of bodiesFor(m)) {
      const plan = accessories(body);
      const r = sweep(m, runFor(m, ITEM, { body, loops: plan.beats.length, dress: plan }));
      const beat = (t: number) => ACCESSORIES[Math.floor((t - m.enter) / m.loop)]?.[1] ?? "walk";
      out.push(...r.hits.slice(0, 6).map((h) => `${body} ${beat(h.t)} hit ${h.body}/${h.part} at ${h.t.toFixed(2)}`));
      out.push(...r.jumps.slice(0, 4).map((j) => `${body} ${beat(j.t)} jump ${j.joint} ${j.d.toFixed(3)} at ${j.t.toFixed(2)}`));
      out.push(...r.reach.slice(0, 4).map((x) => `${body} ${beat(x.t)} reach ${x.side} ${x.e.toFixed(3)} at ${x.t.toFixed(2)}`));
      out.push(...r.limits.slice(0, 4).map((x) => `${body} ${beat(x.t)} limit ${x.what} at ${x.t.toFixed(2)}`));
      const q = quality(m, ITEM, body, plan);
      out.push(...q.limits.map((x) => `${body} ${x}`));
      if (q.seam > QUALITY.seam) out.push(`${body} seam ${q.seam.toFixed(3)}`);
    }
    expect(out).toEqual([]);
  });
});
