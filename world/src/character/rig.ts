import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { clothe, type Nearby } from "./clothes";
import { guardOf, settle } from "./guard";
import { OUTFITS, PROPORTIONS, armBulk, bellyOf, lookFor, proportionsFor, type Ahead, type BeardStyle, type HairStyle, type Look, type Outward, type Proportions } from "./outfit";
import { geoBox, geoSphere, mergeSafe, setGeometry } from "../scene/geometry";

export const JOINTS = [
  "hips",
  "spine",
  "chest",
  "neck",
  "head",
  "upperArm.L",
  "forearm.L",
  "hand.L",
  "upperArm.R",
  "forearm.R",
  "hand.R",
  "thigh.L",
  "shin.L",
  "foot.L",
  "thigh.R",
  "shin.R",
  "foot.R",
] as const;

export type JointName = (typeof JOINTS)[number];

export const PARENT: Record<JointName, JointName | null> = {
  hips: null,
  spine: "hips",
  chest: "spine",
  neck: "chest",
  head: "neck",
  "upperArm.L": "chest",
  "forearm.L": "upperArm.L",
  "hand.L": "forearm.L",
  "upperArm.R": "chest",
  "forearm.R": "upperArm.R",
  "hand.R": "forearm.R",
  "thigh.L": "hips",
  "shin.L": "thigh.L",
  "foot.L": "shin.L",
  "thigh.R": "hips",
  "shin.R": "thigh.R",
  "foot.R": "shin.R",
};

export const DIM = {
  hipHeight: 0.95,
  spine: 0.1,
  chest: 0.17,
  neck: 0.262,
  shoulderX: 0.178,
  shoulderY: 0.21,
  upperArm: 0.27,
  forearm: 0.245,
  hipX: 0.092,
  hipY: -0.03,
  thigh: 0.44,
  shin: 0.42,
  seatDrop: 0.085,
};

export const OFFSET: Record<JointName, [number, number, number]> = {
  hips: [0, DIM.hipHeight, 0],
  spine: [0, DIM.spine, 0],
  chest: [0, DIM.chest, 0],
  neck: [0, DIM.neck, 0],
  head: [0, 0.065, 0.005],
  "upperArm.L": [DIM.shoulderX, DIM.shoulderY, -0.005],
  "forearm.L": [0, -DIM.upperArm, 0],
  "hand.L": [0, -DIM.forearm, 0],
  "upperArm.R": [-DIM.shoulderX, DIM.shoulderY, -0.005],
  "forearm.R": [0, -DIM.upperArm, 0],
  "hand.R": [0, -DIM.forearm, 0],
  "thigh.L": [DIM.hipX, DIM.hipY, 0],
  "shin.L": [0, -DIM.thigh, 0],
  "foot.L": [0, -DIM.shin, 0],
  "thigh.R": [-DIM.hipX, DIM.hipY, 0],
  "shin.R": [0, -DIM.thigh, 0],
  "foot.R": [0, -DIM.shin, 0],
};

export const ORDER: Partial<Record<JointName, THREE.EulerOrder>> = {
  "upperArm.L": "YXZ",
  "upperArm.R": "YXZ",
  "thigh.L": "YXZ",
  "thigh.R": "YXZ",
  head: "YXZ",
  neck: "YXZ",
};

export const PALETTE = {
  suit: OUTFITS.male.top.color,
  suitLight: OUTFITS.male.top.light,
  suitDeep: OUTFITS.male.bottom.color,
  suitJoint: OUTFITS.male.top.joint,
  accent: OUTFITS.male.accents.color,
  skin: OUTFITS.male.skin.color,
  skinShade: OUTFITS.male.skin.shade,
  hair: OUTFITS.male.hair.color,
  shoe: OUTFITS.male.shoes.color,
  sole: OUTFITS.male.shoes.sole,
  eye: OUTFITS.male.face.eye,
  white: OUTFITS.male.face.white,
  mouth: OUTFITS.male.face.mouth,
};

export const BLOCK: Proportions = PROPORTIONS.male;

export const HAIR = {
  short: { over: 0.016, crown: 0.06, lift: 0.026, round: 0.034, shell: 0.009, inset: 0.03, nape: 0.47, ear: 0.004, temple: 0.012, burn: { out: 0.008, low: -0.03, front: 0.07, back: 0.04 }, fringe: { w: 0.7, x: -0.03, top: 0.025, low: 0.075, back: 0.03, ahead: 0.01 } },
  bob: { over: 0.024, crown: 0.06, lift: 0.022, rise: 3, round: 0.03, back: 0.03, side: 0.03, inset: 0.03, below: 0.012, temple: 0.016, tip: { low: 0.012, high: 0.05, front: 0.075, ahead: 0.014 }, fringe: [{ w: 0.56, x: -0.05, top: 0.02, low: 0.07, back: 0.026, ahead: 0.01 }, { w: 0.3, x: 0.083, top: 0.0175, low: 0.0525, back: 0.026, ahead: 0.006 }] },
  long: { over: 0.02, crown: 0.064, lift: 0.014, rise: 4, flat: 0.024, nape: 0.4, round: 0.026, part: 0.016, sweep: 0.6, back: 0.05, side: 0.03, inset: 0.03, below: 0.012, jaw: 0.012, temple: 0.05, lock: { low: 0.04, top: 0.04, front: 0.064, ahead: 0.016 }, pivot: 0.02, hang: 0.012, taper: 0.01, depth: 0.045, down: 0.13, end: 0.05, strands: [0.014, 0.03, 0.006, 0.026], fringe: [{ w: 1.07, x: 0, top: 0.01, low: 0.062, back: 0.024, ahead: 0.016 }, { w: 0.46, x: -0.062, top: 0.012, low: 0.07, back: 0.022, ahead: 0.018 }] },
  tail: { w: 0.07, h: 0.16, d: 0.07, tie: 0.03, y: 0.06, taper: 0.85 },
  bun: { over: 0.012, crown: 0.06, lift: 0.018, round: 0.03, shell: 0.008, inset: 0.03, nape: 0.45, ear: 0.004, temple: 0.012, knot: { w: 0.13, h: 0.098, d: 0.12, sink: 0.014, back: 0.084, round: 0.046 }, band: { w: 0.1, h: 0.01, d: 0.092 } },
  afro: { side: 0.036, low: -0.03, back: 0.04, lift: 0.052, temple: 0.024, round: 0.058, line: 0.05, ahead: 0.006, nape: 0.4, inset: 0.03, hem: 0.02 },
  brow: { w: 0.046, h: 0.009, tilt: 0.16 },
  open: { w: 0.064, inset: 0.002, lap: 0.03 },
  lash: { w: 0.016, h: 0.01, out: 0.022, up: 0.026 },
};

