import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { shapeBeats } from "../../src/anim/kits/drinks/moves";
import { heldMatrix } from "../../src/fx/held";
import { TOOL, VESSEL, vesselOrigin } from "../../src/fx/props/beverages";
import { BEVERAGES, moveOf, type Poured } from "../../src/items/beverages";
import { move } from "../../src/anim/kits";
import { itemsFor, runFor } from "./harness";
import { POUR, pourProblems, type Opening, type PourSpec } from "./pour";

const SEALED: Partial<Record<keyof typeof TOOL, RegExp>> = { bottle: /^bev\.bottle\.[a-z_]+$/, carton: /^bev\.carton\.[a-z_]+$/ };

const SHOWN = { open: 0.75, cap: 0.25 };

const TOOLS: [RegExp, keyof typeof TOOL, boolean][] = [
  [/^bev\.bottle\./, "bottle", true],
  [/^bev\.can\./, "can", true],
  [/^bev\.carton\./, "carton", true],
  [/^bev\.pitcher\./, "pitcher", true],
  [/^bev\.jar\./, "jar", true],
  [/^bev\.jug/, "jug", true],
  [/^bev\.teapot$/, "teapot", true],
  [/^bev\.icecup$/, "icecup", false],
  [/^bev\.matcha\.bowl(\.d\d+)?$/, "bowl", true],
];

function receiving(b: Poured) {
  const v = VESSEL[b.vessel];
  const o = vesselOrigin(b.vessel);
  const rim = new THREE.Vector3(-o[0], v.h - o[1], -o[2]);
  return (_s: unknown, af: Parameters<PourSpec["into"]>[1], mouth: THREE.Vector3): Opening => {
    const glasses = af.held.filter((h) => !h.hand && (h.kind === `bev.${b.id}` || h.kind.startsWith(`bev.${b.id}.f`)));
    const open = glasses.map((h) => rim.clone().applyMatrix4(heldMatrix(af, h)));
    const best = open.sort((a, c) => Math.hypot(a.x - mouth.x, a.z - mouth.z) - Math.hypot(c.x - mouth.x, c.z - mouth.z))[0];
    return { at: best ?? new THREE.Vector3(0, -1, 0), r: v.rim };
  };
}

const POURS: PourSpec[] = BEVERAGES.filter((b) => shapeBeats(b).some((x) => x.tag === "pour")).flatMap((b) => {
  const used = new Set(shapeBeats(b).flatMap((x) => [x.inR?.kind, x.inL?.kind]).filter((k): k is string => !!k));
  return TOOLS.filter(([r]) => [...used].some((k) => r.test(k))).map(([r, t, stream]): PourSpec => ({
    move: moveOf(b),
    vessel: r,
    mouth: (TOOL[t] as { mouth: [number, number, number] }).mouth,
    into: receiving(b) as PourSpec["into"],
    ...(stream ? { stream: "fx.drink.pour" } : {}),
    ...(SEALED[t] ? { sealed: SEALED[t] } : {}),
  }));
});

describe("every drink pour tips the bottle, can, carton, pitcher, jar, jug, teapot, ice cup or bowl mouth down over the glass", () => {
  it("covers every pouring drink", () => {
    expect(POURS.length).toBeGreaterThan(30);
  });
  for (const p of POURS)
    it(`${p.move} pours from the ${p.vessel.source.replace(/[\\^$]/g, "")} mouth into the glass`, () => {
      expect(pourProblems(p)).toEqual([]);
    });
});

const CAPPED = BEVERAGES.filter((b) => shapeBeats(b).some((x) => x.tag === "twist"));

function capProblems(b: Poured): string[] {
  const m = move(moveOf(b));
  const run = runFor(m, itemsFor(m)[0], { loops: 1 });
  const out: string[] = [];
  let open = 0;
  for (let t = 0; t <= run.end; t += POUR.step) {
    const af = run.actor.at(t);
    const unsealed = af.held.some((h) => /^bev\.(bottle|carton)\..*\.open$/.test(h.kind) && h.opacity > SHOWN.open);
    const cap = af.held.some((h) => h.kind.startsWith("bev.cap.") && h.opacity > SHOWN.cap);
    if (unsealed) open++;
    if (unsealed && !cap) {
      out.push(`${m.id}: open with no cap in hand or on the counter at ${t.toFixed(2)}`);
      break;
    }
  }
  if (!open) out.push(`${m.id}: never opened`);
  return out;
}

describe("a cap taken off a bottle or carton is always in the right hand or standing on the counter until it goes back on", () => {
  it("covers every capped drink", () => {
    expect(CAPPED.map((b) => b.id)).toEqual(expect.arrayContaining(["ayran", "milk", "orange_juice", "cold_brew"]));
  });
  for (const b of CAPPED)
    it(`${moveOf(b)} keeps its cap in sight`, () => {
      expect(capProblems(b)).toEqual([]);
    });
});
