import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { ActorFrame } from "../../src/anim/actor";
import type { Held } from "../../src/anim/frame";
import { MOVES } from "../../src/anim/kits";
import type { MoveDef } from "../../src/anim/kits/types";
import { heldMatrix } from "../../src/fx/held";
import { LID_TINT } from "../../src/anim/kits/cooking/scene";
import { PROP_BUILDS, buildProp } from "../../src/fx/props";
import { BEVERAGES, type Vessel } from "../../src/items/beverages";
import { BANDS, SQUARE, squareFill, squareVessel, type Band } from "../../src/fx/props/vessels";
import { itemsFor, runFor } from "./harness";
import { LIQUID_PART, meshesOf } from "./liquid";
import { isDrink, mouthProblems, viewProblems } from "./mouth";
import { boundProblems, infoOf, pourProblems, sipProblems, walkLevels, LIVE_LIQUIDS, LIVE_STREAM } from "./levels";

/**
 * The open-mouth gate. Every vessel the engram or a robot drinks from, pours into or brews in, in the house and in
 * every venue, held or placed, is open at the mouth: a ray straight down its axis at the middle of its mouth meets
 * the drink first when it holds one and its floor when it is empty, never a rim, a lid or the body; a clear lid
 * lets the drink show through (tests/anim/mouth.ts). Seen from the default camera at any heading, the drink at its
 * fullest is not hidden by any piece of its vessel.
 *
 * Walked: every registered held prop with a liquid in it (fx/props/*, every venue's props included), the same prop
 * with its liquid taken out (the empty vessel), and every liquid placed on its own into a vessel (the camp cup's
 * drink, the cezve's brew, the kitchen's broth) at the fullest it reaches in the moves that show it.
 */

// The only vessels allowed a closed top: real closures, the drink poured out of them once opened or drunk through a
// straw or a nozzle. A clear lid is not a closure: it is see-through, and the ray goes on through it.
const SEALED_VESSELS: Partial<Record<Vessel, string>> = {
  can: "a drinks can: its top is the can's lid with the tab; the drink is never seen in a can",
  sport: "a sport bottle: drunk through its nozzle cap",
  shaker: "a protein shaker: a sport bottle drunk through the nozzle in its screwed lid",
  coconut: "a coconut: a nut drunk through a straw in its shell",
  gourd: "a mate gourd: the yerba packed over the liquid is what shows at its mouth, drunk through the bombilla",
};

const SEALED: [RegExp, string][] = [
  [/^bev\.bottle\.[a-z_]+(\.d\d+)?$/, "a capped bottle: closed until its cap comes off for the pour (.open, checked like any vessel)"],
  [/^bev\.carton\.[a-z_]+$/, "a capped carton: closed until its cap comes off for the pour (.open, checked like any vessel)"],
  [/^bev\.jar\.[a-z_]+\.on$/, "the blender's jar with its lid on while it blends (off the base the lid is off and it is checked like any vessel)"],
  ...BEVERAGES.filter((b) => SEALED_VESSELS[b.vessel]).map((b): [RegExp, string] => [new RegExp(`^bev\\.${b.id}(\\.f\\d+)?$`), SEALED_VESSELS[b.vessel]!]),
];

// Pieces with something called a fill in them that are not drinks, each with its reason.
const NOT_A_DRINK: [RegExp, string][] = [
  [/^compact$/, "a powder compact's pressed cake (tests/anim/liquids.test.ts SOLID)"],
  [/^(cream_jar_closed|mask_jar_closed|polish_bottle|polish_bottle_open|perfume_bottle|spray)$/, "a cosmetic jar or bottle of the care moves, closed or with its brush or pump in it: not a drink"],
  [/^meal\./, "a dish: the food in the bowl is what shows at its mouth (its broth kept inside the bowl by tests/anim/liquids.test.ts)"],
];

function sealed(kind: string): string | null {
  return SEALED.find(([r]) => r.test(kind))?.[1] ?? null;
}

function family(kind: string): string {
  return kind.replace(/\.[fbd]\d+$/, "");
}

function step(kind: string): number {
  const m = /\.f(\d+)$/.exec(kind);
  return m ? Number(m[1]) : Infinity;
}

const IDENTITY = new THREE.Matrix4();

function drinkMeshes(o: THREE.Object3D): THREE.Mesh[] {
  return meshesOf(o, (m) => LIQUID_PART.test(m.name));
}

function withFill(): string[] {
  return Object.keys(PROP_BUILDS).filter((k) => !NOT_A_DRINK.some(([r]) => r.test(k)) && drinkMeshes(buildProp(k)).length > 0);
}

function fullest(kinds: string[]): Set<string> {
  const best = new Map<string, string>();
  for (const k of kinds) {
    const f = family(k);
    const b = best.get(f);
    if (!b || step(k) > step(b)) best.set(f, k);
  }
  return new Set(best.values());
}

