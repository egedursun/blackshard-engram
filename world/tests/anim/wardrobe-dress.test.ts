import { describe, expect, it } from "vitest";
import { move } from "../../src/anim/kits";
import { DRESS_FAMILY, DRESS_KEYS, WARDROBE } from "../../src/anim/kits/private/room";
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
    expect(new Set(Object.values(DRESS_FAMILY)).size).toBe(Object.keys(DRESS_KEYS).length);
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
      for (const top of ["tshirt", "long_sleeve", "shirt", "sweater", "hoodie", "tank_top"]) out.push({ name: `${top} alone`, look: lookFor(body, outfitOf({ ...SERVED[body], top: worn(top, "grey"), outer: null }, body), "medium") });
      return out;
    };
    const out: string[] = [];
    for (const body of bodiesFor(m)) out.push(...problems(body, variants(body), (build) => loopPlaces(m, ITEM, body, build, undefined, PLAN), ITEM ?? "in place"));
    expect(out.slice(0, 12)).toEqual([]);
  });
});
