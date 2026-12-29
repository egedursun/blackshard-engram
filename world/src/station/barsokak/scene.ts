import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Box } from "../../house";
import type { AudioEngine } from "../../audio/engine";
import type { SoundBank } from "../../sfx/bank";
import { DECOR_MODELS, ITEM_MODELS } from "../../items/catalog";
import { shelfSlots } from "../../items/bar";
import { toWorld as placeToWorld } from "../../items/place";
import type { Placement } from "../../items/spec";
import { stationPlacements } from "../registry";
import { materialClass } from "../../scene/instancer";
import { cube, merged, word, type Paint, type Parts, type Surface } from "../kafe/scene";
import { KafeSound } from "../kafe/sound";
import { BAR_TAGS } from "../../sfx/rules";
import { buildBarService, type BarEntry, type BarService } from "./service";
import { BARSOKAK_TONES as T } from "./theme";

// The bar's building and terrace, drawn from scripts/venues/bar.mjs: navy plaster walls with a teal wainscot on the
// street and back sides, glazed shopfronts with a copper fascia and the lit BAR letters on the main road side, a
// canopy over the door, a blade sign to the gate street, dark plank and deck floors, and the terrace's pergola hung
// with festoons. The bartender's station and shelf are the house bar's own models, drawn here so the counter can hide
// the tool or bottle the bartender is holding; everything that never moves is merged per material.

export type BarWall = { box: Box; height: "full" | "cut"; side: string };
export type BarFeature = { kind: string; name: string; box: Box };
export type BarData = { walls: BarWall[]; features: BarFeature[]; service: BarEntry[]; zone: Box };

export const BAR_SHELL = {
  full: 3.0,
  dado: 1.1,
  sill: 0.45,
  head: 2.45,
  fascia: 2.85,
  mullion: 1.2,
  floor: 0.012,
  plank: 0.18,
  board: 0.14,
  paver: 0.6,
  border: 0.3,
  letter: { h: 0.22 },
  pergola: { top: 2.9, beam: 0.12, slat: 0.05, pitch: 0.55, sag: 0.16, bulb: 0.045 },
  inset: 0.001,
  trim: 0.002,
  canopy: 0.9,
};

const S = BAR_SHELL;
const paint = (surface: Surface, color: string): Paint => ({ surface, color });
const tone = {
  plaster: () => paint("matte", T.plaster),
  navy: () => paint("matte", T.navy),
  navyDeep: () => paint("matte", T.navyDeep),
  teal: () => paint("matte", T.teal),
  tealDeep: () => paint("matte", T.tealDeep),
  copper: () => paint("metal", T.copper),
  walnutDeep: () => paint("matte", T.walnutDeep),
  stone: () => paint("matte", T.stone),
  stoneDeep: () => paint("matte", T.stoneDeep),
  iron: () => paint("matte", T.iron),
  glass: () => paint("glass", T.glass),
  floor: () => paint("matte", T.floor),
  floorDeep: () => paint("matte", T.floorDeep),
  deck: () => paint("matte", T.deck),
  deckDeep: () => paint("matte", T.deckDeep),
  paver: () => paint("matte", T.paving),
  paverDeep: () => paint("matte", T.pavingDeep),
  lamp: () => paint("lit", T.lamp),
  amber: () => paint("lit", T.amber),
  sign: () => paint("lit", T.sign),
};

function along(w: BarWall): { a: number; b: number; c0: number; c1: number; x: boolean } {
  const [x0, z0, x1, z1] = w.box;
  return x1 - x0 >= z1 - z0 ? { a: x0, b: x1, c0: z0, c1: z1, x: true } : { a: z0, b: z1, c0: x0, c1: x1, x: false };
}

function slab(parts: Parts, m: Paint, w: BarWall, a: number, b: number, y0: number, y1: number, grow = 0): void {
  const L = along(w);
  if (L.x) cube(parts, m, a, y0, L.c0 - grow, b, y1, L.c1 + grow);
  else cube(parts, m, L.c0 - grow, y0, a, L.c1 + grow, y1, b);
}

