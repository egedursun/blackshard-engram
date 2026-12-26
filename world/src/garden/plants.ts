import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { G } from "../items/kit";
import { TONES } from "../scene/theme";
import { plantInfo, TOP } from "./catalog";
import * as Facet from "../items/facet";

const T = TONES.greenhouse;

export const GROWTH = [0.22, 0.52, 0.86, 1];
export const WILT = { droop: [0, 0.55, 1], sag: 0.12, tilt: 0.85, fallen: 4 };
export const DETAIL = { side: 4, turn: Math.PI / 4, corner: Math.SQRT2, leaf: [4, 2] as [number, number], fruit: 0.3, hoop: 0.12, arch: 0.08, step: [0.65, 0.85] as [number, number] };

export type Bed = { rx: number; rz: number };

export type Part = { geo: THREE.BufferGeometry; m: THREE.Matrix4; color: THREE.Color; gloss: boolean };

type V = [number, number, number];

const geos = new Map<string, THREE.BufferGeometry>();

function geo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geos.get(key);
  if (!g) {
    const made = make();
    g = made.index ? made.toNonIndexed() : made;
    g.deleteAttribute("uv");
    g.computeVertexNormals();
    geos.set(key, g);
  }
  return g;
}

function prism(top: number, bottom: number, h: number): THREE.BufferGeometry {
  return Facet.cylinder(top * DETAIL.corner, bottom * DETAIL.corner, h, DETAIL.side, 1).rotateY(DETAIL.turn);
}

function bars(list: [number, number, number, number, number, number][]): THREE.BufferGeometry {
  return mergeGeometries(list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed()), false)!;
}

function squareHoop(): THREE.BufferGeometry {
  const t = DETAIL.hoop;
  return bars([
    [2 + t, t, t, 0, 1, 0],
    [2 + t, t, t, 0, -1, 0],
    [t, 2 - t, t, 1, 0, 0],
    [t, 2 - t, t, -1, 0, 0],
  ]);
}

function steppedArch(): THREE.BufferGeometry {
  const t = DETAIL.arch;
  const [a, b] = DETAIL.step;
  const top = Math.max(t, 1 - b);
  const inner = 1 - t;
  const stepLo = a - t;
  const stepH = 1 - top - stepLo + t;
  return bars([
    [t, a, t, 1, a / 2, 0],
    [t, a, t, -1, a / 2, 0],
    [t, stepH, t, inner, stepLo + stepH / 2, 0],
    [t, stepH, t, -inner, stepLo + stepH / 2, 0],
    [2 * inner + t, top, t, 0, 1 - top / 2, 0],
  ]);
}

