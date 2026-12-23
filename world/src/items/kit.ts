import * as THREE from "three";

export const C = {
  shell: "#f5f7fa",
  white: "#ffffff",
  shade: "#e3e8ef",
  panel: "#eceff4",
  trim: "#c9d1dc",
  steel: "#aeb8c6",
  chrome: "#d6dce4",
  dark: "#3b4250",
  ink: "#2a2f38",
  screen: "#16202e",
  cushion: "#8f9cb4",
  cushionDeep: "#6f7e98",
  fabric: "#b8c2d3",
  warmFabric: "#d9cbb8",
  wood: "#c9a27e",
  woodDeep: "#a57f5d",
  leaf: "#6fae8c",
  leafDeep: "#4f8f70",
  leafLight: "#8cc5a0",
  soil: "#6b5a4a",
  pot: "#f1f3f6",
  glow: "#59d6e8",
  glowSoft: "#a8ecf5",
  warm: "#ffd9a8",
  amber: "#ffb347",
  coral: "#ff9b73",
  rose: "#f27e9a",
  violet: "#9b8cf2",
  lime: "#9be07a",
  sky: "#7fb8ff",
  red: "#ef5b5b",
  green: "#47c97e",
  yellow: "#ffd45c",
  glass: "#bfe3ff",
  obsidian: "#15171c",
  stone: "#d7dbe1",
  water: "#7cc7e8",
  paper: "#fbfbf7",
};

export type MatOpts = {
  rough?: number;
  metal?: number;
  emissive?: string;
  glow?: number;
  opacity?: number;
  side?: THREE.Side;
  depthWrite?: boolean;
};

const mats = new Map<string, THREE.MeshStandardMaterial>();

export function mat(color: string, o: MatOpts = {}): THREE.MeshStandardMaterial {
  const key = JSON.stringify([color, o.rough ?? 0.5, o.metal ?? 0, o.emissive ?? null, o.glow ?? 0, o.opacity ?? 1, o.side ?? 0, o.depthWrite ?? true]);
  let m = mats.get(key);
  if (!m) {
    const transparent = (o.opacity ?? 1) < 1;
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: o.rough ?? 0.5,
      metalness: o.metal ?? 0,
      emissive: new THREE.Color(o.emissive ?? (o.glow ? color : "#000000")),
      emissiveIntensity: o.glow ?? 0,
      transparent,
      opacity: o.opacity ?? 1,
      side: o.side ?? THREE.FrontSide,
      depthWrite: o.depthWrite ?? !transparent,
    });
    m.name = key;
    mats.set(key, m);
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
  frosted: () => mat("#e8f1f8", { rough: 0.3, opacity: 0.62 }),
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

function roundedShape(w: number, d: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -d / 2;
  const q = Math.max(1e-4, Math.min(r, w / 2 - 1e-4, d / 2 - 1e-4));
  s.moveTo(x + q, y);
  s.lineTo(x + w - q, y);
  s.quadraticCurveTo(x + w, y, x + w, y + q);
  s.lineTo(x + w, y + d - q);
  s.quadraticCurveTo(x + w, y + d, x + w - q, y + d);
  s.lineTo(x + q, y + d);
  s.quadraticCurveTo(x, y + d, x, y + d - q);
  s.lineTo(x, y + q);
  s.quadraticCurveTo(x, y, x + q, y);
  return s;
}

