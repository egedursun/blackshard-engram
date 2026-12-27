import * as THREE from "three";
import { decorPlacements, matrixOf } from "../items/catalog";
import { SLOTS, type Slot } from "../items/hobby/displays";
import type { Placement } from "../items/spec";
import type { HobbyView } from "../protocol/HobbyView";
import type { WorkView } from "../protocol/WorkView";
import { buildWork } from "./models";
import { DISPLAY_OF, WORK } from "./rules";
import { setHobby, stillView } from "./state";

export type HobbyLayer = {
  group: THREE.Group;
  set(view: HobbyView | null): void;
  stats(): { meshes: number; vertices: number; works: number };
};

type Bucket = { pos: number[]; nor: number[]; col: number[] };

export function slotOf(w: WorkView, places: Map<string, Placement>): { slot: Slot; place: Placement } | null {
  const name = DISPLAY_OF[w.display];
  const place = name ? places.get(name) : undefined;
  if (!place) return null;
  const slot = SLOTS[name]?.({ w: place.w, d: place.d })[w.slot];
  return slot ? { slot, place } : null;
}

export function fitted(w: WorkView, slot: Slot): THREE.Group {
  const g = buildWork(w);
  const box = new THREE.Box3().setFromObject(g);
  const size = box.getSize(new THREE.Vector3());
  const k = Math.min(1, slot.w / Math.max(size.x, 1e-3), slot.h / Math.max(size.y, 1e-3), slot.hang ? 1 : slot.d / Math.max(size.z, 1e-3));
  g.scale.setScalar(k);
  const c = box.getCenter(new THREE.Vector3()).multiplyScalar(k);
  const ladder = w.display === "textile_ladder";
  const wall = w.display === "art_wall";
  const y = wall ? slot.at[1] - c.y : ladder ? slot.at[1] - box.max.y * k + 0.012 : slot.at[1] - box.min.y * k;
  const z = wall ? slot.at[2] - box.min.z * k : slot.at[2] - c.z;
  g.position.set(slot.at[0] - c.x, y, z);
  const holder = new THREE.Group();
  holder.add(g);
  return holder;
}

function merge(groups: THREE.Object3D[]): { matte: THREE.BufferGeometry | null; gloss: THREE.BufferGeometry | null; vertices: number } {
  const b: Record<"matte" | "gloss", Bucket> = { matte: { pos: [], nor: [], col: [] }, gloss: { pos: [], nor: [], col: [] } };
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  for (const root of groups) {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const m = mesh.material as THREE.MeshStandardMaterial;
      const bucket = b[m.roughness <= WORK.gloss ? "gloss" : "matte"];
      const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
      const pa = geo.getAttribute("position");
      const na = geo.getAttribute("normal");
      nm.getNormalMatrix(mesh.matrixWorld);
      const flip = mesh.matrixWorld.determinant() < 0;
      const tri = [0, 1, 2];
      for (let i = 0; i < pa.count; i += 3)
        for (const t of flip ? [0, 2, 1] : tri) {
          v.fromBufferAttribute(pa, i + t).applyMatrix4(mesh.matrixWorld);
          n.fromBufferAttribute(na, i + t).applyMatrix3(nm).normalize();
          bucket.pos.push(v.x, v.y, v.z);
          bucket.nor.push(n.x, n.y, n.z);
          bucket.col.push(m.color.r, m.color.g, m.color.b);
        }
    });
  }
  const build = (x: Bucket) => {
    if (!x.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(x.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(x.nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(x.col, 3));
    g.computeBoundingSphere();
    return g;
  };
  return { matte: build(b.matte), gloss: build(b.gloss), vertices: (b.matte.pos.length + b.gloss.pos.length) / 3 };
}

export function hobbyLayer(search = ""): HobbyLayer {
  const group = new THREE.Group();
  group.name = "hobby.works";
  const matte = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
  const gloss = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3 }));
  matte.name = "hobby.works.matte";
  gloss.name = "hobby.works.gloss";
  for (const m of [matte, gloss]) {
    m.castShadow = true;
    m.receiveShadow = true;
    m.visible = false;
    group.add(m);
  }
  let key = "";
  let shown = { meshes: 0, vertices: 0, works: 0 };
  const fixed = stillView(search);
  const layer: HobbyLayer = {
    group,
    set(view) {
      const v = fixed ?? view;
      setHobby(v);
      const works = v?.works ?? [];
      const next = works.map((w) => `${w.display}.${w.slot}.${w.hobby}.${w.work}.${w.colour}.${w.made_at}`).join("|");
      if (next === key) return;
      key = next;
      const places = new Map(decorPlacements().map((p) => [p.kind, p]));
      const roots: THREE.Object3D[] = [];
      for (const w of works) {
        const at = slotOf(w, places);
        if (!at) continue;
        const root = new THREE.Group();
        root.matrixAutoUpdate = false;
        root.matrix.copy(matrixOf(at.place.x, at.place.z, at.place.yaw));
        root.add(fitted(w, at.slot));
        roots.push(root);
      }
      const merged = merge(roots);
      for (const [mesh, geo] of [[matte, merged.matte], [gloss, merged.gloss]] as const) {
        mesh.geometry.dispose();
        mesh.geometry = geo ?? new THREE.BufferGeometry();
        mesh.visible = !!geo;
      }
      shown = { meshes: (merged.matte ? 1 : 0) + (merged.gloss ? 1 : 0), vertices: merged.vertices, works: roots.length };
    },
    stats: () => shown,
  };
  return layer;
}
