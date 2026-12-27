import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { NEGLECT, buildPieces, neglectPieces, type Piece } from "../src/scene/neglect";
import { RUGS } from "../src/scene/building";
import { RUG_STYLE } from "../src/scene/theme";
import { COPLANAR, clashes, facesOf } from "./coplanar";
import { builtAll, worldBox } from "./models";
import { drop, sightOf, worldPoints } from "./sightline";

const ALL = ["dishes", "wipe_table", "make_bed", "laundry", "fold", "iron", "trash", "sweep", "dust", "mop", "clean_bathroom", "windows"];
const RULE = { share: 0.4, first: 0.02, inset: 0.35 };
const RUG_TOP = RUG_STYLE.inner + RUG_STYLE.t;

const all = (p: ReturnType<typeof neglectPieces>) => [...p.solid, ...p.film, ...p.glass];
const boxOf = (p: Piece) => new THREE.Box3().setFromPoints(worldPoints(p));

describe("the neglect from the default camera", () => {
  it("shows every chore's sign at every stage, grows it, and makes stage one noticeable", () => {
    const weak: string[] = [];
    for (const chore of ALL) {
      let last = 0;
      for (const stage of [1, 2, 3]) {
        const s = sightOf(all(neglectPieces({ [chore]: stage })));
        const line = `${chore} ${stage}: ${(s.seen * 1e4).toFixed(0)} of ${(s.area * 1e4).toFixed(0)} cm² in view`;
        if (s.seen < s.area * RULE.share) weak.push(`${line}, hidden by ${[...s.blockers.keys()].join(" ")}`);
        if (stage === 1 && s.seen < RULE.first) weak.push(`${line}, below the stage one footprint`);
        if (s.seen <= last) weak.push(`${line}, no more than the stage before`);
        last = s.seen;
      }
    }
    expect(weak).toEqual([]);
  });

  it("lays the dust film on the real top surfaces it covers", () => {
    const off: string[] = [];
    for (const p of neglectPieces({ dust: 3 }).film) {
      const b = boxOf(p);
      const c = b.getCenter(new THREE.Vector3());
      const half = b.getSize(new THREE.Vector3()).multiplyScalar(RULE.inset);
      for (const [sx, sz] of [
        [0, 0],
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ]) {
        const at = new THREE.Vector3(c.x + sx * half.x, b.max.y, c.z + sz * half.z);
        const gap = drop(at);
        if (gap === null || gap > NEGLECT.lift + COPLANAR.gap || gap < COPLANAR.gap) off.push(`film at ${at.toArray().map((v) => v.toFixed(2))} sits ${gap === null ? "over nothing" : `${(gap * 1e3).toFixed(1)} mm`} above a top`);
      }
    }
    expect(off).toEqual([]);
  });

  it("keeps the floor signs above the rugs", () => {
    const under: string[] = [];
    for (const chore of ALL)
      for (const p of all(neglectPieces({ [chore]: 3 }))) {
        const b = boxOf(p);
        for (const r of RUGS) {
          if (b.max.x < r.box[0] || b.min.x > r.box[2] || b.max.z < r.box[1] || b.min.z > r.box[3] || b.min.y > 0.1) continue;
          if (r.kind === "platform") under.push(`${chore} lies on a platform at ${r.box}`);
          else if (b.max.y < RUG_TOP + COPLANAR.gap) under.push(`${chore} piece at ${b.min.x.toFixed(2)},${b.min.z.toFixed(2)} tops out at ${(b.max.y * 1e3).toFixed(1)} mm under the rug top`);
        }
      }
    expect(under).toEqual([]);
    expect(NEGLECT.floor).toBeGreaterThan(RUG_TOP + COPLANAR.gap);
  });

  it("shares no plane with the items, the floor, the rugs or a piece of another colour", () => {
    const floor = new THREE.MeshStandardMaterial();
    const found: string[] = [];
    for (const chore of ALL)
      for (const stage of [1, 3]) {
        const parts = neglectPieces({ [chore]: stage });
        const scene = new THREE.Group();
        const reach = new THREE.Box3();
        for (const [layer, list] of [
          ["solid", parts.solid],
          ["film", parts.film],
          ["glass", parts.glass],
        ] as [string, Piece[]][]) {
          const tones = new Map<string, Piece[]>();
          for (const p of list) tones.set(p.color.getHexString(), [...(tones.get(p.color.getHexString()) ?? []), p]);
          for (const [hex, group] of tones) {
            const mesh = new THREE.Mesh(buildPieces(group)!, new THREE.MeshStandardMaterial({ transparent: layer !== "solid", opacity: 0.5, side: layer === "glass" ? THREE.DoubleSide : THREE.FrontSide }));
            mesh.name = `neglect.${chore}.${layer}.${hex}`;
            scene.add(mesh);
            reach.union(new THREE.Box3().setFromObject(mesh));
          }
        }
        reach.expandByScalar(0.05);
        const slab = (name: string, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number) => {
          const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), floor.clone());
          m.name = name;
          m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
          scene.add(m);
        };
        slab("floor", reach.min.x, reach.min.z, reach.max.x, reach.max.z, -0.02, 0);
        for (const r of RUGS) {
          if (r.box[2] < reach.min.x || r.box[0] > reach.max.x || r.box[3] < reach.min.z || r.box[1] > reach.max.z) continue;
          slab("rug", r.box[0], r.box[1], r.box[2], r.box[3], RUG_STYLE.base, RUG_STYLE.base + RUG_STYLE.t);
          slab("rug.inner", r.box[0] + 0.13, r.box[1] + 0.13, r.box[2] - 0.13, r.box[3] - 0.13, RUG_STYLE.inner, RUG_TOP);
        }
        const near = builtAll().filter((b) => worldBox(b.root).intersectsBox(reach));
        const lines = clashes(facesOf([scene, ...near.flatMap((b) => [b.root, ...b.extras])]))
          .filter((c) => c.a.startsWith("neglect.") || c.b.startsWith("neglect."))
          .map((c) => `${chore} ${stage}: ${c.a} | ${c.b} ${(c.area * 1e4).toFixed(2)} cm² at ${c.at.toArray().map((v) => v.toFixed(3))} n ${c.n.toArray().map((v) => v.toFixed(2))}`);
        found.push(...lines);
      }
    expect(found).toEqual([]);
  });
});
