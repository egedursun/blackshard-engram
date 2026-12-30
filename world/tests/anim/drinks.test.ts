import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BREW_MOVES, DRINK_MOVES, prepSeconds, shapeBeats, SIP } from "../../src/anim/kits/drinks/moves";
import { propsAt } from "../../src/anim/kits/drinks/plan";
import { sampleAt, timeline } from "../../src/anim/kits/bar/common";
import { move } from "../../src/anim/moves";
import { cutSeconds } from "../../src/anim/play";
import { buildProp } from "../../src/fx/props";
import { FILL_STEPS, levelKind } from "../../src/fx/props/beverages";
import { BEVERAGES, COLD, CORNER_WINES, HOT, VESSELS, beverage, moveOf, type Poured } from "../../src/items/beverages";
import { drink as barDrink } from "../../src/items/drinks";
import { storyOf } from "../../src/panel/story";
import { itemsFor, runFor } from "./harness";

const THIRST_SECONDS = 15;

function meshes(o: THREE.Object3D, name: string): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh && c.name === name) out.push(c as THREE.Mesh);
  });
  return out;
}

function tags(b: Poured): Set<string> {
  return new Set(shapeBeats(b).map((x) => x.tag ?? "").filter(Boolean));
}

function kinds(b: Poured): Set<string> {
  const out = new Set<string>();
  for (const x of shapeBeats(b)) {
    for (const p of [x.inR, x.inL]) if (p) out.add(p.kind);
    for (const p of x.props) out.add(p.kind);
  }
  return out;
}

const by = (id: string) => beverage(id)!;

describe("the beverage catalogue comes from the server and every beverage has its own vessel, colour and preparation", () => {
  it("holds the 35 cold and 23 hot drinks of the spec over 20 vessels", () => {
    expect(COLD).toHaveLength(35);
    expect(HOT).toHaveLength(23);
    for (const v of VESSELS) expect(BEVERAGES.some((b) => b.vessel === v), v).toBe(true);
    expect(new Set(BEVERAGES.map((b) => b.id)).size).toBe(BEVERAGES.length);
  });

  it("draws every beverage in its vessel with one rim, a fill in its colour, its ice, its top and its garnish", () => {
    for (const b of BEVERAGES) {
      const o = buildProp(`bev.${b.id}`);
      expect(meshes(o, "prop.vessel"), b.id).toHaveLength(1);
      const fills = meshes(o, "prop.fill");
      expect(fills.length, b.id).toBeGreaterThan(0);
      expect((fills[0].material as THREE.MeshStandardMaterial).color.getHexString(), b.id).toBe(new THREE.Color(b.colour).getHexString());
      expect(meshes(o, "prop.ice").length > 0, b.id).toBe(b.ice);
      expect(meshes(o, "prop.garnish").length > 0, b.id).toBe(b.garnish !== "none");
      expect(meshes(o, "prop.top").length > 0, b.id).toBe(b.top !== "none");
      expect(meshes(buildProp(levelKind(b.id, 0)), "prop.fill"), b.id).toHaveLength(0);
      const half = meshes(buildProp(levelKind(b.id, FILL_STEPS / 2)), "prop.fill")[0];
      half.geometry.computeBoundingBox();
      fills[0].geometry.computeBoundingBox();
      expect(half.geometry.boundingBox!.max.y, b.id).toBeLessThan(fills[0].geometry.boundingBox!.max.y);
    }
    for (const id of CORNER_WINES) {
      const fill = meshes(buildProp(`wine_glass.${id}`), "prop.fill")[0];
      expect((fill.material as THREE.MeshStandardMaterial).color.getHexString(), id).toBe(new THREE.Color(barDrink(id)!.colour).getHexString());
    }
  });
});

