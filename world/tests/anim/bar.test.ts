import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BAR_KITS } from "../../src/anim/kits/bar";
import { sampleAt, timeline } from "../../src/anim/kits/bar/common";
import { barShown, enterSeconds, shapeBeats } from "../../src/anim/kits/bar/moves";
import { buildProp } from "../../src/fx/props";
import { GLASS } from "../../src/fx/props/bar";
import { barCounter, barShelf, barStool, shelfSlots, BAR } from "../../src/items/bar";
import { DRINKS, GLASSES, RITUALS, type Drink } from "../../src/items/drinks";
import type { FxState } from "../../src/anim/kits/types";
import { CAMERA_HEADING } from "../../src/anim/kits/kit";
import { BAR_MOVE } from "../../src/anim/kits/bar/common";
import { SIP_WINDOW } from "../../src/anim/kits/bar/moves";
import { spot } from "../../src/anim/spots";
import { DECOR as BAR_DECOR, ITEMS as BAR_ITEMS } from "../../src/items/bar";
import { DECOR as ROOM_DECOR } from "../../src/items/barroom";
import { builtAll } from "../models";

const VESSEL = /(bottle|glass|tumbler|decanter|ghost|shaker|mixing|blender\.jug|fruit)/;
const SIDES = 8;

function roundForms(root: THREE.Object3D): string[] {
  const out: string[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || VESSEL.test(m.name)) return;
    const g = m.geometry as THREE.BufferGeometry & { parameters?: { radialSegments?: number } };
    const round = g.type === "SphereGeometry" || g.type === "TorusGeometry" || g.type === "LatheGeometry" || (g.type === "CylinderGeometry" && (g.parameters?.radialSegments ?? 0) > SIDES);
    if (round) out.push(`${m.name || "mesh"} ${g.type}`);
  });
  return out;
}

function meshes(o: THREE.Object3D, name: string): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh && c.name === name) out.push(c as THREE.Mesh);
  });
  return out;
}

function fx(d: Drink, t: number, phase: FxState["phase"] = "enter"): FxState {
  return { move: `bar.${d.id}`, phase, t, cycle: 0, k: 0, cut: false, stopped: null, after: 0, lit: 0, flash: 0, lock: 0, actor: null, time: t, robot: false };
}

function heldKinds(d: Drink): Set<string> {
  const out = new Set<string>();
  for (const b of shapeBeats(d)) for (const p of [b.inR, b.inL]) if (p) out.add(p.kind);
  return out;
}

function tags(d: Drink): Set<string> {
  return new Set(shapeBeats(d).map((b) => b.tag ?? "").filter(Boolean));
}

const byId = (id: string) => DRINKS.find((d) => d.id === id)!;

describe("the bar's drink catalog comes from the server and every drink has its own glass and colour", () => {
  it("holds the 28 drinks over the 10 glasses and 8 rituals of the spec", () => {
    expect(DRINKS).toHaveLength(28);
    expect(GLASSES).toEqual(Object.keys(GLASS));
    expect(RITUALS).toEqual(["beer", "wine", "champagne", "spirit", "shaken", "stirred", "built", "blended"]);
    for (const g of GLASSES) expect(DRINKS.some((d) => d.glass === g), g).toBe(true);
    for (const r of RITUALS) expect(DRINKS.some((d) => d.ritual === r), r).toBe(true);
  });
  it("draws every drink in its glass with one vessel, a fill in the drink's colour and its garnish", () => {
    for (const d of DRINKS) {
      const o = buildProp(`bar.drink.${d.id}`);
      expect(meshes(o, "prop.vessel"), d.id).toHaveLength(1);
      const fills = meshes(o, "prop.fill");
      expect(fills.length, d.id).toBeGreaterThan(0);
      expect((fills[0].material as THREE.MeshStandardMaterial).color.getHexString(), d.id).toBe(new THREE.Color(d.colour).getHexString());
      expect(meshes(o, "prop.garnish").length > 0, d.id).toBe(d.garnish !== "none" || d.touch === "salt_rim");
      expect(meshes(o, "prop.ice").length > 0, d.id).toBe(d.ice);
    }
    for (const g of GLASSES) {
      const o = buildProp(`bar.glass.${g}`);
      expect(meshes(o, "prop.vessel"), g).toHaveLength(1);
      expect(meshes(o, "prop.fill"), g).toHaveLength(0);
    }
  });
});