function floors(parts: Parts, f: BarFeature): void {
  const [x0, z0, x1, z1] = [f.box[0] + S.inset, f.box[1] + S.inset, f.box[2] - S.inset, f.box[3] - S.inset];
  const y = S.floor;
  if (f.name === "bar salon") {
    let k = 0;
    for (let z = z0; z < z1 - 1e-6; z += S.plank, k++) cube(parts, k % 3 === 1 ? tone.floorDeep() : tone.floor(), x0, 0, z, x1, y, Math.min(z1, z + S.plank - 0.004));
    return;
  }
  if (f.name === "bar teras") {
    const b = S.border;
    cube(parts, tone.stoneDeep(), x0, 0, z0, x1, y, z0 + b);
    cube(parts, tone.stoneDeep(), x0, 0, z1 - b, x1, y, z1);
    cube(parts, tone.stoneDeep(), x0, 0, z0 + b, x0 + b, y, z1 - b);
    cube(parts, tone.stoneDeep(), x1 - b, 0, z0 + b, x1, y, z1 - b);
    let k = 0;
    for (let x = x0 + b; x < x1 - b - 1e-6; x += S.board, k++) cube(parts, k % 3 === 1 ? tone.deckDeep() : tone.deck(), x, 0, z0 + b, Math.min(x1 - b, x + S.board - 0.006), y + 0.002, z1 - b);
    return;
  }
  // The frontage walk: pavers in a running bond within a dark border, as on the café's side of the street.
  const b = S.border;
  cube(parts, tone.paverDeep(), x0, 0, z0, x1, y, z0 + b);
  cube(parts, tone.paverDeep(), x0, 0, z1 - b, x1, y, z1);
  cube(parts, tone.paverDeep(), x0, 0, z0 + b, x0 + b, y, z1 - b);
  cube(parts, tone.paverDeep(), x1 - b, 0, z0 + b, x1, y, z1 - b);
  const p = S.paver;
  let row = 0;
  for (let z = z0 + b; z < z1 - b - 1e-6; z += p / 2, row++) {
    const shift = row % 2 ? p / 2 : 0;
    for (let x = x0 + b - shift; x < x1 - b - 1e-6; x += p) {
      const a = Math.max(x0 + b, x);
      const c = Math.min(x1 - b, x + p - 0.01);
      if (c - a > 0.02) cube(parts, tone.paver(), a, 0, z, c, y + 0.002, Math.min(z1 - b, z + p / 2 - 0.01));
    }
  }
}

function walls(parts: Parts, list: BarWall[]): void {
  for (const w of list) {
    const L = along(w);
    const t = S.trim;
    if (w.height === "full") {
      slab(parts, tone.plaster(), w, L.a, L.b, 0, S.full);
      slab(parts, tone.teal(), w, L.a + t, L.b - t, 0.12, S.dado, 0.008);
      slab(parts, tone.copper(), w, L.a + t * 2, L.b - t * 2, S.dado - 0.005, S.dado + 0.025, 0.014);
      slab(parts, tone.walnutDeep(), w, L.a + t, L.b - t, 0, 0.12, 0.012);
      slab(parts, tone.navyDeep(), w, L.a + t, L.b - t, S.full, S.full + 0.04, 0.01);
      continue;
    }
    // Shopfront: a navy sill, glass between slim iron mullions, a transom and a teal fascia with a copper cap.
    slab(parts, tone.navy(), w, L.a, L.b, 0, S.sill);
    slab(parts, tone.copper(), w, L.a, L.b, S.sill, S.sill + 0.04, 0.03);
    const n = Math.max(1, Math.round((L.b - L.a) / S.mullion));
    for (let k = 0; k < n; k++) {
      const s0 = L.a + ((L.b - L.a) / n) * k;
      const s1 = L.a + ((L.b - L.a) / n) * (k + 1);
      slab(parts, tone.glass(), w, s0 + 0.02, s1 - 0.02, S.sill + 0.04, S.head + 0.02, -0.05);
      slab(parts, tone.iron(), w, s0 - 0.02, s0 + 0.02, S.sill, S.head, -0.03);
    }
    slab(parts, tone.iron(), w, L.b - 0.02, L.b + 0.02, S.sill, S.head, -0.03);
    slab(parts, tone.iron(), w, L.a, L.b, S.head, S.head + 0.05, 0.0);
    slab(parts, tone.tealDeep(), w, L.a, L.b, S.head + 0.05, S.fascia, 0.02);
    slab(parts, tone.copper(), w, L.a, L.b, S.fascia, S.fascia + 0.03, 0.04);
  }
}

