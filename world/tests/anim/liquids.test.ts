import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { ActorFrame } from "../../src/anim/actor";
import type { Held } from "../../src/anim/frame";
import { MOVES } from "../../src/anim/kits";
import type { Live, MoveDef } from "../../src/anim/kits/types";
import { spot } from "../../src/anim/spots";
import { heldMatrix } from "../../src/fx/held";
import { buildLive } from "../../src/fx/live";
import { buildProp } from "../../src/fx/props";
import { placed, placements } from "../../src/items/catalog";
import { LID_TINT } from "../../src/anim/kits/cooking/scene";
import { POURERS } from "../../src/anim/kits/cooking/steps";
import { BAR_SIP } from "../../src/anim/kits/bar/moves";
import { WINE, wineLevel, wineShown } from "../../src/anim/kits/private/wine";
import { DRINK, waterLeft, waterLevel } from "../../src/anim/kits/salon/kitchen";
import { emptyFx as idleFx } from "../../src/fx/live";
import { BAR_LEVELS, GLASS, drinkKind as barKind } from "../../src/fx/props/bar";
import { FILL_STEPS, wineKind } from "../../src/fx/props/beverages";
import { CORE_PROPS } from "../../src/fx/props/core";
import { BEVERAGES, CORNER_WINES } from "../../src/items/beverages";
import { DRINKS, drink } from "../../src/items/drinks";
import { itemsFor, runFor } from "./harness";
import { axisOf, INSIDE_PART, leaks, leakText, LIQUID, LIQUID_PART, meshesOf, pointsOf, trianglesOf, WALL_PART } from "./liquid";

/**
 * Every liquid in the house, held or placed, is walked through every sampled frame (30 per second) of every move
 * that shows it, and must stay inside its container's interior: inside the wall, below the rim, on the floor, never
 * at the foot or the stem, never coplanar with the wall and never buried in a thick wall. Three kinds of liquid:
 *
 * - liquid inside a held prop (`prop.fill`, `prop.fill.layer`), checked in the prop's own frame against the prop's
 *   other meshes, so the result holds at any tilt the hand gives the prop;
 * - liquid placed on its own (`cook.liquid`) into a container that is placed or held in the same frame, checked in
 *   that container's frame;
 * - liquid that is part of a live item or its effects (the wine corner's glass, the drink synthesiser's glass, the
 *   coffee machine's cup, the fryer, the studio sink and the bath tub), checked in the item's frame.
 */

const SOLID: Record<string, string> = {
  compact:
    "A powder compact's pressed cake is a solid that sits proud of its shallow metal pan, the way a blush compact is filled; it is named prop.fill so the care moves can tint it, but it is not a liquid and has no wall to stay inside.",
};

const PLACED: Record<string, RegExp> = {
  "cook.liquid": /^cook\.(pot|pan|grill_pan|deep_bowl|bowl)$/,
  // The camp's drinks are their own liquid in the camp cup (anim/kits/kamp/drink.ts liquidIn).
  "kamp.liquid": /^kamp\.cup$/,
  // The camp coffee's brew (water, coffee, its foam) in the cezve (anim/kits/kamp/coffee.ts brewIn).
  "kamp.brew": /^kamp\.cezve$/,
  // The camp jug's and ready-made cup's drinks in their own open vessels (anim/kits/kamp/drink.ts ownLiquid).
  "kamp.jug.liquid": /^kamp\.jug$/,
  "kamp.lidcup.liquid": /^kamp\.lidcup$/,
};

const STREAM = { thin: 0.3, join: 0.03 };

function isLid(h: Held): boolean {
  return h.kind === "cook.liquid" && h.tint === LID_TINT;
}

function isStream(h: Held): boolean {
  return h.kind === "cook.liquid" && (h.scale ?? 1) < STREAM.thin;
}

const LIVE: { liquid: string; container: string[] }[] = [
  { liquid: "fx.wine.fill", container: ["wine.myglass"] },
  { liquid: "synth.water", container: ["synth.glass"] },
  { liquid: "fx.coffee", container: ["coffee.cup", "coffee.cuphandle"] },
  { liquid: "fryer.oil", container: ["fryer.shell", "fryer.well"] },
  { liquid: "studio_sink.water.pool", container: ["studio_sink.basin."] },
  { liquid: "tub.water", container: ["tub.shell", "tub.floor"] },
];