const LEAF = () => geo("leaf", () => Facet.stone(1, DETAIL.leaf[0], DETAIL.leaf[1]));
const BALL = () => geo("ball", () => G.bev(2, 2, 2, DETAIL.fruit).clone());
const ROD = () => geo("rod", () => prism(1, 1, 1).translate(0, 0.5, 0));
const CONE = () => geo("cone", () => Facet.cone(DETAIL.corner, 1, DETAIL.side, 1).rotateY(DETAIL.turn).translate(0, 0.5, 0));
const DISC = () => geo("disc", () => prism(1, 1, 1));
const RIB = () => geo("rib", () => prism(1, 1, 1).translate(0, 0.5, 0));
const HOOP = () => geo("hoop", squareHoop);
const ARCH = () => geo("arch", steppedArch);

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export class Builder {
  parts: Part[] = [];
  readonly droop: number;
  constructor(
    readonly stage: number,
    readonly wilt: number,
    readonly seed: number,
  ) {
    this.droop = WILT.droop[Math.max(0, Math.min(2, wilt))];
  }
  get g(): number {
    return GROWTH[Math.max(0, Math.min(TOP, this.stage))] * (1 - WILT.sag * this.droop);
  }
  rnd(k: number): number {
    return hash(this.seed * 31 + k * 7.13);
  }
  tone(hex: string, leafy = true): THREE.Color {
    const c = new THREE.Color(hex);
    if (!leafy || this.droop <= 0) return c;
    const to = new THREE.Color(this.droop > 0.6 ? T.wilt : T.droop);
    return c.lerp(to, this.droop > 0.6 ? 0.72 : 0.5);
  }
  add(g: THREE.BufferGeometry, at: V, rot: V, scale: V, color: THREE.Color | string, gloss = false): void {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2], "YXZ"));
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...at), q, new THREE.Vector3(...scale));
    this.parts.push({ geo: g, m, color: typeof color === "string" ? new THREE.Color(color) : color, gloss });
  }
  stem(a: V, b: V, r: number, color: string = T.stem, leafy = true): void {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = d.length();
    if (len < 1e-4) return;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...a), q, new THREE.Vector3(r, len, r));
    this.parts.push({ geo: ROD(), m, color: this.tone(color, leafy), gloss: false });
  }
  leaf(at: V, yaw: number, pitch: number, len: number, wid: number, color: string = T.leaf, gloss = false): void {
    const p = pitch - this.droop * WILT.tilt;
    const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(p), Math.sin(p), Math.cos(yaw) * Math.cos(p));
    const c: V = [at[0] + dir.x * len * 0.5, at[1] + dir.y * len * 0.5, at[2] + dir.z * len * 0.5];
    this.add(LEAF(), c, [-p, yaw, 0], [wid * 0.5, Math.max(0.004, wid * 0.08), len * 0.5], this.tone(color), gloss);
  }
  ball(at: V, r: number, color: string, gloss = true, squash: V = [1, 1, 1]): void {
    this.add(BALL(), at, [0, 0, 0], [r * squash[0], r * squash[1], r * squash[2]], color, gloss);
  }
  cone(at: V, r: number, h: number, color: string, rot: V = [0, 0, 0], gloss = false): void {
    this.add(CONE(), at, rot, [r, h, r], color, gloss);
  }
  disc(at: V, r: number, h: number, color: string, rot: V = [0, 0, 0]): void {
    this.add(DISC(), at, rot, [r, h, r], color, false);
  }
  petal(at: V, rot: V, scale: V, color: string, gloss = false): void {
    this.add(LEAF(), at, rot, scale, color, gloss);
  }
  hoop(at: V, rot: V, scale: V, color: string): void {
    this.add(HOOP(), at, rot, scale, color, false);
  }
  arch(at: V, rot: V, scale: V, color: string): void {
    this.add(ARCH(), at, rot, scale, color, false);
  }
  rib(at: V, r: number, h: number, color: string, rot: V = [0, 0, 0], squash = 1): void {
    this.add(RIB(), at, rot, [r * squash, h, r], color, false);
  }
  fallen(b: Bed, n: number): void {
    if (this.droop < 0.6) return;
    for (let k = 0; k < n; k++) {
      const x = (this.rnd(400 + k) - 0.5) * b.rx * 1.6;
      const z = (this.rnd(410 + k) - 0.5) * b.rz * 1.6;
      this.add(LEAF(), [x, 0.006, z], [0, this.rnd(420 + k) * 6, 0], [0.025, 0.003, 0.04], k % 2 ? T.brown : T.wilt);
    }
  }
}

function sprout(b: Builder, x: number, z: number, h: number, seed: number, color: string = T.leafLight): void {
  b.stem([x, 0, z], [x, h, z], 0.004);
  for (let k = 0; k < 2; k++) b.leaf([x, h, z], seed + k * Math.PI, 0.35, 0.05, 0.03, color);
}

function seedlings(b: Builder, bed: Bed, cols: number, rows: number, color?: string): void {
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      const x = cols === 1 ? 0 : -bed.rx * 0.7 + (bed.rx * 1.4 * i) / (cols - 1);
      const z = rows === 1 ? 0 : -bed.rz * 0.55 + (bed.rz * 1.1 * j) / (rows - 1);
      sprout(b, x, z, 0.04 + 0.03 * b.rnd(i * 5 + j), b.rnd(i + j * 3) * 6, color);
    }
}

function grid(bed: Bed, cols: number, rows: number, fill = 0.72): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++)
      out.push([cols === 1 ? 0 : -bed.rx * fill + (2 * bed.rx * fill * i) / (cols - 1), rows === 1 ? 0 : -bed.rz * fill + (2 * bed.rz * fill * j) / (rows - 1)]);
  return out;
}