// Framed prints with picture lights on the street wall's inside, above the shelves and the plants.
function interior(parts: Parts, list: BarWall[]): void {
  for (const w of list.filter((x) => x.height === "full" && x.side === "west")) {
    const [, z0, x1, z1] = w.box;
    for (let z = z0 + 4.4, k = 0; z < z1 - 1.0; z += 2.2, k++) {
      cube(parts, tone.copper(), x1, 1.55, z - 0.45, x1 + 0.03, 2.35, z + 0.45);
      cube(parts, k % 2 ? tone.navyDeep() : tone.tealDeep(), x1 + 0.03, 1.6, z - 0.4, x1 + 0.035, 2.3, z + 0.4);
      cube(parts, tone.amber(), x1 + 0.035, 1.75 + (k % 3) * 0.1, z - 0.25, x1 + 0.04, 1.79 + (k % 3) * 0.1, z + 0.25);
      cube(parts, tone.lamp(), x1 + 0.01, 2.44, z - 0.12, x1 + 0.08, 2.48, z + 0.12);
    }
  }
}

function doors(parts: Parts, f: BarFeature): void {
  const [x0, z0, x1, z1] = f.box;
  for (const a of [x0, x1]) cube(parts, tone.iron(), a - 0.03, 0, z0 - 0.02, a + 0.03, S.head, z1 + 0.02);
  cube(parts, tone.iron(), x0, S.head - 0.05, z0 - 0.02, x1, S.head, z1 + 0.02);
  cube(parts, tone.glass(), x0 + 0.03, 0.04, (z0 + z1) / 2 - 0.006, x1 - 0.03, S.head - 0.05, (z0 + z1) / 2 + 0.006);
  cube(parts, tone.copper(), (x0 + x1) / 2 + 0.25, 0.8, z1 + 0.02, (x0 + x1) / 2 + 0.28, 1.5, z1 + 0.05);
  cube(parts, tone.tealDeep(), x0, S.head, z0 - 0.02, x1, S.fascia, z1 + 0.04);
  cube(parts, tone.copper(), x0, S.fascia, z0 - 0.04, x1, S.fascia + 0.03, z1 + 0.06);
  cube(parts, tone.stone(), x0, 0, z0 - 0.2, x1, S.floor + 0.004, z1 + 0.2);
}

function canopy(parts: Parts, f: BarFeature): void {
  const [x0, z0, x1, z1] = f.box;
  cube(parts, tone.navyDeep(), x0, S.head + 0.06, z0, x1, S.head + 0.16, z1);
  cube(parts, tone.copper(), x0, S.head + 0.16, z1 - 0.03, x1, S.head + 0.19, z1 + 0.004);
  cube(parts, tone.amber(), x0 + 0.1, S.head + 0.04, z1 - 0.12, x1 - 0.1, S.head + 0.061, z1 - 0.06);
}