export const BEARD = {
  proud: 0.009,
  flush: 0.003,
  stubble: { inset: 0.004, side: 0.02, top: 0.046, nose: 0.04, jaw: 0.012 },
  moustache: { w: 0.072, h: 0.016, d: 0.013 },
  thick: { w: 0.088, h: 0.024, d: 0.017, drop: 0.022, end: 0.014 },
  goatee: { w: 0.07, low: 0.008, back: 0.03, link: 0.008 },
  burns: { w: 0.01, low: -0.03, up: 0.012, d: 0.03 },
  full: { side: 0.008, low: 0.01, back: 0.05, front: 0.03, cheek: 0.03, lip: 0.041, up: -0.006 },
  long: { w: 0.5, drop: 0.045, tip: 0.064, tipW: 0.32, depth: 0.028, ahead: 0.002, pivot: 0.01, tuck: 3, least: 0.2 },
};

export const EAR = { w: 0.022, h: 0.05, d: 0.04, out: 0.008, y: -0.005, z: -0.01 };

export const MOUTH = { w: 0.06, h: 0.014, d: 0.01, down: 0.068, out: 0.002 };

export type FacePoint = "mouth" | "ear.L" | "ear.R";

export function facePoint(B: Proportions, at: FacePoint): [number, number, number] {
  const H = B.head;
  if (at === "mouth") return [0, H.y - MOUTH.down, H.z + H.d / 2 + MOUTH.out];
  const sx = at === "ear.L" ? 1 : -1;
  return [sx * (H.w / 2 + EAR.out + EAR.w / 2), H.y + EAR.y, H.z + EAR.z];
}

export const FLUSH = /^body\.(eye|brow|lash|nose|mouth|ear|top\.inner|jacket\.band|chest\.panel|cuff|stubble)/;

export const EYE = { w: 0.036, h: 0.05, x: 0.058, y: 0.006, pw: 0.02, ph: 0.028, brow: 0.05, shiftX: 0.006, shiftY: 0.009, browLift: 0.007 };

export type Rig = {
  root: THREE.Group;
  joints: Record<JointName, THREE.Group>;
  materials: THREE.MeshStandardMaterial[];
  setOpacity(o: number): void;
  setGaze?(g: [number, number]): void;
  setHang?(pitch: number, nod?: number, turn?: number): void;
  setReach?(drape?: Record<string, number>): void;
  setLids?(closed: number): void;
  setNearby?(boxes: Float64Array, count: number): void;
  settle?(): void;
  headTop?: number;
};

export function headTopOf(root: THREE.Object3D, head: THREE.Object3D): number {
  root.updateMatrixWorld(true);
  const inv = head.matrixWorld.clone().invert();
  const v = new THREE.Vector3();
  let top = -Infinity;
  head.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const p = m.geometry.getAttribute("position");
    for (let i = 0; i < p.count; i++) top = Math.max(top, v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).applyMatrix4(inv).y);
  });
  return top;
}

export const HANG = { max: 1.1, back: 0, follow: 0.85, twist: 0.85 };

export const BELLY = { least: 0.02, bevel: 0.028, tiers: [[1, 0, 0.62], [0.78, 0.4, 0.95]] as [number, number, number][] };

export const ARM_BULK = { len: 0.5, at: 0.56, bevel: 0.026 };

export const FOLD = { blend: 0.03, least: 0.12, margin: 0.004, round: 1.2, steps: 4, rate: 4.5 };

const boxes = new Map<string, THREE.BufferGeometry>();

export function softBox(w: number, h: number, d: number, bevel = BLOCK.bevel): THREE.BufferGeometry {
  const r = Math.min(bevel, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3);
  const key = [w, h, d, r].map((v) => v.toFixed(4)).join(":");
  let g = boxes.get(key);
  if (!g) {
    g = new RoundedBoxGeometry(w, h, d, BLOCK.segments, r);
    boxes.set(key, g);
  }
  return g;
}

function block(parent: THREE.Object3D, w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, name: string, bevel = BLOCK.bevel): THREE.Mesh {
  const m = new THREE.Mesh(softBox(w, h, d, bevel), mat);
  m.position.set(x, y, z);
  m.name = name;
  parent.add(m);
  return m;
}

export type HairSlab = [number, number, number, number, number, number, number];

export type HairShape = { shell: HairSlab[]; drape: HairSlab[]; pivot: [number, number, number] };

type Fringe = { w: number; x: number; top: number; low: number; back: number; ahead: number };