const VISIBLE = 0.05;

function inside(name: string, container: string[]): boolean {
  return container.some((c) => name === c || name.startsWith(c.endsWith(".") ? c : `${c}.`));
}

const intrinsic = new Map<string, string[]>();

function family(kind: string): string {
  return kind.replace(/\.f\d+$/, "");
}

function propLeaks(kind: string): string[] {
  let out = intrinsic.get(kind);
  if (out) return out;
  out = [];
  if (!SOLID[kind]) {
    const o = buildProp(kind);
    o.updateMatrixWorld(true);
    const frame = o.matrixWorld.clone();
    const liquids = meshesOf(o, (m) => LIQUID_PART.test(m.name));
    if (liquids.length) {
      const solid = meshesOf(o, (m) => !LIQUID_PART.test(m.name) && !INSIDE_PART.test(m.name));
      const named = solid.filter((m) => WALL_PART.test(m.name));
      const floors = trianglesOf(solid, frame);
      const tris = named.length ? trianglesOf(named, frame) : floors;
      for (const l of liquids) {
        const r = leaks(pointsOf(l, frame), axisOf(l, frame), tris, floors);
        if (r.length) out.push(`${kind} ${l.name}: ${leakText(r)}`);
      }
    }
  }
  intrinsic.set(kind, out);
  return out;
}

function placedRoot(af: ActorFrame, h: Held): THREE.Object3D {
  const o = buildProp(h.kind);
  o.matrixAutoUpdate = false;
  o.matrix.copy(heldMatrix(af, h));
  o.updateMatrixWorld(true);
  return o;
}

function placedLeaks(af: ActorFrame): string[] {
  const out: string[] = [];
  for (const h of af.held) {
    const into = PLACED[h.kind];
    if (!into || h.opacity < VISIBLE || isLid(h)) continue;
    const liquid = placedRoot(af, h);
    if (isStream(h)) {
      out.push(...streamGaps(af, h, liquid, into));
      continue;
    }
    const at = new THREE.Vector3().setFromMatrixPosition(liquid.matrixWorld);
    const hosts = af.held.filter((c) => into.test(c.kind) && c.opacity >= VISIBLE);
    if (!hosts.length) {
      out.push(`${h.kind} is shown with no container under it`);
      continue;
    }
    const host = hosts
      .map((c) => ({ c, o: placedRoot(af, c) }))
      .map((x) => ({ ...x, d: Math.hypot(at.x - x.o.matrixWorld.elements[12], at.z - x.o.matrixWorld.elements[14]) }))
      .sort((a, b) => a.d - b.d)[0];
    const frame = host.o.matrixWorld.clone();
    const tris = trianglesOf(meshesOf(host.o, () => true), frame);
    for (const l of meshesOf(liquid, () => true)) {
      const r = leaks(pointsOf(l, frame), axisOf(l, frame), tris);
      if (r.length) out.push(`${h.kind} in ${host.c.kind}: ${leakText(r)}`);
    }
  }
  return out;
}

function streamGaps(af: ActorFrame, h: Held, stream: THREE.Object3D, into: RegExp): string[] {
  const box = new THREE.Box3().setFromObject(stream);
  const top = new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2);
  const foot = new THREE.Vector3(top.x, box.min.y, top.z);
  const out: string[] = [];
  const pourer = af.held.find((p) => POURERS[p.kind] && p.opacity >= VISIBLE);
  if (!pourer) out.push(`${h.kind} stream falls from nothing`);
  else {
    const tip = new THREE.Vector3(...POURERS[pourer.kind].tip).applyMatrix4(placedRoot(af, pourer).matrixWorld);
    if (tip.distanceTo(top) > STREAM.join) out.push(`${h.kind} stream starts ${tip.distanceTo(top).toFixed(3)} m from the ${pourer.kind} spout`);
  }
  const host = af.held.filter((c) => into.test(c.kind) && c.opacity >= VISIBLE).map((c) => new THREE.Box3().setFromObject(placedRoot(af, c)))[0];
  if (!host) out.push(`${h.kind} stream lands in no container`);
  else if (foot.x < host.min.x || foot.x > host.max.x || foot.z < host.min.z || foot.z > host.max.z || foot.y > host.max.y || foot.y < host.min.y - 0.005) out.push(`${h.kind} stream lands outside its container`);
  return out;
}

