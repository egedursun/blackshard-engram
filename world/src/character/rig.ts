import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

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
  suit: "#3d5a94",
  suitLight: "#4a6aa8",
  suitDeep: "#28324f",
  suitJoint: "#33497c",
  accent: "#ff8a5c",
  skin: "#f1c6a4",
  skinShade: "#e2b08e",
  hair: "#3b2a24",
  shoe: "#2b2f37",
  sole: "#eef1f5",
  eye: "#1d2029",
  white: "#ffffff",
  mouth: "#b8574a",
};

export const BLOCK = {
  bevel: 0.018,
  segments: 3,
  head: { w: 0.285, h: 0.28, d: 0.27, y: 0.13, z: 0.008 },
  hair: { over: 0.014, fringe: 0.05, back: 0.07 },
  neck: { w: 0.09, h: 0.1, y: 0.02 },
  chest: { w: 0.34, h: 0.29, d: 0.2, y: 0.115 },
  collar: { w: 0.15, h: 0.035, d: 0.13, y: 0.262 },
  waist: { w: 0.3, h: 0.13, d: 0.185, y: 0.05 },
  belt: { h: 0.034, y: 0.004 },
  hips: { w: 0.31, h: 0.15, d: 0.195, y: -0.02 },
  shoulder: { s: 0.11 },
  upperArm: { w: 0.098, d: 0.1 },
  elbow: { s: 0.09 },
  forearm: { w: 0.086, d: 0.088, len: 0.215 },
  cuff: { h: 0.03, y: 0.205 },
  hand: { w: 0.078, h: 0.09, d: 0.055, y: 0.05 },
  thigh: { w: 0.148, d: 0.15 },
  knee: { s: 0.13 },
  shin: { w: 0.128, d: 0.13, len: 0.36 },
  shoe: { w: 0.11, h: 0.072, d: 0.235, y: -0.026, z: 0.046 },
  sole: { h: 0.018, y: -0.052 },
};

export const EYE = { w: 0.036, h: 0.05, x: 0.058, y: 0.006, pw: 0.02, ph: 0.028, brow: 0.05, shiftX: 0.006, shiftY: 0.009, browLift: 0.007 };

export type Rig = {
  root: THREE.Group;
  joints: Record<JointName, THREE.Group>;
  materials: THREE.MeshStandardMaterial[];
  setOpacity(o: number): void;
  setGaze?(g: [number, number]): void;
};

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