export function hairShape(style: HairStyle, B: Proportions): HairShape {
  const H = B.head;
  const top = H.y + H.h / 2;
  const bot = H.y - H.h / 2;
  const back = H.z - H.d / 2;
  const front = H.z + H.d / 2;
  const hw = H.w / 2;
  const ear = H.y + EAR.y + EAR.h / 2;
  const shell: HairSlab[] = [];
  const drape: HairSlab[] = [];
  let pivot: [number, number, number] = [0, top, back];
  const both = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, r: number) => shell.push([x0, y0, z0, x1, y1, z1, r], [-x1, y0, z0, -x0, y1, z1, r]);
  const fringe = (f: Fringe, r: number) => shell.push([f.x - (f.w * H.w) / 2, top - f.low, front - f.back, f.x + (f.w * H.w) / 2, top - f.top, front + f.ahead, r]);
  if (style === "long") {
    const L = HAIR.long;
    shell.push([-(hw + L.over), top + L.lift - L.crown, back - L.over, hw + L.over, top + L.lift, front + L.over - L.fringe[0].ahead, L.round]);
    const sweep = (H.w + L.over * 2) * L.sweep;
    const sx = -(hw + L.over) + 0.006;
    shell.push([sx, top + L.lift - 0.004, H.z + 0.006 - H.d * 0.45, sx + sweep, top + L.lift + L.part - 0.004, H.z + 0.006 + H.d * 0.45, 0.008]);
    const up = (B.fit?.narrow ?? 0) * L.rise;
    shell.push([-(hw + L.side), Math.min(bot - L.below + up, H.y - H.h * L.nape), back - L.back, hw + L.side, top - L.inset, back + L.inset, L.round]);
    both(hw - L.inset, hw + L.side, bot + L.jaw + up, top - L.inset, back - L.back, front - L.temple, 0.016);
    both(hw - L.inset, hw + L.side, bot - L.lock.low + up, top - L.lock.top, front - L.lock.front, front - L.lock.ahead, 0.016);
    for (const f of L.fringe) fringe(f, 0.014);
    const fb = B.fit?.back ?? 0;
    pivot = [0, bot + L.pivot, back - L.depth / 2 - fb];
    const lw = hw + L.side - L.taper - (B.fit?.narrow ?? 0);
    const low = bot - L.down;
    drape.push([-lw, low, back - L.depth - fb, lw, bot + L.pivot + L.hang, back - fb, 0.022]);
    const strand = (lw * 2) / L.strands.length;
    L.strands.forEach((drop, i) => {
      const x0 = -lw + strand * i + 0.003;
      drape.push([x0, low - drop - L.end / 2 + 0.004, back - L.depth + 0.004 - fb, x0 + strand - 0.006, low + L.end / 2 + 0.004, back - 0.004 - fb, 0.016]);
    });
    return { shell, drape, pivot };
  }
  if (style === "bob") {
    const O = HAIR.bob;
    shell.push([-(hw + O.over), top - O.crown, back - O.over, hw + O.over, top + O.lift, front + O.over, O.round]);
    const below = O.below - (B.fit?.narrow ?? 0) * O.rise;
    const side = O.side - (B.fit?.narrow ?? 0);
    shell.push([-(hw + side), bot - below, back - O.back, hw + side, top - O.inset, back + O.inset, 0.02]);
    both(hw - O.inset, hw + side, bot - below, top - O.inset, back - O.back, front - O.temple, 0.014);
    both(hw - O.inset, hw + side, bot - below + O.below - O.tip.low, bot + O.tip.high, front - O.tip.front, front - O.tip.ahead, 0.012);
    for (const f of O.fringe) fringe(f, 0.012);
    return { shell, drape, pivot };
  }
  if (style === "bald") return { shell, drape, pivot };
  if (style === "afro") {
    const A = HAIR.afro;
    shell.push([-(hw + A.side), H.y + A.low, back - A.back, hw + A.side, top + A.lift, front - A.temple, A.round]);
    shell.push([-(hw + A.side), top - A.line, front - A.temple - A.round, hw + A.side, top + A.lift, front + A.ahead, A.round]);
    shell.push([-(hw + A.side - A.hem), H.y - H.h * A.nape, back - A.back + A.hem, hw + A.side - A.hem, H.y + A.low + A.hem, back + A.inset, A.round * 0.7]);
    return { shell, drape, pivot };
  }
  if (style === "bun") {
    const U = HAIR.bun;
    const K = U.knot;
    shell.push([-(hw + U.over), top - U.crown, back - U.over, hw + U.over, top + U.lift, front + U.over, U.round]);
    shell.push([-(hw + U.shell), H.y - H.h * U.nape, back - U.shell, hw + U.shell, top - U.inset, back + U.inset, 0.016]);
    both(hw - U.inset, hw + U.shell, ear - U.ear, top - U.inset, back - U.shell, front - U.temple, 0.012);
    const base = top + U.lift - K.sink;
    const kz = back + K.back;
    shell.push([-U.band.w / 2, base, kz - U.band.d / 2, U.band.w / 2, base + U.band.h + K.sink, kz + U.band.d / 2, 0.01]);
    shell.push([-K.w / 2, base + U.band.h + K.sink, kz - K.d / 2, K.w / 2, base + U.band.h + K.sink + K.h, kz + K.d / 2, K.round]);
    return { shell, drape, pivot };
  }
  const S = HAIR.short;
  const nape = H.y - H.h * S.nape;
  shell.push([-(hw + S.over), top - S.crown, back - S.over, hw + S.over, top + S.lift, front + S.over, S.round]);
  shell.push([-(hw + S.shell), nape, back - S.shell, hw + S.shell, top - S.inset, back + S.inset, 0.016]);
  both(hw - S.inset, hw + S.shell, ear - S.ear, top - S.inset, back - S.shell, front - S.temple, 0.012);
  both(hw - S.inset, hw + S.burn.out, H.y + S.burn.low, ear, front - S.burn.front, front - S.burn.back, 0.01);
  fringe(S.fringe, 0.012);
  if (style === "ponytail") {
    const T = HAIR.tail;
    const ty = H.y + T.y;
    const tz = back - S.shell - T.d / 2 + 0.01 - (B.fit?.back ?? 0);
    shell.push([-T.w / 2, ty - T.tie / 2, tz - T.d / 2, T.w / 2, ty + T.tie / 2, tz + T.d / 2, 0.01]);
    pivot = [0, ty, tz];
    drape.push([(-T.w * T.taper) / 2, ty - T.h, tz - (T.d * T.taper) / 2, (T.w * T.taper) / 2, ty, tz + (T.d * T.taper) / 2, 0.02]);
  }
  return { shell, drape, pivot };
}

export type BeardShape = HairShape & { stubble: HairSlab[] };

