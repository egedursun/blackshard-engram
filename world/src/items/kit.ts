import * as THREE from "three";
import { ITEM, MARK, NEUTRAL } from "../scene/theme";
import { FACET } from "./blocky-rules";
import * as Facet from "./facet";
import { mergeSafe } from "../scene/geometry";

export const C = ITEM;

export type MatOpts = {
  rough?: number;
  metal?: number;
  emissive?: string;
  glow?: number;
  opacity?: number;
  side?: THREE.Side;
  depthWrite?: boolean;
  single?: boolean;
};

const mats = new Map<string, THREE.MeshStandardMaterial>();
const kitMats = new WeakSet<THREE.Material>();

/// Whether `m` is one of the kit's shared materials (the one instance `mat` hands every part of that colour and finish,
/// house-wide). Nothing may change such a material in place: fx/glow.ts `fade` swaps in an own copy first.
export function isKitMaterial(m: THREE.Material): boolean {
  return kitMats.has(m);
}

export function mat(color: string, o: MatOpts = {}): THREE.MeshStandardMaterial {
  const key = JSON.stringify([color, o.rough ?? 0.5, o.metal ?? 0, o.emissive ?? null, o.glow ?? 0, o.opacity ?? 1, o.side ?? 0, o.depthWrite ?? true, ...(o.single ? [true] : [])]);
  let m = mats.get(key);
  if (!m) {
    const transparent = (o.opacity ?? 1) < 1;
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: o.rough ?? 0.5,
      metalness: o.metal ?? 0,
      emissive: new THREE.Color(o.emissive ?? (o.glow ? color : NEUTRAL.black)),
      emissiveIntensity: o.glow ?? 0,
      transparent,
      opacity: o.opacity ?? 1,
      side: o.side ?? THREE.FrontSide,
      depthWrite: o.depthWrite ?? !transparent,
      forceSinglePass: o.single ?? false,
    });
    m.name = key;
    mats.set(key, m);
    kitMats.add(m);
  }
  return m;
}

export const M = {
  shell: () => mat(C.shell, { rough: 0.35 }),
  white: () => mat(C.white, { rough: 0.4 }),
  shade: () => mat(C.shade, { rough: 0.5 }),
  panel: () => mat(C.panel, { rough: 0.45 }),
  trim: () => mat(C.trim, { rough: 0.45 }),
  steel: () => mat(C.steel, { rough: 0.3, metal: 0.55 }),
  chrome: () => mat(C.chrome, { rough: 0.22, metal: 0.85 }),
  dark: () => mat(C.dark, { rough: 0.5 }),
  ink: () => mat(C.ink, { rough: 0.4 }),
  screen: () => mat(C.screen, { rough: 0.25 }),
  cushion: () => mat(C.cushion, { rough: 0.85 }),
  fabric: () => mat(C.fabric, { rough: 0.9 }),
  wood: () => mat(C.wood, { rough: 0.6 }),
  glass: () => mat(C.glass, { rough: 0.05, opacity: 0.22 }),
  frosted: () => mat(ITEM.frosted, { rough: 0.3, opacity: 0.62 }),
  glow: (color: string = C.glow, strength = 1.2) => mat(color, { rough: 0.4, glow: strength }),
  leaf: () => mat(C.leaf, { rough: 0.75 }),
  leafDeep: () => mat(C.leafDeep, { rough: 0.75 }),
};

const geos = new Map<string, THREE.BufferGeometry>();

export function shared<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
  let g = geos.get(key) as T | undefined;
  if (!g) {
    g = make();
    g.name = key;
    geos.set(key, g);
  }
  return g;
}

const r3 = (v: number) => Math.round(v * 1e4) / 1e4;

const profileKey = (pts: [number, number][]) => pts.map(([x, y]) => `${r3(x)},${r3(y)}`).join(";");

export const BEVEL = { max: 0.016, ratio: 0.16, min: 0.002 };

export const FLUSH = 0.001;

export function layered(v: number, layer: number, layers: number): number {
  const step = FLUSH * Math.max(1, layers);
  const phase = (layer % Math.max(1, layers)) * FLUSH;
  return Math.round((v - phase) / step) * step + phase;
}

