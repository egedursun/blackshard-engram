import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { OUTFITS, PROPORTIONS, lookFor, type HairStyle, type Look, type Proportions } from "./outfit";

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
  bob: { len: 0.27, side: 0.04, back: 0.065, fringe: 0.05, sweep: 0.05, tip: 0.05 },
  long: { over: 0.01, lift: 0.012, crown: 0.062, round: 0.026, part: 0.016, back: 0.06, nape: 0.36, low: 0.04, taper: 0.03, down: 0.13, side: 0.036, lock: 0.04, end: 0.05, fringe: 0.052, sweep: 0.062, strands: [0.014, 0.03, 0.006, 0.026] },
  brow: { w: 0.046, h: 0.009, tilt: 0.16 },
  open: { w: 0.064, inset: 0.002, lap: 0.03 },
  lash: { w: 0.016, h: 0.01, out: 0.022, up: 0.026 },
  tail: { w: 0.07, h: 0.16, d: 0.07, tie: 0.03 },
};

export const FLUSH = /^body\.(eye|brow|lash|nose|mouth|ear|top\.inner|jacket\.band|chest\.panel|cuff)/;

export const EYE = { w: 0.036, h: 0.05, x: 0.058, y: 0.006, pw: 0.02, ph: 0.028, brow: 0.05, shiftX: 0.006, shiftY: 0.009, browLift: 0.007 };

export type Rig = {
  root: THREE.Group;
  joints: Record<JointName, THREE.Group>;
  materials: THREE.MeshStandardMaterial[];
  setOpacity(o: number): void;
  setGaze?(g: [number, number]): void;
  setHang?(pitch: number): void;
  setLids?(closed: number): void;
};

export const HANG = { parts: ["body.hair.back", "body.hair.ends", "body.hair.side", "body.hair.tip", "body.hair.tail", "body.hair.tie"], drop: 0.03, max: 1.1, back: 0, follow: 0.85 };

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