// One held prop: with its drink, then emptied (its drink and everything in it taken out).
export function propMouth(kind: string, view: boolean): string[] {
  const o = buildProp(kind);
  o.updateMatrixWorld(true);
  const drink = drinkMeshes(o);
  const full = mouthProblems(o, IDENTITY, drink, { label: kind });
  const out = [...full.problems];
  const empty = buildProp(kind);
  const gone: THREE.Object3D[] = [];
  empty.traverse((c) => {
    if ((c as THREE.Mesh).isMesh && isDrink(c as THREE.Mesh)) gone.push(c);
  });
  for (const c of gone) c.removeFromParent();
  empty.updateMatrixWorld(true);
  if (full.floor !== null) out.push(...mouthProblems(empty, IDENTITY, [], { label: `${kind} (empty)`, floor: full.floor, top: full.top ?? undefined, at: full.at }).problems);
  if (view && !out.length) out.push(...viewProblems(o, IDENTITY, drink, kind));
  return out;
}

// ---- placed liquids ----------------------------------------------------------------------------------------------

// A liquid drawn on its own and placed into the vessel under it (the moves place it each frame).
export const PLACED: Record<string, RegExp> = {
  "kamp.liquid": /^kamp\.cup$/,
  "kamp.brew": /^kamp\.cezve$/,
  "kamp.jug.liquid": /^kamp\.jug$/,
  "kamp.lidcup.liquid": /^kamp\.lidcup$/,
  "cook.liquid": /^cook\.(pot|pan|grill_pan|deep_bowl|bowl)$/,
};

const STREAM_SCALE = 0.3;

type Placed = { liquid: Held; host: Held; af: ActorFrame; depth: number; move: string; t: number };

function root(af: ActorFrame, h: Held): THREE.Object3D {
  const o = buildProp(h.kind);
  o.matrixAutoUpdate = false;
  o.matrix.copy(heldMatrix(af, h));
  o.updateMatrixWorld(true);
  return o;
}

function hostOf(af: ActorFrame, liquid: Held): Held | null {
  const into = PLACED[liquid.kind];
  const at = new THREE.Vector3().setFromMatrixPosition(heldMatrix(af, liquid));
  const hosts = af.held.filter((c) => into.test(c.kind) && c.opacity > 0.5);
  return hosts.map((c) => ({ c, d: new THREE.Vector3().setFromMatrixPosition(heldMatrix(af, c)).distanceTo(at) })).sort((a, b) => a.d - b.d)[0]?.c ?? null;
}

// A placed liquid that is a drink in its vessel: not a stream falling into it, not the kitchen pot's lid (drawn as a
// tinted liquid slab: cooking/scene.ts LID_TINT).
function standing(h: Held): boolean {
  return !!PLACED[h.kind] && (h.scale ?? 1) >= STREAM_SCALE && !(h.kind === "cook.liquid" && h.tint === LID_TINT);
}

function placedShown(af: ActorFrame): { liquid: Held; host: Held }[] {
  const out: { liquid: Held; host: Held }[] = [];
  for (const h of af.held) {
    if (!standing(h) || h.opacity < 0.5) continue;
    const host = hostOf(af, h);
    if (host) out.push({ liquid: h, host });
  }
  return out;
}

const SCAN = 1;
const FINE = 1 / 8;

function shows(m: MoveDef, want: (h: Held) => boolean): boolean {
  const run = runFor(m, itemsFor(m)[0], { loops: 1 });
  for (let t = 0; t <= run.end; t += SCAN) if (run.actor.at(t).held.some(want)) return true;
  return false;
}

// The fullest each placed liquid gets in each host in a move.
function placedFullest(m: MoveDef): Placed[] {
  const run = runFor(m, itemsFor(m)[0], { loops: 1 });
  const best = new Map<string, Placed>();
  for (let t = 0; t <= run.end; t += FINE) {
    const af = run.actor.at(t);
    for (const p of placedShown(af)) {
      const depth = (p.liquid.stretch ?? 1) * (p.liquid.scale ?? 1);
      const key = `${p.liquid.kind}>${p.host.kind}>${p.liquid.tint ?? ""}`;
      const b = best.get(key);
      if (!b || depth > b.depth) best.set(key, { ...p, af, depth, move: m.id, t });
    }
  }
  return [...best.values()];
}

export function placedMouth(p: Placed): string[] {
  const host = root(p.af, p.host);
  const frame = host.matrixWorld.clone();
  const both = new THREE.Group();
  both.add(host);
  const liquids = p.af.held.filter((h) => h.kind === p.liquid.kind && standing(h) && h.opacity > 0.05 && hostOf(p.af, h) === p.host);
  const drink: THREE.Mesh[] = [];
  for (const l of liquids) {
    const o = root(p.af, l);
    both.add(o);
    drink.push(...meshesOf(o, () => true));
  }
  const label = `${p.move} at ${p.t.toFixed(2)} s: ${p.liquid.kind} in ${p.host.kind}`;
  const full = mouthProblems(both, frame, drink, { label });
  const out = [...full.problems];
  if (full.floor !== null) out.push(...mouthProblems(root(p.af, p.host), frame, [], { label: `${p.host.kind} (empty)`, floor: full.floor, top: full.top ?? undefined, at: full.at }).problems);
  if (!out.length) out.push(...viewProblems(both, frame, drink, label));
  return out;
}

