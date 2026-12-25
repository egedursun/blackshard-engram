import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Box } from "../house";
import { G } from "../items/kit";
import { materialClass } from "../scene/instancer";
import { STRUCTURE } from "../scene/theme";
import { station, type StationWall, type Venue } from "./layout";
import { STATION } from "./rules";
import { STATION_TONES as T } from "./theme";

type P = { x: number; y: number };

const std = (color: string, roughness = 0.6, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });
const glowing = (color: string, intensity: number) => std(color, 0.4, { emissive: new THREE.Color(color), emissiveIntensity: intensity });

class Kit {
  private lists = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(material: THREE.Material, geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, rotY = 0): void {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone()) as THREE.BufferGeometry;
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal") g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (rotY) g.rotateY(rotY);
    g.translate(x, y, z);
    const cls = materialClass(material);
    if (cls) {
      const c = (material as THREE.MeshStandardMaterial).color;
      const n = g.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    }
    const key = cls ?? material;
    const list = this.lists.get(key) ?? [];
    list.push(g);
    this.lists.set(key, list);
  }
  box(material: THREE.Material, b: Box, y0: number, y1: number): void {
    this.add(material, new THREE.BoxGeometry(b[2] - b[0], y1 - y0, b[3] - b[1]), (b[0] + b[2]) / 2, (y0 + y1) / 2, (b[1] + b[3]) / 2);
  }
  bevel(material: THREE.Material, b: Box, y0: number, y1: number, r?: number): void {
    this.add(material, G.bev(b[2] - b[0], y1 - y0, b[3] - b[1], r), (b[0] + b[2]) / 2, (y0 + y1) / 2, (b[1] + b[3]) / 2);
  }
  meshes(name: string, shadow = true): THREE.Mesh[] {
    return [...this.lists.entries()].map(([m, list]) => {
      const mesh = new THREE.Mesh(mergeGeometries(list, false)!, m);
      mesh.name = name;
      const glow = (m as THREE.MeshStandardMaterial).emissiveIntensity > 0;
      mesh.castShadow = shadow && !m.transparent && !glow;
      mesh.receiveShadow = !m.transparent;
      return mesh;
    });
  }
}

export type StationScene = {
  group: THREE.Group;
  update(time: number, dt: number, actors: P[]): void;
  doorOpen(): number[];
  moving(seen: (s: THREE.Sphere) => boolean): boolean;
};