function hairBlocks(head: THREE.Object3D, style: HairStyle, B: Proportions, hair: THREE.Material, front: number): void {
  const H = B.head;
  const top = H.y + H.h / 2;
  if (style === "long") {
    const L = HAIR.long;
    const skull = H.z - H.d / 2;
    const nape = H.y - H.h * L.nape;
    const bottom = H.y - H.h / 2 - L.down;
    block(head, H.w + L.over * 2, L.crown, H.d + L.over * 2, hair, 0, top + L.lift - L.crown / 2, H.z - 0.004, "body.hair.cap", L.round);
    const sweepW = (H.w + L.over * 2) * 0.6;
    block(head, sweepW, L.part, H.d * 0.9, hair, -(H.w + L.over * 2) / 2 + sweepW / 2 + 0.006, top + L.lift + L.part / 2 - 0.004, H.z + 0.006, "body.hair.sweep", 0.008);
    block(head, H.w + L.over * 2, top - nape, L.back, hair, 0, (top + nape) / 2 - 0.004, skull - L.back / 2 + 0.01, "body.hair.back", 0.026);
    const lowW = H.w - L.taper;
    block(head, lowW, nape - bottom, L.low, hair, 0, (nape + bottom) / 2 + 0.002, skull - L.low / 2 + 0.02, "body.hair.lower", 0.022);
    const strand = lowW / L.strands.length;
    L.strands.forEach((drop, i) => {
      block(head, strand - 0.006, L.end + drop, L.low - 0.008, hair, -lowW / 2 + strand * (i + 0.5), bottom - drop / 2 + 0.004, skull - L.low / 2 + 0.024, "body.hair.ends", 0.016);
    });
    const jaw = H.y - H.h / 2 + 0.012;
    for (const sx of [-1, 1]) {
      block(head, L.side, top - jaw - 0.02, H.d * 0.66, hair, sx * (H.w / 2 + L.side / 2 - 0.004), (top + jaw) / 2 - 0.01, H.z - 0.055, "body.hair.side", 0.016);
      const lockBottom = H.y - H.h / 2 - L.lock;
      block(head, L.side, top - 0.04 - lockBottom, 0.06, hair, sx * (H.w / 2 + L.side / 2 - 0.004), (top - 0.04 + lockBottom) / 2, front - 0.048, "body.hair.lock", 0.016);
    }
    block(head, H.w + L.over * 2, L.fringe, 0.04, hair, 0, top - 0.036, front - 0.004, "body.hair.fringe", 0.014);
    block(head, H.w * 0.46, L.fringe + 0.012, 0.042, hair, -L.sweep, top - 0.044, front - 0.001, "body.hair.fringe", 0.014);
    return;
  }
  if (style === "bob") {
    const L = HAIR.bob;
    block(head, H.w + B.hair.over * 2, L.len + 0.06, L.back, hair, 0, top - (L.len + 0.06) / 2 + 0.01, H.z - H.d / 2 + L.back / 2 - B.hair.over, "body.hair.back", 0.02);
    for (const sx of [-1, 1]) {
      block(head, L.side, L.len, H.d * 0.8, hair, sx * (H.w / 2 + L.side / 2 - 0.004), top - L.len / 2 - 0.02, H.z - 0.025, "body.hair.side", 0.014);
      block(head, L.side, L.tip, H.d * 0.3, hair, sx * (H.w / 2 + L.side / 2 - 0.004), top - L.len - 0.02 + L.tip / 2, H.z + H.d * 0.28, "body.hair.tip", 0.012);
    }
    block(head, H.w * 0.56, L.fringe, 0.036, hair, -L.sweep, top - 0.045, front - 0.008, "body.hair.fringe", 0.012);
    block(head, H.w * 0.3, L.fringe * 0.7, 0.032, hair, H.w * 0.3, top - 0.035, front - 0.01, "body.hair.fringe", 0.01);
    return;
  }
  block(head, H.w + B.hair.over * 2, H.h * 0.62, B.hair.back, hair, 0, H.y + H.h * 0.14, H.z - H.d / 2 + B.hair.back / 2 - B.hair.over, "body.hair.back", 0.02);
  block(head, H.w * 0.7, B.hair.fringe, 0.04, hair, -0.03, top - 0.05, front - 0.01, "body.hair.fringe", 0.012);
  for (const sx of [-1, 1]) block(head, 0.024, 0.085, H.d * 0.5, hair, sx * (H.w / 2 + 0.004), H.y + 0.06, H.z - 0.04, "body.hair.side", 0.01);
  if (style === "ponytail") {
    const T = HAIR.tail;
    block(head, T.w, T.tie, T.d, hair, 0, H.y + 0.06, H.z - H.d / 2 - B.hair.over - T.d / 2 + 0.01, "body.hair.tie", 0.01);
    block(head, T.w * 0.85, T.h, T.d * 0.85, hair, 0, H.y + 0.06 - T.h / 2, H.z - H.d / 2 - B.hair.over - T.d / 2 + 0.01, "body.hair.tail", 0.02);
  }
}

