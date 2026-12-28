import * as THREE from "three";
import { house } from "../house";
import { itemPlacements, matrixOf } from "../items/catalog";
import { potModel, stationGeo } from "../items/greenhouse";
import { COUNTER_H, GARDEN_BASKET } from "../items/salon";
import type { Placement } from "../items/spec";
import type { GreenhouseView } from "../protocol/GreenhouseView";
import type { ServerEnvelope } from "../protocol";
import { TONES } from "../scene/theme";
import { BASKET_SLOTS, PLANTS, STATION_ITEM, VASE_SLOTS, gardenOf, plantAt, plantInfo, type GardenState } from "./catalog";
import { Builder, mergeParts, plantParts, type Part } from "./plants";

const T = TONES.greenhouse;

export const DISPLAY = {
  vase: { item: "dining_table_1", y: 0.74 + 0.003 + 0.205, neck: 0.03, reach: 0.11, height: [0.26, 0.38] as [number, number] },
  basket: { item: "kitchen_island_1", along: GARDEN_BASKET.x, out: GARDEN_BASKET.z, y: COUNTER_H, w: 0.24, d: 0.2, h: 0.09, fill: GARDEN_BASKET.fill },
  rough: { matte: 0.74, gloss: 0.34, split: 0.5 },
};

export const GARDEN_REFRESH_MS = 30_000;

export type GardenLayer = {
  group: THREE.Group;
  set(state: GardenState | null): void;
  stats(): { vertices: number; meshes: number; key: string };
};

function placementMap(): Map<string, Placement> {
  return new Map(itemPlacements().map((p) => [p.id, p]));
}

export function hasGreenhouse(): boolean {
  return house.items.some((i) => i.item === STATION_ITEM);
}

function stems(b: Builder, id: string, k: number, n: number): void {
  const V = DISPLAY.vase;
  const a = (k / Math.max(1, n)) * Math.PI * 2 + 0.4;
  const lean = 0.22 + 0.12 * (k % 2);
  const h = V.height[0] + (V.height[1] - V.height[0]) * ((k * 0.37) % 1);
  const top: [number, number, number] = [Math.sin(a) * Math.sin(lean) * h, Math.cos(lean) * h, Math.cos(a) * Math.sin(lean) * h];
  b.stem([0, 0, 0], top, 0.004, T.stem, false);
  b.leaf([top[0] * 0.45, top[1] * 0.45, top[2] * 0.45], a, 0.4, 0.06, 0.03, T.leaf);
  const at = (dx: number, dy: number, dz: number): [number, number, number] => [top[0] + dx, top[1] + dy, top[2] + dz];
  if (id === "gul") {
    for (let layer = 0; layer < 3; layer++)
      for (let p = 0; p < 5 - layer; p++) {
        const yaw = (p / (5 - layer)) * Math.PI * 2 + layer * 0.6;
        const out = 0.022 - layer * 0.007;
        b.petal(at(Math.sin(yaw) * out, 0.012 + layer * 0.008, Math.cos(yaw) * out), [-0.9 - layer * 0.35, yaw, 0], [0.017, 0.006, 0.021], T.rose, true);
      }
  } else if (id === "lale") {
    const colors = [T.tulipRed, T.tulipYellow, T.tulipPink];
    for (let p = 0; p < 6; p++) {
      const yaw = (p / 6) * Math.PI * 2;
      b.petal(at(Math.sin(yaw) * 0.013, 0.025, Math.cos(yaw) * 0.013), [-1.25, yaw, 0], [0.017, 0.006, 0.028], colors[k % colors.length], true);
    }
  } else if (id === "orkide") {
    for (let f = 0; f < 3; f++)
      for (let q = 0; q < 5; q++) {
        const ang = (q / 5) * Math.PI * 2;
        b.petal(at(Math.cos(ang) * 0.016 + f * 0.02 * Math.sin(a), Math.sin(ang) * 0.016 - f * 0.03, f * 0.02 * Math.cos(a)), [0, a, ang], [0.018, 0.012, 0.004], T.orchid, true);
      }
  } else if (id === "aycicegi") {
    b.disc(at(0, 0.01, 0), 0.04, 0.016, T.sunDisc, [0.9, a, 0]);
    for (let p = 0; p < 12; p++) {
      const ang = (p / 12) * Math.PI * 2;
      const local = new THREE.Vector3(Math.cos(ang) * 0.055, Math.sin(ang) * 0.055, 0).applyEuler(new THREE.Euler(0.9 - Math.PI / 2, a, 0, "YXZ"));
      b.petal(at(local.x, 0.01 + local.y, local.z), [0.9 - Math.PI / 2, a, ang + Math.PI / 2], [0.01, 0.024, 0.003], T.sunPetal);
    }
  }
}