function tomato(b: Builder, bed: Bed): void {
  const canes = [-bed.rx * 0.62, 0, bed.rx * 0.62];
  canes.forEach((x, n) => {
    b.stem([x, 0, -0.04], [x, 0.98, -0.04], 0.008, T.cane, false);
    b.stem([x + 0.06, 0, 0.03], [x + 0.02, 0.96, -0.03], 0.006, T.cane, false);
    if (b.stage === 0) {
      sprout(b, x, 0.03, 0.09, n * 2, T.leaf);
      sprout(b, x + 0.05, -0.02, 0.07, n * 2 + 1, T.leaf);
      return;
    }
    const h = 0.95 * b.g;
    const pts: V[] = [];
    const segs = 6;
    for (let k = 0; k <= segs; k++) pts.push([x + 0.025 * Math.sin(k * 1.7 + n), (h * k) / segs, 0.015 * Math.cos(k * 1.3)]);
    for (let k = 0; k < segs; k++) b.stem(pts[k], pts[k + 1], 0.011 * (1 - k / (segs + 2)));
    for (let k = 1; k < segs; k += 2) b.stem([x - 0.012, pts[k][1], -0.03], [x + 0.012, pts[k][1] + 0.004, -0.03], 0.005, T.twine, false);
    const n2 = Math.round(7 + 13 * b.g);
    for (let k = 0; k < n2; k++) {
      const y = 0.08 + (h - 0.08) * (k / n2);
      const yaw = k * 2.4 + n;
      const base: V = [x, y, 0];
      const len = 0.15 + 0.08 * b.g;
      b.stem(base, [x + Math.sin(yaw) * len * 0.7, y + 0.03, Math.cos(yaw) * len * 0.7], 0.004);
      for (let l = 0; l < 4; l++) b.leaf([x + Math.sin(yaw) * len * (0.25 + l * 0.2), y + 0.02, Math.cos(yaw) * len * (0.25 + l * 0.2)], yaw + (l % 2 ? 0.7 : -0.7), 0.15, 0.1, 0.062, l % 2 ? T.leaf : T.leafDeep);
    }
    if (b.stage >= 2) {
      const clusters = b.stage === TOP ? 4 : 3;
      for (let c = 0; c < clusters; c++) {
        const y = 0.28 + (h - 0.4) * (c / clusters);
        const yaw = c * 1.9 + n * 0.8 + 0.4;
        for (let f = 0; f < 3; f++) {
          const ripe = b.stage === TOP && (c + f) % 4 !== 3;
          const r = ripe ? 0.034 : 0.024;
          const at: V = [x + Math.sin(yaw + f * 0.5) * 0.08, y - f * 0.035, Math.cos(yaw + f * 0.5) * 0.08 + 0.02];
          b.ball(at, r, ripe ? T.tomato : T.tomatoGreen, true, [1, 0.88, 1]);
          b.cone([at[0], at[1] + r * 0.8, at[2]], r * 0.5, 0.01, T.leafDeep);
        }
      }
    }
  });
  b.fallen(bed, WILT.fallen);
}

function strawberry(b: Builder, bed: Bed): void {
  const spots = grid(bed, 4, 2, 0.7);
  if (b.stage === 0) return seedlings(b, bed, 4, 2);
  spots.forEach(([x, z], n) => {
    const leaves = Math.round(5 + 5 * b.g);
    const reach = 0.1 + 0.09 * b.g;
    for (let k = 0; k < leaves; k++) {
      const yaw = (k / leaves) * Math.PI * 2 + n;
      const tip: V = [x + Math.sin(yaw) * reach * 0.45, 0.05 + 0.1 * b.g * (0.7 + 0.5 * b.rnd(k + n * 9)), z + Math.cos(yaw) * reach * 0.45];
      b.stem([x, 0, z], tip, 0.003);
      for (let l = -1; l <= 1; l++) b.leaf(tip, yaw + l * 0.75, 0.75 - 0.25 * Math.abs(l), 0.065 + 0.025 * b.g, 0.055, l === 0 ? T.leafDeep : T.leaf, true);
    }
    if (b.stage >= 2) {
      const fl = b.stage === TOP ? 1 : 2;
      for (let f = 0; f < fl; f++) {
        const yaw = n * 1.3 + f * 2.2;
        const at: V = [x + Math.sin(yaw) * reach * 0.45, 0.1 + 0.05 * b.g, z + Math.cos(yaw) * reach * 0.45];
        for (let p = 0; p < 5; p++) b.ball([at[0] + Math.sin(p * 1.257) * 0.012, at[1], at[2] + Math.cos(p * 1.257) * 0.012], 0.01, T.strawberryWhite, false, [1, 0.35, 1]);
        b.ball([at[0], at[1] + 0.003, at[2]], 0.006, T.seed, false);
      }
    }
    if (b.stage === TOP) {
      for (let f = 0; f < 3; f++) {
        const yaw = n * 0.9 + f * 2.1 + 0.6;
        const at: V = [x + Math.sin(yaw) * (reach + 0.02), 0.04, z + Math.cos(yaw) * (reach + 0.02)];
        b.stem([x, 0.06, z], [at[0], at[1] + 0.03, at[2]], 0.002);
        b.cone([at[0], at[1] + 0.022, at[2]], 0.018, -0.04, T.strawberry, [0, 0, 0], true);
        b.cone([at[0], at[1] + 0.02, at[2]], 0.016, 0.006, T.leafDeep);
      }
    }
  });
  b.fallen(bed, WILT.fallen);
}