export function buildRig(look: Look = lookFor("male")): Rig {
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
  const B = PROPORTIONS[look.body];
  block(j.hips, B.hips.w, B.hips.h, B.hips.d, suitDeep, 0, B.hips.y, 0, "body.hips");
  const inner = O.top.inner ? mat(O.top.inner, 0.8) : null;
  const facing = O.top.inner ? mat(O.top.inner, 0.9, { emissive: new THREE.Color(O.top.inner), emissiveIntensity: 0.3 }) : null;
  if (inner && facing) materials.push(inner, facing);
  const J = B.jacket;
  block(j.spine, B.waist.w, B.waist.h, B.waist.d, O.top.cropped && inner ? inner : suit, 0, B.waist.y, 0, "body.waist");
  block(j.hips, B.hips.w + J.flare, J.hem, B.hips.d + J.flare, suit, 0, J.hemY, 0, "body.jacket.hem", 0.012);
  block(j.hips, B.hips.w + J.flare + 0.004, J.band, B.hips.d + J.flare + 0.004, suitJoint, 0, J.hemY - J.hem / 2 + J.band / 2, 0, "body.jacket.band", 0.006);
  const placket = facing ?? suitJoint;
  const pw = inner ? HAIR.open.w : J.zip;
  if (inner) {
    const zf = Math.max(B.chest.d, B.waist.d, B.hips.d + J.flare) / 2 + HAIR.open.inset;
    const strip = (parent: THREE.Object3D, y0: number, y1: number, depth: number, ahead: number) => {
      const t = zf + ahead - depth / 2 + 0.003;
      block(parent, pw, y1 - y0, t, placket, 0, (y0 + y1) / 2, zf + ahead - t / 2, "body.top.inner", 0.0008);
    };
    strip(j.chest, B.chest.y - B.chest.h / 2 - HAIR.open.lap, B.chest.y + B.chest.h / 2 - 0.035, B.chest.d, 0.0012);
    strip(j.spine, B.waist.y - B.waist.h / 2, B.waist.y + B.waist.h / 2 + HAIR.open.lap, B.waist.d, 0.0006);
    strip(j.hips, J.hemY - J.hem / 2 + J.band, J.hemY + J.hem / 2 + HAIR.open.lap, B.hips.d + J.flare, 0);
  } else {
    block(j.chest, pw, B.chest.h * 0.9, 0.01, placket, 0, B.chest.y - B.chest.h * 0.05, B.chest.d / 2 + HAIR.open.inset, "body.top.inner", 0.004);
    block(j.spine, pw, B.waist.h - 0.01, 0.01, placket, 0, B.waist.y, B.waist.d / 2 + HAIR.open.inset, "body.top.inner", 0.004);
    block(j.hips, pw, J.hem - J.band, 0.01, placket, 0, J.hemY + J.band / 2, (B.hips.d + J.flare) / 2 + HAIR.open.inset, "body.top.inner", 0.004);
  }
  block(j.chest, B.chest.w, B.chest.h, B.chest.d, suit, 0, B.chest.y, 0, "body.chest");
  if (O.top.panel) block(j.chest, B.chest.w * 0.5, B.chest.h * 0.55, 0.01, suitLight, 0, B.chest.y + 0.02, B.chest.d / 2 + 0.001, "body.chest.panel", 0.004);
  block(j.chest, B.collar.w, B.collar.h, B.collar.d, accent, 0, B.collar.y, 0, "body.collar", 0.01);
  block(j.neck, B.neck.w, B.neck.h, B.neck.w, skinShade, 0, B.neck.y, 0, "body.neck", 0.012);

  const H = B.head;
  const pupils: THREE.Mesh[] = [];
  const brows: THREE.Mesh[] = [];
  block(j.head, H.w, H.h, H.d, skin, 0, H.y, H.z, "body.head", 0.03);
  const front = H.z + H.d / 2;
  if (O.hair.style !== "long") block(j.head, H.w + B.hair.over * 2, 0.085, H.d + B.hair.over * 2, hair, 0, H.y + H.h / 2 - 0.016, H.z, "body.hair.cap", 0.034);
  hairBlocks(j.head, O.hair.style, B, hair, front);
  const hang = new THREE.Group();
  hang.name = "body.hair.hang";
  hang.position.set(0, H.y + H.h / 2 - HANG.drop, H.z - H.d / 2);
  j.head.add(hang);
  for (const m of j.head.children.filter((c) => HANG.parts.includes(c.name))) {
    m.position.sub(hang.position);
    hang.add(m);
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
      o.castShadow = !FLUSH.test(o.name);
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
    setLids(closed: number) {
      const k = Math.min(1, Math.max(0, closed));
      for (const l of lids) {
        l.scale.y = Math.max(1e-3, k);
        l.visible = k > 0.01;
      }
    },
    setHang(pitch: number) {
      hang.rotation.x = -Math.min(HANG.max, Math.max(-HANG.back, pitch)) * HANG.follow;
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
