import * as THREE from "three";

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

const ORDER: Partial<Record<JointName, THREE.EulerOrder>> = {
  "upperArm.L": "YXZ",
  "upperArm.R": "YXZ",
  "thigh.L": "YXZ",
  "thigh.R": "YXZ",
  head: "YXZ",
  neck: "YXZ",
};

export const PALETTE = {
  suit: "#3d5a94",
  suitDeep: "#28324f",
  accent: "#ff8a5c",
  skin: "#f1c6a4",
  hair: "#3b2a24",
  shoe: "#2b2f37",
  sole: "#eef1f5",
  eye: "#1d2029",
};

export type Rig = {
  root: THREE.Group;
  joints: Record<JointName, THREE.Group>;
  materials: THREE.MeshStandardMaterial[];
  setOpacity(o: number): void;
};

function capsule(radius: number, length: number, mat: THREE.Material, scale: [number, number, number] = [1, 1, 1]): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 8, 20), mat);
  m.scale.set(...scale);
  return m;
}

function limb(top: number, bottom: number, length: number, mat: THREE.Material, scale: [number, number, number] = [1, 1, 1]): THREE.Mesh {
  const pts: THREE.Vector2[] = [];
  const steps = 8;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.max(bottom * Math.sin(a), 1e-4), -length / 2 - bottom * Math.cos(a)));
  }
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.max(top * Math.cos(a), 1e-4), length / 2 + top * Math.sin(a)));
  }
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), mat);
  m.scale.set(...scale);
  return m;
}

function sphere(radius: number, mat: THREE.Material, scale: [number, number, number] = [1, 1, 1]): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 20), mat);
  m.scale.set(...scale);
  return m;
}

function place(m: THREE.Object3D, x: number, y: number, z: number): THREE.Object3D {
  m.position.set(x, y, z);
  return m;
}

export function buildRig(): Rig {
  const mat = (color: string, roughness: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });
  const suit = mat(PALETTE.suit, 0.62);
  const suitDeep = mat(PALETTE.suitDeep, 0.66);
  const accent = mat(PALETTE.accent, 0.45);
  const skin = mat(PALETTE.skin, 0.55);
  const hair = mat(PALETTE.hair, 0.7);
  const shoe = mat(PALETTE.shoe, 0.5);
  const sole = mat(PALETTE.sole, 0.6);
  const eye = mat(PALETTE.eye, 0.3);
  const materials = [suit, suitDeep, accent, skin, hair, shoe, sole, eye];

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
  j.hips.add(place(sphere(0.15, suitDeep, [1.14, 0.74, 0.86]), 0, -0.005, 0));
  j.spine.add(place(limb(0.14, 0.13, 0.08, suit, [1.12, 1, 0.8]), 0, 0.06, 0));
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.127, 0.012, 10, 40), accent);
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(1.12, 0.84, 1);
  belt.position.set(0, 0.005, 0);
  j.spine.add(belt);
  j.chest.add(place(limb(0.15, 0.135, 0.13, suit, [1.15, 1, 0.78]), 0, 0.1, 0));
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.016, 10, 32), accent);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.245, 0);
  j.chest.add(collar);

  j.neck.add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.1, 20), skin), 0, 0.02, 0));
  const head = sphere(0.122, skin, [0.96, 1.06, 1]);
  head.position.set(0, 0.12, 0.008);
  j.head.add(head);
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.129, 48, 28, 0, Math.PI * 2, 0, Math.PI * 0.56), hair);
  hairCap.scale.set(1.0, 1.05, 1.05);
  hairCap.rotation.x = -0.62;
  hairCap.position.set(0, 0.13, 0.0);
  j.head.add(hairCap);
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.0032, 8, 20, Math.PI * 0.62), eye);
  smile.rotation.z = Math.PI + Math.PI * 0.19;
  smile.position.set(0, 0.083, 0.113);
  smile.rotation.x = -0.25;
  j.head.add(smile);
  const nose = sphere(0.017, skin, [0.9, 1, 1]);
  nose.position.set(0, 0.098, 0.124);
  j.head.add(nose);
  for (const sx of [-1, 1]) {
    const e = sphere(0.0115, eye, [1, 1.35, 0.6]);
    e.position.set(sx * 0.041, 0.118, 0.114);
    j.head.add(e);
    const ear = sphere(0.022, skin, [0.55, 1, 0.8]);
    ear.position.set(sx * 0.116, 0.11, -0.005);
    j.head.add(ear);
  }

  for (const side of ["L", "R"] as const) {
    const ua = j[`upperArm.${side}`];
    ua.add(place(limb(0.056, 0.047, DIM.upperArm, suit), 0, -DIM.upperArm / 2, 0));
    const fa = j[`forearm.${side}`];
    fa.add(place(limb(0.047, 0.039, DIM.forearm - 0.025, suit), 0, -(DIM.forearm - 0.025) / 2, 0));
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.047, 0.047, 0.026, 20), accent);
    cuff.position.set(0, -DIM.forearm + 0.03, 0);
    fa.add(cuff);
    const hand = j[`hand.${side}`];
    hand.add(place(sphere(0.047, skin, [0.78, 1.12, 0.62]), 0, -0.045, 0.004));
    const thumb = capsule(0.016, 0.03, skin);
    thumb.position.set(side === "L" ? -0.03 : 0.03, -0.03, 0.022);
    thumb.rotation.z = side === "L" ? -0.6 : 0.6;
    hand.add(thumb);

    const th = j[`thigh.${side}`];
    th.add(place(limb(0.09, 0.064, DIM.thigh, suitDeep), 0, -DIM.thigh / 2, 0));
    const sh = j[`shin.${side}`];
    sh.add(place(limb(0.064, 0.05, DIM.shin - 0.03, suitDeep), 0, -(DIM.shin - 0.03) / 2, 0));
    const ft = j[`foot.${side}`];
    const shoeBody = capsule(0.05, 0.13, shoe, [1, 0.78, 1]);
    shoeBody.rotation.x = Math.PI / 2;
    shoeBody.position.set(0, -0.022, 0.045);
    ft.add(shoeBody);
    const soleMesh = new THREE.Mesh(new THREE.BoxGeometry(0.096, 0.018, 0.225), sole);
    soleMesh.position.set(0, -0.052, 0.046);
    ft.add(soleMesh);
  }

  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  let current = 1;
  return {
    root,
    joints,
    materials,
    setOpacity(o: number) {
      if (o === current) return;
      current = o;
      const transparent = o < 0.999;
      for (const m of materials) {
        if (m.transparent !== transparent) {
          m.transparent = transparent;
          m.needsUpdate = true;
        }
        m.opacity = o;
        m.depthWrite = !transparent;
      }
      root.visible = o > 0.01;
    },
  };
}