function signs(parts: Parts, features: BarFeature[]): void {
  // The lit BAR letters stand on the fascia above the door canopy (lower, the canopy hides them; on the canopy, the
  // terrace pergola's front beam does), centred on the door.
  const door = features.find((x) => x.kind === "door");
  for (const f of features.filter((x) => x.kind === "fascia")) {
    const cx = door ? (door.box[0] + door.box[2]) / 2 : (f.box[0] + f.box[2]) / 2;
    word(parts, "BAR", cx, S.head + 0.17, f.box[3] + 0.045, S.letter.h, tone.sign());
  }
  for (const f of features.filter((x) => x.kind === "blade")) {
    const [x0, z0, x1, z1] = f.box;
    const out = x0 - 0.6;
    cube(parts, tone.iron(), out, 2.62, (z0 + z1) / 2 - 0.02, x1, 2.66, (z0 + z1) / 2 + 0.02);
    cube(parts, tone.tealDeep(), out + 0.02, 1.9, z0 + 0.12, x0 - 0.08, 2.6, z1 - 0.12);
    cube(parts, tone.copper(), out, 1.88, z0 + 0.1, x0 - 0.06, 1.9, z1 - 0.1);
    for (const sz of [-1, 1]) {
      const z = sz < 0 ? z0 + 0.115 : z1 - 0.115;
      const zo = sz < 0 ? z - 0.012 : z + 0.012;
      // A cocktail glass in lit strokes: the bowl, the stem and the foot.
      cube(parts, tone.sign(), out + 0.16, 2.3, Math.min(z, zo), out + 0.44, 2.34, Math.max(z, zo));
      cube(parts, tone.sign(), out + 0.2, 2.2, Math.min(z, zo), out + 0.4, 2.3, Math.max(z, zo));
      cube(parts, tone.sign(), out + 0.285, 2.04, Math.min(z, zo), out + 0.315, 2.2, Math.max(z, zo));
      cube(parts, tone.sign(), out + 0.22, 2.0, Math.min(z, zo), out + 0.38, 2.04, Math.max(z, zo));
    }
  }
}

function pergola(parts: Parts, f: BarFeature): void {
  const [x0, z0, x1, z1] = f.box;
  const P = S.pergola;
  const post = 0.18;
  const y = P.top;
  cube(parts, tone.iron(), x0, y, z0, x1, y + P.beam, z0 + post);
  cube(parts, tone.iron(), x0, y, z1 - post, x1, y + P.beam, z1);
  cube(parts, tone.iron(), x0, y - 0.004, z0 + post, x0 + post, y + P.beam - 0.004, z1 - post);
  cube(parts, tone.iron(), x1 - post, y - 0.004, z0 + post, x1, y + P.beam - 0.004, z1 - post);
  for (let x = x0 + post + P.pitch; x < x1 - post - 0.1; x += P.pitch) cube(parts, tone.walnutDeep(), x - P.slat / 2, y + P.beam - 0.01, z0 - 0.06, x + P.slat / 2, y + P.beam + 0.05, z1 + 0.06);
  for (let z = z0 + 0.9; z < z1 - 0.4; z += 1.1) {
    const n = 14;
    const span = x1 - x0 - post * 2;
    for (let i = 0; i < n; i++) {
      const a = x0 + post + (span / n) * i;
      const b = a + span / n;
      const k = (i + 0.5) / n;
      const drop = P.sag * 4 * k * (1 - k);
      cube(parts, tone.iron(), a, y - 0.02 - drop, z - 0.004, b, y - 0.012 - drop, z + 0.004);
      const q = P.bulb;
      cube(parts, tone.amber(), (a + b) / 2 - q / 2, y - 0.07 - drop, z - q / 2, (a + b) / 2 + q / 2, y - 0.07 - drop + q * 1.3, z + q / 2);
    }
  }
}

// The house bar model at a placement, drawn in as few draws as the house's own batches would take: everything that
// never moves is merged per house material class (coloured per vertex), the shelf's bottles are one instanced mesh
// per bottle shape (a bottle the bartender takes is scaled to nothing while it is in hand), and only the counter's
// tools and the tap's handle stay separate meshes, casting no shadow.
const MOVING = /^(bar\.(shaker|mixing|spoon|blender\.jug|ice\.scoop|tap\.handle)|barshelf\.bottle)$/;