function pepper(b: Builder, bed: Bed): void {
  const spots: [number, number][] = [[-bed.rx * 0.62, -bed.rz * 0.1], [0, bed.rz * 0.15], [bed.rx * 0.62, -bed.rz * 0.1]];
  if (b.stage === 0) return seedlings(b, bed, 4, 2, T.leaf);
  spots.forEach(([x, z], n) => {
    const h = 0.62 * b.g;
    b.stem([x, 0, z], [x, h * 0.55, z], 0.01);
    const branches = 7;
    for (let k = 0; k < branches; k++) {
      const yaw = (k / branches) * Math.PI * 2 + n;
      const tip: V = [x + Math.sin(yaw) * 0.16 * b.g, h * (0.7 + 0.3 * b.rnd(k + n)), z + Math.cos(yaw) * 0.16 * b.g];
      b.stem([x, h * 0.45, z], tip, 0.006);
      for (let l = 0; l < 8; l++) b.leaf([tip[0] + Math.sin(yaw + l) * 0.04, tip[1] - l * 0.04, tip[2] + Math.cos(yaw + l) * 0.04], yaw + l * 1.6, 0.3, 0.13, 0.07, l % 2 ? T.leaf : T.leafDeep, true);
    }
    if (b.stage >= 2) {
      const count = b.stage === TOP ? 5 : 3;
      for (let f = 0; f < count; f++) {
        const yaw = f * 1.25 + n * 0.7;
        const at: V = [x + Math.sin(yaw) * 0.1, h * 0.55 - (f % 2) * 0.05, z + Math.cos(yaw) * 0.1 + 0.02];
        const ripe = b.stage === TOP && f % 3 !== 2;
        b.cone([at[0], at[1], at[2]], ripe ? 0.022 : 0.016, ripe ? -0.1 : -0.07, ripe ? T.pepper : T.pepperGreen, [0.15, yaw, 0], true);
        b.stem([at[0], at[1], at[2]], [at[0], at[1] + 0.025, at[2]], 0.004);
      }
    }
  });
  b.fallen(bed, WILT.fallen);
}

function lettuce(b: Builder, bed: Bed): void {
  if (b.stage === 0) return seedlings(b, bed, 4, 2, T.lettuce);
  grid(bed, 4, 2, 0.72).forEach(([x, z], n) => {
    const r = 0.06 + 0.11 * b.g;
    const rings = b.stage >= 2 ? 3 : 2;
    for (let ring = 0; ring < rings; ring++) {
      const count = 5 + ring;
      for (let k = 0; k < count; k++) {
        const yaw = (k / count) * Math.PI * 2 + ring * 0.5 + n;
        const len = r * (1.15 - ring * 0.25);
        b.leaf([x, 0.01 + ring * 0.025, z], yaw, 0.55 + ring * 0.35, len, len * 0.95, ring === rings - 1 ? T.lettuce : T.lettuceDeep);
      }
    }
    if (b.stage === TOP && n % 3 === 1) {
      b.stem([x, 0.04, z], [x, 0.34, z], 0.006);
      for (let f = 0; f < 6; f++) b.ball([x + Math.sin(f * 2.3) * 0.03, 0.26 + f * 0.016, z + Math.cos(f * 2.3) * 0.03], 0.008, T.seed, false);
    }
  });
  b.fallen(bed, WILT.fallen);
}