describe("each drink is prepared by its own ritual and ends in its glass on the counter before the engram carries it to a stool", () => {
  it("pours a tap beer, opens a bottle of cider, pops champagne, shakes, stirs, muddles, salts a rim and blends", () => {
    expect([...tags(byId("beer"))]).toEqual(expect.arrayContaining(["pull", "fill", "release"]));
    expect(heldKinds(byId("cider")).has("bar.beer_bottle")).toBe(true);
    expect(tags(byId("cider")).has("open")).toBe(true);
    for (const id of ["red_wine", "white_wine", "rose_wine", "sangria"]) expect(heldKinds(byId(id)).has("bar.wine_bottle"), id).toBe(true);
    expect([...tags(byId("champagne"))]).toEqual(expect.arrayContaining(["twist", "pop"]));
    for (const d of DRINKS.filter((x) => x.ritual === "spirit")) expect(heldKinds(d).has("bar.scoop"), d.id).toBe(d.touch === "rocks");
    for (const d of DRINKS.filter((x) => x.ritual === "shaken")) expect(tags(d).has("shake") && heldKinds(d).has("bar.shaker"), d.id).toBe(true);
    for (const d of DRINKS.filter((x) => x.ritual === "stirred")) expect(tags(d).has("stir") && heldKinds(d).has("bar.spoon") && heldKinds(d).has("bar.mixing"), d.id).toBe(true);
    expect(tags(byId("mojito")).has("muddle")).toBe(true);
    expect(tags(byId("margarita")).has("salt")).toBe(true);
    expect(tags(byId("pina_colada")).has("blend") && heldKinds(byId("pina_colada")).has("bar.jug")).toBe(true);
    for (const d of DRINKS) expect(tags(d).has("garnish"), d.id).toBe(d.garnish !== "none");
  });
  it("leaves the drink in its own glass on the counter at the end of the preparation and times the move from it", () => {
    for (const d of DRINKS) {
      const beats = shapeBeats(d);
      const end = timeline(beats).total;
      expect(sampleAt(beats, end).glass?.kind, d.id).toBe(`bar.drink.${d.id}`);
      expect(sampleAt(beats, 0.1).glass ?? null, d.id).toBeNull();
      const m = BAR_KITS[0].moves.find((x) => x.id === `bar.${d.id}`)!;
      expect(m.enter, d.id).toBeCloseTo(enterSeconds(d), 9);
      expect(m.held).toBe(`bar.drink.${d.id}`);
      expect(m.stops).toEqual(["bar_counter", "bar_counter.alt"]);
    }
  });
});

describe("the counter shows what the engram is holding", () => {
  it("lifts the shaker, mixing glass, jug and scoop off the counter only while they are in hand, pulls the tap while the pint fills and frees the shelf slot of a bottle in hand", () => {
    const check = (d: Drink, tag: string, part: string) => {
      const beats = shapeBeats(d);
      const { at } = timeline(beats);
      const i = beats.findIndex((b) => b.tag === tag);
      const v = barShown(fx(d, at[i] + beats[i].dur / 2));
      expect(v.out.has(part), `${d.id} ${tag}`).toBe(true);
    };
    check(byId("whiskey_sour"), "shake", "bar.shaker");
    check(byId("negroni"), "stir", "bar.spoon");
    check(byId("whisky"), "ice", "bar.ice.scoop");
    const beer = byId("beer");
    const beats = shapeBeats(beer);
    const { at } = timeline(beats);
    const fill = beats.findIndex((b) => b.tag === "fill");
    expect(barShown(fx(beer, at[fill] + 0.1)).pull).toBe(1);
    expect(barShown(fx(beer, 0.2)).pull).toBe(0);
    const wine = byId("red_wine");
    const wb = shapeBeats(wine);
    const pour = wb.findIndex((b) => b.tag === "pour");
    expect(barShown(fx(wine, timeline(wb).at[pour] + 0.2)).bottle).not.toBeNull();
    for (const d of DRINKS) {
      expect(barShown(fx(d, 1, "loop")).out.size, d.id).toBe(0);
      expect(barShown(fx(d, 0.05)).bottle, d.id).toBeNull();
    }
  });
});

