import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { OUTFITS, PROPORTIONS, lookFor, proportionsFor, type Ahead, type HairStyle, type Look, type Outward, type Proportions } from "./outfit";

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
  bob: { over: 0.024, crown: 0.06, lift: 0.022, round: 0.03, back: 0.03, side: 0.03, inset: 0.03, below: 0.012, temple: 0.016, tip: { low: 0.012, high: 0.05, front: 0.075, ahead: 0.014 }, fringe: [{ w: 0.56, x: -0.05, top: 0.02, low: 0.07, back: 0.026, ahead: 0.01 }, { w: 0.3, x: 0.083, top: 0.0175, low: 0.0525, back: 0.026, ahead: 0.006 }] },
  long: { over: 0.02, crown: 0.064, lift: 0.014, round: 0.026, part: 0.016, sweep: 0.6, back: 0.05, side: 0.03, inset: 0.03, below: 0.012, jaw: 0.012, temple: 0.05, lock: { low: 0.04, top: 0.04, front: 0.064, ahead: 0.016 }, pivot: 0.02, hang: 0.012, taper: 0.01, depth: 0.045, down: 0.13, end: 0.05, strands: [0.014, 0.03, 0.006, 0.026], fringe: [{ w: 1.07, x: 0, top: 0.01, low: 0.062, back: 0.024, ahead: 0.016 }, { w: 0.46, x: -0.062, top: 0.012, low: 0.07, back: 0.022, ahead: 0.018 }] },
  tail: { w: 0.07, h: 0.16, d: 0.07, tie: 0.03, y: 0.06, taper: 0.85 },
  brow: { w: 0.046, h: 0.009, tilt: 0.16 },
  open: { w: 0.064, inset: 0.002, lap: 0.03 },
  lash: { w: 0.016, h: 0.01, out: 0.022, up: 0.026 },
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

export const HANG = { max: 1.1, back: 0, follow: 0.85 };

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
    shell.push([-(hw + L.side), bot - L.below, back - L.back, hw + L.side, top - L.inset, back + L.inset, L.round]);
    both(hw - L.inset, hw + L.side, bot + L.jaw, top - L.inset, back - L.back, front - L.temple, 0.016);
    both(hw - L.inset, hw + L.side, bot - L.lock.low, top - L.lock.top, front - L.lock.front, front - L.lock.ahead, 0.016);
    for (const f of L.fringe) fringe(f, 0.014);
    pivot = [0, bot + L.pivot, back - L.depth / 2];
    const lw = hw + L.side - L.taper;
    const low = bot - L.down;
    drape.push([-lw, low, back - L.depth, lw, bot + L.pivot + L.hang, back, 0.022]);
    const strand = (lw * 2) / L.strands.length;
    L.strands.forEach((drop, i) => {
      const x0 = -lw + strand * i + 0.003;
      drape.push([x0, low - drop - L.end / 2 + 0.004, back - L.depth + 0.004, x0 + strand - 0.006, low + L.end / 2 + 0.004, back - 0.004, 0.016]);
    });
    return { shell, drape, pivot };
  }
  if (style === "bob") {
    const O = HAIR.bob;
    shell.push([-(hw + O.over), top - O.crown, back - O.over, hw + O.over, top + O.lift, front + O.over, O.round]);
    shell.push([-(hw + O.side), bot - O.below, back - O.back, hw + O.side, top - O.inset, back + O.inset, 0.02]);
    both(hw - O.inset, hw + O.side, bot - O.below, top - O.inset, back - O.back, front - O.temple, 0.014);
    both(hw - O.inset, hw + O.side, bot - O.tip.low, bot + O.tip.high, front - O.tip.front, front - O.tip.ahead, 0.012);
    for (const f of O.fringe) fringe(f, 0.012);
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
    const tz = back - S.shell - T.d / 2 + 0.01;
    shell.push([-T.w / 2, ty - T.tie / 2, tz - T.d / 2, T.w / 2, ty + T.tie / 2, tz + T.d / 2, 0.01]);
    pivot = [0, ty, tz];
    drape.push([(-T.w * T.taper) / 2, ty - T.h, tz - (T.d * T.taper) / 2, (T.w * T.taper) / 2, ty, tz + (T.d * T.taper) / 2, 0.02]);
  }
  return { shell, drape, pivot };
}

const hairCache = new Map<string, THREE.BufferGeometry>();

function hairMesh(key: string, slabs: HairSlab[], mat: THREE.Material, name: string, at: THREE.Vector3): THREE.Mesh {
  const local = slabs.map(([x0, y0, z0, x1, y1, z1]) => [x0 - at.x, y0 - at.y, z0 - at.z, x1 - at.x, y1 - at.y, z1 - at.z]);
  let g = hairCache.get(key);
  if (!g) {
    g = mergeGeometries(
      local.map(([x0, y0, z0, x1, y1, z1], i) => softBox(x1 - x0, y1 - y0, z1 - z0, slabs[i][6]).clone().translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)),
      false,
    )!;
    hairCache.set(key, g);
  }
  const m = new THREE.Mesh(g, mat);
  m.name = name;
  m.userData.boxes = local;
  return m;
}