const PLACED_MOVES = MOVES.filter((m) => shows(m, (h) => !!PLACED[h.kind]));

// ---- the gate ----------------------------------------------------------------------------------------------------

describe("every vessel is open at the mouth: the drink, or the floor when empty, is the first thing a ray down its mouth meets", () => {
  const kinds = withFill();
  const top = fullest(kinds);

  it("the walk reaches the house's and every venue's vessels", () => {
    for (const want of [/^bev\./, /^bar\.drink\./, /^wine_glass/, /^park\.cup\./, /^tea_glass/]) expect(kinds.some((k) => want.test(k)), String(want)).toBe(true);
    expect(PLACED_MOVES.some((m) => m.id.startsWith("kamp_drink."))).toBe(true);
    expect(PLACED_MOVES.some((m) => m.id === "kamp_coffee")).toBe(true);
    expect(PLACED_MOVES.some((m) => m.id.startsWith("cook."))).toBe(true);
  });

  it("every closed vessel is a real closure, listed with its reason", () => {
    for (const [r, why] of SEALED) {
      expect(why.length, String(r)).toBeGreaterThan(20);
      expect(Object.keys(PROP_BUILDS).some((k) => r.test(k)), `${r} matches no prop`).toBe(true);
    }
  });

  it("every held vessel with a drink in it, full and emptied", () => {
    const out: string[] = [];
    for (const k of kinds) if (!sealed(k)) out.push(...propMouth(k, top.has(k)));
    expect(out).toEqual([]);
  });

  it("every square vessel of the library, as the venues stand them in their stock (with each rim band and without), full and empty", () => {
    const out: string[] = [];
    const flat = new THREE.MeshStandardMaterial();
    for (const [name, v] of Object.entries(SQUARE))
      for (const [bn, band] of [["none", undefined], ...Object.entries(BANDS)] as [string, Band | undefined][]) {
        const g = new THREE.Group();
        squareVessel(g, v, flat, { band });
        const fill = squareFill(g, v, (v.h - v.floor) * 0.8, flat)!;
        g.updateMatrixWorld(true);
        const label = `${name} (band ${bn})`;
        const full = mouthProblems(g, IDENTITY, [fill], { label });
        out.push(...full.problems);
        fill.removeFromParent();
        out.push(...mouthProblems(g, IDENTITY, [], { label: `${label} (empty)`, floor: full.floor ?? undefined, top: full.top ?? undefined, at: full.at }).problems);
      }
    expect(out).toEqual([]);
  });

  for (const m of PLACED_MOVES)
    it(`${m.id}: every liquid it places shows at the vessel's mouth`, () => {
      expect(placedFullest(m).flatMap(placedMouth)).toEqual([]);
    });
});

// ---- the levels ----------------------------------------------------------------------------------------------------

/**
 * The liquid-level gate. Every drink, pour and brew move in the house and every venue is walked (tests/anim/levels.ts)
 * at 10 frames a second through four loops and its exit, and:
 * (b) while a stream runs, the vessel under it fills and the vessel it pours from, when its drink shows, goes down;
 * (c) each sip lowers the level, and by the end of the drink the vessel is empty or near it;
 * (d) the level never stands over the vessel's rim or under its floor (tests/anim/liquids.test.ts checks the liquid
 *     stays inside the walls at every frame).
 */

function showsLiquid(m: MoveDef): boolean {
  return shows(m, (h) => h.opacity > 0.3 && (!!PLACED[h.kind] || infoOf(h.kind).fill || infoOf(h.kind).stream));
}

const LEVEL_MOVES = MOVES.filter(showsLiquid);
void LIVE_LIQUIDS;
void LIVE_STREAM;

describe("every drink, pour and brew keeps its level true: a pour fills, a sip drinks, nothing stands over the rim", () => {
  it("the walk reaches the house's and every venue's drinks", () => {
    for (const want of [/^drink\./, /^coffee\./, /^bar\./, /^barsokak_/, /^wine\./, /^kafe_drink\./, /^restoran_drink\./, /^plaj_drink\./, /^kamp_drink\./, /^kamp_coffee$/, /^park_thermos\./, /^cook\./]) expect(LEVEL_MOVES.some((m) => want.test(m.id)), String(want)).toBe(true);
  });

  for (const m of LEVEL_MOVES)
    it(`${m.id}: pours fill, sips drink, the level stays in its vessel`, () => {
      const s = walkLevels(m);
      expect([...pourProblems(m.id, s), ...sipProblems(m.id, s, (k) => NOT_A_DRINK.some(([r]) => r.test(k))), ...boundProblems(m.id, s)]).toEqual([]);
    });
});
