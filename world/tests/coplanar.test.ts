import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { PROP_BUILDS } from "../src/fx/props";
import { FLUSH, layered } from "../src/items/kit";
import { ISO } from "../src/scene/camera";
import { COPLANAR, clashes, facesOf, type Clash } from "./coplanar";
import { builtAll, worldBox } from "./models";
import { house } from "../src/house";
import { LATE_ROOMS, isLateRoom } from "../src/items/late";
import { NO_CONTACT, RUGS, WALKABLE } from "../src/scene/building";
import { CONTACT_Y } from "../src/scene/shading";
import { RUG_STYLE } from "../src/scene/theme";
import { nonSolid } from "../src/scene/occlusion";
import { decorPlacements, matrixOf } from "../src/items/catalog";
import { HOBBIES } from "../src/hobby/state";
import { fitted, slotOf } from "../src/hobby/layer";
import { faces as targetFaces, range } from "../src/panel/games/aim/archery-scene";
import { BOW_SCENE } from "../src/panel/games/aim/rules";

function report(owner: string, list: Clash[]): string[] {
  return list.map((c) => `${owner}: ${c.a} | ${c.b} ${(c.area * 1e4).toFixed(2)} cm² gap ${(c.gap * 1e3).toFixed(2)} mm`);
}

const GROUND = new THREE.MeshStandardMaterial({ color: "#808080" });

function slab(name: string, box: readonly number[], y: number, inset = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(box[2] - box[0] - inset * 2, box[3] - box[1] - inset * 2), GROUND);
  m.name = name;
  m.rotation.x = -Math.PI / 2;
  m.position.set((box[0] + box[2]) / 2, y, (box[1] + box[3]) / 2);
  return m;
}

function ground(at: THREE.Box3): THREE.Group {
  const g = new THREE.Group();
  const pad = 0.5;
  g.add(slab("floor", [at.min.x - pad, at.min.z - pad, at.max.x + pad, at.max.z + pad], 0));
  for (const r of RUGS) {
    if (r.box[2] < at.min.x || r.box[0] > at.max.x || r.box[3] < at.min.z || r.box[1] > at.max.z) continue;
    if (r.kind === "platform") {
      g.add(slab("rug.platform", r.box, 0.012), slab("rug.platform.inner", r.box, 0.015, 0.05), slab("rug.platform.top", r.box, 0.0165, 0.08));
    } else g.add(slab("rug", r.box, RUG_STYLE.base + RUG_STYLE.t), slab("rug.inner", r.box, RUG_STYLE.inner + RUG_STYLE.t, 0.13));
  }
  return g;
}

function contacted(kind: string): boolean {
  return !NO_CONTACT.has(kind) && !WALKABLE.has(kind);
}

function pair(lift: number, same = false): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: "#ffffff" });
  const a = new THREE.Mesh(new THREE.BoxGeometry(1, 0.1, 1), body);
  const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.01, 0.5), same ? body : new THREE.MeshStandardMaterial({ color: "#000000" }));
  a.name = "body";
  b.name = "decal";
  b.position.y = 0.045 + lift;
  g.add(a, b);
  return g;
}