describe("each beverage is made by its own motion and ends in its vessel in the right hand", () => {
  it("opens a can, twists a bottle, pours, runs the blender, shakes, pushes a straw, drops the ice and fills under the tap", () => {
    expect(tags(by("water")).has("tap")).toBe(true);
    for (const id of ["cola", "tonic", "orange_soda"]) expect(tags(by(id)).has("open") && tags(by(id)).has("pour"), id).toBe(true);
    for (const id of ["orange_juice", "ayran", "mineral_water", "milk", "tomato_juice"]) expect(tags(by(id)).has("twist") && tags(by(id)).has("recap") && tags(by(id)).has("pour"), id).toBe(true);
    expect(tags(by("cola")).has("recap")).toBe(false);
    for (const id of ["smoothie", "milkshake", "lassi", "green_juice"]) expect(tags(by(id)).has("blend") && kinds(by(id)).has("bev.blender.base"), id).toBe(true);
    expect(tags(by("protein_shake")).has("shake")).toBe(true);
    expect(tags(by("coconut_water")).has("straw")).toBe(true);
    expect(tags(by("bubble_tea")).has("straw") && tags(by("bubble_tea")).has("tap")).toBe(true);
    for (const b of COLD.filter((x) => x.ice)) expect(tags(b).has("ice") && kinds(b).has("bev.ice"), b.id).toBe(true);
    for (const b of COLD.filter((x) => !x.ice)) expect(tags(b).has("ice"), b.id).toBe(false);
  });

  it("pulls a shot, froths the milk, steeps the teapot, whisks the matcha, fills the gourd and drops ice for the cold coffees", () => {
    expect(tags(by("espresso")).has("shot")).toBe(true);
    expect(tags(by("americano")).has("water")).toBe(true);
    expect(tags(by("filter_coffee")).has("drip")).toBe(true);
    for (const id of ["latte", "cappuccino", "flat_white", "macchiato", "mocha", "hot_chocolate", "matcha_latte"]) expect(tags(by(id)).has("froth") && kinds(by(id)).has("bev.jug"), id).toBe(true);
    expect(tags(by("hot_apple_juice")).has("froth") && kinds(by("hot_apple_juice")).has("bev.jug.apple")).toBe(true);
    for (const b of HOT.filter((x) => x.prep === "teapot" || x.prep === "chai")) expect(tags(b).has("steep") && kinds(b).has("bev.teapot"), b.id).toBe(true);
    for (const id of ["milk_tea", "masala_chai"]) expect(kinds(by(id)).has("bev.jug"), id).toBe(true);
    expect(tags(by("matcha_latte")).has("whisk")).toBe(true);
    expect(tags(by("mate")).has("water")).toBe(true);
    for (const id of ["iced_latte", "cold_brew", "frappe"]) expect(tags(by(id)).has("ice") && kinds(by(id)).has("bev.icecup"), id).toBe(true);
  });

  it("starts with nothing in hand, ends with the full vessel in the right hand and nothing left on the counter", () => {
    for (const b of BEVERAGES) {
      const beats = shapeBeats(b);
      const end = timeline(beats).total;
      expect(sampleAt(beats, 0.01).inR ?? null, b.id).toBeNull();
      expect(sampleAt(beats, end).inR?.kind, b.id).toBe(`bev.${b.id}`);
      expect(sampleAt(beats, end).inL ?? null, b.id).toBeNull();
      expect(propsAt(beats, end).list.filter((p) => p.o > 0.01), b.id).toEqual([]);
      const m = move(moveOf(b));
      expect(m.enter, b.id).toBeCloseTo(prepSeconds(b), 9);
      expect(m.held, b.id).toBe(`bev.${b.id}`);
      expect(m.item, b.id).toBe(b.served === "cold" ? "synthesizer_food" : "coffee_machine");
      expect(cutSeconds(m), b.id).toBeLessThanOrEqual(1);
    }
  });

  it("fits the cold preparation and one sip inside the thirst time", () => {
    for (const m of DRINK_MOVES) expect(m.enter + m.loop, m.id).toBeLessThanOrEqual(THIRST_SECONDS);
    expect(BREW_MOVES).toHaveLength(HOT.length);
  });

  it("fills the glass gradually while the tap stream runs and stops the stream after", () => {
    const b = by("water");
    const beats = shapeBeats(b);
    const { at } = timeline(beats);
    const i = beats.findIndex((x) => x.tag === "tap" && x.dur > 0.5);
    const early = propsAt(beats, at[i] + beats[i].dur * 0.2).list.find((p) => p.kind === `bev.${b.id}`)!;
    const late = propsAt(beats, at[i] + beats[i].dur * 0.8).list.find((p) => p.kind === `bev.${b.id}`)!;
    expect(early.fill!).toBeLessThan(late.fill!);
    expect(propsAt(beats, at[i] + beats[i].dur / 2).list.some((p) => p.kind.startsWith("bev.stream."))).toBe(true);
    expect(propsAt(beats, at[i + 2] + 0.1).list.some((p) => p.kind.startsWith("bev.stream."))).toBe(false);
  });
});

describe("the vessel goes down cleanly", () => {
  it("puts the vessel back and lets it go after a sip, and fades it out on a cut", () => {
    for (const id of ["water", "latte", "smoothie"]) {
      const m = move(moveOf(by(id)));
      const item = itemsFor(m)[0];
      const run = runFor(m, item, { loops: 1 });
      const end = run.actor.at(run.end);
      expect(end.held.filter((h) => h.opacity > 0.02), id).toEqual([]);
      const mid = run.actor.at(m.enter + m.loop + SIP.exit.turn + SIP.exit.down + SIP.exit.swap * 0.5 + 0.05);
      // Put back at the level the sips left (`bev.<id>.f<n>`).
      expect(mid.held.some((h) => (h.kind === `bev.${id}` || h.kind.startsWith(`bev.${id}.f`)) && h.hand === null), id).toBe(true);
      const cut = runFor(m, item, { stop: m.enter + SIP.marks[3], cut: true });
      const after = cut.actor.at(cut.end);
      expect(after.held.filter((h) => h.opacity > 0.02), id).toEqual([]);
    }
  });
});

describe("the activity log row names the drink", () => {
  const row = (name: string, input: object, status = "done") => ({ kind: "life", name, input: JSON.stringify(input), actor: "agent", status }) as unknown as Parameters<typeof storyOf>[0];
  it("tells what was drunk where, in both languages", () => {
    expect(storyOf(row("drink", { type: "drink", beverage: "ayran" }), "tr")).toBe("Mutfakta ayran içti");
    expect(storyOf(row("drink", { type: "drink", beverage: "smoothie" }), "en")).toBe("Drank a smoothie in the kitchen");
    expect(storyOf(row("coffee", { type: "coffee", brew: "latte" }), "tr")).toBe("Kahve makinesinde latte hazırlayıp içti");
    expect(storyOf(row("coffee", { type: "coffee", brew: "espresso" }, "running"), "en")).toBe("Making an espresso at the coffee machine");
    expect(storyOf(row("wine", { type: "wine", wine: "rose_wine" }), "en")).toBe("Had a glass of rosé wine at the wine corner");
    expect(storyOf(row("drink", { type: "drink" }), "tr")).toBe("Su içti");
  });
});


describe("the presence line names the drink", () => {
  it("says what is being drunk or made, in both languages", async () => {
    const { phraseOf } = await import("../../src/presence/phrases");
    expect(phraseOf("drink.ayran", "tr")).toBe("Ayran içiyor");
    expect(phraseOf("coffee.espresso", "en")).toBe("Making an espresso");
    expect(phraseOf("wine.red_wine", "tr")).toBe("Kırmızı şarap içiyor");
  });
});