export function buildRig(): Rig {
  const mat = (color: string, roughness: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });
  const suit = mat(PALETTE.suit, 0.86);
  const suitLight = mat(PALETTE.suitLight, 0.82);
  const suitDeep = mat(PALETTE.suitDeep, 0.88);
  const suitJoint = mat(PALETTE.suitJoint, 0.8);
  const accent = mat(PALETTE.accent, 0.6);
  const skin = mat(PALETTE.skin, 0.62);
  const skinShade = mat(PALETTE.skinShade, 0.66);
  const hair = mat(PALETTE.hair, 0.42);
  const shoe = mat(PALETTE.shoe, 0.34);
  const sole = mat(PALETTE.sole, 0.6);
  const eye = mat(PALETTE.eye, 0.25);
  const white = mat(PALETTE.white, 0.3);
  const mouth = mat(PALETTE.mouth, 0.55);
  const materials = [suit, suitLight, suitDeep, suitJoint, accent, skin, skinShade, hair, shoe, sole, eye, white, mouth];

  const root = new THREE.Group();
  root.name = "character";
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
  const B = BLOCK;
  block(j.hips, B.hips.w, B.hips.h, B.hips.d, suitDeep, 0, B.hips.y, 0, "body.hips");
  block(j.spine, B.waist.w, B.waist.h, B.waist.d, suit, 0, B.waist.y, 0, "body.waist");
  block(j.spine, B.waist.w + 0.008, B.belt.h, B.waist.d + 0.008, accent, 0, B.belt.y, 0, "body.belt", 0.008);
  block(j.chest, B.chest.w, B.chest.h, B.chest.d, suit, 0, B.chest.y, 0, "body.chest");
  block(j.chest, B.chest.w * 0.5, B.chest.h * 0.55, 0.01, suitLight, 0, B.chest.y + 0.02, B.chest.d / 2 + 0.001, "body.chest.panel", 0.004);
  block(j.chest, B.collar.w, B.collar.h, B.collar.d, accent, 0, B.collar.y, 0, "body.collar", 0.01);
  block(j.neck, B.neck.w, B.neck.h, B.neck.w, skinShade, 0, B.neck.y, 0, "body.neck", 0.012);

  const H = B.head;
  const pupils: THREE.Mesh[] = [];
  const brows: THREE.Mesh[] = [];
  block(j.head, H.w, H.h, H.d, skin, 0, H.y, H.z, "body.head", 0.03);
  const front = H.z + H.d / 2;
  block(j.head, H.w + B.hair.over * 2, 0.075, H.d + B.hair.over * 2, hair, 0, H.y + H.h / 2 - 0.02, H.z, "body.hair.cap", 0.025);
  block(j.head, H.w + B.hair.over * 2, H.h * 0.62, B.hair.back, hair, 0, H.y + H.h * 0.14, H.z - H.d / 2 + B.hair.back / 2 - B.hair.over, "body.hair.back", 0.02);
  block(j.head, H.w * 0.7, B.hair.fringe, 0.04, hair, -0.03, H.y + H.h / 2 - 0.05, front - 0.01, "body.hair.fringe", 0.012);
  for (const sx of [-1, 1]) {
    block(j.head, 0.03, 0.11, H.d * 0.55, hair, sx * (H.w / 2 + 0.006), H.y + 0.045, H.z - 0.03, "body.hair.side", 0.01);
    block(j.head, EYE.w, EYE.h, 0.012, white, sx * EYE.x, H.y + EYE.y, front + 0.002, "body.eye.white", 0.006);
    pupils.push(block(j.head, EYE.pw, EYE.ph, 0.012, eye, sx * EYE.x, H.y + EYE.y, front + 0.006, "body.eye", 0.005));
    brows.push(block(j.head, 0.05, 0.012, 0.012, hair, sx * EYE.x, H.y + EYE.brow, front + 0.004, "body.brow", 0.004));
    block(j.head, 0.022, 0.05, 0.04, skinShade, sx * (H.w / 2 + 0.008), H.y - 0.005, H.z - 0.01, "body.ear", 0.008);
  }
  block(j.head, 0.026, 0.026, 0.02, skinShade, 0, H.y - 0.025, front + 0.006, "body.nose", 0.008);
  block(j.head, 0.06, 0.014, 0.01, mouth, 0, H.y - 0.068, front + 0.002, "body.mouth", 0.005);

  for (const side of ["L", "R"] as const) {
    const sx = side === "L" ? 1 : -1;
    const ua = j[`upperArm.${side}`];
    block(ua, B.shoulder.s, B.shoulder.s, B.shoulder.s, suit, 0, -0.02, 0, "body.shoulder");
    block(ua, B.upperArm.w, DIM.upperArm - 0.03, B.upperArm.d, suit, 0, -DIM.upperArm / 2, 0, "body.upperArm");
    const fa = j[`forearm.${side}`];
    block(fa, B.elbow.s, B.elbow.s, B.elbow.s, suitJoint, 0, 0, 0, "body.elbow", 0.022);
    block(fa, B.forearm.w, B.forearm.len - 0.04, B.forearm.d, suit, 0, -B.forearm.len / 2 - 0.01, 0, "body.forearm");
    block(fa, B.forearm.w + 0.01, B.cuff.h, B.forearm.d + 0.01, accent, 0, -B.cuff.y, 0, "body.cuff", 0.008);
    const hand = j[`hand.${side}`];
    block(hand, B.hand.w, B.hand.h, B.hand.d, skin, 0, -B.hand.y, 0.004, "body.hand", 0.016);
    block(hand, 0.028, 0.045, 0.03, skin, -sx * 0.034, -0.035, 0.024, "body.thumb", 0.009);
    const th = j[`thigh.${side}`];
    block(th, B.thigh.w, DIM.thigh - 0.02, B.thigh.d, suitDeep, 0, -DIM.thigh / 2 + 0.01, 0, "body.thigh");
    const sh = j[`shin.${side}`];
    block(sh, B.knee.s, B.knee.s * 0.8, B.knee.s, suitDeep, 0, 0, 0.004, "body.knee", 0.024);
    block(sh, B.shin.w, B.shin.len, B.shin.d, suitDeep, 0, -B.shin.len / 2 - 0.035, 0, "body.shin");
    const ft = j[`foot.${side}`];
    block(ft, B.shoe.w, B.shoe.h, B.shoe.d, shoe, 0, B.shoe.y, B.shoe.z, "body.shoe", 0.022);
    block(ft, B.shoe.w + 0.006, B.sole.h, B.shoe.d + 0.006, sole, 0, B.sole.y, B.shoe.z, "body.sole", 0.007);
  }

  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  let current = 1;
  const pupilBase = pupils.map((m) => m.position.clone());
  const browBase = brows.map((m) => m.position.clone());
  return {
    root,
    joints,
    materials,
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