function herb(b: Builder, bed: Bed, leafColor: string, deep: string, flower: string, size: number): void {
  if (b.stage === 0) return seedlings(b, bed, 4, 2, leafColor);
  const clumps: [number, number][] = [[-bed.rx * 0.66, -bed.rz * 0.2], [-bed.rx * 0.22, bed.rz * 0.25], [bed.rx * 0.22, -bed.rz * 0.2], [bed.rx * 0.66, bed.rz * 0.2]];
  clumps.forEach(([x, z], n) => {
    const stems = Math.round(6 + 9 * b.g);
    const h = (0.1 + 0.26 * b.g) * size;
    for (let k = 0; k < stems; k++) {
      const yaw = (k / stems) * Math.PI * 2 + n * 0.7;
      const out = 0.03 + 0.08 * b.g * b.rnd(k + n * 11);
      const top: V = [x + Math.sin(yaw) * out, h * (0.75 + 0.3 * b.rnd(k * 3 + n)), z + Math.cos(yaw) * out];
      b.stem([x + Math.sin(yaw) * 0.01, 0, z + Math.cos(yaw) * 0.01], top, 0.003);
      const pairs = 3;
      for (let p = 0; p < pairs; p++) {
        const at: V = [x + (top[0] - x) * (0.45 + p * 0.2), top[1] * (0.45 + p * 0.2), z + (top[2] - z) * (0.45 + p * 0.2)];
        b.leaf(at, yaw + Math.PI / 2 + p, 0.25, 0.045 * size, 0.034 * size, p % 2 ? leafColor : deep, true);
        b.leaf(at, yaw - Math.PI / 2 + p, 0.25, 0.045 * size, 0.034 * size, p % 2 ? deep : leafColor, true);
      }
      if (b.stage === TOP && k % 2 === 0) for (let f = 0; f < 4; f++) b.ball([top[0], top[1] + 0.012 + f * 0.014, top[2]], 0.008 - f * 0.001, flower, false, [1, 0.8, 1]);
    }
  });
  b.fallen(bed, WILT.fallen);
}

function tulip(b: Builder, bed: Bed): void {
  const colors = [T.tulipRed, T.tulipYellow, T.tulipPink];
  if (b.stage === 0) return seedlings(b, bed, 5, 2, T.leafSilver);
  grid(bed, 5, 3, 0.76).forEach(([x, z], n) => {
    const h = 0.08 + 0.32 * b.g;
    for (let l = 0; l < 2; l++) b.leaf([x, 0, z], n + l * Math.PI, 1.05, 0.12 + 0.1 * b.g, 0.045, T.leafSilver);
    b.stem([x, 0, z], [x, h, z], 0.005);
    if (b.stage >= 2) {
      const c = colors[n % colors.length];
      const open = b.stage === TOP;
      if (!open) b.ball([x, h + 0.025, z], 0.02, new THREE.Color(c).lerp(new THREE.Color(T.leaf), 0.45).getStyle() as string, false, [1, 1.5, 1]);
      else
        for (let p = 0; p < 6; p++) {
          const yaw = (p / 6) * Math.PI * 2 + n;
          b.add(LEAF(), [x + Math.sin(yaw) * 0.014, h + 0.03, z + Math.cos(yaw) * 0.014], [-1.25, yaw, 0], [0.018, 0.006, 0.03], c, true);
        }
    }
  });
  b.fallen(bed, WILT.fallen);
}