export function bevelSize(w: number, h: number, d: number, b?: number): number {
  const lim = Math.min(w, h, d) / 2 - 1e-4;
  const want = b ?? Math.min(BEVEL.max, Math.min(w, h, d) * BEVEL.ratio);
  const q = Math.max(0, Math.min(want, lim));
  return q < BEVEL.min ? 0 : q;
}

function ring(r: number, t: number, h: number, n: number, arc: number): THREE.BufferGeometry {
  const step = (Math.PI * 2) / n;
  const count = Math.max(1, Math.round(n * arc));
  const len = 2 * r * Math.sin(step / 2) + t * Math.tan(step / 2);
  const parts = Array.from({ length: count }, (_, k) => {
    const a = step * (k + 0.5);
    const mid = r * Math.cos(step / 2);
    return new THREE.BoxGeometry(len, t, h).rotateZ(a - Math.PI / 2).translate(Math.cos(a) * mid, Math.sin(a) * mid, 0).toNonIndexed();
  });
  return mergeSafe(parts);
}

function chamferBox(w: number, h: number, d: number, b: number): THREE.BufferGeometry {
  const half = [w / 2, h / 2, d / 2];
  const pos: number[] = [];
  const nor: number[] = [];
  const at = (axis: number, sign: number, o: [number, number, number]): [number, number, number] => {
    const p: [number, number, number] = [0, 0, 0];
    for (let k = 0; k < 3; k++) p[k] = k === axis ? sign * half[k] : o[k] * (half[k] - b);
    return p;
  };
  const normal = (axis: number, sign: number): [number, number, number] => {
    const n: [number, number, number] = [0, 0, 0];
    n[axis] = sign;
    return n;
  };
  const tri = (a: [number, number, number], na: number[], bb: [number, number, number], nb: number[], c: [number, number, number], nc: number[]) => {
    const u = [bb[0] - a[0], bb[1] - a[1], bb[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cr = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const m = [a[0] + bb[0] + c[0], a[1] + bb[1] + c[1], a[2] + bb[2] + c[2]];
    const flip = cr[0] * m[0] + cr[1] * m[1] + cr[2] * m[2] < 0;
    const list = flip ? [a, c, bb] : [a, bb, c];
    const ns = flip ? [na, nc, nb] : [na, nb, nc];
    list.forEach((p, k) => {
      pos.push(...p);
      nor.push(...ns[k]);
    });
  };
  const quad = (p: [number, number, number][], n: number[][]) => {
    tri(p[0], n[0], p[1], n[1], p[2], n[2]);
    tri(p[0], n[0], p[2], n[2], p[3], n[3]);
  };
  for (let a = 0; a < 3; a++)
    for (const s of [-1, 1]) {
      const o1 = (a + 1) % 3;
      const o2 = (a + 2) % 3;
      const c = (u: number, v: number): [number, number, number] => {
        const o: [number, number, number] = [0, 0, 0];
        o[o1] = u;
        o[o2] = v;
        return at(a, s, o);
      };
      const n = normal(a, s);
      quad([c(-1, -1), c(1, -1), c(1, 1), c(-1, 1)], [n, n, n, n]);
    }
  if (b > 0) {
    for (let a = 0; a < 3; a++)
      for (let c = a + 1; c < 3; c++) {
        const t = 3 - a - c;
        for (const sa of [-1, 1])
          for (const sc of [-1, 1]) {
            const pa = (st: number): [number, number, number] => {
              const o: [number, number, number] = [0, 0, 0];
              o[c] = sc;
              o[t] = st;
              return at(a, sa, o);
            };
            const pc = (st: number): [number, number, number] => {
              const o: [number, number, number] = [0, 0, 0];
              o[a] = sa;
              o[t] = st;
              return at(c, sc, o);
            };
            const na = normal(a, sa);
            const nc = normal(c, sc);
            quad([pa(-1), pa(1), pc(1), pc(-1)], [na, na, nc, nc]);
          }
      }
    for (const sx of [-1, 1])
      for (const sy of [-1, 1])
        for (const sz of [-1, 1]) {
          const sg = [sx, sy, sz];
          const corner = (axis: number): [number, number, number] => at(axis, sg[axis], [sx, sy, sz]);
          tri(corner(0), normal(0, sx), corner(1), normal(1, sy), corner(2), normal(2, sz));
        }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

export const G = {
  box: (w: number, h: number, d: number) => shared(`box:${r3(w)}:${r3(h)}:${r3(d)}`, () => new THREE.BoxGeometry(w, h, d)),
  bev: (w: number, h: number, d: number, b?: number) => {
    const q = bevelSize(w, h, d, b);
    return shared(`bev:${r3(w)}:${r3(h)}:${r3(d)}:${r3(q)}`, () => chamferBox(w, h, d, q));
  },
  rbox: (w: number, h: number, d: number, r: number) => G.bev(w, h, d, Math.min(r, BEVEL.max * 1.5)),
  // A block whose chamfer is real: the kit's bevel, or the smallest one (BEVEL.min) on a block too thin for it; a block
  // thinner than two of those has no room for a chamfer and stays a sharp box.
  edged: (w: number, h: number, d: number): THREE.BufferGeometry => {
    if (bevelSize(w, h, d) > 0) return G.bev(w, h, d);
    return bevelSize(w, h, d, BEVEL.min) > 0 ? G.bev(w, h, d, BEVEL.min) : G.box(w, h, d);
  },
  cyl: (rt: number, rb: number, h: number, seg = 24, open = false) => shared(`cyl:${r3(rt)}:${r3(rb)}:${r3(h)}:${Facet.facets(seg)}:${open}`, () => Facet.cylinder(rt, rb, h, seg, 1, open)),
  sphere: (r: number, _ws = 20, _hs = 14) => shared(`sph:${r3(r)}`, () => Facet.ball(r)),
  hemi: (r: number) => shared(`hemi:${r3(r)}`, () => Facet.dome(r)),
  ico: (r: number, _detail = 1) => shared(`ico:${r3(r)}`, () => Facet.gem(r)),
  torus: (r: number, tube: number, seg = 32, arc = Math.PI * 2) => shared(`tor:${r3(r)}:${r3(tube)}:${Facet.facets(seg, arc)}:${r3(arc)}`, () => Facet.band(r, tube, seg, arc)),
  capsule: (r: number, len: number) => shared(`cap:${r3(r)}:${r3(len)}`, () => Facet.capsule(r, len)),
  facet: (rt: number, rb: number, h: number, sides: number = FACET.sides, open = false): THREE.BufferGeometry =>
    shared(`facet:${Facet.facets(sides)}:${r3(rt)}:${r3(rb)}:${r3(h)}:${open}`, () => Facet.cylinder(rt, rb, h, sides, 1, open)),
  facetDisc: (r: number, sides: number = FACET.sides): THREE.BufferGeometry => shared(`facet:${Facet.facets(sides)}:disc:${r3(r)}`, () => Facet.flatten(Facet.disc(r, sides))),
  facetRing: (r: number, t: number, h: number, sides: number = FACET.sides, arc = 1): THREE.BufferGeometry =>
    shared(`facet:${Facet.facets(sides)}:ring:${r3(r)}:${r3(t)}:${r3(h)}:${r3(arc)}`, () => Facet.flatten(ring(r, t, h, Facet.facets(sides), arc))),
  facetPrism: (key: string, points: [number, number][], depth: number): THREE.BufferGeometry =>
    shared(`facet:poly:${key}:${r3(depth)}:${profileKey(points)}`, () => {
      const g = new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))), { depth, bevelEnabled: false, curveSegments: FACET.curve });
      g.translate(0, 0, -depth / 2);
      return Facet.flatten(g);
    }),
  plane: (w: number, h: number) => shared(`pl:${r3(w)}:${r3(h)}`, () => new THREE.PlaneGeometry(w, h)),
  circle: (r: number, seg = 32) => shared(`ci:${r3(r)}:${Facet.facets(seg)}`, () => Facet.disc(r, seg)),
  ring: (ri: number, ro: number, seg = 40) => shared(`ri:${r3(ri)}:${r3(ro)}:${Facet.facets(seg)}`, () => Facet.ring(ri, ro, seg)),
  cone: (r: number, h: number, seg = 20) => shared(`co:${r3(r)}:${r3(h)}:${Facet.facets(seg)}`, () => Facet.cone(r, h, seg)),
  lathe: (key: string, pts: [number, number][], seg = 28) => shared(`la:${key}:${Facet.facets(seg)}:${profileKey(pts)}`, () => Facet.lathe(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg)),
  extrude: (key: string, shape: () => THREE.Shape, depth: number) =>
    shared(`ex:${key}:${r3(depth)}`, () => {
      const g = new THREE.ExtrudeGeometry(shape(), { depth, bevelEnabled: false, curveSegments: FACET.curve });
      g.translate(0, 0, -depth / 2);
      g.computeVertexNormals();
      return g;
    }),
  tube: (key: string, pts: [number, number, number][], r: number, seg = 48) =>
    shared(`tu:${key}:${r3(r)}`, () => Facet.tube(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, FACET.tube)),
};