function hashed(i: number, j: number): number {
  const x = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function shade(hex: string, amount: number): THREE.Color {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return c.setHSL(hsl.h, hsl.s, Math.min(1, Math.max(0, hsl.l + amount)));
}

function tiles(rects: Box[], tile: number): { box: Box; i: number; j: number }[] {
  const cells = new Map<string, { box: Box; i: number; j: number }>();
  for (const r of rects) {
    for (let i = Math.floor(r[0] / tile); i * tile < r[2] - 1e-6; i++)
      for (let j = Math.floor(r[1] / tile); j * tile < r[3] - 1e-6; j++) {
        const b: Box = [Math.max(r[0], i * tile), Math.max(r[1], j * tile), Math.min(r[2], (i + 1) * tile), Math.min(r[3], (j + 1) * tile)];
        if (b[2] - b[0] < 0.02 || b[3] - b[1] < 0.02) continue;
        const key = `${i}:${j}`;
        const prev = cells.get(key);
        cells.set(key, prev ? { box: [Math.min(prev.box[0], b[0]), Math.min(prev.box[1], b[1]), Math.max(prev.box[2], b[2]), Math.max(prev.box[3], b[3])], i, j } : { box: b, i, j });
      }
  }
  return [...cells.values()];
}

function tileMesh(name: string, list: { box: Box; color: THREE.Color }[], top: number, gap: number, roughness: number): THREE.InstancedMesh {
  const geo = new THREE.BoxGeometry(1, top, 1);
  geo.translate(0, top / 2, 0);
  const mesh = new THREE.InstancedMesh(geo, std("#ffffff", roughness), Math.max(1, list.length));
  mesh.name = name;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  list.forEach((t, k) => {
    m4.compose(new THREE.Vector3((t.box[0] + t.box[2]) / 2, 0, (t.box[1] + t.box[3]) / 2), q, new THREE.Vector3(Math.max(t.box[2] - t.box[0] - gap, 0.005), 1, Math.max(t.box[3] - t.box[1] - gap, 0.005)));
    mesh.setMatrixAt(k, m4);
    mesh.setColorAt(k, t.color);
  });
  mesh.count = list.length;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

function far(kit: Kit, w: StationWall, mats: { post: THREE.Material; base: THREE.Material; rail: THREE.Material; glow: THREE.Material; glass: THREE.Material }): void {
  const F = STATION.far;
  const b = w.box;
  const horizontal = b[2] - b[0] >= b[3] - b[1];
  const a0 = horizontal ? b[0] : b[1];
  const a1 = horizontal ? b[2] : b[3];
  const s0 = horizontal ? b[1] : b[0];
  const s1 = horizontal ? b[3] : b[2];
  const span = (p: number, q: number, u0: number, u1: number): Box => (horizontal ? [p, u0, q, u1] : [u0, p, u1, q]);
  kit.bevel(mats.base, span(a0, a1, s0, s1), 0, F.base, 0.02);
  kit.box(mats.glow, span(a0 + 0.1, a1 - 0.1, horizontal ? s1 : s1, horizontal ? s1 + 0.01 : s1 + 0.01), F.base - 0.08, F.base - 0.05);
  const n = Math.max(1, Math.round((a1 - a0) / F.step));
  const step = (a1 - a0) / n;
  for (let k = 0; k <= n; k++) {
    const a = a0 + k * step;
    kit.bevel(mats.post, span(a - F.post / 2, a + F.post / 2, s0 - 0.02, s1 + 0.02), F.base, F.height, 0.02);
  }
  kit.bevel(mats.rail, span(a0, a1, s0 - 0.03, s1 + 0.03), F.height - F.rail, F.height, 0.02);
  kit.bevel(mats.rail, span(a0, a1, s0, s1), F.transom - 0.03, F.transom + 0.03, 0.01);
  const mid = (s0 + s1) / 2;
  kit.box(mats.glass, span(a0, a1, mid - 0.01, mid + 0.01), F.base, F.height - F.rail);
}

function near(kit: Kit, w: StationWall, mats: { cut: THREE.Material; strip: THREE.Material }): void {
  const N = STATION.near;
  kit.bevel(mats.cut, w.box, 0, N.height, 0.015);
  const b = w.box;
  const horizontal = b[2] - b[0] >= b[3] - b[1];
  const strip: Box = horizontal ? [b[0] + 0.02, (b[1] + b[3]) / 2 - 0.015, b[2] - 0.02, (b[1] + b[3]) / 2 + 0.015] : [(b[0] + b[2]) / 2 - 0.015, b[1] + 0.02, (b[0] + b[2]) / 2 + 0.015, b[3] - 0.02];
  kit.box(mats.strip, strip, N.height, N.height + 0.006);
}

function domeShell(kit: Kit, v: Venue, mats: { rib: THREE.Material; ribDeep: THREE.Material; glass: THREE.Material }): void {
  const D = STATION.dome;
  const cx = (v.box[0] + v.box[2]) / 2;
  const cz = (v.box[1] + v.box[3]) / 2;
  const rx = (v.box[2] - v.box[0]) / 2 - 0.6;
  const rz = (v.box[3] - v.box[1]) / 2 - 0.6;
  const h = Math.min(rx, rz) * 2 * D.rise;
  const a0 = (3 * Math.PI) / 4;
  const a1 = (7 * Math.PI) / 4;
  const at = (az: number, el: number): THREE.Vector3 => new THREE.Vector3(cx + rx * Math.cos(el) * Math.cos(az), D.base + h * Math.sin(el), cz + rz * Math.cos(el) * Math.sin(az));
  const seg = D.seg;
  const pos: number[] = [];
  for (let i = 0; i < seg; i++)
    for (let j = 0; j < seg / 2; j++) {
      const u0 = a0 + ((a1 - a0) * i) / seg;
      const u1 = a0 + ((a1 - a0) * (i + 1)) / seg;
      const e0 = ((Math.PI / 2) * j) / (seg / 2);
      const e1 = ((Math.PI / 2) * (j + 1)) / (seg / 2);
      const p = [at(u0, e0), at(u1, e0), at(u1, e1), at(u0, e1)];
      for (const k of [0, 1, 2, 0, 2, 3]) pos.push(p[k].x, p[k].y, p[k].z);
    }
  const glass = new THREE.BufferGeometry();
  glass.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  glass.computeVertexNormals();
  kit.add(mats.glass, glass);
  const tube = (pts: THREE.Vector3[], r: number, m: THREE.Material) => kit.add(m, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), Math.max(8, pts.length * 2), r, 6, false));
  for (let k = 0; k <= D.ribs; k++) {
    const az = a0 + ((a1 - a0) * k) / D.ribs;
    const pts: THREE.Vector3[] = [];
    for (let j = 0; j <= 16; j++) pts.push(at(az, ((Math.PI / 2) * j) / 16));
    tube(pts, D.rib, mats.rib);
  }
  for (let r = 1; r <= D.rings; r++) {
    const el = ((Math.PI / 2) * r) / (D.rings + 1);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 32; i++) pts.push(at(a0 + ((a1 - a0) * i) / 32, el));
    tube(pts, D.rib * 0.7, mats.rib);
  }
  const base: THREE.Vector3[] = [];
  for (let i = 0; i <= 64; i++) {
    const az = (Math.PI * 2 * i) / 64;
    base.push(new THREE.Vector3(cx + rx * Math.cos(az), D.base * 0.5, cz + rz * Math.sin(az)));
  }
  kit.add(mats.ribDeep, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(base, true), 128, D.base * 0.5, 6, true));
}