function sunflower(b: Builder, bed: Bed): void {
  if (b.stage === 0) return seedlings(b, bed, 3, 1, T.leaf);
  [-bed.rx * 0.6, 0, bed.rx * 0.6].forEach((x, n) => {
    const h = (1.08 + 0.1 * b.rnd(n)) * b.g;
    const lean = 0.03 * (n - 1);
    b.stem([x, 0, 0], [x + lean, h, 0.02], 0.014);
    const leaves = Math.round(3 + 6 * b.g);
    for (let k = 0; k < leaves; k++) {
      const y = 0.12 + (h - 0.25) * (k / leaves);
      const yaw = k * 2.2 + n;
      b.leaf([x + lean * (y / h), y, 0.02 * (y / h)], yaw, 0.1, 0.16 + 0.05 * (1 - k / leaves), 0.13, k % 2 ? T.leaf : T.leafDeep);
    }
    const head: V = [x + lean, h, 0.06];
    if (b.stage === 2) b.ball(head, 0.05, T.leafDeep, false, [1, 0.7, 1]);
    if (b.stage === TOP) {
      const tilt = -0.35 - b.droop * 0.6;
      b.disc(head, 0.075, 0.03, T.sunDisc, [Math.PI / 2 + tilt, 0, 0]);
      for (let p = 0; p < 16; p++) {
        const a = (p / 16) * Math.PI * 2;
        const local = new THREE.Vector3(Math.cos(a) * 0.105, Math.sin(a) * 0.105, 0).applyEuler(new THREE.Euler(tilt, 0, 0));
        b.add(LEAF(), [head[0] + local.x, head[1] + local.y, head[2] + local.z + 0.012], [tilt, 0, a + Math.PI / 2], [0.016, 0.042, 0.004], T.sunPetal);
      }
    }
  });
  b.fallen(bed, WILT.fallen);
}

function lemon(b: Builder, pot: Bed): void {
  if (b.stage === 0) {
    b.stem([0, 0, 0], [0, 0.16, 0], 0.006, T.cedarDeep, false);
    for (let k = 0; k < 4; k++) b.leaf([0, 0.1 + k * 0.02, 0], k * 1.6, 0.3, 0.06, 0.035, T.leafDeep, true);
    return;
  }
  const trunk = 0.25 + 0.4 * b.g;
  b.stem([0, 0, 0], [0.01, trunk, 0], 0.025, T.cedarDeep, false);
  const r = 0.12 + 0.28 * b.g;
  const cy = trunk + r * 0.75;
  const leaves = Math.round(30 + 60 * b.g);
  for (let k = 0; k < leaves; k++) {
    const u = b.rnd(k * 2 + 1) * 2 - 1;
    const a = b.rnd(k * 2 + 2) * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    const at: V = [Math.cos(a) * s * r, cy + u * r * 0.85, Math.sin(a) * s * r];
    b.leaf(at, a + Math.PI / 2, 0.3 * u, 0.07, 0.04, k % 3 ? T.leafDeep : T.leaf, true);
  }
  for (let k = 0; k < 4; k++) {
    const a = k * 1.57 + 0.4;
    b.stem([0.01, trunk * 0.9, 0], [Math.cos(a) * r * 0.6, cy, Math.sin(a) * r * 0.6], 0.01, T.cedarDeep, false);
  }
  if (b.stage >= 2) {
    const n = b.stage === TOP ? 9 : 6;
    for (let k = 0; k < n; k++) {
      const a = k * 2.39 + 0.3;
      const u = -0.45 + 0.9 * b.rnd(k + 50);
      const s = Math.sqrt(1 - u * u);
      const at: V = [Math.cos(a) * s * r * 1.02, cy + u * r * 0.8, Math.sin(a) * s * r * 1.02];
      if (b.stage === TOP && k % 3 !== 2) b.ball(at, 0.034, T.lemon, true, [1, 1.3, 1]);
      else for (let p = 0; p < 5; p++) b.ball([at[0] + Math.sin(p * 1.26) * 0.009, at[1], at[2] + Math.cos(p * 1.26) * 0.009], 0.008, T.blossom, false, [1, 0.4, 1]);
    }
  }
  b.fallen(pot, 3);
}