export type V3 = [number, number, number];

export type PutOpts = { rot?: V3; scale?: V3; name?: string; shadow?: boolean };

export function put(parent: THREE.Object3D, geo: THREE.BufferGeometry, material: THREE.Material, at: V3 = [0, 0, 0], o: PutOpts = {}): THREE.Mesh {
  const m = new THREE.Mesh(geo, material);
  m.position.set(at[0], at[1], at[2]);
  if (o.rot) m.rotation.set(o.rot[0], o.rot[1], o.rot[2]);
  if (o.scale) m.scale.set(o.scale[0], o.scale[1], o.scale[2]);
  if (o.name) m.name = o.name;
  const shadow = o.shadow ?? !(o.name?.startsWith("glow.") || o.name?.startsWith("fx."));
  m.castShadow = shadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function block(parent: THREE.Object3D, w: number, h: number, d: number, material: THREE.Material, at: V3, o: PutOpts & { r?: number; sharp?: boolean } = {}): THREE.Mesh {
  const geo = o.sharp ? G.box(w, h, d) : o.r ? G.rbox(w, h, d, o.r) : G.bev(w, h, d);
  return put(parent, geo, material, [at[0], at[1] + h / 2, at[2]], o);
}

export function group(parent: THREE.Object3D, at: V3 = [0, 0, 0], rotY = 0, name = ""): THREE.Group {
  const g = new THREE.Group();
  g.position.set(at[0], at[1], at[2]);
  g.rotation.y = rotY;
  g.name = name;
  parent.add(g);
  return g;
}

export function legs(parent: THREE.Object3D, w: number, d: number, h: number, inset: number, r: number, material: THREE.Material, name = "leg"): void {
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) put(parent, G.bev(r * 1.8, h, r * 1.8, Math.min(0.006, r * 0.3)), material, [sx * (w / 2 - inset), h / 2, sz * (d / 2 - inset)], { name });
}