export function buildStation(options: { reducedMotion?: boolean } = {}): StationScene {
  void options;
  const group = new THREE.Group();
  group.name = "station";
  const kit = new Kit();
  const S = STATION;

  const deckMat = std(T.deck, 0.7);
  const deckSide = std(T.deckSide, 0.55);
  const edgeMat = std(T.deckEdge, 0.6);
  const hullGlow = glowing(T.hullLight, 1.4);
  for (const d of station.deck) {
    kit.box(deckSide, d, -S.deck.depth, S.deck.top - 0.01);
    kit.box(deckMat, d, S.deck.top - 0.01, S.deck.top);
  }
  const hull = station.hull;
  const [xW, yN] = [station.deck[1][2], station.deck[0][3]];
  kit.box(edgeMat, [xW - 0.02, yN, xW + 0.02, hull[3]], -S.deck.rim, -0.01);
  kit.box(edgeMat, [xW, yN - 0.02, hull[2], yN + 0.02], -S.deck.rim, -0.01);
  kit.box(hullGlow, [xW - 0.012, yN, xW + 0.006, hull[3] - 0.2], -0.62, -0.58);
  kit.box(hullGlow, [xW, yN - 0.006, hull[2] - 0.2, yN + 0.012], -0.62, -0.58);
  kit.box(hullGlow, [hull[2] - 0.006, hull[1] + 0.2, hull[2] + 0.012, yN], -0.62, -0.58);
  kit.box(hullGlow, [hull[0] + 0.2, hull[3] - 0.006, xW, hull[3] + 0.012], -0.62, -0.58);
  for (let x = xW + S.deck.panel; x < hull[2] - 0.2; x += S.deck.panel) kit.box(deckMat, [x - S.deck.seam / 2, yN - 0.004, x + S.deck.seam / 2, yN + 0.01], -1.2, -0.7);
  for (let z = yN + S.deck.panel; z < hull[3] - 0.2; z += S.deck.panel) kit.box(deckMat, [xW - 0.004, z - S.deck.seam / 2, xW + 0.01, z + S.deck.seam / 2], -1.2, -0.7);

  const farMats = { post: std(T.rib, 0.35, { metalness: 0.2 }), base: std(T.deckSide, 0.5), rail: std(T.rib, 0.35, { metalness: 0.2 }), glow: glowing(T.hullLight, 1.2), glass: new THREE.MeshPhysicalMaterial({ color: T.glass, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }) };
  const nearMats = { cut: std(STRUCTURE.cut, 0.9), strip: glowing(STRUCTURE.strip, 1.1) };
  const bridgeGlass = new THREE.MeshPhysicalMaterial({ color: T.glass, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide });
  for (const w of station.walls) {
    if (w.kind === "far") far(kit, w, farMats);
    else if (w.kind === "near") near(kit, w, nearMats);
  }

  const br = station.airlock.bridge;
  const B = S.bridge;
  kit.box(deckSide, [br[0] - 0.12, br[1], br[2] + 0.12, br[3]], -0.42, -B.deck);
  kit.box(std(T.paving, 0.6), [br[0], br[1], br[2], br[3]], -B.deck, 0.004);
  kit.box(hullGlow, [br[2] + 0.1, br[1], br[2] + 0.12, br[3]], -0.3, -0.27);
  kit.box(hullGlow, [br[0] - 0.12, br[1], br[0] - 0.1, br[3]], -0.3, -0.27);
  const ribs = Math.max(2, Math.round((br[3] - br[1]) / B.ribs));
  for (let k = 0; k <= ribs; k++) {
    const z = br[1] + ((br[3] - br[1]) * k) / ribs;
    for (const x of [br[0] - 0.05, br[2] + 0.05]) {
      const head = x > br[2] ? STATION.near.glass + 0.1 : B.head;
      kit.bevel(farMats.post, [x - B.rib / 2, z - B.rib / 2, x + B.rib / 2, z + B.rib / 2], 0, head, 0.012);
    }
  }
  kit.box(bridgeGlass, [br[0] - 0.06, br[1], br[0] - 0.04, br[3]], 0, B.head);
  kit.box(bridgeGlass, [br[2] + 0.04, br[1], br[2] + 0.06, br[3]], 0, STATION.near.glass);
  kit.bevel(farMats.rail, [br[0] - 0.09, br[1], br[0] - 0.01, br[3]], B.head - 0.06, B.head, 0.01);
  kit.bevel(farMats.rail, [br[2] + 0.01, br[1], br[2] + 0.09, br[3]], STATION.near.glass, STATION.near.glass + 0.06, 0.01);

  const A = S.airlock;
  const door = station.airlock.door;
  const frameMat = std(STRUCTURE.frame, 0.35, { metalness: 0.2 });
  const doorGlow = glowing(T.hullLight, 1.1);
  kit.bevel(frameMat, [door[0] - A.frame, door[1] - 0.04, door[0], door[3] + 0.04], 0, A.head, 0.01);
  kit.bevel(frameMat, [door[2], door[1] - 0.04, door[2] + A.frame, door[3] + 0.04], 0, A.head, 0.01);
  kit.bevel(std(STRUCTURE.wall, 0.82), [door[0] - A.frame, door[1], door[2] + A.frame, door[3]], A.head, A.lintel, 0.01);
  kit.bevel(frameMat, [door[0] - A.frame, door[1] - 0.05, door[2] + A.frame, door[3] + 0.05], A.head - 0.08, A.head, 0.01);
  kit.box(doorGlow, [door[0], door[1] - 0.055, door[2], door[1] - 0.045], A.head - 0.06, A.head - 0.03);
  const gateY = br[1];
  kit.bevel(frameMat, [br[0] - 0.14, gateY - 0.08, br[0], gateY + 0.08], 0, A.head, 0.01);
  kit.bevel(frameMat, [br[2], gateY - 0.08, br[2] + 0.14, gateY + 0.08], 0, A.head, 0.01);
  kit.bevel(frameMat, [br[0] - 0.14, gateY - 0.09, br[2] + 0.14, gateY + 0.09], A.head - 0.1, A.head, 0.01);
  kit.box(doorGlow, [br[0], gateY + 0.09, br[2], gateY + 0.1], A.head - 0.07, A.head - 0.04);

  const ribMat = std(T.rib, 0.3, { metalness: 0.25 });
  const ribDeep = std(T.ribDeep, 0.45, { metalness: 0.2 });
  const domeGlass = new THREE.MeshPhysicalMaterial({ color: T.glass, roughness: 0.08, metalness: 0, transparent: true, opacity: STATION.dome.glass, depthWrite: false, side: THREE.DoubleSide });
  for (const v of station.venues) if (v.kind === "dome") domeShell(kit, v, { rib: ribMat, ribDeep, glass: domeGlass });

  for (const m of kit.meshes("station")) group.add(m);

  const P = S.paving;
  const paved = tiles([...station.paving, ...station.plazas], P.tile).map((t) => ({ box: t.box, color: shade(station.plazas.some((p) => t.box[0] >= p[0] - 1e-6 && t.box[2] <= p[2] + 1e-6 && t.box[1] >= p[1] - 1e-6 && t.box[3] <= p[3] + 1e-6) ? T.plaza : (t.i + t.j) % 2 ? T.paving : T.pavingAlt, (hashed(t.i, t.j) - 0.5) * P.vary) }));
  const under = new Kit();
  for (const p of [...station.paving, ...station.plazas]) under.box(std(T.joint, 0.9), p, S.deck.top, P.top * 0.4);
  for (const m of under.meshes("station.joints", false)) group.add(m);
  group.add(tileMesh("station.paving", paved, P.top, P.gap, 0.62));

  const grounds: { box: Box; color: THREE.Color }[] = [];
  const groundTile: Record<string, { tile: number; a: string; b: string; vary: number }> = {
    street: { tile: 0.45, a: T.cobble, b: T.cobbleDeep, vary: 0.05 },
    dome: { tile: 1.2, a: T.turf, b: T.turfDeep, vary: 0.03 },
    beach: { tile: 1.5, a: T.sand, b: T.sandDeep, vary: 0.025 },
  };
  for (const v of station.venues) {
    const g = groundTile[v.kind];
    const kind = v.id === "kamp" ? { ...g, a: T.forest, b: T.forestNeedle } : g;
    for (const t of tiles([v.box], kind.tile)) grounds.push({ box: t.box, color: shade(hashed(t.i * 3, t.j * 7) < 0.5 ? kind.a : kind.b, (hashed(t.i, t.j) - 0.5) * kind.vary) });
  }
  group.add(tileMesh("station.ground", grounds, S.ground.top, 0.004, 0.92));

  const leaves: { mesh: THREE.Mesh; closed: Box; dir: 1 | -1; travel: number; axis: "x" }[] = [];
  const leafMat = new THREE.MeshPhysicalMaterial({ color: T.glass, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.38, depthWrite: false });
  const leafFrame = std(STRUCTURE.frame, 0.35, { metalness: 0.25 });
  const addLeaves = (x0: number, x1: number, y: number, head: number) => {
    const mid = (x0 + x1) / 2;
    for (const [a, b, dir] of [
      [x0, mid, -1],
      [mid, x1, 1],
    ] as const) {
      const g = new THREE.Group();
      const w = b - a;
      const pane = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, head - 0.06, A.leaf * 0.5), leafMat);
      pane.position.set(0, head / 2, 0);
      g.add(pane);
      for (const [fw, fh, fx, fy] of [
        [w, 0.05, 0, head - 0.025],
        [w, 0.05, 0, 0.025],
        [0.04, head, -w / 2 + 0.02, head / 2],
        [0.04, head, w / 2 - 0.02, head / 2],
      ]) {
        const f = new THREE.Mesh(new THREE.BoxGeometry(fw, fh, A.leaf), leafFrame);
        f.position.set(fx, fy, 0);
        f.castShadow = true;
        g.add(f);
      }
      g.position.set((a + b) / 2, 0, y);
      group.add(g);
      leaves.push({ mesh: g as unknown as THREE.Mesh, closed: [a, y, b, y], dir, travel: w * 0.92, axis: "x" });
    }
  };
  addLeaves(door[0], door[2], door[1] - 0.06, A.head - 0.08);
  addLeaves(br[0], br[2], gateY, A.head - 0.1);
  const doors = [
    { center: { x: (door[0] + door[2]) / 2, y: door[3] }, leaves: [0, 1] },
    { center: { x: (br[0] + br[2]) / 2, y: gateY }, leaves: [2, 3] },
  ];
  const open = doors.map(() => 0);
  const moving = doors.map(() => false);

  return {
    group,
    update(_time, dt, actors) {
      doors.forEach((d, k) => {
        const want = actors.some((p) => Math.hypot(p.x - d.center.x, p.y - d.center.y) < A.trigger) ? 1 : 0;
        moving[k] = want !== open[k];
        const step = 1 - Math.exp(-A.rate * Math.max(0, dt));
        open[k] += (want - open[k]) * step;
        if (Math.abs(want - open[k]) < 1e-3) open[k] = want;
        const e = open[k] * open[k] * (3 - 2 * open[k]);
        for (const i of d.leaves) {
          const l = leaves[i];
          l.mesh.position.x = (l.closed[0] + l.closed[2]) / 2 + l.dir * l.travel * e;
        }
      });
    },
    doorOpen: () => [...open],
    moving: (seen) => doors.some((d, k) => moving[k] && seen(new THREE.Sphere(new THREE.Vector3(d.center.x, 1.2, d.center.y), 1.6))),
  };
}
