import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { move } from "../../src/anim/kits";
import { TEA } from "../../src/anim/kits/terrace/tea";
import { COFFEE_T } from "../../src/anim/kits/terrace/coffee";
import { spot } from "../../src/anim/spots";
import { CAN } from "../../src/fx/props/corridor";
import { CORE_PROPS } from "../../src/fx/props/core";
import { TERRACE_PROPS } from "../../src/fx/props/terrace";
import { PLANTER_HEIGHT } from "../../src/items/corridor";
import { WINE_COUNTER, WINE_GLASS } from "../../src/items/private/bedroom";
import { TERRACE_ITEMS } from "../../src/items/terrace";
import type { Spot } from "../../src/anim/kits/types";
import type { ActorFrame } from "../../src/anim/actor";
import { itemsFor, runFor } from "./harness";
import { snap } from "./beat";
import { heldWorld, POUR, pourProblems, type Opening, type PourSpec } from "./pour";

const W = CORE_PROPS.wineGlass;
const G = TERRACE_PROPS.teaGlass;
const top = TERRACE_ITEMS.counter;
const Q = TERRACE_ITEMS.stove;
const cup = TERRACE_PROPS.cup;

function at(p: number[]): THREE.Vector3 {
  return new THREE.Vector3(p[0], p[1], p[2]);
}

function teaGlass(_s: Spot, af: ActorFrame): Opening {
  const w = heldWorld(af, /^tea_glass/);
  return { at: w ? new THREE.Vector3(0, G.h, 0).applyMatrix4(w.m) : new THREE.Vector3(0, -1, 0), r: G.rim };
}

const POURS: PourSpec[] = [
  { move: "wine", vessel: /^bottle_open$/, sealed: /^bottle$/, mouth: [0, CORE_PROPS.bottle.mouth, 0], into: (s) => ({ at: at(s.model(WINE_GLASS.x, WINE_COUNTER + 0.03 + W.stem + W.bowl, WINE_GLASS.z)), r: W.rim }), stream: "fx.wine.stream" },
  { move: "tea", vessel: /^demlik$/, mouth: TEA.potTip, into: teaGlass, stream: "fx.tea.stream" },
  { move: "turkish_coffee", vessel: /^cezve(\.f\d+)?$/, mouth: COFFEE_T.lip, into: (s) => ({ at: at(s.model(Q.cup[0], top + 0.01 + cup.h, Q.cup[1])), r: cup.r }), stream: "fx.cezve.stream" },
  { move: "planter", vessel: /^watering_can$/, mouth: CAN.spout, into: (s) => ({ at: at(s.model(0, PLANTER_HEIGHT, 0)), r: 0, box: { hw: s.place.w / 2 - 0.03, hd: s.place.d / 2 - 0.03 } }) },
];

type Tap = { move: string; stream: string; spout: string; into: (s: Spot, af: ActorFrame, live: THREE.Object3D) => Opening };

function partBox(root: THREE.Object3D, name: string): THREE.Box3 {
  root.updateMatrixWorld(true);
  const b = new THREE.Box3();
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.name === name) b.union(new THREE.Box3().setFromObject(o));
  });
  return b;
}

function rimOf(root: THREE.Object3D, name: string): Opening {
  const b = partBox(root, name);
  const c = b.getCenter(new THREE.Vector3());
  return { at: new THREE.Vector3(c.x, b.max.y, c.z), r: Math.min(b.max.x - b.min.x, b.max.z - b.min.z) / 2 };
}

const TAPS: Tap[] = [
  { move: "drink", stream: "fx.stream", spout: "synth.tap", into: (_s, _af, live) => rimOf(live, "synth.glass") },
  { move: "coffee", stream: "fx.coffee.stream", spout: "coffee.group", into: (_s, _af, live) => rimOf(live, "coffee.cup") },
  { move: "tea", stream: "fx.samovar.stream", spout: "samovar.spout", into: teaGlass },
];

function tapProblems(tap: Tap): string[] {
  const m = move(tap.move);
  const item = itemsFor(m)[0] as string;
  const run = runFor(m, item, { loops: 1 });
  const out: string[] = [];
  let seen = 0;
  for (let t = 0; t <= m.enter + m.loop; t += POUR.step * 3) {
    const s = snap(tap.move, t, { item });
    const stream = s.live?.parts(tap.stream).find((x) => x.visible && x.scale.x > 0.5);
    if (!stream) continue;
    seen++;
    stream.updateWorldMatrix(true, false);
    const from = new THREE.Vector3(0, 0.5, 0).applyMatrix4(stream.matrixWorld);
    const to = new THREE.Vector3(0, -0.5, 0).applyMatrix4(stream.matrixWorld);
    const b = partBox(s.live!.root, tap.spout);
    const spout = new THREE.Vector3((b.min.x + b.max.x) / 2, b.min.y, (b.min.z + b.max.z) / 2);
    if (from.distanceTo(spout) > POUR.join && !out.some((x) => x.includes("starts"))) out.push(`${tap.move} stream starts ${from.distanceTo(spout).toFixed(3)} m from the ${tap.spout} at ${t.toFixed(2)}`);
    const o = tap.into(spot(item), run.actor.at(t), s.live!.root);
    const d = Math.hypot(to.x - o.at.x, to.z - o.at.z);
    if ((d > o.r + POUR.reach || to.y > o.at.y + POUR.join) && !out.some((x) => x.includes("lands"))) out.push(`${tap.move} stream lands ${d.toFixed(3)} m off the opening at ${t.toFixed(2)}`);
  }
  if (!seen) out.push(`${tap.move}: ${tap.stream} never shown`);
  return out;
}

describe("every pour tips the vessel mouth down over the receiving vessel and the stream leaves the mouth", () => {
  for (const p of POURS)
    it(`${p.move} pours from the ${p.vessel.source.replace(/[\^$]/g, "")} mouth into the opening`, () => {
      expect(pourProblems(p)).toEqual([]);
    });
  for (const t of TAPS)
    it(`${t.move} runs its stream from the ${t.spout} into the vessel under it`, () => {
      expect(tapProblems(t)).toEqual([]);
    });
});
