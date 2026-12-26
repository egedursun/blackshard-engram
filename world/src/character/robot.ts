import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { DIM, JOINTS, OFFSET, ORDER, PARENT, headTopOf, softBox, type JointName, type Rig } from "./rig";

export const ROBOT_PALETTE = {
  plate: "#f2f5f9",
  shade: "#d3dae4",
  joint: "#5d6f86",
  visor: "#1b2431",
  eye: "#59d6e8",
  eyeOff: "#24384a",
  alert: "#ff5f7e",
  core: "#59d6e8",
};

export type RobotRig = Rig & { setEyes(level: number, color?: string): void; eyes: THREE.MeshStandardMaterial };

export const ROBOT_BLOCK = {
  head: { w: 0.25, h: 0.22, d: 0.23, y: 0.13 },
  visor: { w: 0.2, h: 0.075, d: 0.02, y: 0.135 },
  eye: { w: 0.034, h: 0.026, x: 0.045 },
  antenna: { w: 0.018, h: 0.09, x: 0.07 },
  torso: { w: 0.36, h: 0.3, d: 0.22, y: 0.12 },
  core: { s: 0.06, y: 0.15 },
  waist: { w: 0.16, h: 0.13, d: 0.13, y: 0.06 },
  pelvis: { w: 0.28, h: 0.12, d: 0.19, y: -0.015 },
  pad: { w: 0.13, h: 0.08, d: 0.13 },
  arm: { w: 0.072, d: 0.074 },
  joint: { s: 0.08 },
  hand: { w: 0.074, h: 0.085, d: 0.05 },
  wrist: { w: 0.064, h: 0.05, d: 0.064 },
  leg: { w: 0.11, d: 0.115 },
  knee: { s: 0.11 },
  foot: { w: 0.12, h: 0.07, d: 0.23, y: -0.028, z: 0.04 },
};

function put(parent: THREE.Object3D, w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, name: string, bevel = 0.016): THREE.Mesh {
  const mesh = new THREE.Mesh(softBox(w, h, d, bevel), m);
  mesh.position.set(x, y, z);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export const ROBOT_BOUNDS = { y: 0.9, r: 1.4 };

const skins = new Map<string, THREE.BufferGeometry>();

function mergeIntoSkin(root: THREE.Group, joints: Record<JointName, THREE.Group>, materials: THREE.Material[]): void {
  root.updateMatrixWorld(true);
  const bones = JOINTS.map((n) => joints[n]);
  const index = new Map<THREE.Object3D, number>(bones.map((b, i) => [b, i]));
  const skeleton = new THREE.Skeleton(bones as unknown as THREE.Bone[]);
  const parts = new Map<string, THREE.BufferGeometry[]>();
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  const known = materials.every((m) => skins.has(m.name));
  for (const mesh of meshes) {
    const bone = index.get(mesh.parent!)!;
    mesh.removeFromParent();
    if (known) continue;
    const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    const n = g.getAttribute("position").count;
    g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Uint16Array(n * 4).map((_, i) => (i % 4 === 0 ? bone : 0)), 4));
    g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
    const name = (mesh.material as THREE.Material).name;
    parts.set(name, [...(parts.get(name) ?? []), g]);
  }
  for (const [name, list] of parts) {
    const merged = mergeGeometries(list, false)!;
    merged.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, ROBOT_BOUNDS.y, 0), ROBOT_BOUNDS.r);
    skins.set(name, merged);
    for (const g of list) g.dispose();
  }
  for (const m of materials) {
    const geometry = skins.get(m.name);
    if (!geometry) continue;
    const skin = new THREE.SkinnedMesh(geometry, m);
    skin.name = `robot.skin.${m.name}`;
    skin.castShadow = true;
    skin.receiveShadow = true;
    skin.boundingSphere = geometry.boundingSphere!.clone();
    root.add(skin);
    skin.bind(skeleton, new THREE.Matrix4());
  }
}