function seen(o: THREE.Object3D): boolean {
  for (let q: THREE.Object3D | null = o; q; q = q.parent) {
    if (!q.visible) return false;
    if (q.scale.x * q.scale.y * q.scale.z < 1e-9) return false;
  }
  return true;
}

function liveLeaks(live: Live): string[] {
  const out: string[] = [];
  live.root.updateMatrixWorld(true);
  const frame = live.root.matrixWorld.clone();
  for (const e of LIVE) {
    for (const l of live.parts(e.liquid).filter((x) => x.name === e.liquid)) {
      if (!seen(l)) continue;
      const box = meshesOf(live.root, (x) => inside(x.name, e.container) && seen(x));
      if (!box.length) {
        out.push(`${e.liquid} is shown with no ${e.container.join(" or ")} around it`);
        continue;
      }
      const tris = trianglesOf(box, frame);
      for (const m of meshesOf(l, (x) => seen(x))) {
        const r = leaks(pointsOf(m, frame), axisOf(m, frame), tris);
        if (r.length) out.push(`${m.name} in ${e.container.join("/")}: ${leakText(r)}`);
      }
    }
  }
  return out;
}

let built: THREE.Object3D[] | null = null;

function models(): THREE.Object3D[] {
  if (built) return built;
  const kinds = new Set<string>();
  built = placements()
    .filter((p) => !kinds.has(p.kind) && !!kinds.add(p.kind))
    .map((p) => {
      const root = placed(p);
      root.name = p.kind;
      return root;
    });
  return built;
}

const lives = new Map<string, Live>();

function liveFor(item: string): Live {
  let l = lives.get(item);
  if (!l) {
    l = buildLive(spot(item).place);
    lives.set(item, l);
  }
  return l;
}

function hasLiveLiquid(live: Live): boolean {
  return LIVE.some((e) => live.parts(e.liquid).some((x) => x.name === e.liquid));
}

function walkKinds(m: MoveDef): Set<string> {
  const run = runFor(m, itemsFor(m)[0], { loops: 1 });
  const kinds = new Set<string>();
  for (let t = 0; t <= run.end; t += 0.5) for (const h of run.actor.at(t).held) kinds.add(h.kind);
  return kinds;
}

function walk(m: MoveDef): string[] {
  const item = itemsFor(m)[0];
  const run = runFor(m, item, { loops: 1 });
  const live = item ? liveFor(item) : null;
  const watch = live && hasLiveLiquid(live) ? live : null;
  const out = new Map<string, number>();
  const note = (msg: string, t: number) => {
    if (!out.has(msg)) out.set(msg, t);
  };
  for (let t = 0; t <= run.end; t += 1 / LIQUID.fps) {
    const af = run.actor.at(t);
    for (const h of af.held) if (h.opacity >= VISIBLE) for (const p of propLeaks(h.kind)) note(p, t);
    for (const p of placedLeaks(af)) note(p, t);
    if (watch) {
      const s = af.items.find((x) => x.id === watch.id);
      if (s) {
        watch.update(s);
        for (const p of liveLeaks(watch)) note(p, t);
      }
    }
  }
  const grouped = new Map<string, [string, number]>();
  for (const [msg, t] of out) {
    const key = msg.replace(/^(\S+)/, (k) => family(k)).replace(/-?\d+(\.\d+)?/g, "#");
    if (!grouped.has(key)) grouped.set(key, [msg, t]);
  }
  return [...grouped.values()].map(([msg, t]) => `${m.id} at ${t.toFixed(2)} s: ${msg}`);
}

