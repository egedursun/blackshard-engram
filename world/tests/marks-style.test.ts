import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Mark, MarkKind } from "../src/anim/frame";
import { animScript } from "../src/anim/scripts";
import { markLayer, warmMarks, zGeometry } from "../src/fx/marks";
import { titleOutline } from "../src/fx/title";
import { BLOB, BLOB_TYPES, FACET_STEP, FLAT_ROUND_TYPES, offAngleEdges } from "./blocky";

const KINDS: MarkKind[] = ["think", "talk", "queue", "lock", "zzz", "doze", "question", "idea", "orb_red"];
const MARK_ALLOWLIST: string[] = [];
const ROUND_CALLS = /\b(CircleGeometry|RingGeometry|SphereGeometry|TorusGeometry|LatheGeometry|CapsuleGeometry|quadraticCurveTo|bezierCurveTo|absarc|absellipse|roundRect|\.arc\(|\.ellipse\()/;

function meshes(kind: MarkKind): THREE.Mesh[] {
  const f = animScript({ id: "think", body: "male" }).cast[0].actor.at(2);
  const layer = markLayer();
  layer.update({ ...f, marks: [{ kind, k: 1, n: 47 } as Mark], opacity: 1 }, 1.3);
  const out: THREE.Mesh[] = [];
  layer.group.getObjectByName(`fx.mark.${kind}`)!.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}

describe("overhead marks follow the blocky style", () => {
  it("has an empty round-shape allowlist", () => {
    expect(MARK_ALLOWLIST).toEqual([]);
  });

  it("builds no mark from smooth round geometry", () => {
    const round: string[] = [];
    for (const kind of KINDS)
      for (const m of meshes(kind)) {
        const g = m.geometry;
        if ((BLOB_TYPES.has(g.type) || FLAT_ROUND_TYPES.has(g.type) || BLOB.test(g.name)) && !MARK_ALLOWLIST.includes(`${kind}/${m.name}`)) round.push(`${kind}/${m.name} ${g.type}`);
      }
    expect(round).toEqual([]);
  });

  it("cuts every edge of every mark at a multiple of 45 degrees", () => {
    const off: string[] = [];
    for (const kind of KINDS) for (const m of meshes(kind)) if (offAngleEdges(m.geometry)) off.push(`${kind}/${m.name}: ${offAngleEdges(m.geometry)} edges`);
    for (const g of [zGeometry(), zGeometry(0.9)]) if (offAngleEdges(g)) off.push(`z: ${offAngleEdges(g)} edges`);
    warmMarks().traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && offAngleEdges(m.geometry)) off.push(`warm/${m.name}`);
    });
    expect(off).toEqual([]);
  });

  it("draws the robot task title on the same faceted plate", () => {
    for (const [w, h] of [
      [120, 48],
      [640, 48],
    ])
      for (const inset of [0, 2, 5]) {
        const pts = titleOutline(w, h, inset);
        expect(pts.length).toBe(8);
        pts.forEach((p, i) => {
          const q = pts[(i + 1) % pts.length];
          const k = Math.atan2(q[1] - p[1], q[0] - p[0]) / FACET_STEP;
          expect(Math.abs(k - Math.round(k)), `${w}x${h} inset ${inset} edge ${i}`).toBeLessThan(1e-9);
        });
      }
  });

  it("keeps round drawing calls out of the mark, glow and title sources", () => {
    for (const file of ["marks.ts", "mark-rules.ts", "title.ts", "glyph.ts"]) expect(readFileSync(join(__dirname, "../src/fx", file), "utf8"), file).not.toMatch(ROUND_CALLS);
    expect(readFileSync(join(__dirname, "../src/fx/glow.ts"), "utf8").match(/export function boxHaloMaterial[\s\S]*?\n}\n/)![0]).not.toContain("length(");
  });
});