function vaseParts(list: string[]): Part[] {
  const b = new Builder(3, 0, 5);
  list.forEach((id, k) => stems(b, id, k, list.length));
  return b.parts;
}

function produce(b: Builder, id: string, at: [number, number, number], k: number): void {
  const [x, y, z] = at;
  if (id === "domates") {
    b.ball([x, y + 0.03, z], 0.032, T.tomato, true, [1, 0.86, 1]);
    b.cone([x, y + 0.056, z], 0.014, 0.008, T.leafDeep);
  } else if (id === "cilek") {
    for (let q = 0; q < 3; q++) b.cone([x + (q - 1) * 0.022, y + 0.032, z + (q % 2) * 0.015], 0.013, -0.03, T.strawberry, [0.3 * (q - 1), 0, 0], true);
  } else if (id === "biber") {
    b.cone([x, y + 0.022, z], 0.02, -0.1, T.pepper, [Math.PI / 2 + 0.1, k, 0], true);
  } else if (id === "marul") {
    for (let p = 0; p < 7; p++) b.leaf([x, y + 0.01, z], (p / 7) * Math.PI * 2, 0.8, 0.06, 0.055, p % 2 ? T.lettuce : T.lettuceDeep);
  } else if (id === "nane" || id === "feslegen") {
    const leaf = id === "nane" ? T.mint : T.basil;
    for (let p = 0; p < 5; p++) {
      const yaw = p * 1.25 + k;
      b.stem([x, y + 0.01, z], [x + Math.sin(yaw) * 0.06, y + 0.025, z + Math.cos(yaw) * 0.06], 0.003);
      b.leaf([x + Math.sin(yaw) * 0.05, y + 0.025, z + Math.cos(yaw) * 0.05], yaw, 0.2, 0.035, 0.026, leaf, true);
    }
    b.stem([x - 0.01, y + 0.012, z], [x + 0.01, y + 0.012, z], 0.006, T.twine, false);
  } else if (id === "limon") {
    b.ball([x, y + 0.03, z], 0.03, T.lemon, true, [1, 0.85, 1.3]);
    b.leaf([x, y + 0.05, z - 0.03], 0.3, 0.2, 0.045, 0.025, T.leafDeep);
  }
}

function basketParts(list: string[]): Part[] {
  const B = DISPLAY.basket;
  const b = new Builder(3, 0, 9);
  const rimY = B.h;
  const ribs = 16;
  for (let k = 0; k < ribs; k++) {
    const t = (k / ribs) * 4;
    const side = Math.floor(t);
    const f = (t - side) * 2 - 1;
    const [u, v] = [[f, -1], [1, f], [-f, 1], [-1, -f]][side];
    b.rib([u * B.w * 0.47, 0, v * B.d * 0.47], 0.007, B.h, k % 2 ? T.wicker : T.wickerDeep);
  }
  for (let r = 0; r < 4; r++) b.hoop([0, 0.015 + r * (B.h / 4), 0], [Math.PI / 2, 0, 0], [B.w * 0.48, B.d * 0.48, r === 3 ? 0.3 : 0.2], r % 2 ? T.wicker : T.wickerDeep);
  b.disc([0, 0.006, 0], 1, 0.012, T.wickerDeep);
  b.parts[b.parts.length - 1].m.scale(new THREE.Vector3(B.w * 0.46, 1, B.d * 0.46));
  b.arch([0, rimY, 0], [0, 0, 0], [B.w * 0.4, B.w * 0.44, 0.2], T.wickerDeep);
  const slots: [number, number][] = [[-0.08, -0.03], [0.0, 0.035], [0.08, -0.025], [-0.06, 0.045], [0.07, 0.04], [0.0, -0.045]];
  list.slice(-BASKET_SLOTS).forEach((id, k) => produce(b, id, [slots[k][0], DISPLAY.basket.fill + (k > 2 ? 0.025 : 0), slots[k][1]], k));
  return b.parts;
}