describe("every liquid stays inside its container at every frame of every move that shows it", () => {
  it("the walk reaches the house's liquids: the wine glass, bar drinks, bottled and cupped drinks, placed broth and every live glass, vat and basin", () => {
    const kinds = new Set<string>();
    for (const id of ["wine.red_wine", "bar.red_wine", "drink.water", "coffee", "tea"]) {
      const m = MOVES.find((x) => x.id === id)!;
      const run = runFor(m, itemsFor(m)[0], { loops: 1 });
      for (let t = 0; t <= run.end; t += 0.25) for (const h of run.actor.at(t).held) kinds.add(h.kind);
    }
    for (const want of [/^wine_glass\./, /^bar\.drink\./, /^bev\./, /^tea_glass/]) expect([...kinds].some((k) => want.test(k)), String(want)).toBe(true);
    expect(MOVES.some((m) => m.id.startsWith("cook.") && walkKinds(m).has("cook.liquid"))).toBe(true);
    const found = new Set(models().flatMap((root) => LIVE.filter((e) => meshesOf(root, (x) => x.name === e.liquid).length > 0).map((e) => e.liquid)));
    for (const e of LIVE) expect(found.has(e.liquid) || MOVES.some((m) => !!itemsFor(m)[0] && liveFor(itemsFor(m)[0]!).parts(e.liquid).some((x) => x.name === e.liquid)), e.liquid).toBe(true);
  });

  for (const m of MOVES) {
    it(`${m.id}: liquids stay inside`, () => {
      expect(walk(m)).toEqual([]);
    });
  }

  it("every liquid built into a piece of furniture sits inside its container as the house is built", () => {
    const out: string[] = [];
    for (const root of models()) {
      root.updateMatrixWorld(true);
      const frame = root.matrixWorld.clone();
      for (const e of LIVE) {
        const box = meshesOf(root, (x) => inside(x.name, e.container));
        for (const l of meshesOf(root, (x) => x.name === e.liquid)) {
          const r = box.length ? leaks(pointsOf(l, frame), axisOf(l, frame), trianglesOf(box, frame)) : [];
          if (!box.length) out.push(`${root.name}: ${e.liquid} has no ${e.container.join(" or ")} around it`);
          else if (r.length) out.push(`${root.name}: ${e.liquid} in ${e.container.join("/")}: ${leakText(r)}`);
        }
      }
    }
    expect(out).toEqual([]);
  });
});

function levelOfKind(kind: string): number {
  const m = /\.f(\d+)$/.exec(kind);
  return m ? Number(m[1]) / FILL_STEPS : 1;
}

function barFull(kind: string): number {
  const m = /\.f(\d+)$/.exec(kind);
  return kind.startsWith("bar.glass.") ? 0 : m ? Number(m[1]) / BAR_LEVELS : 1;
}

function fillColour(kind: string): string | null {
  let out: string | null = null;
  buildProp(kind).traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.name === "prop.fill" && !out) out = `#${(m.material as THREE.MeshStandardMaterial).color.getHexString()}`;
  });
  return out;
}

function heldKinds(id: string, at: (m: MoveDef) => number[], re: RegExp, opts: { stop?: number } = {}): string[] {
  const m = MOVES.find((x) => x.id === id)!;
  const run = runFor(m, itemsFor(m)[0], { loops: 4, ...opts });
  return at(m).map((t) => run.actor.at(t).held.find((h) => re.test(h.kind) && h.opacity > 0.5)?.kind ?? "none");
}