const LEAF_TONES = () => [M.leafDeep(), M.leaf(), mat(C.leafLight, { rough: 0.75 })];

export const hash = (i: number) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export type PlantOpts = { name?: string; tints?: string[][]; tones?: THREE.Material[] };

function leafMesh(parent: THREE.Object3D, geo: THREE.BufferGeometry, k: number, at: V3, o: PlantOpts, rot?: V3): THREE.Mesh {
  const tones = o.tones ?? LEAF_TONES();
  const m = put(parent, geo, tones[k % tones.length], at, { name: o.name ?? "plant", rot });
  m.userData.season = "leaf";
  if (o.tints) m.userData.tints = o.tints[k % o.tints.length];
  return m;
}

export function foliage(parent: THREE.Object3D, at: V3, size: number, seed = 0, o: PlantOpts = {}): void {
  const cube = (s: number, h: number) => G.bev(s, h, s, Math.min(0.01, s * 0.08));
  const turn = (k: number): V3 => [0, Math.round((hash(seed * 5 + k) - 0.5) * 4) * 0.13, 0];
  const tiers: [number, number, number, number, number][] = [
    [4, 0.27, 0.4, 0.0, 0],
    [1, 0, 0.56, 0.1, 1],
    [3, 0.17, 0.36, 0.42, 1],
    [1, 0, 0.3, 0.7, 2],
  ];
  const layers = (o.tones ?? LEAF_TONES()).length;
  let k = 0;
  for (const [n, rad, sz, y, tone] of tiers)
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.PI / 4 + seed * 0.9 + tone;
      const s = size * sz * (0.9 + 0.2 * hash(seed * 11 + k));
      const r = size * rad;
      const t = tone + (i % 2) * (tone === 0 ? 1 : 0);
      // Both the underside and the top stand on the tone's own layer (the height a whole number of layer steps), so no
      // two cubes of different tones share the plane of their tops or of their undersides, seen from below; the
      // underside stands just over the tier's base, clear of whatever the plant rests on.
      const step = FLUSH * Math.max(1, layers);
      const phase = (t % Math.max(1, layers)) * FLUSH;
      const h = Math.max(step, Math.round((s * 0.88) / step) * step);
      const bottom = (Math.floor((at[1] + size * y - phase) / step + 1e-6) + 1) * step + phase;
      leafMesh(parent, cube(s, h), t, [at[0] + Math.cos(a) * r, bottom + h / 2, at[2] + Math.sin(a) * r], o, turn(k));
      k++;
    }
}