export const RIG_BOUNDS = { y: 0.9, r: 1.4 };

const skins = new Map<string, THREE.BufferGeometry>();

function skinKey(look: Look): string {
  return JSON.stringify([look.body, look.outfit, look.build ?? "medium"]);
}

function fitBounds(skin: THREE.SkinnedMesh, blocks: { bone: THREE.Object3D; geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }[]): void {
  const bones = [...new Set(blocks.map((b) => b.bone))];
  let reach = 0;
  for (const b of blocks) {
    if (!b.geometry.boundingBox) b.geometry.computeBoundingBox();
    const box = b.geometry.boundingBox!.clone().applyMatrix4(b.matrix);
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) reach = Math.max(reach, Math.hypot(x, y, z));
  }
  const inv = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const span = new THREE.Box3();
  const sphere = skin.boundingSphere!;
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
      geometry = mergeGeometries(parts, false)!;
      geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, RIG_BOUNDS.y, 0), RIG_BOUNDS.r);
      skins.set(cacheKey, geometry);
      for (const p of parts) p.dispose();
    }
    for (const mesh of g.meshes) mesh.removeFromParent();
    const skin = new THREE.SkinnedMesh(geometry, g.material);
    skin.name = g.name;
    skin.castShadow = g.shadow;
    skin.receiveShadow = true;
    skin.boundingSphere = geometry.boundingSphere!.clone();
    root.add(skin);
    skin.bind(skeleton, new THREE.Matrix4());
    fitBounds(skin, g.blocks);
    const probe = new THREE.Mesh(undefined, g.material);
    const blocks = g.blocks;
    skin.raycast = (ray, hits) => {
      for (const b of blocks) {
        probe.geometry = b.geometry;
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
    const strip = (parent: THREE.Object3D, y0: number, y1: number, depth: number, ahead: number, part: Ahead) => {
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
  const key = `${look.body}:${O.hair.style}`;
  j.head.add(hairMesh(`${key}:shell`, shape.shell, hair, "body.hair", new THREE.Vector3()));
  const hang = new THREE.Group();
  hang.name = "body.hair.hang";
  hang.position.set(...shape.pivot);
  j.head.add(hang);
  if (shape.drape.length) hang.add(hairMesh(`${key}:drape`, shape.drape, hair, "body.hair.drape", hang.position));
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

  for (const side of ["L", "R"] as const) {
    const sx = side === "L" ? 1 : -1;
    const out = (part: Outward) => sx * (B.out?.[part] ?? 0);
    const ua = j[`upperArm.${side}`];
    block(ua, B.shoulder.s, B.shoulder.s, B.shoulder.s, suit, out("shoulder"), -0.02, 0, "body.shoulder");
    block(ua, B.upperArm.w, DIM.upperArm - 0.03, B.upperArm.d, suit, out("upperArm"), -DIM.upperArm / 2, 0, "body.upperArm");
    const fa = j[`forearm.${side}`];
    block(fa, B.elbow.s, B.elbow.s, B.elbow.s, suitJoint, out("elbow"), 0, 0, "body.elbow", 0.022);
    block(fa, B.forearm.w, B.forearm.len - 0.04, B.forearm.d, suit, out("forearm"), -B.forearm.len / 2 - 0.01, 0, "body.forearm");
    block(fa, B.forearm.w + 0.01, B.cuff.h, B.forearm.d + 0.01, accent, out("forearm"), -B.cuff.y, 0, "body.cuff", 0.008);
    const hand = j[`hand.${side}`];
    block(hand, B.hand.w, B.hand.h, B.hand.d, skin, 0, -B.hand.y, 0.004, "body.hand", 0.016);
    block(hand, 0.028, 0.045, 0.03, skin, -sx * 0.034, -0.035, 0.024, "body.thumb", 0.009);
    const th = j[`thigh.${side}`];
    block(th, B.thigh.w, DIM.thigh - 0.02, B.thigh.d, suitDeep, out("thigh"), -DIM.thigh / 2 + 0.01, 0, "body.thigh");
    const sh = j[`shin.${side}`];
    block(sh, B.knee.s, B.knee.s * 0.8, B.knee.s, suitDeep, out("knee"), 0, 0.004, "body.knee", 0.024);
    block(sh, B.shin.w, B.shin.len, B.shin.d, suitDeep, out("shin"), -B.shin.len / 2 - 0.035, 0, "body.shin");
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

  if (opts.merged) mergeIntoSkin(root, joints, new Set([...pupils, ...brows]), look);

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
