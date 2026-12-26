import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Kit } from "./kit";
import type { Box } from "../house";
import { ISO } from "../scene/camera";
import { BODY_HEIGHTS } from "../scene/occlusion";
import { STRUCTURE } from "../scene/theme";
import { station, type StationWall, type Venue } from "./layout";
import { buildService } from "./service";
import { buildWorks } from "./works";
import type { Static } from "../scene/instancer";
import { KAFE, STATION } from "./rules";
import { STATION_TONES as T } from "./theme";

type P = { x: number; y: number };

const std = (color: string, roughness = 0.6, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });
const glowing = (color: string, intensity: number = STATION.finish.glow) => std(color, 0.4, { emissive: new THREE.Color(color), emissiveIntensity: intensity });
const matte = (color: string) => std(color, STATION.finish.matte);
const metallic = (color: string) => std(color, STATION.finish.rough, { metalness: STATION.finish.metal });

export type StationScene = {
  group: THREE.Group;
  update(time: number, dt: number, actors: P[]): void;
  doorOpen(): number[];
  moving(seen: (s: THREE.Sphere) => boolean): boolean;
  service(): { id: string; phase: string; placed: string | null }[];
  setDetail(on: boolean): void;
  focus(venue: string | null): void;
  showWorks(urls: string[]): void;
  statics: Static[];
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

function paving(plazas: Box[], strips: Box[]): { box: Box; color: THREE.Color }[] {
  const P = STATION.paving;
  const done: Box[] = [];
  const out: { box: Box; color: THREE.Color }[] = [];
  const taken = (x: number, z: number) => done.some((b) => x > b[0] + 1e-6 && x < b[2] - 1e-6 && z > b[1] + 1e-6 && z < b[3] - 1e-6);
  const lay = (r: Box, plaza: boolean) => {
    const along = plaza || r[2] - r[0] >= r[3] - r[1];
    const len = along ? r[2] - r[0] : r[3] - r[1];
    const wid = along ? r[3] - r[1] : r[2] - r[0];
    const rows = Math.max(1, Math.round(wid / P.row));
    const cols = Math.max(1, Math.round(len / (plaza ? P.row : P.tile)));
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < rows; j++) {
        const a0 = (len * i) / cols;
        const a1 = (len * (i + 1)) / cols;
        const c0 = (wid * j) / rows;
        const c1 = (wid * (j + 1)) / rows;
        const b: Box = along ? [r[0] + a0, r[1] + c0, r[0] + a1, r[1] + c1] : [r[0] + c0, r[1] + a0, r[0] + c1, r[1] + a1];
        if (taken((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)) continue;
        const edge = !plaza && (j === 0 || j === rows - 1);
        const base = plaza ? ((i + j) % 2 ? T.plaza : T.pavingAlt) : edge ? T.pavingDeep : (i + j) % 2 ? T.paving : T.pavingAlt;
        out.push({ box: b, color: shade(base, (hashed(Math.round(b[0] * 7), Math.round(b[1] * 7)) - 0.5) * P.vary) });
      }
    done.push(r);
  };
  for (const r of plazas) lay(r, true);
  for (const r of strips) lay(r, false);
  return out;
}

type Tile = { box: Box; color: THREE.Color; lift?: number; top: number; gap: number };

function tileMesh(name: string, list: Tile[], roughness: number): THREE.InstancedMesh {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.translate(0, 0.5, 0);
  const mesh = new THREE.InstancedMesh(geo, std("#ffffff", roughness), Math.max(1, list.length));
  mesh.name = name;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  list.forEach((t, k) => {
    m4.compose(new THREE.Vector3((t.box[0] + t.box[2]) / 2, t.lift ?? 0, (t.box[1] + t.box[3]) / 2), q, new THREE.Vector3(Math.max(t.box[2] - t.box[0] - t.gap, 0.005), t.top, Math.max(t.box[3] - t.box[1] - t.gap, 0.005)));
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

const roofTag = (id: string) => `roof:${id}`;

function pavilion(kit: Kit, v: Venue, mats: { rib: THREE.Material; ribDeep: THREE.Material; glass: THREE.Material; roof: THREE.Material }): void {
  const Pv = STATION.pavilion;
  const [x0, z0, x1, z1] = [v.box[0] + Pv.inset, v.box[1] + Pv.inset, v.box[2] - Pv.inset, v.box[3] - Pv.inset];
  const H = Pv.height;
  const post = (x: number, z: number, h: number) => kit.bevel(mats.rib, [x - Pv.post / 2, z - Pv.post / 2, x + Pv.post / 2, z + Pv.post / 2], 0, h, 0.01);
  const beamX = (a: number, b: number, z: number, y: number, t = Pv.beam) => kit.bevel(mats.rib, [a, z - t / 2, b, z + t / 2], y - t, y, 0.01);
  const beamZ = (a: number, b: number, x: number, y: number, t = Pv.beam) => kit.bevel(mats.rib, [x - t / 2, a, x + t / 2, b], y - t, y, 0.01);
  const nx = Math.max(2, Math.round((x1 - x0) / Pv.bay));
  const nz = Math.max(2, Math.round((z1 - z0) / Pv.bay));
  for (let i = 0; i <= nx; i++) post(x0 + ((x1 - x0) * i) / nx, z0, H);
  for (let j = 1; j <= nz; j++) post(x0, z0 + ((z1 - z0) * j) / nz, H);
  for (const [x, z] of [
    [x1, z1],
    [x1, z0],
    [x0, z1],
  ] as const)
    post(x, z, H);
  kit.box(mats.glass, [x0, z0 - 0.01, x1, z0 + 0.01], Pv.sill, H);
  kit.box(mats.glass, [x0 - 0.01, z0, x0 + 0.01, z1], Pv.sill, H);
  for (const y of [Pv.sill, Pv.transom]) {
    beamX(x0, x1, z0, y, Pv.mullion);
    beamZ(z0, z1, x0, y, Pv.mullion);
  }
  kit.box(mats.glass, [x0, z1 - 0.01, x1, z1 + 0.01], Pv.sill, Pv.rail);
  kit.box(mats.glass, [x1 - 0.01, z0, x1 + 0.01, z1], Pv.sill, Pv.rail);
  beamX(x0, x1, z1, Pv.rail, Pv.mullion);
  beamZ(z0, z1, x1, Pv.rail, Pv.mullion);
  kit.tagged(roofTag(v.id));
  beamX(x0, x1, z0, H);
  beamX(x0, x1, z1, H);
  beamZ(z0, z1, x0, H);
  beamZ(z0, z1, x1, H);
  for (let i = 1; i < nx; i++) beamZ(z0, z1, x0 + ((x1 - x0) * i) / nx, H, Pv.mullion);
  for (let j = 1; j < nz; j++) beamX(x0, x1, z0 + ((z1 - z0) * j) / nz, H, Pv.mullion);
  kit.box(mats.roof, [x0, z0, x1, z1], H - 0.02, H);
  const ix = (x1 - x0) * Pv.step;
  const iz = (z1 - z0) * Pv.step;
  const [u0, w0, u1, w1] = [x0 + ix, z0 + iz, x1 - ix, z1 - iz];
  const top = H + Pv.rise;
  for (const [x, z] of [
    [u0, w0],
    [u1, w0],
    [u0, w1],
    [u1, w1],
  ] as const)
    kit.bevel(mats.rib, [x - Pv.mullion, z - Pv.mullion, x + Pv.mullion, z + Pv.mullion], H, top, 0.008);
  kit.box(mats.glass, [u0, w0 - 0.01, u1, w0 + 0.01], H, top);
  kit.box(mats.glass, [u0 - 0.01, w0, u0 + 0.01, w1], H, top);
  beamX(u0, u1, w0, top);
  beamX(u0, u1, w1, top);
  beamZ(w0, w1, u0, top);
  beamZ(w0, w1, u1, top);
  kit.box(mats.roof, [u0, w0, u1, w1], top - 0.02, top);
  kit.tagged(null);
  kit.box(mats.ribDeep, [x0, z0, x1, z0 + 0.04], 0, Pv.sill);
  kit.box(mats.ribDeep, [x0, z0, x0 + 0.04, z1], 0, Pv.sill);
}

const PATTERNS: Record<string, string> = { ...T.kafe.details, ...T.park.details, ...T.plaj.details, ...T.kamp.details, ...T.galeri.details };
const FRAMES: Record<string, { cell: number; tones: string[]; solid: boolean }> = { ...T.kafe.frames, ...T.park.frames, ...T.galeri.frames };

function frameTiles(b: Box, spec: { cell: number; tones: string[]; solid: boolean } | undefined, out: { box: Box; color: THREE.Color; lift: number }[], lift: number): void {
  if (!spec) return;
  const n = Math.max(2, Math.round((b[2] - b[0]) / spec.cell));
  const m = Math.max(2, Math.round((b[3] - b[1]) / spec.cell));
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++) {
      const ring = Math.min(i, j, n - 1 - i, m - 1 - j);
      if (!spec.solid && ring >= spec.tones.length) continue;
      const tone = spec.tones[ring % spec.tones.length];
      const c: Box = [b[0] + ((b[2] - b[0]) * i) / n, b[1] + ((b[3] - b[1]) * j) / m, b[0] + ((b[2] - b[0]) * (i + 1)) / n, b[1] + ((b[3] - b[1]) * (j + 1)) / m];
      out.push({ box: c, color: shade(tone, (i + j) % 2 ? 0.03 : -0.02), lift });
    }
}

function storefront(kit: Kit, w: StationWall, mats: { facade: THREE.Material; trim: THREE.Material; glass: THREE.Material; sign: THREE.Material }): void {
  const F = KAFE.front;
  const full = KAFE.building.full;
  const top = KAFE.awning.back;
  const b = w.box;
  const horizontal = b[2] - b[0] >= b[3] - b[1];
  const a0 = horizontal ? b[0] : b[1];
  const a1 = horizontal ? b[2] : b[3];
  const s0 = horizontal ? b[1] : b[0];
  const s1 = horizontal ? b[3] : b[2];
  const span = (p: number, q: number, u0: number, u1: number): Box => (horizontal ? [p, u0, q, u1] : [u0, p, u1, q]);
  kit.bevel(mats.facade, b, 0, F.sill, 0.015);
  kit.box(mats.trim, span(a0, a1, s0 - 0.02, s1 + 0.02), F.sill, F.sill + F.cap);
  const mid = (s0 + s1) / 2;
  kit.box(mats.glass, span(a0, a1, mid - 0.01, mid + 0.01), F.sill + F.cap, top);
  const n = Math.max(1, Math.round((a1 - a0) / F.bay));
  for (let k = 0; k <= n; k++) {
    const a = Math.min(a1 - F.mullion / 2, Math.max(a0 + F.mullion / 2, a0 + ((a1 - a0) * k) / n));
    kit.box(mats.trim, span(a - F.mullion / 2, a + F.mullion / 2, s0, s1), F.sill, top);
  }
  kit.box(mats.facade, b, top, full);
  kit.box(mats.trim, span(a0, a1, s0 - 0.02, s1 + 0.02), full - KAFE.building.trim, full);
  kit.box(mats.trim, span(a0, a1, s0 - 0.02, s1 + 0.02), top - 0.04, top);
  if (a1 - a0 > 2) kit.box(mats.sign, span(a0 + 0.3, a1 - 0.3, s1, s1 + 0.012), top + 0.08, top + 0.08 + F.sign);
}

function partition(kit: Kit, w: StationWall, mats: { facade: THREE.Material; trim: THREE.Material }): void {
  const F = KAFE.front;
  const b = w.box;
  kit.bevel(mats.facade, b, 0, F.low, 0.012);
  kit.bevel(mats.trim, [b[0] - 0.02, b[1] - 0.02, b[2] + 0.02, b[3] + 0.02], F.low, F.low + F.cap, 0.01);
}

function lintels(kit: Kit, walls: StationWall[], mats: { facade: THREE.Material; trim: THREE.Material }): void {
  const full = KAFE.building.full;
  const head = KAFE.awning.back;
  const fronts = walls.filter((w) => w.kind === "building" && w.height === "cut" && w.side === "bottom").sort((p, q) => p.box[0] - q.box[0]);
  for (let i = 0; i + 1 < fronts.length; i++) {
    const p = fronts[i].box;
    const q = fronts[i + 1].box;
    if (Math.abs(p[1] - q[1]) > 1e-6 || q[0] - p[2] > KAFE.front.bay * 2) continue;
    kit.box(mats.facade, [p[2], p[1], q[0], p[3]], head, full);
    kit.box(mats.trim, [p[2], p[1] - 0.02, q[0], p[3] + 0.02], full - KAFE.building.trim, full);
    kit.box(mats.trim, [p[2], p[1] - 0.03, q[0], p[3] + 0.03], head - 0.08, head);
    for (const x of [p[2], q[0]]) kit.box(mats.trim, [x - 0.05, p[1] - 0.03, x + 0.05, p[3] + 0.03], 0, head);
  }
}

function awning(kit: Kit, b: Box, stripe: THREE.Material, pale: THREE.Material, trim: THREE.Material): void {
  const A = KAFE.awning;
  const n = Math.max(2, Math.round((b[2] - b[0]) / A.stripe));
  const height = (k: number) => A.back - ((A.back - A.front) * k) / (A.steps - 1);
  const depth = (b[3] - b[1]) / A.steps;
  for (let i = 0; i < n; i++) {
    const x0 = b[0] + ((b[2] - b[0]) * i) / n;
    const x1 = b[0] + ((b[2] - b[0]) * (i + 1)) / n;
    const m = i % 2 ? pale : stripe;
    for (let k = 0; k < A.steps; k++) {
      const y0 = b[1] + depth * k;
      kit.box(m, [x0, y0, x1, y0 + depth], height(k), height(k) + A.slab);
      if (k > 0) kit.box(m, [x0, y0 - 0.02, x1, y0 + 0.02], height(k), height(k - 1) + A.slab);
    }
    kit.box(m, [x0, b[3] - 0.03, x1, b[3]], A.front - A.drop, A.front + A.slab);
  }
  kit.box(trim, [b[0], b[3] - 0.13, b[2], b[3] - 0.03], A.front - A.beam, A.front);
  for (const x of [b[0] + 0.03, b[2] - 0.03])
    for (let k = 0; k < A.steps; k++) kit.box(trim, [x - 0.03, b[1] + depth * k, x + 0.03, b[1] + depth * (k + 1)], height(k) - 0.06, height(k) + A.slab);
}

function strand(kit: Kit, b: Box, mats: { cord: THREE.Material; bulb: THREE.Material }): void {
  const L = KAFE.lights;
  const x = (b[0] + b[2]) / 2;
  const h0 = KAFE.awning.front - L.low;
  const h1 = KAFE.pole.h - L.high;
  const dz = b[3] - b[1];
  const dh = h1 - h0;
  const len = Math.hypot(dz, dh);
  const cord = new THREE.BoxGeometry(L.cord, L.cord, len);
  cord.rotateX(-Math.atan2(dh, dz));
  kit.add(mats.cord, cord, x, (h0 + h1) / 2, (b[1] + b[3]) / 2);
  const n = Math.max(2, Math.floor(len / L.step));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const z = b[1] + dz * t;
    const y = h0 + dh * t;
    kit.box(mats.cord, [x - 0.006, z - 0.006, x + 0.006, z + 0.006], y - L.hang, y);
    kit.box(mats.bulb, [x - L.bulb / 2, z - L.bulb / 2, x + L.bulb / 2, z + L.bulb / 2], y - L.hang - L.bulb, y - L.hang);
  }
}

export function buildStation(options: { reducedMotion?: boolean } = {}): StationScene {
  const still = options.reducedMotion ?? false;
  const group = new THREE.Group();
  group.name = "station";
  const kit = new Kit();
  const S = STATION;

  const deckMat = matte(T.deck);
  const deckSide = matte(T.deckSide);
  const edgeMat = matte(T.deckEdge);
  const hullGlow = glowing(T.hullLight);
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

  const farMats = { post: metallic(T.rib), base: matte(T.deckSide), rail: metallic(T.rib), glow: glowing(T.hullLight), glass: new THREE.MeshPhysicalMaterial({ color: T.glass, roughness: 0.05, metalness: 0, transparent: true, opacity: STATION.finish.glass, depthWrite: false, side: THREE.DoubleSide }) };
  const nearMats = { cut: matte(STRUCTURE.cut), strip: glowing(STRUCTURE.strip) };
  const bridgeGlass = farMats.glass;
  const facade = matte(T.kafe.facade);
  const facadeTrim = matte(T.kafe.facadeTrim);
  const glazing = farMats.glass;
  const signGlow = glowing(T.kafe.backlight);
  for (const w of station.walls) {
    if (w.kind === "far") far(kit, w, farMats);
    else if (w.kind === "near") near(kit, w, nearMats);
    else if (w.kind === "building" && w.height === "cut") {
      if (w.side === "partition") partition(kit, w, { facade, trim: facadeTrim });
      else storefront(kit, w, { facade, trim: facadeTrim, glass: glazing, sign: signGlow });
    } else if (w.kind === "building") {
      kit.box(facade, w.box, 0, KAFE.building.full);
      kit.box(facadeTrim, [w.box[0] - 0.02, w.box[1] - 0.02, w.box[2] + 0.02, w.box[3] + 0.02], KAFE.building.full - KAFE.building.trim, KAFE.building.full);
    }
  }
  lintels(kit, station.walls, { facade, trim: facadeTrim });
  const canopyPale = matte(T.kafe.linen);
  const canopyKit = new Kit();
  const canopyBoxes: Box[] = [];
  for (const f of station.features) {
    if (f.kind === "awning") {
      awning(canopyKit, f.box, matte((T.kafe as unknown as Record<string, string>)[f.name] ?? T.kafe.awningA), canopyPale, matte(T.kafe.facadeTrim));
      canopyBoxes.push(f.box);
    } else if (f.kind === "lights") strand(kit, f.box, { cord: matte(T.kafe.metal), bulb: glowing(T.kafe.candle) });
  }

  const br = station.airlock.bridge;
  const B = S.bridge;
  kit.box(deckSide, [br[0] - 0.12, br[1], br[2] + 0.12, br[3]], -0.42, -B.deck);
  kit.box(matte(T.paving), [br[0], br[1], br[2], br[3]], -B.deck, 0.004);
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
  const frameMat = metallic(STRUCTURE.frame);
  const doorGlow = glowing(T.hullLight);
  kit.bevel(frameMat, [door[0] - A.frame, door[1] - 0.04, door[0], door[3] + 0.04], 0, A.head, 0.01);
  kit.bevel(frameMat, [door[2], door[1] - 0.04, door[2] + A.frame, door[3] + 0.04], 0, A.head, 0.01);
  kit.bevel(matte(STRUCTURE.wall), [door[0] - A.frame, door[1], door[2] + A.frame, door[3]], A.head, A.lintel, 0.01);
  kit.bevel(frameMat, [door[0] - A.frame, door[1] - 0.05, door[2] + A.frame, door[3] + 0.05], A.head - 0.08, A.head, 0.01);
  kit.box(doorGlow, [door[0], door[1] - 0.055, door[2], door[1] - 0.045], A.head - 0.06, A.head - 0.03);
  const gateY = br[1];
  kit.bevel(frameMat, [br[0] - 0.14, gateY - 0.08, br[0], gateY + 0.08], 0, A.head, 0.01);
  kit.bevel(frameMat, [br[2], gateY - 0.08, br[2] + 0.14, gateY + 0.08], 0, A.head, 0.01);
  kit.bevel(frameMat, [br[0] - 0.14, gateY - 0.09, br[2] + 0.14, gateY + 0.09], A.head - 0.1, A.head, 0.01);
  kit.box(doorGlow, [br[0], gateY + 0.09, br[2], gateY + 0.1], A.head - 0.07, A.head - 0.04);

  const ribMat = metallic(T.rib);
  const ribDeep = metallic(T.ribDeep);
  const paneGlass = farMats.glass;
  const roofGlass = farMats.glass;
  for (const v of station.venues) if (v.kind === "pavilion") pavilion(kit, v, { rib: ribMat, ribDeep, glass: paneGlass, roof: roofGlass });


  const P = S.paving;
  const paved = paving([...station.plazas], [...station.paving].sort((p, q) => Math.max(q[2] - q[0], q[3] - q[1]) - Math.max(p[2] - p[0], p[3] - p[1])));
  const jointMat = matte(T.joint);
  for (const p of [...station.paving, ...station.plazas]) kit.box(jointMat, p, S.deck.top, P.top * 0.4);
  const statics: Static[] = [];
  for (const m of kit.meshes("station")) {
    const material = m.material as THREE.Material;
    if (material.name.startsWith("class:") && !material.transparent && m.geometry.attributes.color?.itemSize === 3) statics.push({ material, geometry: m.geometry, shadow: m.castShadow });
    else group.add(m);
  }
  const roofs = kit.fader();
  const pavilions = station.venues.filter((v) => v.kind === "pavilion");
  const roofAlpha = new Map(pavilions.map((v) => [v.id, 1]));
  let roofFocus: string | null = null;
  const fadeRoofs = (dt: number, actors: P[]) => {
    const k = still ? 1 : 1 - Math.exp(-S.fade.rate * Math.max(0, dt));
    let busy = false;
    for (const v of pavilions) {
      const inside = actors.some((p) => p.x > v.box[0] && p.x < v.box[2] && p.y > v.box[1] && p.y < v.box[3]);
      const want = inside || roofFocus === v.id ? S.fade.ghost : 1;
      const now = roofAlpha.get(v.id)!;
      const next = Math.abs(want - now) < 1e-3 ? want : now + (want - now) * k;
      roofAlpha.set(v.id, next);
      roofs.set(roofTag(v.id), next);
      busy ||= next !== want;
    }
    return busy;
  };
  const inlay: { box: Box; color: THREE.Color }[] = [];
  for (const d of station.details) {
    if (d.name in PATTERNS) continue;
    const n = Math.max(2, Math.round((d.box[2] - d.box[0]) / S.plaza.cell));
    const m = Math.max(2, Math.round((d.box[3] - d.box[1]) / S.plaza.cell));
    for (let i = 0; i < n; i++)
      for (let j = 0; j < m; j++) {
        const b: Box = [d.box[0] + ((d.box[2] - d.box[0]) * i) / n, d.box[1] + ((d.box[3] - d.box[1]) * j) / m, d.box[0] + ((d.box[2] - d.box[0]) * (i + 1)) / n, d.box[1] + ((d.box[3] - d.box[1]) * (j + 1)) / m];
        const ring = Math.min(i, j, n - 1 - i, m - 1 - j);
        const venue = Object.values(T.venues)[Math.floor((Math.atan2(j - (m - 1) / 2, i - (n - 1) / 2) / (Math.PI * 2) + 0.625) * 4) % 4];
        inlay.push({ box: b, color: new THREE.Color(ring === 0 ? T.inlayRim : ring === 1 ? venue : ring === 2 ? T.inlayRim : T.plaza) });
      }
  }
  const patterned: { box: Box; color: THREE.Color; lift: number }[] = [];
  for (const d of station.details) {
    const c = PATTERNS[d.name];
    if (!c) continue;
    const along = d.box[2] - d.box[0] >= d.box[3] - d.box[1];
    const len = along ? d.box[2] - d.box[0] : d.box[3] - d.box[1];
    const n = Math.max(1, Math.round(len / 0.45));
    for (let i = 0; i < n; i++) {
      const a0 = (len * i) / n;
      const a1 = (len * (i + 1)) / n;
      const b: Box = along ? [d.box[0] + a0, d.box[1], d.box[0] + a1, d.box[3]] : [d.box[0], d.box[1] + a0, d.box[2], d.box[1] + a1];
      patterned.push({ box: b, color: shade(c, i % 2 ? 0.04 : -0.03), lift: S.plaza.inlay * 2 });
    }
  }
  for (const f of station.features) {
    if (f.kind === "frame") frameTiles(f.box, FRAMES[f.name], patterned, S.plaza.inlay * 3);
    if (f.kind !== "floor") continue;
    const c = T.kafe.floor[f.name as keyof typeof T.kafe.floor] ?? T.kafe.floor.kafe;
    for (const t of tiles([f.box], 0.6)) patterned.push({ box: t.box, color: shade(c, (t.i + t.j) % 2 ? 0.03 : -0.02), lift: S.plaza.inlay });
  }
  const stone: Tile[] = [...paved, ...inlay.map((t) => ({ ...t, lift: S.plaza.inlay })), ...patterned].map((t) => ({ ...t, top: P.top, gap: P.gap }));

  const grounds: { box: Box; color: THREE.Color }[] = [];
  const groundTile: Record<string, { tile: number; a: string; b: string; vary: number }> = {
    street: { tile: 0.45, a: T.cobble, b: T.cobbleDeep, vary: 0.05 },
    pavilion: { tile: 1.2, a: T.turf, b: T.turfDeep, vary: 0.03 },
    beach: { tile: 1.5, a: T.sand, b: T.sandDeep, vary: 0.025 },
    garden: { tile: 0.6, a: T.gravel, b: T.gravelDeep, vary: 0.04 },
  };
  for (const v of station.venues) {
    const g = groundTile[v.kind];
    const kind = v.id === "kamp" ? { ...g, a: T.forest, b: T.forestNeedle } : g;
    for (const t of tiles([v.box], kind.tile)) grounds.push({ box: t.box, color: shade(hashed(t.i * 3, t.j * 7) < 0.5 ? kind.a : kind.b, (hashed(t.i, t.j) - 0.5) * kind.vary) });
  }
  group.add(tileMesh("station.floor", [...stone, ...grounds.map((t) => ({ ...t, top: S.ground.top, gap: S.ground.gap }))], STATION.finish.tile));

  const leafMat = new THREE.MeshPhysicalMaterial({ color: T.glass, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.38, depthWrite: false });
  const leafFrame = std(STRUCTURE.frame, 0.35, { metalness: 0.25 });
  const specs: { a: number; b: number; y: number; head: number; dir: 1 | -1 }[] = [];
  for (const [x0, x1, y, head] of [
    [door[0], door[2], door[1] - 0.06, A.head - 0.08],
    [br[0], br[2], gateY, A.head - 0.1],
  ] as const) {
    const mid = (x0 + x1) / 2;
    specs.push({ a: x0, b: mid, y, head, dir: -1 }, { a: mid, b: x1, y, head, dir: 1 });
  }
  const unitFrame = mergeGeometries(
    [
      [1, 0.05, 0, 0.975],
      [1, 0.05, 0, 0.025],
      [0.04, 1, -0.48, 0.5],
      [0.04, 1, 0.48, 0.5],
    ].map(([fw, fh, fx, fy]) => new THREE.BoxGeometry(fw, fh, A.leaf).translate(fx, fy, 0)),
    false,
  )!;
  const panes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, A.leaf * 0.5).translate(0, 0.5, 0), leafMat, specs.length);
  const frames = new THREE.InstancedMesh(unitFrame, leafFrame, specs.length);
  panes.name = "station.door.glass";
  frames.name = "station.door.frame";
  frames.castShadow = true;
  frames.receiveShadow = true;
  group.add(panes, frames);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const place = (k: number, x: number) => {
    const sp = specs[k];
    const w = sp.b - sp.a;
    frames.setMatrixAt(k, m4.compose(new THREE.Vector3(x, 0, sp.y), q, new THREE.Vector3(w, sp.head, 1)));
    panes.setMatrixAt(k, m4.compose(new THREE.Vector3(x, 0.03, sp.y), q, new THREE.Vector3(w - 0.04, sp.head - 0.06, 1)));
  };
  specs.forEach((sp, k) => place(k, (sp.a + sp.b) / 2));
  const settle = () => {
    frames.instanceMatrix.needsUpdate = true;
    panes.instanceMatrix.needsUpdate = true;
    frames.computeBoundingSphere();
    panes.computeBoundingSphere();
  };
  settle();
  const canopy = new THREE.Group();
  canopy.name = "station.awning";
  for (const m of canopyKit.meshes(canopy.name)) {
    m.material = (m.material as THREE.Material).clone();
    canopy.add(m);
  }
  group.add(canopy);
  const canopyMeshMats = canopy.children.map((c) => (c as THREE.Mesh).material as THREE.MeshStandardMaterial);
  let canopyFade = 1;
  const hides = (c: Box, actors: P[]) =>
    actors.some((p) =>
      BODY_HEIGHTS.some((h) => {
        const lift = KAFE.awning.front - h;
        const x = p.x + lift * ISO.x / ISO.y;
        const z = p.y + lift * ISO.z / ISO.y;
        return x > c[0] - KAFE.fade.margin && x < c[2] + KAFE.fade.margin && z > c[1] - KAFE.fade.margin && z < c[3] + KAFE.fade.margin + (KAFE.awning.back - KAFE.awning.front);
      }),
    );
  const fadeCanopies = (dt: number, actors: P[]) => {
    const want = canopyBoxes.some((c) => hides(c, actors)) ? KAFE.fade.ghost : 1;
    const k = still ? 1 : 1 - Math.exp(-KAFE.fade.rate * Math.max(0, dt));
    canopyFade = Math.abs(want - canopyFade) < 1e-3 ? want : canopyFade + (want - canopyFade) * k;
    const ghost = canopyFade < 0.999;
    for (const m of canopyMeshMats) {
      if (m.transparent !== ghost) {
        m.transparent = ghost;
        m.depthWrite = !ghost;
        m.needsUpdate = true;
      }
      m.opacity = canopyFade;
    }
    for (const o of canopy.children) o.castShadow = !ghost;
    return canopyFade !== want;
  };
  let fading = false;
  let roofing = false;
  const service = buildService({ reducedMotion: still });
  group.add(service.group);
  const works = buildWorks();
  group.add(works.group);
  let hanging = false;
  const doors = [
    { center: { x: (door[0] + door[2]) / 2, y: door[3] }, leaves: [0, 1] },
    { center: { x: (br[0] + br[2]) / 2, y: gateY }, leaves: [2, 3] },
  ];
  const open = doors.map(() => 0);
  const moving = doors.map(() => false);

  return {
    group,
    update(time, dt, actors) {
      doors.forEach((d, k) => {
        const want = actors.some((p) => Math.hypot(p.x - d.center.x, p.y - d.center.y) < A.trigger) ? 1 : 0;
        moving[k] = want !== open[k];
        const step = 1 - Math.exp(-A.rate * Math.max(0, dt));
        open[k] = still ? want : open[k] + (want - open[k]) * step;
        if (Math.abs(want - open[k]) < 1e-3) open[k] = want;
        const e = open[k] * open[k] * (3 - 2 * open[k]);
        for (const i of d.leaves) {
          const sp = specs[i];
          place(i, (sp.a + sp.b) / 2 + sp.dir * (sp.b - sp.a) * 0.92 * e);
        }
      });
      settle();
      service.update(dt, actors);
      hanging = works.update(time);
      fading = fadeCanopies(dt, actors);
      roofing = fadeRoofs(dt, actors);
    },
    doorOpen: () => [...open],
    setDetail: (on) => {
      service.group.visible = on;
    },
    showWorks: (urls) => works.show(urls),
    focus: (id) => {
      roofFocus = id;
    },
    moving: (seen) => fading || roofing || hanging || works.pending() || service.busy() || doors.some((d, k) => moving[k] && seen(new THREE.Sphere(new THREE.Vector3(d.center.x, 1.2, d.center.y), 1.6))),
    service: () => service.probe(),
    statics,
  };
}