describe("liquid levels follow the pour and the sips", () => {
  it("the wine glass is full after the pour, goes down one sip at a time while the engram drinks, and goes back to the counter at the level it was left", () => {
    const after = (m: MoveDef) => Array.from({ length: 4 }, (_, c) => m.enter + m.loop * (c + 0.95));
    const levels = heldKinds("wine.red_wine", after, /^wine_glass/).map(levelOfKind);
    for (let i = 1; i < levels.length; i++) expect(levels[i], `cycle ${i}`).toBeLessThan(levels[i - 1]);
    expect(levels[0]).toBeLessThan(1);
    expect(Math.min(...levels)).toBeGreaterThanOrEqual(WINE.drink.low - 1 / FILL_STEPS);
    expect(heldKinds("wine.red_wine", (m) => [m.enter - 0.1, m.enter + 0.2], /^wine_glass/)).toEqual(["wine_glass.red_wine", "wine_glass.red_wine"]);
    const pour = Array.from({ length: 12 }, (_, i) => wineShown({ ...idleFx(), move: "wine.red_wine", phase: "enter", t: WINE.enter * (WINE.enterMarks[3] + ((WINE.enterMarks[4] - WINE.enterMarks[3]) * i) / 11) }).fill);
    for (let i = 1; i < pour.length; i++) expect(pour[i], `pour step ${i}`).toBeGreaterThanOrEqual(pour[i - 1]);
    expect(pour[0]).toBe(0);
    expect(pour[pour.length - 1]).toBe(1);
    const stopped = { phase: "loop" as const, t: WINE.loop * 0.95 };
    const back = wineShown({ ...idleFx(), move: "wine.red_wine", phase: "exit", t: WINE.exit * 0.6, cycle: 2, stopped }).fill;
    expect(back).toBeCloseTo(wineLevel(stopped.t, 2));
  });

  it("a bar glass fills while the bottle pours, then goes down one sip at a time", () => {
    for (const id of ["bar.red_wine", "bar.beer", "bar.martini"]) {
      const m = MOVES.find((x) => x.id === id)!;
      const run = runFor(m, itemsFor(m)[0], { loops: 4 });
      const seen: number[] = [];
      for (let t = 0; t < m.enter; t += 1 / LIQUID.fps) {
        const g = run.actor.at(t).held.find((h) => /^bar\.(glass|drink)\./.test(h.kind) && h.opacity > 0.5);
        if (!g) continue;
        const lv = barFull(g.kind);
        if (!seen.length || seen[seen.length - 1] !== lv) seen.push(lv);
      }
      expect(seen[0], id).toBe(0);
      expect(seen.filter((x) => x > 0 && x < 1).length, `${id} shows the glass part full while it pours`).toBeGreaterThanOrEqual(BAR_LEVELS - 2);
      for (let i = 1; i < seen.length; i++) expect(seen[i], `${id} only fills up before it is served`).toBeGreaterThan(seen[i - 1]);
      const sips = Array.from({ length: 4 }, (_, c) => barFull(run.actor.at(m.enter + m.loop * (c + 0.99)).held.find((h) => h.kind.startsWith("bar.drink."))!.kind));
      const floor = Math.round(BAR_SIP.low * BAR_LEVELS) / BAR_LEVELS;
      expect(sips[0], id).toBeLessThan(1);
      for (let i = 1; i < sips.length; i++) if (sips[i - 1] > floor) expect(sips[i], `${id} sip ${i}`).toBeLessThan(sips[i - 1]);
      expect(Math.min(...sips), id).toBeGreaterThanOrEqual(floor);
    }
  });

  it("the synthesised water goes down one sip at a time and the glass goes back to the slot at the level it was left", () => {
    const after = (m: MoveDef) => Array.from({ length: 4 }, (_, c) => m.enter + m.loop * (c + 0.95));
    const levels = heldKinds("drink", after, /^tall_glass/).map(levelOfKind);
    for (let i = 1; i < levels.length; i++) expect(levels[i], `cycle ${i}`).toBeLessThan(levels[i - 1]);
    expect(waterLeft({ phase: "loop", t: DRINK.loop * 0.95 }, 2)).toBeCloseTo(waterLevel(DRINK.loop * 0.95, 2));
  });
});

describe("liquid colours and grips match the drink", () => {
  it("every wine glass, bar drink and poured beverage shows its own drink's colour", () => {
    for (const id of CORNER_WINES) for (let n = 1; n <= FILL_STEPS; n++) expect(fillColour(wineKind(`wine_glass.${id}`, n / FILL_STEPS)), id).toBe(drink(id)!.colour.toLowerCase());
    for (const d of DRINKS) for (let n = 1; n <= BAR_LEVELS; n++) expect(fillColour(barKind(d, n / BAR_LEVELS)), d.id).toBe(d.colour.toLowerCase());
    for (const b of BEVERAGES) expect(fillColour(`bev.${b.id}`), b.id).toBe(b.colour.toLowerCase());
  });

  it("a stemmed glass is held by its stem, below the bowl, never by the bowl or the foot", () => {
    const W = CORE_PROPS.wineGlass;
    expect(WINE.grip.grip[1]).toBeGreaterThan(0.01);
    expect(WINE.grip.grip[1]).toBeLessThan(W.stem - 0.01);
    for (const [kind, g] of Object.entries(GLASS)) if (g.stem) expect(g.grip, kind).toBeLessThan(g.stem - 0.01);
  });
});