type HouseModel = { group: THREE.Group; moving: THREE.Object3D[]; bottles: { at: THREE.Vector3; hide: (hidden: boolean) => void }[] };

function houseModel(p: Placement, kind: string, item: boolean): HouseModel {
  const spec = item ? ITEM_MODELS[kind] : DECOR_MODELS[kind];
  const model = spec.build({ w: p.w, d: p.d, glass: false, variant: 0 });
  const holder = new THREE.Group();
  holder.position.set(p.x, 0, p.z);
  holder.rotation.y = p.yaw;
  holder.add(model);
  holder.updateMatrixWorld(true);
  const out = new THREE.Group();
  out.name = `barsokak.${kind}`;
  const keep = (o: THREE.Object3D): THREE.Object3D | null => {
    for (let q: THREE.Object3D | null = o; q && q !== holder; q = q.parent) if (MOVING.test(q.name)) return q;
    return null;
  };
  const statics = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const bottleParts = new Map<string, { geometry: THREE.BufferGeometry; material: THREE.Material; matrices: THREE.Matrix4[] }>();
  const tools = new Set<THREE.Object3D>();
  holder.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    const root = keep(m);
    if (root && root.name === "barshelf.bottle") {
      const key = `${m.geometry.uuid}:${(m.material as THREE.Material).uuid}`;
      const e = bottleParts.get(key) ?? { geometry: m.geometry, material: m.material as THREE.Material, matrices: [] };
      e.matrices.push(m.matrixWorld.clone());
      bottleParts.set(key, e);
      return;
    }
    if (root) {
      tools.add(root);
      return;
    }
    const cls = materialClass(m.material as THREE.Material);
    const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
    const flat = g.index ? g.toNonIndexed() : g;
    if (cls) {
      const c = (m.material as THREE.MeshStandardMaterial).color;
      const n = flat.getAttribute("position").count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
      flat.setAttribute("color", new THREE.BufferAttribute(col, 3));
    }
    const target = cls ?? (m.material as THREE.Material);
    const list = statics.get(target) ?? [];
    list.push(flat);
    statics.set(target, list);
  });
  for (const [material, geos] of statics) {
    const mesh = new THREE.Mesh(mergeGeometries(geos, false)!, material);
    mesh.name = `${out.name}.static`;
    mesh.castShadow = !material.transparent;
    mesh.receiveShadow = true;
    out.add(mesh);
    for (const g of geos) g.dispose();
  }
  // Bottles: one instanced mesh per shape and material, an instance per bottle, in the shelf's slot order (x).
  const bottles: HouseModel["bottles"] = [];
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const byBottle: { at: THREE.Vector3; parts: { mesh: THREE.InstancedMesh; index: number; m: THREE.Matrix4 }[] }[] = [];
  for (const e of bottleParts.values()) {
    const mesh = new THREE.InstancedMesh(e.geometry, e.material, e.matrices.length);
    mesh.name = `${out.name}.bottles`;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    e.matrices.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      const at = new THREE.Vector3().setFromMatrixPosition(m);
      let b = byBottle.find((x) => Math.hypot(x.at.x - at.x, x.at.z - at.z) < 0.02);
      if (!b) {
        b = { at, parts: [] };
        byBottle.push(b);
      }
      b.parts.push({ mesh, index: i, m });
    });
    out.add(mesh);
  }
  for (const b of byBottle)
    bottles.push({
      at: b.at,
      hide: (hidden) => {
        for (const q of b.parts) {
          q.mesh.setMatrixAt(q.index, hidden ? zero : q.m);
          q.mesh.instanceMatrix.needsUpdate = true;
        }
      },
    });
  // The tools keep their own transforms under the output group.
  const moving: THREE.Object3D[] = [];
  for (const r of tools) {
    const world = r.matrixWorld.clone();
    r.removeFromParent();
    world.decompose(r.position, r.quaternion, r.scale);
    r.traverse((o) => (o.castShadow = false));
    out.add(r);
    moving.push(r);
  }
  return { group: out, moving, bottles };
}