export function blades(parent: THREE.Object3D, at: V3, height: number, reach: number, seed = 0, o: PlantOpts = {}): void {
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + seed * 0.7;
    const h = height * (0.62 + 0.38 * hash(seed * 5 + i));
    const w = 0.03 + 0.012 * hash(seed + i * 3);
    const tilt = i === 0 ? 0 : 0.12 + 0.16 * hash(seed * 9 + i);
    const r = i === 0 ? 0 : reach * 0.45;
    const blade = leafMesh(parent, G.bev(w, h, w * 0.38, 0.004), i + seed, [at[0] + Math.cos(a) * r, at[1] + (h / 2) * Math.cos(tilt), at[2] + Math.sin(a) * r], o);
    blade.rotation.order = "YXZ";
    blade.rotation.set(0, Math.PI / 2 - a, 0);
    blade.rotateX(tilt);
  }
}

export function tree(parent: THREE.Object3D, at: V3, height: number, canopy: number, seed = 0, o: PlantOpts & { trunk?: THREE.Material } = {}): void {
  const tw = Math.max(0.03, canopy * 0.12);
  const trunkH = height - canopy * 0.9;
  put(parent, G.bev(tw, trunkH, tw, 0.004), o.trunk ?? mat(C.woodDeep, { rough: 0.8 }), [at[0], at[1] + trunkH / 2, at[2]], { name: "plant.trunk" });
  foliage(parent, [at[0], at[1] + trunkH - canopy * 0.08, at[2]], canopy, seed, o);
}

export function blooms(parent: THREE.Object3D, at: V3, spread: number, n: number, seed: number, colors: THREE.Material[], height = 0.12): void {
  const stem = M.leafDeep();
  for (let i = 0; i < n; i++) {
    const a = seed * 2.1 + i * 2.4;
    const r = spread * (0.25 + 0.75 * hash(seed * 13 + i));
    const h = height * (0.6 + 0.4 * hash(seed + i * 7));
    const x = at[0] + Math.cos(a) * r;
    const z = at[2] + Math.sin(a) * r;
    const c = (i + seed) % colors.length;
    const head = layered(at[1] + h + 0.019, c, colors.length) + FLUSH / 2 - 0.011;
    put(parent, G.box(0.006, head - at[1], 0.006), stem, [x, (at[1] + head) / 2, z], { name: "plant.stem" });
    put(parent, G.bev(0.034, 0.022, 0.034, 0.005), colors[c], [x, head, z], { name: "plant.flower", rot: [0, a, 0] }).userData.season = "bloom";
  }
}

export function planterPot(parent: THREE.Object3D, w: number, h: number, d: number, shell: THREE.Material, o: { soil?: THREE.Material; rim?: THREE.Material; name?: string; tints?: string[] } = {}): number {
  const name = o.name ?? "pot";
  const rim = Math.min(0.03, h * 0.12);
  const body = put(parent, G.bev(w * 0.9, h - rim - 0.03, d * 0.9, 0.008), shell, [0, 0.03 + (h - rim - 0.03) / 2, 0], { name: `${name}.body` });
  const lip = put(parent, G.bev(w, rim, d, 0.006), o.rim ?? shell, [0, h - rim / 2, 0], { name: `${name}.rim` });
  if (o.tints) {
    body.userData.tints = o.tints;
    lip.userData.tints = o.tints;
  }
  put(parent, G.bev(w * 0.84, 0.03, d * 0.84, 0.004), M.dark(), [0, 0.015, 0], { name: `${name}.foot` });
  put(parent, G.box(w * 0.8, 0.006, d * 0.8), o.soil ?? mat(C.soil, { rough: 0.95 }), [0, h - 0.012, 0], { name: `${name}.soil` });
  return h - 0.01;
}