export function buildRobotRig(opts: { merged?: boolean } = {}): RobotRig {
  const std = (color: string, roughness: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });
  const plate = std(ROBOT_PALETTE.plate, 0.3);
  const shade = std(ROBOT_PALETTE.shade, 0.42);
  const joint = std(ROBOT_PALETTE.joint, 0.35, { metalness: 0.35 });
  const visor = std(ROBOT_PALETTE.visor, 0.15);
  const eyes = std(ROBOT_PALETTE.eye, 0.3, { emissive: new THREE.Color(ROBOT_PALETTE.eye), emissiveIntensity: 0 });
  const core = std(ROBOT_PALETTE.core, 0.3, { emissive: new THREE.Color(ROBOT_PALETTE.core), emissiveIntensity: 0 });
  const materials = [plate, shade, joint, visor, eyes, core];
  ["plate", "shade", "joint", "visor", "eyes", "core"].forEach((n, i) => (materials[i].name = n));

  const root = new THREE.Group();
  root.name = "robot";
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
  const R = ROBOT_BLOCK;
  put(j.hips, R.pelvis.w, R.pelvis.h, R.pelvis.d, shade, 0, R.pelvis.y, 0, "robot.pelvis");
  put(j.spine, R.waist.w, R.waist.h, R.waist.d, joint, 0, R.waist.y, 0, "robot.waist", 0.02);
  put(j.chest, R.torso.w, R.torso.h, R.torso.d, plate, 0, R.torso.y, 0, "robot.torso", 0.03);
  put(j.chest, R.torso.w * 0.62, R.torso.h * 0.46, 0.012, shade, 0, R.torso.y + 0.02, R.torso.d / 2 + 0.002, "robot.chestplate", 0.005);
  put(j.chest, R.core.s, R.core.s, 0.014, core, 0, R.core.y, R.torso.d / 2 + 0.008, "robot.core", 0.006);
  put(j.neck, 0.07, 0.09, 0.07, joint, 0, 0.02, 0, "robot.neck", 0.012);
  put(j.head, R.head.w, R.head.h, R.head.d, plate, 0, R.head.y, 0, "robot.head", 0.035);
  put(j.head, R.visor.w, R.visor.h, R.visor.d, visor, 0, R.visor.y, R.head.d / 2 + 0.004, "robot.visor", 0.012);
  for (const sx of [-1, 1]) {
    put(j.head, R.eye.w, R.eye.h, 0.01, eyes, sx * R.eye.x, R.visor.y, R.head.d / 2 + 0.014, "robot.eye", 0.005);
    put(j.head, 0.03, 0.07, 0.07, shade, sx * (R.head.w / 2 + 0.01), R.head.y, 0, "robot.ear", 0.01);
  }
  put(j.head, R.antenna.w, R.antenna.h, R.antenna.w, joint, R.antenna.x, R.head.y + R.head.h / 2 + R.antenna.h / 2, -0.03, "robot.antenna", 0.005);
  put(j.head, 0.03, 0.03, 0.03, eyes, R.antenna.x, R.head.y + R.head.h / 2 + R.antenna.h + 0.01, -0.03, "robot.antenna.tip", 0.01);
  for (const side of ["L", "R"] as const) {
    put(j[`upperArm.${side}`], R.pad.w, R.pad.h, R.pad.d, shade, 0, 0.0, 0, "robot.pad", 0.025);
    put(j[`upperArm.${side}`], R.arm.w, DIM.upperArm - 0.06, R.arm.d, plate, 0, -DIM.upperArm / 2 - 0.01, 0, "robot.upperArm");
    put(j[`forearm.${side}`], R.joint.s, R.joint.s, R.joint.s, joint, 0, 0, 0, "robot.elbow", 0.02);
    put(j[`forearm.${side}`], R.arm.w, DIM.forearm - 0.035, R.arm.d, plate, 0, -(DIM.forearm - 0.035) / 2 - 0.02, 0, "robot.forearm");
    put(j[`hand.${side}`], R.wrist.w, R.wrist.h, R.wrist.d, joint, 0, 0, 0, "robot.wrist", 0.014);
    put(j[`hand.${side}`], R.hand.w, R.hand.h, R.hand.d, joint, 0, -0.045, 0.004, "robot.hand", 0.014);
    put(j[`thigh.${side}`], R.leg.w, DIM.thigh - 0.05, R.leg.d, plate, 0, -DIM.thigh / 2, 0, "robot.thigh");
    put(j[`shin.${side}`], R.knee.s, R.knee.s * 0.8, R.knee.s, joint, 0, 0, 0, "robot.knee", 0.022);
    put(j[`shin.${side}`], R.leg.w, DIM.shin - 0.08, R.leg.d, plate, 0, -DIM.shin / 2 - 0.01, 0, "robot.shin");
    put(j[`foot.${side}`], R.foot.w, R.foot.h, R.foot.d, shade, 0, R.foot.y, R.foot.z, "robot.foot", 0.02);
  }
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.receiveShadow = true;
  });
  const headTop = headTopOf(root, joints.head);
  if (opts.merged) mergeIntoSkin(root, joints, materials);
  let current = 1;
  return {
    root,
    joints,
    materials,
    headTop,
    eyes,
    setEyes(level: number, color = ROBOT_PALETTE.eye) {
      eyes.emissive.set(level > 0.01 ? color : ROBOT_PALETTE.eyeOff);
      eyes.color.set(level > 0.01 ? color : ROBOT_PALETTE.eyeOff);
      eyes.emissiveIntensity = 2.2 * level;
      core.emissiveIntensity = 1.4 * level;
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