export function beardShape(style: BeardStyle, B: Proportions): BeardShape {
  const H = B.head;
  const front = H.z + H.d / 2;
  const bot = H.y - H.h / 2;
  const hw = H.w / 2;
  const my = H.y - MOUTH.down;
  const mw = MOUTH.w / 2;
  const mt = my + MOUTH.h / 2;
  const mb = my - MOUTH.h / 2;
  const cheek = H.z + EAR.z + EAR.d / 2;
  const P = BEARD.proud;
  const shell: HairSlab[] = [];
  const drape: HairSlab[] = [];
  const stubble: HairSlab[] = [];
  const both = (list: HairSlab[], x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, r: number) => list.push([x0, y0, z0, x1, y1, z1, r], [-x1, y0, z0, -x0, y1, z1, r]);
  const lip = (w: number, h: number, d: number, low: number) => shell.push([-w / 2, low, front - 0.003, w / 2, low + h, front + d - 0.003, 0.005]);
  const burns = () => {
    const U = BEARD.burns;
    both(shell, hw - 0.004, hw + U.w, H.y + U.low, H.y + EAR.y + EAR.h / 2 + U.up, cheek + 0.002, cheek + U.d, 0.004);
  };
  const full = () => {
    const F = BEARD.full;
    both(shell, hw - F.side - 0.002, hw + F.side, bot - F.low, H.y + F.up, cheek, front - F.front, 0.01);
    shell.push([-(hw - F.side), bot - F.low, front - F.back, hw - F.side, mb - 0.005, front + P, 0.014]);
    both(shell, mw + 0.005, hw - 0.004, mb - 0.005, H.y - F.cheek, front - F.front, front + P - 0.003, 0.01);
    shell.push([-(mw + 0.008), mt + 0.002, front - 0.01, mw + 0.008, H.y - F.lip, front + P, 0.006]);
  };
  let pivot: [number, number, number] = [0, bot, front];
  if (style === "stubble") {
    const T = BEARD.stubble;
    const z0 = front - T.inset;
    const z1 = front + BEARD.flush;
    stubble.push([-(mw + 0.004), mt + 0.002, z0, mw + 0.004, H.y - T.nose, z1, 0.003]);
    stubble.push([-(hw - T.side), bot + 0.006, z0, hw - T.side, mb - 0.003, z1, 0.003]);
    both(stubble, mw + 0.003, hw - T.side, mb - 0.003, H.y - T.top, z0, z1, 0.003);
    both(stubble, hw - T.inset, hw + BEARD.flush, bot + 0.006, H.y - T.jaw, cheek + 0.004, front - T.jaw, 0.003);
  } else if (style === "moustache") {
    const M = BEARD.moustache;
    lip(M.w, M.h, M.d, mt + 0.001);
  } else if (style === "thick_moustache") {
    const M = BEARD.thick;
    lip(M.w, M.h, M.d, mt - 0.001);
    both(shell, M.w / 2 - M.end, M.w / 2, my - M.drop, mt + 0.004, front - 0.003, front + M.d - 0.005, 0.005);
  } else if (style === "goatee") {
    const G = BEARD.goatee;
    const M = BEARD.moustache;
    lip(M.w * 0.92, M.h * 0.85, M.d, mt + 0.001);
    shell.push([-G.w / 2, bot - G.low, front - G.back, G.w / 2, mb - 0.004, front + P, 0.01]);
    both(shell, mw - 0.002, mw + G.link, mb - 0.004, mt + 0.004, front - 0.006, front + 0.01, 0.004);
  } else if (style === "sideburns") burns();
  else {
    full();
    if (style === "long_beard") {
      const L = BEARD.long;
      const low = bot - BEARD.full.low;
      const z1 = front + L.ahead;
      pivot = [0, low + L.pivot, z1 - L.depth / 2];
      const dw = hw * L.w - (B.fit?.narrow ?? 0);
      const tw = hw * L.tipW - (B.fit?.narrow ?? 0) / 2;
      drape.push([-dw, bot - L.drop, z1 - L.depth, dw, low + 0.004, z1, 0.014]);
      drape.push([-tw, bot - L.tip, z1 - L.depth + 0.004, tw, bot - L.drop + 0.01, z1 - 0.004, 0.012]);
    }
  }
  return { shell, drape, pivot, stubble };
}

const hairCache = new Map<string, THREE.BufferGeometry>();

type Fold = { fold: THREE.Group; key: string; w: number; y: [number, number]; z: [number, number] };

type Reach = [THREE.Vector3, THREE.Vector3, number, number];

function foldOf(parent: THREE.Object3D, mesh: THREE.Mesh, key: string): Fold {
  const fold = new THREE.Group();
  fold.name = "body.hair.fold";
  parent.add(fold);
  fold.add(mesh);
  const boxes = mesh.userData.boxes as number[][];
  const lo = (i: number) => Math.min(...boxes.map((b) => b[i]));
  const hi = (i: number) => Math.max(...boxes.map((b) => b[i + 3]));
  return { fold, key, w: Math.max(-lo(0), hi(0)), y: [lo(1), hi(1)], z: [lo(2), hi(2)] };
}

export function foldSwing(y: [number, number], z: [number, number], t: number): { y: number; z: number } {
  const top = y[1];
  const mid = (z[0] + z[1]) / 2;
  const c = Math.cos(t);
  const s = Math.sin(t);
  return { y: top - (top * c - mid * s), z: mid - (top * s + mid * c) };
}

// `press` pushes the fold toward its parent's front (+z): hair lain on, pressed flat under the head and shoulders.
function narrow(f: Fold, reach: Reach[], swing = 0, press = 0): void {
  f.fold.scale.x = 1;
  f.fold.position.x = 0;
  const at = swing ? foldSwing(f.y, f.z, swing) : null;
  if (at || press || f.fold.rotation.x || f.fold.position.z) {
    f.fold.rotation.x = swing;
    f.fold.position.y = at?.y ?? 0;
    f.fold.position.z = (at?.z ?? 0) + press;
  }
  const parent = f.fold.parent!;
  parent.updateWorldMatrix(true, false);
  const inv = parent.matrixWorld.clone().invert();
  if (at || press) inv.premultiply(new THREE.Matrix4().makeRotationX(-swing).multiply(new THREE.Matrix4().makeTranslation(0, -(at?.y ?? 0), -((at?.z ?? 0) + press))));
  let lo = -f.w;
  let hi = f.w;
  const p = new THREE.Vector3();
  for (const [a, b, r, sx] of reach)
    for (let i = 0; i <= FOLD.steps; i++) {
      p.lerpVectors(a, b, i / FOLD.steps).applyMatrix4(inv);
      const gy = Math.max(0, f.y[0] - p.y - r, p.y - r - f.y[1]);
      const gz = Math.max(0, f.z[0] - p.z - r, p.z - r - f.z[1]);
      const k = Math.min(1, Math.max(0, 1 - Math.max(gy, gz) / FOLD.blend));
      if (k <= 0) continue;
      if (sx > 0) hi = Math.min(hi, f.w - k * Math.max(0, f.w - (p.x - r - FOLD.margin)));
      else lo = Math.max(lo, -f.w + k * Math.max(0, p.x + r + FOLD.margin + f.w));
    }
  if (lo === -f.w && hi === f.w) return;
  const least = FOLD.least * 2 * f.w;
  if (hi - lo < least) {
    const c = (hi + lo) / 2;
    lo = c - least / 2;
    hi = c + least / 2;
  }
  f.fold.scale.x = (hi - lo) / (2 * f.w);
  f.fold.position.x = (hi + lo) / 2;
}

