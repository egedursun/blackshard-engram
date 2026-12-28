import { describe, expect, it } from "vitest";

import { Actor } from "../../src/anim/actor";
import { animation } from "../../src/anim/animations";
import { DRESSING } from "../../src/anim/dress";
import { WARDROBE, beatOf } from "../../src/anim/kits/private/room";
import { SERVED } from "../../src/character/outfit";
import { house } from "../../src/house";
import type { DressView, Look, Worn } from "../../src/protocol";
import { dressingHits } from "../../src/sfx/ahead";
import { soundById } from "../../src/sfx/catalogue";
import { DRESSING_SOUNDS } from "../../src/sfx/rules";
import { seenOf } from "../../src/sfx/start";
import { sfxRig, warm } from "./fake";

const worn = (piece: string, colour: string): Worn => ({ piece, colour, pattern: "plain", tone: null });

function plan(): DressView {
  const steps: [string, Partial<Look>][] = [
    ["top", { top: worn("sweater", "black") }],
    ["outer", { outer: null }],
    ["bottom", { bottom: worn("trousers", "grey") }],
    ["shoes", { shoes: worn("trainers", "white") }],
    ["hair", { hair: { style: "bun", colour: "brown", tone: null } }],
    ["beard", { beard: { style: "goatee", colour: "brown", tone: null } }],
  ];
  let look: Look = SERVED.female;
  return {
    beats: steps.map(([slot, change]) => {
      look = { ...look, ...change };
      return { slots: [slot], look };
    }),
  };
}

const PLAN = plan();

const names = (cycle: number, dress: DressView | null) => dressingHits({ dress }, cycle).map((h) => h.sounds[0]);

describe("the wardrobe's dressing beats", () => {
  it("follows #408's plan: hangers off the rail, cloth at each garment's swap, the comb for hair, a silent beard", () => {
    expect(names(0, PLAN)).toEqual(["hangers", "cloth"]);
    expect(beatOf({ dress: PLAN }, 1)!.off).toBe(true);
    expect(names(1, PLAN)).toEqual(["cloth", "hangers"]);
    expect(names(2, PLAN)).toEqual(["hangers", "cloth"]);
    expect(names(3, PLAN)).toEqual(["hangers", "cloth"]);
    expect(names(4, PLAN)).toEqual(["comb", "comb"]);
    expect(names(5, PLAN)).toEqual([]);
    expect(names(6, PLAN)).toEqual([]);
    for (const c of [DRESSING_SOUNDS.take, DRESSING_SOUNDS.hang, DRESSING_SOUNDS.swap, DRESSING_SOUNDS.comb]) for (const s of c.sounds) expect(soundById(s)?.loop, s).toBe(false);
  });

  it("rustles cloth as a hat, scarf, tie, pack or headphones go on, keeps glasses, jewellery and the watch silent, and never rattles the rail for them", () => {
    let look: Look = { ...SERVED.male, head: null, eyewear: null, extras: [] };
    const steps: [string, Partial<Look>, string[]][] = [
      ["head", { head: worn("hat", "brown") }, ["cloth"]],
      ["head", { head: worn("beanie", "red") }, ["cloth"]],
      ["head", { head: worn("cap", "grey") }, ["cloth"]],
      ["eyewear", { eyewear: worn("glasses", "black") }, []],
      ["eyewear", { eyewear: worn("sunglasses", "black") }, []],
      ["extra:scarf", { extras: [worn("scarf", "red")] }, ["cloth"]],
      ["extra:tie", { extras: [worn("tie", "navy")] }, ["cloth"]],
      ["extra:necklace", { extras: [worn("necklace", "yellow")] }, []],
      ["extra:earrings", { extras: [worn("earrings", "yellow")] }, []],
      ["extra:watch", { extras: [worn("watch", "black")] }, []],
      ["extra:backpack", { extras: [worn("backpack", "green")] }, ["cloth"]],
      ["extra:headphones", { extras: [worn("headphones", "black")] }, ["cloth"]],
      ["skin", {}, []],
    ];
    const dress: DressView = {
      beats: steps.map(([slot, change]) => {
        look = { ...look, ...change };
        return { slots: [slot], look };
      }),
    };
    steps.forEach(([slot, , want], n) => expect(names(n, dress), slot).toEqual(want));
  });

  it("takes the swimsuit, the swim shirt and the swim shorts off the rail with the same hangers and cloth as any garment", () => {
    let look: Look = SERVED.female;
    const steps: [string, Partial<Look>][] = [
      ["one_piece", { one_piece: worn("swimsuit", "navy"), top: null, outer: null, bottom: null }],
      ["top", { one_piece: null, top: worn("swim_shirt", "blue") }],
      ["bottom", { bottom: worn("swim_shorts", "orange") }],
    ];
    const dress: DressView = {
      beats: steps.map(([slot, change]) => {
        look = { ...look, ...change };
        return { slots: [slot], look };
      }),
    };
    steps.forEach(([slot], n) => expect(names(n, dress), slot).toEqual(["hangers", "cloth"]));
  });

  it("times each sound to the beat's own marks: the reach into the rail, the swap and the piece hung back", () => {
    const swap = DRESSING.swap * WARDROBE.loop;
    const on = dressingHits({ dress: PLAN }, 0);
    expect(on[0].t).toBe(WARDROBE.beatMarks[1]);
    expect(on[1].t).toBeCloseTo(swap - DRESSING_SOUNDS.lead, 9);
    const off = dressingHits({ dress: PLAN }, 1);
    expect(off[1].t).toBe(WARDROBE.dropMarks[1]);
    for (let n = 0; n < PLAN.beats.length; n++) for (const h of dressingHits({ dress: PLAN }, n)) expect(h.t, `beat ${n}`).toBeLessThan(WARDROBE.loop);
  });

  it("rustles through the rail while it only browses, over its two beats", () => {
    const all = [0, 1].flatMap((c) => dressingHits({ dress: null }, c).map((h) => ({ at: c * WARDROBE.loop + h.t, s: h.sounds[0] })));
    expect(all.filter((h) => h.s === "hangers").map((h) => h.at)).toEqual([...DRESSING_SOUNDS.browse.take, ...DRESSING_SOUNDS.browse.hang].sort((a, b) => a - b));
    expect(all.filter((h) => h.s === "cloth").map((h) => h.at)).toEqual(DRESSING_SOUNDS.browse.swap);
    expect(WARDROBE.loopMarks).toContain(DRESSING_SOUNDS.browse.take[1]);
    expect(WARDROBE.loopMarks).toContain(DRESSING_SOUNDS.browse.hang[0]);
  });

  it("plays them through the director as a real actor dresses", async () => {
    const r = sfxRig();
    await warm(r.bank, ["hangers", "cloth", "comb", "wardrobe"]);
    const item = house.items.find((i) => i.item === "wardrobe")!;
    const a = animation("wardrobe");
    const actor = new Actor({ start: { x: item.stand[0], y: item.stand[1], heading: 0 } });
    actor.push({ type: "animation_start", start: 0, animation: "wardrobe", item: item.id, dress: PLAN });
    for (let t = 0; t <= a.enter! + a.loop! * PLAN.beats.length; t += 1 / 60) r.director.frame([seenOf("agent", actor.at(t))], [], t);
    const played = r.played();
    expect(played.filter((s) => s === "hangers")).toHaveLength(4);
    expect(played.filter((s) => s === "cloth")).toHaveLength(4);
    expect(played.filter((s) => s === "comb")).toHaveLength(2);
    expect(played.filter((s) => s === "wardrobe")).toHaveLength(1);
  });
});