function rose(b: Builder, pot: Bed): void {
  if (b.stage === 0) {
    for (let k = 0; k < 2; k++) sprout(b, (k - 0.5) * 0.06, 0, 0.08, k * 2, T.leafDeep);
    return;
  }
  const h = 0.2 + 0.42 * b.g;
  const canes = 5;
  const tips: V[] = [];
  for (let k = 0; k < canes; k++) {
    const yaw = (k / canes) * Math.PI * 2;
    const tip: V = [Math.sin(yaw) * 0.12 * b.g, h * (0.8 + 0.25 * b.rnd(k)), Math.cos(yaw) * 0.12 * b.g];
    tips.push(tip);
    b.stem([0, 0, 0], tip, 0.006, T.leafDeep);
    for (let l = 0; l < 4; l++) {
      const at: V = [tip[0] * (0.35 + l * 0.18), tip[1] * (0.35 + l * 0.18), tip[2] * (0.35 + l * 0.18)];
      for (let q = -1; q <= 1; q++) b.leaf(at, yaw + l * 1.4 + q * 0.6, 0.15, 0.045, 0.03, q ? T.leafDeep : T.leaf, true);
    }
  }
  if (b.stage >= 2) {
    tips.forEach((tip, k) => {
      if (b.stage === 2) {
        b.ball([tip[0], tip[1] + 0.02, tip[2]], 0.016, T.roseDeep, false, [1, 1.4, 1]);
        return;
      }
      const c = k % 3 === 2 ? T.roseDeep : T.rose;
      for (let layer = 0; layer < 3; layer++) {
        const count = 5 - layer;
        for (let p = 0; p < count; p++) {
          const yaw = (p / count) * Math.PI * 2 + layer * 0.6;
          const out = 0.024 - layer * 0.008;
          b.add(LEAF(), [tip[0] + Math.sin(yaw) * out, tip[1] + 0.02 + layer * 0.008, tip[2] + Math.cos(yaw) * out], [-0.9 - layer * 0.35, yaw, 0], [0.018 - layer * 0.003, 0.006, 0.022 - layer * 0.004], c, true);
        }
      }
      b.ball([tip[0], tip[1] + 0.034, tip[2]], 0.01, T.roseDeep, true);
    });
  }
  b.fallen(pot, 3);
}

function orchid(b: Builder): void {
  const leaves = b.stage === 0 ? 2 : 3 + Math.min(2, b.stage);
  for (let k = 0; k < leaves; k++) {
    const yaw = (k / leaves) * Math.PI * 2 + 0.3;
    b.leaf([0, 0.01, 0], yaw, 0.35, 0.08 + 0.1 * b.g, 0.07, k % 2 ? T.leafDeep : T.leaf, true);
  }
  for (let r = 0; r < 3; r++) b.stem([0, 0.02, 0], [Math.sin(r * 2.1) * 0.08, -0.01, Math.cos(r * 2.1) * 0.08], 0.004, T.leafSilver, false);
  if (b.stage < 2) return;
  const h = 0.42 * b.g;
  b.stem([0.01, 0, -0.02], [0.01, h, -0.02], 0.003, T.cane, false);
  const arc: V[] = [];
  for (let k = 0; k <= 6; k++) {
    const u = k / 6;
    arc.push([0.01 + u * 0.16, h * (0.7 + 0.35 * Math.sin(u * 2.4)), -0.02 + u * 0.06]);
  }
  for (let k = 0; k < 6; k++) b.stem(arc[k], arc[k + 1], 0.003, T.stem);
  const n = b.stage === TOP ? 6 : 4;
  for (let k = 0; k < n; k++) {
    const at = arc[Math.min(6, 2 + Math.floor((k * 4) / n))];
    const p: V = [at[0] + 0.01 * k, at[1] - 0.025 - 0.005 * k, at[2] + 0.02];
    if (b.stage < TOP) {
      b.ball(p, 0.012, T.orchid, false);
      continue;
    }
    for (let q = 0; q < 5; q++) {
      const a = (q / 5) * Math.PI * 2;
      b.add(LEAF(), [p[0] + Math.cos(a) * 0.018, p[1] + Math.sin(a) * 0.018, p[2]], [0, 0, a], [0.02, 0.014, 0.004], T.orchid, true);
    }
    b.ball([p[0], p[1] - 0.008, p[2] + 0.008], 0.009, T.orchidLip, true, [1, 0.8, 1]);
  }
}