describe("the bar's items", () => {
  it("build the counter with its stations, the backlit shelf with a bottle in every grab slot, and the stools", () => {
    const counter = barCounter({ w: 4, d: 0.6, glass: false, variant: 0 });
    for (const part of ["bar.top", "bar.tap.handle", "bar.ice.bucket", "bar.shaker", "bar.mixing", "bar.blender.jug", "bar.garnish", "bar.under", "glow.bar.kick"]) expect(meshes(counter, part).length + (counter.getObjectByName(part) ? 1 : 0), part).toBeGreaterThan(0);
    const top = new THREE.Box3().setFromObject(meshes(counter, "bar.top")[0]);
    expect(top.max.y).toBeCloseTo(BAR.counterH, 3);
    const shelf = barShelf({ w: 4.4, d: 0.45, glass: false, variant: 0 });
    const slots = shelfSlots(4.4, 0.45);
    expect(meshes(shelf, "barshelf.bottle")).toHaveLength(slots.length);
    slots.forEach((x, i) => expect(x.x).toBeCloseTo(-slots[slots.length - 1 - i].x, 9));
    expect(meshes(shelf, "glow.barshelf")).toHaveLength(2);
    expect(meshes(shelf, "barshelf.mirror").length).toBeGreaterThan(0);
    expect(meshes(shelf, "glow.barshelf.arch").length).toBeGreaterThan(0);
    const box = new THREE.Box3().setFromObject(shelf);
    expect(box.max.x + box.min.x).toBeCloseTo(0, 6);
    const stool = barStool({ w: 0.44, d: 0.44, glass: false, variant: 0 });
    const seat = new THREE.Box3().setFromObject(stool);
    expect(seat.max.y).toBeCloseTo(BAR.stool.seat + 0.006, 2);
  });
});

describe("the seated engram swivels toward the camera to drink", () => {
  const gap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  it("turns its stool by the swivel from facing the counter on every drink, so the glass at the lips reads in profile from the default camera (the face-contact suite holds the sip on both bodies in this pose)", () => {
    const s = spot("bar_counter_1");
    const ctx = { move: "", copy: 0, spot: s, stops: [], origin: { x: 0, y: 0, heading: 0 }, robot: false };
    const counter = s.alt!.look;
    expect(gap(counter, CAMERA_HEADING)).toBeGreaterThan(Math.PI / 2);
    for (const m of BAR_KITS[0].moves)
      for (const t of [SIP_WINDOW[0], (SIP_WINDOW[0] + SIP_WINDOW[1]) / 2, SIP_WINDOW[1], 0.2, m.loop - 0.2]) {
        const f = m.frame({ ...ctx, move: m.id }, "loop", t, { cycle: 0, cut: false, from: null, stopped: null });
        expect(gap(f.heading, counter), `${m.id} at ${t}`).toBeCloseTo(BAR_MOVE.swivel, 6);
        expect(gap(f.heading, CAMERA_HEADING), `${m.id} at ${t}`).toBeLessThanOrEqual(Math.PI / 2 + 1e-6);
      }
  });
});

describe("the bar is blocky", () => {
  it("builds every bar kind from squared, stepped or faceted parts, with only the glassware and the fruit round", () => {
    const kinds = new Set([...Object.keys(BAR_ITEMS), ...Object.keys(BAR_DECOR), ...Object.keys(ROOM_DECOR)]);
    const built = builtAll().filter((b) => kinds.has(b.p.kind));
    expect(new Set(built.map((b) => b.p.kind))).toEqual(kinds);
    const round = built.flatMap((b) => [b.root, ...b.extras].flatMap(roundForms).map((x) => `${b.p.kind}: ${x}`));
    expect([...new Set(round)]).toEqual([]);
  });
});
