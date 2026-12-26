import "./bar-fixture";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { TOOL_GRIP } from "../../src/anim/kits/bar/common";
import { shapeBeats } from "../../src/anim/kits/bar/moves";
import { spot, copiesOf } from "../../src/anim/spots";
import { buildLive } from "../../src/fx/live";
import { heldMatrix } from "../../src/fx/held";
import { BAR_PROP, GLASS, vesselTop } from "../../src/fx/props/bar";
import { DRINKS, type GlassKind } from "../../src/items/drinks";
import { pourProblems, type Opening, type PourSpec } from "./pour";

const VESSEL = /^bar\.(bottle|wine_bottle|beer_bottle|champagne|jug|shaker|mixing)$/;
const LIPS: Record<string, number> = { "bar.mixing": BAR_PROP.mixing.r, "bar.jug": BAR_PROP.jug.r };
const COUNTER = ["bar.shaker", "bar.mixing", "bar.blender.jug"];

function glassOf(kind: string): GlassKind {
  const id = kind.replace(/^bar\.(glass|drink)\./, "");
  return (kind.startsWith("bar.glass.") ? id : DRINKS.find((d) => d.id === id)!.glass) as GlassKind;
}

let counter: Opening[] | null = null;

function counterOpenings(): Opening[] {
  if (counter) return counter;
  const live = buildLive(spot(copiesOf("bar_counter")[0].id).place);
  live.root.updateMatrixWorld(true);
  counter = COUNTER.map((name) => {
    let best: THREE.Box3 | null = null;
    live.root.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh || o.name !== name) return;
      const b = new THREE.Box3().setFromObject(o);
      if (!best || b.max.x - b.min.x > best.max.x - best.min.x) best = b;
    });
    const b = best as THREE.Box3 | null;
    if (!b) return { at: new THREE.Vector3(0, -1, 0), r: 0 };
    const c = b.getCenter(new THREE.Vector3());
    return { at: new THREE.Vector3(c.x, b.max.y, c.z), r: (Math.min(b.max.x - b.min.x, b.max.z - b.min.z) / 2) * 0.9 };
  });
  return counter;
}

function nearest(list: Opening[], mouth: THREE.Vector3): Opening {
  return list.reduce((a, b) => (Math.hypot(b.at.x - mouth.x, b.at.z - mouth.z) < Math.hypot(a.at.x - mouth.x, a.at.z - mouth.z) ? b : a));
}

const POURS: PourSpec[] = DRINKS.filter((d) => shapeBeats(d).some((b) => b.tag === "pour")).map((d) => ({
  move: `bar.${d.id}`,
  vessel: VESSEL,
  mouth: (kind) => TOOL_GRIP[kind].tip,
  lip: (kind) => LIPS[kind] ?? 0,
  into: (_s, af, mouth) => {
    const list = [...counterOpenings()];
    const h = af.held.find((x) => /^bar\.(glass|drink)\./.test(x.kind) && !x.hand);
    if (h) {
      const g = glassOf(h.kind);
      list.push({ at: new THREE.Vector3(0, vesselTop(g), 0).applyMatrix4(heldMatrix(af, h)), r: GLASS[g].rim });
    }
    return nearest(list, mouth);
  },
}));

describe("every bar pour tips the bottle, jug or shaker mouth down over the glass, tin or jug it fills", () => {
  for (const p of POURS)
    it(`${p.move} pours into the vessel under its mouth`, () => {
      expect(pourProblems(p)).toEqual([]);
    });
});