function cactus(b: Builder): void {
  const shrink = 1 - 0.1 * b.droop;
  const tone = b.tone(T.cactus).getStyle();
  const deep = b.tone(T.cactusDeep).getStyle();
  const g = Math.max(0.3, b.g);
  const lean = 0.12 * b.droop;
  b.rib([-0.06, 0, 0.0], 0.045 * shrink, 0.28 * g, tone, [lean, 0, 0], 1);
  for (let r = 0; r < 6; r++) {
    const a = (r / 6) * Math.PI * 2;
    b.rib([-0.06 + Math.cos(a) * 0.04 * shrink, 0, Math.sin(a) * 0.04 * shrink], 0.012, 0.27 * g, deep, [lean, 0, 0]);
  }
  b.ball([-0.06, 0.28 * g, 0.28 * g * Math.sin(lean)], 0.045 * shrink, tone);
  if (b.stage >= 1) b.rib([-0.03, 0.13 * g, 0.03], 0.022 * shrink, 0.1 * g, tone, [0.2, 0, -0.9]);
  const barrels: V[] = [[0.08, 0, 0.06], [0.06, 0, -0.08]];
  barrels.forEach((at, n) => {
    const r = (0.04 + 0.03 * g) * shrink;
    b.ball([at[0], r * 0.9, at[2]], r, n ? deep : tone, false, [1, 0.9, 1]);
    for (let s = 0; s < 8; s++) {
      const a = (s / 8) * Math.PI * 2;
      b.ball([at[0] + Math.cos(a) * r * 0.9, r * 0.9, at[2] + Math.sin(a) * r * 0.9], 0.004, T.spine, false);
    }
  });
  if (b.stage === TOP) {
    for (const [x, y, z] of [[-0.06, 0.28 * g + 0.04, 0], [0.08, 0.13, 0.06], [0.06, 0.13, -0.08]] as V[])
      for (let p = 0; p < 6; p++) {
        const a = (p / 6) * Math.PI * 2;
        b.add(LEAF(), [x + Math.cos(a) * 0.012, y, z + Math.sin(a) * 0.012], [-0.9, Math.PI / 2 - a, 0], [0.01, 0.004, 0.018], T.cactusFlower, true);
      }
  }
}

const BUILD: Record<string, (b: Builder, bed: Bed) => void> = {
  domates: tomato,
  cilek: strawberry,
  biber: pepper,
  marul: lettuce,
  nane: (b, bed) => herb(b, bed, T.mint, T.leafDeep, T.mintFlower, 1),
  feslegen: (b, bed) => herb(b, bed, T.basil, T.leaf, T.basilFlower, 1.15),
  lale: tulip,
  aycicegi: sunflower,
  limon: lemon,
  gul: rose,
  orkide: orchid,
  kaktus: cactus,
};

export function plantParts(id: string, stage: number, wilt: number, bed: Bed, seed = 0): Part[] {
  const info = plantInfo(id);
  const make = BUILD[id];
  if (!info || !make) return [];
  const b = new Builder(stage, wilt, seed + id.length * 17);
  make(b, bed);
  return b.parts;
}

export type Merged = { matte: THREE.BufferGeometry | null; gloss: THREE.BufferGeometry | null; vertices: number };

export function mergeParts(list: { parts: Part[]; at: THREE.Matrix4 }[]): Merged {
  const buckets: Record<"matte" | "gloss", { pos: number[]; nor: number[]; col: number[] }> = { matte: { pos: [], nor: [], col: [] }, gloss: { pos: [], nor: [], col: [] } };
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  const m = new THREE.Matrix4();
  for (const { parts, at } of list)
    for (const p of parts) {
      m.multiplyMatrices(at, p.m);
      nm.getNormalMatrix(m);
      const b = buckets[p.gloss ? "gloss" : "matte"];
      const pa = p.geo.getAttribute("position");
      const na = p.geo.getAttribute("normal");
      for (let i = 0; i < pa.count; i++) {
        v.fromBufferAttribute(pa, i).applyMatrix4(m);
        n.fromBufferAttribute(na, i).applyMatrix3(nm).normalize();
        b.pos.push(v.x, v.y, v.z);
        b.nor.push(n.x, n.y, n.z);
        b.col.push(p.color.r, p.color.g, p.color.b);
      }
    }
  const build = (b: { pos: number[]; nor: number[]; col: number[] }) => {
    if (!b.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(b.nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(b.col, 3));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  };
  return { matte: build(buckets.matte), gloss: build(buckets.gloss), vertices: (buckets.matte.pos.length + buckets.gloss.pos.length) / 3 };
}