describe("coplanar faces (z-fighting)", () => {
  it("keeps the flush step and the layer lattice above the depth tolerance", () => {
    expect(FLUSH).toBeGreaterThan(COPLANAR.gap);
    expect(FLUSH / 2).toBeGreaterThan(COPLANAR.gap);
    const tops = [0, 1, 2].map((t) => layered(0.4321, t, 3));
    for (let i = 0; i < tops.length; i++) for (let j = i + 1; j < tops.length; j++) expect(Math.abs(tops[i] - tops[j])).toBeGreaterThan(COPLANAR.gap);
  });

  it("skips only undersides that the iso camera can never face", () => {
    const down = COPLANAR.down;
    const v = ISO;
    const reach = Math.sqrt(1 - down * down) * Math.hypot(v.x, v.z) + down * v.y;
    expect(reach).toBeLessThan(0);
  });

  it("finds a decal sitting flush on a body and clears it once lifted", () => {
    expect(clashes(facesOf([pair(0)])).map((c) => `${c.a}|${c.b}`)).toEqual(["body|decal"]);
    expect(clashes(facesOf([pair(FLUSH)]))).toEqual([]);
  });

  it("treats two faces of one material and tint as one surface", () => {
    expect(clashes(facesOf([pair(0, true)]))).toEqual([]);
  });

  it("builds no item or decor kind with two overlapping faces on one plane", () => {
    const bad = builtAll().flatMap((b) => report(b.p.kind, clashes(facesOf([b.root, ...b.extras]))).map((line) => `${line} (${b.p.id})`));
    expect(bad).toEqual([]);
  });

  it("builds every late room's items and decor along with the rest of the house", () => {
    const ids = new Set(builtAll().map((b) => b.p.id));
    const late = house.items.filter((i) => isLateRoom(i.room));
    expect(Object.keys(LATE_ROOMS).length).toBeGreaterThan(0);
    expect(late.length).toBeGreaterThan(0);
    expect(late.filter((i) => !ids.has(i.id)).map((i) => i.id)).toEqual([]);
    expect(builtAll().filter((b) => b.p.kind === "yoga_mat")).toHaveLength(1);
  });

  it("lays no item or decor face flush on the floor or a rug it stands on", () => {
    const bad = builtAll().flatMap((b) => {
      const at = worldBox(b.root);
      const ground_ = ground(at);
      return report(b.p.kind, clashes(facesOf([b.root, ...b.extras, ground_])).filter((c) => /^(floor|rug)/.test(c.a) || /^(floor|rug)/.test(c.b))).map((line) => `${line} (${b.p.id})`);
    });
    expect(bad).toEqual([]);
  });

  it("lays no visible top face of a shadowed item under its translucent contact shadow", () => {
    const low = builtAll()
      .filter((b) => contacted(b.p.kind))
      .flatMap((b) => {
        const under = facesOf([b.root, ...b.extras]).filter((f) => !nonSolid(f.mesh) && f.n.y > 0.9 && f.pts.every((q) => q.y > COPLANAR.gap && q.y < CONTACT_Y + FLUSH));
        const area = under.reduce((s, f) => s + new THREE.Triangle(...(f.pts as [THREE.Vector3, THREE.Vector3, THREE.Vector3])).getArea(), 0);
        const share = area / (b.p.w * b.p.d);
        return share > COPLANAR.shaded ? [`${b.p.id}: ${[...new Set(under.map((f) => f.mesh))].join(", ")} lie under the contact shadow at ${(CONTACT_Y * 1000).toFixed(1)} mm (${(share * 100).toFixed(0)}% of its footprint)`] : [];
      });
    expect(low).toEqual([]);
  });

  it("hangs and stands every finished hobby work on its display with no two faces on one plane", () => {
    const places = new Map(decorPlacements().map((p) => [p.kind, p]));
    const shown = new Map(builtAll().map((b) => [b.p.kind, b]));
    const bad: string[] = [];
    for (const h of HOBBIES) {
      if (!h.display) continue;
      for (const work of h.works)
        for (const slot of [0, 1]) {
          const w = { hobby: h.id, work, colour: h.colours[0], display: h.display, slot, made_at: 1 };
          const at = slotOf(w, places);
          if (!at) {
            bad.push(`${h.id}/${work}: no slot ${slot} on ${h.display}`);
            continue;
          }
          const root = new THREE.Group();
          root.matrixAutoUpdate = false;
          root.matrix.copy(matrixOf(at.place.x, at.place.z, at.place.yaw));
          root.add(fitted(w, at.slot));
          bad.push(...report(`${h.id}/${work} on ${h.display}.${slot}`, clashes(facesOf([root, shown.get(at.place.kind)!.root]))));
        }
    }
    expect(bad).toEqual([]);
  });

  it("builds no held prop with two overlapping faces on one plane", () => {
    const bad = Object.entries(PROP_BUILDS).flatMap(([kind, build]) => report(`prop ${kind}`, clashes(facesOf([build()]))));
    expect(bad).toEqual([]);
  });

  it("keeps the archery target faces off the boss and its straw bands, at a gap the 50 m range can resolve", () => {
    const r = range();
    const target = targetFaces();
    expect(report("archery range", clashes(facesOf([r.still, r.shade, target])))).toEqual([]);
    const near = new THREE.Group();
    near.position.set(0, -BOW_SCENE.centre, BOW_SCENE.distance);
    near.add(r.shade, target);
    expect(report("archery target", clashes(facesOf([near]), COPLANAR.range))).toEqual([]);
    expect(BOW_SCENE.faceLift).toBeGreaterThan(COPLANAR.range * 2);
  });

  it("catches a target face laid flush on its boss", () => {
    const g = new THREE.Group();
    const boss = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.3, 0.3), new THREE.MeshStandardMaterial({ color: "#c9b27a" }));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), new THREE.MeshStandardMaterial({ color: "#f6c33b" }));
    boss.name = "boss";
    face.name = "face";
    boss.position.z = -0.15;
    face.position.z = 0.004;
    g.add(boss, face);
    expect(clashes(facesOf([g]), COPLANAR.range).map((c) => `${c.a}|${c.b}`)).toEqual(["boss|face"]);
  });
});