function hairMesh(key: string, slabs: HairSlab[], mat: THREE.Material, name: string, at: THREE.Vector3): THREE.Mesh {
  const local = slabs.map(([x0, y0, z0, x1, y1, z1]) => [x0 - at.x, y0 - at.y, z0 - at.z, x1 - at.x, y1 - at.y, z1 - at.z]);
  let g = hairCache.get(key);
  if (!g) {
    g = mergeSafe(local.map(([x0, y0, z0, x1, y1, z1], i) => softBox(x1 - x0, y1 - y0, z1 - z0, slabs[i][6]).clone().translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)));
    hairCache.set(key, g);
  }
  const m = new THREE.Mesh(g, mat);
  m.name = name;
  m.userData.boxes = local;
  return m;
}

export const RIG_BOUNDS = { y: 0.9, r: 1.4 };

export const skins = new Map<string, THREE.BufferGeometry>();

function skinKey(look: Look): string {
  return JSON.stringify([look.body, look.outfit, look.build ?? "medium"]);
}

function fitBounds(skin: THREE.SkinnedMesh, blocks: { bone: THREE.Object3D; geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }[]): void {
  const bones = [...new Set(blocks.map((b) => b.bone))];
  let reach = 0;
  for (const b of blocks) {
    if (!b.geometry.boundingBox) b.geometry.computeBoundingBox();
    const box = geoBox(b.geometry).clone().applyMatrix4(b.matrix);
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) reach = Math.max(reach, Math.hypot(x, y, z));
  }
  const inv = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const span = new THREE.Box3();
  const sphere = skin.boundingSphere ?? (skin.boundingSphere = new THREE.Sphere());
  skin.updateMatrixWorld = function (this: THREE.SkinnedMesh, force?: boolean) {
    THREE.SkinnedMesh.prototype.updateMatrixWorld.call(this, force);
    inv.copy(this.matrixWorld).invert();
    span.makeEmpty();
    for (const b of bones) span.expandByPoint(at.setFromMatrixPosition(b.matrixWorld).applyMatrix4(inv));
    span.getBoundingSphere(sphere);
    sphere.radius += reach;
  };
}

function mergeIntoSkin(root: THREE.Group, joints: Record<JointName, THREE.Group>, keep: Set<THREE.Object3D>, look: Look): void {
  root.updateMatrixWorld(true);
  const bones = JOINTS.map((n) => joints[n]);
  const index = new Map<THREE.Object3D, number>(bones.map((b, i) => [b, i]));
  const skeleton = new THREE.Skeleton(bones as unknown as THREE.Bone[]);
  const groups = new Map<string, { material: THREE.Material; shadow: boolean; name: string; meshes: THREE.Mesh[]; blocks: { bone: THREE.Object3D; geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] }>();
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && index.has(o.parent!) && !keep.has(o)) meshes.push(o as THREE.Mesh);
  });
  const lookKey = skinKey(look);
  for (const mesh of meshes) {
    const material = mesh.material as THREE.Material;
    const key = `${material.uuid}:${mesh.castShadow}`;
    let g = groups.get(key);
    if (!g) {
      g = { material, shadow: mesh.castShadow, name: mesh.name, meshes: [], blocks: [] };
      groups.set(key, g);
    }
    g.meshes.push(mesh);
    g.blocks.push({ bone: mesh.parent!, geometry: mesh.geometry, matrix: mesh.matrix.clone() });
  }
  let k = 0;
  for (const g of groups.values()) {
    const cacheKey = `${lookKey}:${k++}:${g.name}:${g.shadow}`;
    let geometry = skins.get(cacheKey);
    if (!geometry) {
      const parts = g.meshes.map((mesh) => {
        const part = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
        const n = part.getAttribute("position").count;
        const bone = index.get(mesh.parent!)!;
        const skinIndex = new Uint16Array(n * 4);
        const skinWeight = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) {
          skinIndex[i * 4] = bone;
          skinWeight[i * 4] = 1;
        }
        part.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndex, 4));
        part.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeight, 4));
        return part;
      });
      geometry = mergeSafe(parts);
      geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, RIG_BOUNDS.y, 0), RIG_BOUNDS.r);
      skins.set(cacheKey, geometry);
      for (const p of parts) p.dispose();
    }
    for (const mesh of g.meshes) mesh.removeFromParent();
    const skin = new THREE.SkinnedMesh(geometry, g.material);
    skin.name = g.name;
    skin.castShadow = g.shadow;
    skin.receiveShadow = true;
    skin.boundingSphere = geoSphere(geometry).clone();
    root.add(skin);
    skin.bind(skeleton, new THREE.Matrix4());
    fitBounds(skin, g.blocks);
    const probe = new THREE.Mesh(undefined, g.material);
    const blocks = g.blocks;
    skin.raycast = (ray, hits) => {
      for (const b of blocks) {
        setGeometry(probe, b.geometry);
        probe.matrixWorld.multiplyMatrices(b.bone.matrixWorld, b.matrix);
        const found: THREE.Intersection[] = [];
        THREE.Mesh.prototype.raycast.call(probe, ray, found);
        for (const h of found) hits.push({ ...h, object: skin });
      }
    };
  }
}