export function plantBlob(parent: THREE.Object3D, at: V3, size: number, seed = 0): void {
  foliage(parent, [at[0], at[1] - size * 0.3, at[2]], size * 1.2, seed);
}

// step: how far each layer of facets stands in front of the one under it.
export function markGeometry(height: number, depth = 0, step = FLUSH): THREE.BufferGeometry {
  const [vx, vy, vw, vh] = MARK.view;
  const k = height / vh;
  const cx = vx + vw / 2;
  const cy = vy + vh / 2;
  const pos: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();
  for (const f of MARK.facets) {
    const p = f.points;
    const v = [0, 2, 4].map((i) => [(p[i] - cx) * k, -(p[i + 1] - cy) * k]);
    const ccw = (v[1][0] - v[0][0]) * (v[2][1] - v[0][1]) - (v[1][1] - v[0][1]) * (v[2][0] - v[0][0]) > 0;
    c.set(f.color);
    const z = depth + (f.layer ?? 0) * step;
    for (const q of ccw ? v : [v[0], v[2], v[1]]) {
      pos.push(q[0], q[1], z);
      col.push(c.r, c.g, c.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingBox();
  return g;
}

export function brandMark(parent: THREE.Object3D, height: number, at: V3, o: { rot?: V3; glow?: number; name?: string } = {}): THREE.Group {
  const g = new THREE.Group();
  g.name = o.name ?? "brand.mark";
  g.position.set(at[0], at[1], at[2]);
  if (o.rot) g.rotation.set(o.rot[0], o.rot[1], o.rot[2]);
  const [vx, vy, vw, vh] = MARK.view;
  const k = height / vh;
  const cx = vx + vw / 2;
  const cy = vy + vh / 2;
  const byColor = new Map<string, number[]>();
  for (const f of MARK.facets) {
    const list = byColor.get(f.color) ?? [];
    const p = f.points;
    const v = [0, 2, 4].map((i) => [(p[i] - cx) * k, -(p[i + 1] - cy) * k]);
    const ccw = (v[1][0] - v[0][0]) * (v[2][1] - v[0][1]) - (v[1][1] - v[0][1]) * (v[2][0] - v[0][0]) > 0;
    for (const q of ccw ? v : [v[0], v[2], v[1]]) list.push(q[0], q[1], (f.layer ?? 0) * FLUSH);
    byColor.set(f.color, list);
  }
  for (const [color, list] of byColor) {
    const geo = shared(`mark:${r3(height)}:${color}`, () => {
      const b = new THREE.BufferGeometry();
      b.setAttribute("position", new THREE.Float32BufferAttribute(list, 3));
      b.setAttribute("normal", new THREE.Float32BufferAttribute(list.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
      b.computeBoundingBox();
      return b;
    });
    put(g, geo, mat(color, { rough: 0.35, glow: o.glow ?? 0.35 }), [0, 0, 0], { name: "glow.mark", shadow: false });
  }
  parent.add(g);
  return g;
}

/// A Go stone's lens in profile (radius `r`, thickness `h`, from the bottom point up), for a faceted turn: a flattened
/// ellipsoid, its underside a little flatter than its dome, widest just under half its height.
export function lensProfile(r: number, h: number): [number, number][] {
  return [
    [0, 0],
    [r * 0.5, h * 0.06],
    [r * 0.84, h * 0.2],
    [r, h * 0.42],
    [r * 0.9, h * 0.64],
    [r * 0.6, h * 0.86],
    [0, h],
  ];
}

export function fitRotated(boxW: number, boxD: number, angle: number): { w: number; d: number } {
  const c = Math.abs(Math.cos(angle));
  const s = Math.abs(Math.sin(angle));
  const det = c * c - s * s;
  if (Math.abs(det) < 0.2) {
    const k = Math.min(boxW, boxD) / (c + s);
    return { w: k, d: k };
  }
  return { w: (boxW * c - boxD * s) / det, d: (boxD * c - boxW * s) / det };
}