export const G = {
  box: (w: number, h: number, d: number) => shared(`box:${r3(w)}:${r3(h)}:${r3(d)}`, () => new THREE.BoxGeometry(w, h, d)),
  rbox: (w: number, h: number, d: number, r: number) =>
    shared(`rbox:${r3(w)}:${r3(h)}:${r3(d)}:${r3(r)}`, () => {
      const bevel = Math.min(r * 0.5, h * 0.3, w * 0.2, d * 0.2);
      const g = new THREE.ExtrudeGeometry(roundedShape(w - bevel * 2, d - bevel * 2, Math.max(r - bevel, 1e-3)), {
        depth: Math.max(h - bevel * 2, 1e-4),
        bevelEnabled: bevel > 1e-4,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 2,
        curveSegments: 5,
      });
      g.rotateX(-Math.PI / 2);
      g.translate(0, bevel - h / 2, 0);
      g.computeVertexNormals();
      return g;
    }),
  cyl: (rt: number, rb: number, h: number, seg = 24, open = false) =>
    shared(`cyl:${r3(rt)}:${r3(rb)}:${r3(h)}:${seg}:${open}`, () => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open)),
  sphere: (r: number, ws = 20, hs = 14) => shared(`sph:${r3(r)}:${ws}:${hs}`, () => new THREE.SphereGeometry(r, ws, hs)),
  hemi: (r: number) => shared(`hemi:${r3(r)}`, () => new THREE.SphereGeometry(r, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2)),
  ico: (r: number, detail = 1) => shared(`ico:${r3(r)}:${detail}`, () => new THREE.IcosahedronGeometry(r, detail)),
  torus: (r: number, tube: number, seg = 32, arc = Math.PI * 2) =>
    shared(`tor:${r3(r)}:${r3(tube)}:${seg}:${r3(arc)}`, () => new THREE.TorusGeometry(r, tube, 10, seg, arc)),
  capsule: (r: number, len: number) => shared(`cap:${r3(r)}:${r3(len)}`, () => new THREE.CapsuleGeometry(r, len, 4, 12)),
  plane: (w: number, h: number) => shared(`pl:${r3(w)}:${r3(h)}`, () => new THREE.PlaneGeometry(w, h)),
  circle: (r: number, seg = 32) => shared(`ci:${r3(r)}:${seg}`, () => new THREE.CircleGeometry(r, seg)),
  ring: (ri: number, ro: number, seg = 40) => shared(`ri:${r3(ri)}:${r3(ro)}:${seg}`, () => new THREE.RingGeometry(ri, ro, seg)),
  cone: (r: number, h: number, seg = 20) => shared(`co:${r3(r)}:${r3(h)}:${seg}`, () => new THREE.ConeGeometry(r, h, seg)),
  lathe: (key: string, pts: [number, number][], seg = 28) =>
    shared(`la:${key}`, () => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg)),
  extrude: (key: string, shape: () => THREE.Shape, depth: number) =>
    shared(`ex:${key}:${r3(depth)}`, () => {
      const g = new THREE.ExtrudeGeometry(shape(), { depth, bevelEnabled: false, curveSegments: 16 });
      g.translate(0, 0, -depth / 2);
      g.computeVertexNormals();
      return g;
    }),
  tube: (key: string, pts: [number, number, number][], r: number, seg = 48) =>
    shared(`tu:${key}:${r3(r)}`, () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, 10, false)),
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

export function block(parent: THREE.Object3D, w: number, h: number, d: number, material: THREE.Material, at: V3, o: PutOpts & { r?: number } = {}): THREE.Mesh {
  const geo = o.r ? G.rbox(w, h, d, o.r) : G.box(w, h, d);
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
    for (const sz of [-1, 1]) put(parent, G.cyl(r, r * 0.8, h, 14), material, [sx * (w / 2 - inset), h / 2, sz * (d / 2 - inset)], { name });
}

export function plantBlob(parent: THREE.Object3D, at: V3, size: number, seed = 0): void {
  const leaf = M.leaf();
  const deep = M.leafDeep();
  const n = 5;
  for (let i = 0; i < n; i++) {
    const a = seed * 1.7 + (i / n) * Math.PI * 2;
    const rr = i === 0 ? 0 : size * 0.45;
    const s = size * (i === 0 ? 0.62 : 0.42 + 0.06 * Math.sin(seed + i * 2.1));
    put(parent, G.ico(s, 1), i % 2 ? deep : leaf, [at[0] + Math.cos(a) * rr, at[1] + (i === 0 ? size * 0.35 : size * 0.12 * Math.sin(i * 1.3 + seed)), at[2] + Math.sin(a) * rr], { name: "plant" });
  }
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