export type BarScene = {
  group: THREE.Group;
  service: BarService;
  update(time: number, dt: number, actors: { x: number; y: number }[], clock?: number): void;
  moving(): boolean;
  listen(audio: AudioEngine, bank: SoundBank): void;
};

export function buildBarsokak(data: BarData, options: { reducedMotion?: boolean } = {}): BarScene {
  const group = new THREE.Group();
  group.name = "barsokak";
  const parts: Parts = new Map();
  for (const f of data.features.filter((x) => x.kind === "floor")) floors(parts, f);
  walls(parts, data.walls);
  interior(parts, data.walls);
  for (const f of data.features.filter((x) => x.kind === "door")) doors(parts, f);
  for (const f of data.features.filter((x) => x.kind === "canopy")) canopy(parts, f);
  signs(parts, data.features);
  for (const f of data.features.filter((x) => x.kind === "pergola")) pergola(parts, f);
  for (const m of merged(parts, "barsokak.shell")) group.add(m);

  // The house bar's station and shelf where the recipe placed them.
  const placements = stationPlacements();
  const stationAt = placements.find((p) => p.kind === "bar_station");
  const shelfAt = placements.find((p) => p.kind === "barsokak arka rafi") ?? null;
  const counter = stationAt ? houseModel(stationAt, "bar_counter", true) : null;
  const shelf = shelfAt ? houseModel(shelfAt, "bar rafi", false) : null;
  if (counter) group.add(counter.group);
  if (shelf) group.add(shelf.group);
  const handle = counter?.moving.find((o) => o.name === "bar.tap.handle") ?? null;
  const handleRot = handle ? handle.quaternion.clone() : null;
  const jugs = counter?.moving.filter((o) => o.name === "bar.blender.jug") ?? [];
  const jugY = jugs.map((j) => j.position.y);
  // Shelf bottles by slot: each slot's bottle is the bottle nearest the slot.
  const bottles = shelfAt && shelf
    ? shelfSlots(shelfAt.w, shelfAt.d).map((sl) => {
        const w = placeToWorld(shelfAt, sl.x, sl.z);
        let best: HouseModel["bottles"][number] | null = null;
        let gap = Infinity;
        for (const b of shelf.bottles) {
          const d = Math.hypot(b.at.x - w[0], b.at.z - w[1]);
          if (d < gap) {
            gap = d;
            best = b;
          }
        }
        return gap < 0.1 ? best : null;
      })
    : [];
  let hiddenBottle: number | null = null;

  const service = buildBarService(data.service, { ...options, zone: data.zone, shelf: shelfAt });
  group.add(service.group);
  let sound: KafeSound | null = null;
  return {
    group,
    service,
    update(time, _dt, actors, clock) {
      service.update(time, actors, clock);
      const st = service.tender();
      for (const o of counter?.moving ?? []) {
        const name = o.name;
        o.visible = !st.out.has(name);
      }
      if (handle && handleRot) {
        handle.quaternion.copy(handleRot);
        handle.rotateX(-0.45 * st.pull);
      }
      jugs.forEach((j, i) => (j.position.y = jugY[i] + (st.blend ? Math.sin(time * 60) * 0.002 : 0)));
      if (st.bottle !== hiddenBottle) {
        if (hiddenBottle !== null) bottles[hiddenBottle]?.hide(false);
        if (st.bottle !== null) bottles[st.bottle]?.hide(true);
        hiddenBottle = st.bottle;
      }
      sound?.update(service.heard(), time);
    },
    moving: () => service.moving(),
    listen(audio, bank) {
      sound ??= new KafeSound(audio, bank, Object.values(BAR_TAGS).flatMap((c) => c.sounds));
    },
  };
}