export function basketAt(places: Map<string, Placement>): THREE.Matrix4 | null {
  const B = DISPLAY.basket;
  const p = places.get(B.item);
  if (!p) return null;
  const right = new THREE.Vector3(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
  const fwd = new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw));
  const at = new THREE.Vector3(p.x, B.y, p.z).addScaledVector(right, B.along).addScaledVector(fwd, B.out);
  return new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw), new THREE.Vector3(1, 1, 1));
}

export function vaseAt(places: Map<string, Placement>): THREE.Matrix4 | null {
  const p = places.get(DISPLAY.vase.item);
  if (!p) return null;
  return new THREE.Matrix4().makeTranslation(p.x, DISPLAY.vase.y, p.z);
}

export function stationAt(p: Placement): { m: THREE.Matrix4; base: THREE.Matrix4; bed: { rx: number; rz: number } } {
  const g = stationGeo(plantAt(p.id)?.id ?? "", p.w, p.d);
  const base = matrixOf(p.x, p.z, p.yaw).multiply(new THREE.Matrix4().makeTranslation(g.soil.x, 0, g.soil.z));
  const m = base.clone().multiply(new THREE.Matrix4().makeTranslation(0, g.soil.y, 0));
  return { m, base, bed: { rx: g.soil.rx, rz: g.soil.rz } };
}

const solids = new Map<string, Part[]>();

export function modelParts(key: string, make: () => THREE.Object3D): Part[] {
  const hit = solids.get(key);
  if (hit) return hit;
  const root = make();
  root.updateMatrixWorld(true);
  const out: Part[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    if (geo.getAttribute("uv")) geo.deleteAttribute("uv");
    out.push({ geo, m: mesh.matrixWorld.clone(), color: mat.color.clone(), gloss: mat.roughness < DISPLAY.rough.split });
  });
  solids.set(key, out);
  return out;
}

export function gardenParts(state: GardenState, places: Map<string, Placement> = placementMap()): { parts: Part[]; at: THREE.Matrix4 }[] {
  const out: { parts: Part[]; at: THREE.Matrix4 }[] = [];
  for (const s of state.plants) {
    const info = plantInfo(s.id);
    const p = info ? places.get(info.item) : undefined;
    if (!info || !p) continue;
    const { m, base, bed } = stationAt(p);
    out.push({ parts: plantParts(s.id, s.stage, s.wilt, bed, PLANTS.indexOf(info)), at: m });
    if (info.station === "pot") out.push({ parts: modelParts(`pot:${s.id}`, () => potModel(s.id)), at: base });
  }
  const vase = vaseAt(places);
  if (vase && state.vase.length) out.push({ parts: vaseParts(state.vase.slice(-VASE_SLOTS)), at: vase });
  const basket = basketAt(places);
  if (basket) out.push({ parts: basketParts(state.basket), at: basket });
  return out;
}

export function gardenLayer(): GardenLayer {
  const group = new THREE.Group();
  group.name = "garden";
  const mats = {
    matte: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: DISPLAY.rough.matte, metalness: 0 }),
    gloss: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: DISPLAY.rough.gloss, metalness: 0 }),
  };
  mats.matte.name = "garden.matte";
  mats.gloss.name = "garden.gloss";
  let key = "";
  let vertices = 0;
  let places: Map<string, Placement> | null = null;
  const clear = () => {
    for (const c of [...group.children]) {
      group.remove(c);
      (c as THREE.Mesh).geometry?.dispose();
    }
  };
  return {
    group,
    set(state) {
      const next = state && hasGreenhouse() ? JSON.stringify(state) : "";
      if (next === key) return;
      key = next;
      clear();
      vertices = 0;
      if (!state || !next) return;
      places ??= placementMap();
      const merged = mergeParts(gardenParts(state, places));
      vertices = merged.vertices;
      for (const [name, g] of [["garden.matte", merged.matte], ["garden.gloss", merged.gloss]] as const) {
        if (!g) continue;
        const mesh = new THREE.Mesh(g, name === "garden.matte" ? mats.matte : mats.gloss);
        mesh.name = name;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      }
    },
    stats: () => ({ vertices, meshes: group.children.length, key }),
  };
}

export function greenhouseIn(env: ServerEnvelope): GreenhouseView | null {
  const e = env.event;
  if (e.type === "snapshot") return e.greenhouse ?? null;
  if (e.type !== "greenhouse") return null;
  const { type, ...view } = e;
  void type;
  return view;
}

export function gardenNow(view: GreenhouseView | null, now: number): GardenState | null {
  return view ? gardenOf(view, now) : null;
}