export function buildRig(look: Look = lookFor("male"), opts: { merged?: boolean } = {}): Rig {
  const O = look.outfit;
  const mat = (color: string, roughness: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });
  const suit = mat(O.top.color, 0.86);
  const suitLight = mat(O.top.light, 0.82);
  const suitDeep = mat(O.bottom.color, 0.88);
  const suitJoint = mat(O.top.joint, 0.8);
  const accent = mat(O.accents.color, 0.6);
  const skin = mat(O.skin.color, 0.62);
  const skinShade = mat(O.skin.shade, 0.66);
  const hair = mat(O.hair.color, 0.62);
  const shoe = mat(O.shoes.color, 0.78);
  const sole = mat(O.shoes.sole, 0.6);
  const eye = mat(O.face.eye, 0.25);
  const white = mat(O.face.white, 0.3);
  const mouth = mat(O.face.mouth, 0.55);
  const materials = [suit, suitLight, suitDeep, suitJoint, accent, skin, skinShade, hair, shoe, sole, eye, white, mouth];

  const root = new THREE.Group();
  root.name = `character.${look.body}`;
  const joints = {} as Record<JointName, THREE.Group>;
  for (const name of JOINTS) {
    const g = new THREE.Group();
    g.name = name;
    const order = ORDER[name];
    if (order) g.rotation.order = order;
    g.position.set(...OFFSET[name]);
    joints[name] = g;
  }
  for (const name of JOINTS) {
    const p = PARENT[name];
    (p ? joints[p] : root).add(joints[name]);
  }

  const j = joints;
  const B = proportionsFor(look.body, look.build);
  const az = (part: Ahead) => B.ahead?.[part] ?? 0;
  block(j.hips, B.hips.w, B.hips.h, B.hips.d, suitDeep, 0, B.hips.y, az("hips"), "body.hips");
  const inner = O.top.inner ? mat(O.top.inner, 0.8) : null;
  const facing = O.top.inner ? mat(O.top.inner, 0.9, { emissive: new THREE.Color(O.top.inner), emissiveIntensity: 0.3 }) : null;
  if (inner && facing) materials.push(inner, facing);
  const J = B.jacket;
  block(j.spine, B.waist.w, B.waist.h, B.waist.d, O.top.cropped && inner ? inner : suit, 0, B.waist.y, az("waist"), "body.waist");
  block(j.hips, B.hips.w + J.flare, J.hem, B.hips.d + J.flare, suit, 0, J.hemY, az("hips"), "body.jacket.hem", 0.012);
  block(j.hips, B.hips.w + J.flare + 0.004, J.band, B.hips.d + J.flare + 0.004, suitJoint, 0, J.hemY - J.hem / 2 + J.band / 2, az("hips"), "body.jacket.band", 0.006);
  const placket = facing ?? suitJoint;
  const pw = inner ? HAIR.open.w : J.zip;
  if (inner) {
    const M = PROPORTIONS[look.body];
    const zf = Math.max(M.chest.d, M.waist.d, M.hips.d + M.jacket.flare) / 2 + HAIR.open.inset;
    const strip = (parent: THREE.Object3D, y0: number, y1: number, depth: number, ahead: number, part: "chest" | "waist" | "hips") => {
      const grow = (B[part].d - M[part].d) / 2 + az(part);
      const t = zf + ahead - depth / 2 + 0.003 + (B[part].d - M[part].d) / 2;
      block(parent, pw, y1 - y0, t, placket, 0, (y0 + y1) / 2, zf + grow + ahead - t / 2, "body.top.inner", 0.0008);
    };
    strip(j.chest, B.chest.y - B.chest.h / 2 - HAIR.open.lap, B.chest.y + B.chest.h / 2 - 0.035, B.chest.d, 0.0012, "chest");
    strip(j.spine, B.waist.y - B.waist.h / 2, B.waist.y + B.waist.h / 2 + HAIR.open.lap, B.waist.d, 0.0006, "waist");
    strip(j.hips, J.hemY - J.hem / 2 + J.band, J.hemY + J.hem / 2 + HAIR.open.lap, B.hips.d + J.flare, 0, "hips");
  } else {
    block(j.chest, pw, B.chest.h * 0.9, 0.01, placket, 0, B.chest.y - B.chest.h * 0.05, B.chest.d / 2 + az("chest") + HAIR.open.inset, "body.top.inner", 0.004);
    block(j.spine, pw, B.waist.h - 0.01, 0.01, placket, 0, B.waist.y, B.waist.d / 2 + az("waist") + HAIR.open.inset, "body.top.inner", 0.004);
    block(j.hips, pw, J.hem - J.band, 0.01, placket, 0, J.hemY + J.band / 2, (B.hips.d + J.flare) / 2 + az("hips") + HAIR.open.inset, "body.top.inner", 0.004);
  }
  const girth = j.spine.children.find((c) => c.name === "body.waist") ?? null;
  const slack = 1 - PROPORTIONS[look.body].waist.w / B.waist.w;
  const shallow = 1 - PROPORTIONS[look.body].waist.d / B.waist.d;
  const girthFront = az("waist") + B.waist.d / 2;
  const belly = bellyOf(look.body, look.build);
  let tuck: THREE.Group | null = null;
  if (belly) {
    const { front, rear } = belly;
    tuck = new THREE.Group();
    tuck.name = "body.belly.tuck";
    tuck.position.z = rear;
    j.spine.add(tuck);
    for (const [share, lo, hi] of BELLY.tiers) {
      const tip = (front - rear) * share;
      const y0 = belly.y - belly.h / 2 + belly.h * lo;
      const y1 = belly.y - belly.h / 2 + belly.h * hi;
      block(tuck, belly.w, y1 - y0, tip, O.top.cropped && inner ? inner : suit, 0, (y0 + y1) / 2, tip / 2, "body.belly", BELLY.bevel);
      block(tuck, pw, y1 - y0, 0.01, placket, 0, (y0 + y1) / 2, tip + HAIR.open.inset, "body.top.inner", 0.004);
    }
  }
  block(j.chest, B.chest.w, B.chest.h, B.chest.d, suit, 0, B.chest.y, az("chest"), "body.chest");
  if (O.top.panel) block(j.chest, B.chest.w * 0.5, B.chest.h * 0.55, 0.01, suitLight, 0, B.chest.y + 0.02, B.chest.d / 2 + az("chest") + 0.001, "body.chest.panel", 0.004);
  block(j.chest, B.collar.w, B.collar.h, B.collar.d, suitJoint, 0, B.collar.y, 0, "body.collar", 0.01);
  block(j.neck, B.neck.w, B.neck.h, B.neck.w, skinShade, 0, B.neck.y, 0, "body.neck", 0.012);

  const H = B.head;
  const pupils: THREE.Mesh[] = [];
  const brows: THREE.Mesh[] = [];
  block(j.head, H.w, H.h, H.d, skin, 0, H.y, H.z, "body.head", 0.03);
  const front = H.z + H.d / 2;
  const shape = hairShape(O.hair.style, B);
  const key = `${look.body}:${look.build ?? "medium"}:${O.hair.style}`;
  if (shape.shell.length) j.head.add(hairMesh(`${key}:shell`, shape.shell, hair, "body.hair", new THREE.Vector3()));
  const hang = new THREE.Group();
  hang.name = "body.hair.hang";
  hang.position.set(...shape.pivot);
  hang.rotation.order = "YXZ";
  j.head.add(hang);
  const folds: Fold[] = [];
  if (shape.drape.length && B.fit && O.hair.style === "long") {
    const up = new THREE.Vector3(...OFFSET.neck).add(new THREE.Vector3(...OFFSET.head)).negate();
    const flat = shape.drape.map(([x0, y0, z0, x1, y1, z1, r]): HairSlab => [x0, y0, Math.max(z0, z1 - HAIR.long.flat), x1, y1, z1, Math.min(r, HAIR.long.flat / 2 - 1e-3)]);
    folds.push(foldOf(j.chest, hairMesh(`${key}:drape`, flat, hair, "body.hair.drape", up), `hair:${O.hair.style}`));
  } else if (shape.drape.length) folds.push(foldOf(hang, hairMesh(`${key}:drape`, shape.drape, hair, "body.hair.drape", hang.position), `hair:${O.hair.style}`));
  let beardHang: THREE.Group | null = null;
  if (O.beard) {
    const whisker = O.beard.color === O.hair.color ? hair : mat(O.beard.color, 0.62);
    if (whisker !== hair) materials.push(whisker);
    const beard = beardShape(O.beard.style, B);
    const bkey = `${look.body}:${look.build ?? "medium"}:beard:${O.beard.style}`;
    if (beard.shell.length) j.head.add(hairMesh(`${bkey}:shell`, beard.shell, whisker, "body.beard", new THREE.Vector3()));
    if (beard.stubble.length) {
      const shadow = mat(O.beard.stubble, 0.66);
      materials.push(shadow);
      j.head.add(hairMesh(`${bkey}:stubble`, beard.stubble, shadow, "body.stubble", new THREE.Vector3()));
    }
    if (beard.drape.length) {
      const chin = new THREE.Group();
      chin.name = "body.beard.hang";
      chin.position.set(...beard.pivot);
      j.head.add(chin);
      folds.push(foldOf(chin, hairMesh(`${bkey}:drape`, beard.drape, whisker, "body.beard.drape", chin.position), `beard:${O.beard.style}`));
      beardHang = chin;
    }
  }
  const lids: THREE.Object3D[] = [];
  for (const sx of [-1, 1]) {
    const lid = new THREE.Group();
    lid.name = "body.lid";
    lid.position.set(sx * EYE.x, H.y + EYE.y + EYE.h / 2, front + 0.01);
    block(lid, EYE.w + 0.006, EYE.h + 0.004, 0.008, skin, 0, -(EYE.h + 0.004) / 2, 0, "body.lid.skin", 0.005);
    lid.scale.y = 0;
    lid.visible = false;
    j.head.add(lid);
    lids.push(lid);
    block(j.head, EYE.w, EYE.h, 0.012, white, sx * EYE.x, H.y + EYE.y, front + 0.002, "body.eye.white", 0.006);
    pupils.push(block(j.head, EYE.pw, EYE.ph, 0.012, eye, sx * EYE.x, H.y + EYE.y, front + 0.006, "body.eye", 0.005));
    const soft = O.face.brows === "soft";
    const brow = block(j.head, soft ? HAIR.brow.w : 0.05, soft ? HAIR.brow.h : 0.012, 0.012, hair, sx * EYE.x, H.y + EYE.brow, front + 0.004, "body.brow", 0.004);
    if (soft) brow.rotation.z = -sx * HAIR.brow.tilt;
    brows.push(brow);
    if (O.face.lashes) block(j.head, HAIR.lash.w, HAIR.lash.h, 0.012, eye, sx * (EYE.x + HAIR.lash.out), H.y + EYE.y + HAIR.lash.up, front + 0.006, "body.lash", 0.003);
    block(j.head, EAR.w, EAR.h, EAR.d, skinShade, sx * (H.w / 2 + EAR.out), H.y + EAR.y, H.z + EAR.z, "body.ear", 0.008);
  }
  block(j.head, 0.026, 0.026, 0.02, skinShade, 0, H.y - 0.025, front + 0.006, "body.nose", 0.008);
  block(j.head, MOUTH.w, MOUTH.h, MOUTH.d, mouth, ...facePoint(B, "mouth"), "body.mouth", 0.005);

  const bulk = armBulk(look.body, look.build);
  const bulks: THREE.Mesh[] = [];
  for (const side of ["L", "R"] as const) {
    const sx = side === "L" ? 1 : -1;
    const out = (part: Outward) => sx * (B.out?.[part] ?? 0);
    const ua = j[`upperArm.${side}`];
    block(ua, B.shoulder.s, B.shoulder.s, B.shoulder.s, suit, out("shoulder"), -0.02, 0, "body.shoulder");
    block(ua, B.upperArm.w, DIM.upperArm - 0.03, B.upperArm.d, suit, out("upperArm"), -DIM.upperArm / 2, az("upperArm"), "body.upperArm");
    if (bulk) bulks.push(block(ua, bulk.w, DIM.upperArm * ARM_BULK.len, bulk.d, suit, out("upperArm") + (sx * (bulk.w - B.upperArm.w)) / 2, -DIM.upperArm * ARM_BULK.at, az("upperArm"), "body.upperArm.bulk", ARM_BULK.bevel));
    const fa = j[`forearm.${side}`];
    block(fa, B.elbow.s, B.elbow.s, B.elbow.s, suitJoint, out("elbow"), 0, 0, "body.elbow", 0.022);
    block(fa, B.forearm.w, B.forearm.len - 0.04, B.forearm.d, suit, out("forearm"), -B.forearm.len / 2 - 0.01, az("forearm"), "body.forearm");
    block(fa, B.forearm.w + 0.01, B.cuff.h, B.forearm.d + 0.01, accent, out("forearm"), -B.cuff.y, az("forearm"), "body.cuff", 0.008);
    const hand = j[`hand.${side}`];
    block(hand, B.hand.w, B.hand.h, B.hand.d, skin, 0, -B.hand.y, 0.004, "body.hand", 0.016);
    block(hand, 0.028, 0.045, 0.03, skin, -sx * 0.034, -0.035, 0.024, "body.thumb", 0.009);
    const th = j[`thigh.${side}`];
    block(th, B.thigh.w, DIM.thigh - 0.02, B.thigh.d, suitDeep, out("thigh"), -DIM.thigh / 2 + 0.01, az("thigh"), "body.thigh");
    const sh = j[`shin.${side}`];
    block(sh, B.knee.s, B.knee.s * 0.8, B.knee.s, suitDeep, out("knee"), 0, 0.004 + az("knee"), "body.knee", 0.024);
    block(sh, B.shin.w, B.shin.len, B.shin.d, suitDeep, out("shin"), -B.shin.len / 2 - 0.035, az("shin"), "body.shin");
    const ft = j[`foot.${side}`];
    block(ft, B.shoe.w, B.shoe.h, B.shoe.d, shoe, 0, B.shoe.y, B.shoe.z, "body.shoe", 0.022);
    block(ft, B.shoe.w + 0.006, B.sole.h, B.shoe.d + 0.006, sole, 0, B.sole.y, B.shoe.z, "body.sole", 0.007);
  }

  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = !FLUSH.test(o.name);
      o.receiveShadow = true;
    }
  });

  const nearby: Nearby = { boxes: new Float64Array(0), count: 0, stamp: 0 };
  if (O.dress) clothe({ joints: j, dress: O.dress, mat, materials, nearby });
  const guard = O.dress ? guardOf(j, hang) : null;

  const headTop = headTopOf(root, joints.head);
  if (opts.merged) mergeIntoSkin(root, joints, new Set([...pupils, ...brows]), look);

  let current = 1;
  const pupilBase = pupils.map((m) => m.position.clone());
  const browBase = brows.map((m) => m.position.clone());
  return {
    root,
    joints,
    materials,
    headTop,
    setNearby(boxes: Float64Array, count: number) {
      nearby.boxes = boxes;
      nearby.count = count;
      nearby.stamp++;
    },
    setLids(closed: number) {
      const k = Math.min(1, Math.max(0, closed));
      for (const l of lids) {
        l.scale.y = Math.max(1e-3, k);
        l.visible = k > 0.01;
      }
    },
    setHang(pitch: number, nod = 0, turn = 0) {
      const bow = Math.min(HANG.max, Math.max(-HANG.back, B.fit ? nod : pitch));
      hang.rotation.x = -bow * HANG.follow;
      hang.rotation.y = -turn * HANG.twist;
      if (beardHang) {
        beardHang.rotation.x = -Math.min(HANG.max, Math.max(-HANG.back, nod)) * HANG.follow;
        beardHang.scale.y = Math.max(BEARD.long.least, 1 - Math.max(0, nod) * BEARD.long.tuck);
      }
    },
    settle() {
      if (guard) settle(guard, root);
    },
    setReach(drape?: Record<string, number>) {
      if (tuck) tuck.scale.z = Math.max(BELLY.least, 1 - (drape?.belly ?? 0));
      if (bulk) {
        const y = drape?.bulk ?? 0;
        for (const m of bulks) {
          m.scale.x = 1 - y * (1 - B.upperArm.w / bulk.w);
          m.scale.z = 1 - y * (1 - B.upperArm.d / bulk.d);
        }
      }
      if (girth && slack > 0) {
        const y = drape?.waist ?? 0;
        girth.scale.x = 1 - slack * y;
        girth.scale.z = 1 - Math.max(0, shallow) * y;
        girth.position.z = girthFront - (B.waist.d / 2) * girth.scale.z;
      }
      // A lain-on pack pressed flat (anim/kits/chest-layers.ts, which loads with the moves, sets it).
      j.chest.userData.reach?.(drape);
      if (!folds.length) return;
      const reach: Reach[] = [];
      for (const side of ["L", "R"] as const) {
        const at = (name: JointName, y = 0) => new THREE.Vector3(0, y, 0).applyMatrix4(joints[name].matrixWorld);
        joints[`hand.${side}`].updateWorldMatrix(true, false);
        const S = at(`upperArm.${side}`);
        const E = at(`forearm.${side}`);
        const W = at(`hand.${side}`);
        const T = at(`hand.${side}`, -(B.hand.y + B.hand.h / 2));
        const r = (p: { w: number; d: number }) => (Math.max(p.w, p.d) / 2) * FOLD.round;
        const sx = side === "L" ? 1 : -1;
        reach.push([S, E, r(B.upperArm), sx], [E, W, r(B.forearm), sx], [W, T, r(B.hand), sx]);
      }
      for (const f of folds) narrow(f, reach, drape?.[f.key] ?? 0, drape?.[`${f.key}:press`] ?? 0);
    },
    setGaze(g: [number, number]) {
      pupils.forEach((m, i) => m.position.set(pupilBase[i].x + g[0] * EYE.shiftX, pupilBase[i].y + g[1] * EYE.shiftY, pupilBase[i].z));
      brows.forEach((m, i) => m.position.set(browBase[i].x, browBase[i].y + Math.max(0, g[1]) * EYE.browLift, browBase[i].z));
    },
    setOpacity(o: number) {
      if (o === current) return;
      current = o;
      const fading = o < 0.999;
      for (const m of materials) {
        if (m.alphaHash !== fading) {
          m.alphaHash = fading;
          m.needsUpdate = true;
        }
        m.opacity = o;
      }
      root.visible = o > 0.01;
    },
  };
}
