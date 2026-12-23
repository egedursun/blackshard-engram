import * as THREE from "three";
import { DIM, JOINTS, OFFSET, ORDER, PARENT, type JointName, type Rig } from "./rig";

export const ROBOT_PALETTE = {
  plate: "#f2f5f9",
  shade: "#d3dae4",
  joint: "#5d6f86",
  visor: "#1b2431",
  eye: "#59d6e8",
  eyeOff: "#24384a",
  alert: "#ff4d4d",
  core: "#59d6e8",
};

export type RobotRig = Rig & { setEyes(level: number, color?: string): void; eyes: THREE.MeshStandardMaterial };

function rounded(w: number, h: number, d: number, r: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -d / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + d - r);
  s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  s.lineTo(x + r, y + d);
  s.quadraticCurveTo(x, y + d, x, y + d - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  const bevel = Math.min(r * 0.6, h * 0.3);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(h - bevel * 2, 1e-3), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 6 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, bevel - h / 2, 0);
  g.computeVertexNormals();
  return g;
}

function put(parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, name: string): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function buildRobotRig(): RobotRig {
  const std = (color: string, roughness: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });
  const plate = std(ROBOT_PALETTE.plate, 0.35);
  const shade = std(ROBOT_PALETTE.shade, 0.45);
  const joint = std(ROBOT_PALETTE.joint, 0.4, { metalness: 0.3 });
  const visor = std(ROBOT_PALETTE.visor, 0.2);
  const eyes = std(ROBOT_PALETTE.eye, 0.3, { emissive: new THREE.Color(ROBOT_PALETTE.eye), emissiveIntensity: 0 });
  const core = std(ROBOT_PALETTE.core, 0.3, { emissive: new THREE.Color(ROBOT_PALETTE.core), emissiveIntensity: 0 });
  const materials = [plate, shade, joint, visor, eyes, core];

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
  put(j.hips, rounded(0.3, 0.14, 0.2, 0.05), shade, 0, -0.01, 0, "robot.pelvis");
  put(j.spine, new THREE.CylinderGeometry(0.07, 0.08, 0.14, 16), joint, 0, 0.06, 0, "robot.waist");
  put(j.chest, rounded(0.36, 0.3, 0.22, 0.07), plate, 0, 0.12, 0, "robot.torso");
  put(j.chest, new THREE.CircleGeometry(0.035, 20), core, 0, 0.17, 0.112, "robot.core");
  put(j.neck, new THREE.CylinderGeometry(0.035, 0.04, 0.09, 12), joint, 0, 0.02, 0, "robot.neck");
  put(j.head, rounded(0.22, 0.2, 0.21, 0.07), plate, 0, 0.12, 0, "robot.head");
  put(j.head, rounded(0.18, 0.075, 0.03, 0.03), visor, 0, 0.13, 0.095, "robot.visor");
  for (const sx of [-1, 1]) {
    put(j.head, new THREE.SphereGeometry(0.016, 12, 8), eyes, sx * 0.04, 0.132, 0.111, "robot.eye");
    put(j.head, new THREE.CylinderGeometry(0.026, 0.026, 0.02, 14), shade, sx * 0.115, 0.12, 0, "robot.ear").rotation.z = Math.PI / 2;
  }
  put(j.head, new THREE.CylinderGeometry(0.006, 0.006, 0.08, 8), joint, 0.05, 0.25, -0.02, "robot.antenna");
  put(j.head, new THREE.SphereGeometry(0.014, 10, 8), eyes, 0.05, 0.29, -0.02, "robot.antenna.tip");
  for (const side of ["L", "R"] as const) {
    put(j[`upperArm.${side}`], new THREE.SphereGeometry(0.055, 16, 12), shade, 0, -0.01, 0, "robot.shoulder");
    put(j[`upperArm.${side}`], new THREE.CapsuleGeometry(0.042, DIM.upperArm - 0.08, 6, 14), plate, 0, -DIM.upperArm / 2, 0, "robot.upperArm");
    put(j[`forearm.${side}`], new THREE.SphereGeometry(0.04, 14, 10), joint, 0, 0, 0, "robot.elbow");
    put(j[`forearm.${side}`], new THREE.CapsuleGeometry(0.038, DIM.forearm - 0.08, 6, 14), plate, 0, -DIM.forearm / 2, 0, "robot.forearm");
    put(j[`hand.${side}`], rounded(0.06, 0.09, 0.04, 0.015), joint, 0, -0.045, 0, "robot.hand");
    put(j[`thigh.${side}`], new THREE.CapsuleGeometry(0.06, DIM.thigh - 0.12, 6, 14), plate, 0, -DIM.thigh / 2, 0, "robot.thigh");
    put(j[`shin.${side}`], new THREE.SphereGeometry(0.05, 14, 10), joint, 0, 0, 0, "robot.knee");
    put(j[`shin.${side}`], new THREE.CapsuleGeometry(0.05, DIM.shin - 0.11, 6, 14), plate, 0, -DIM.shin / 2, 0, "robot.shin");
    put(j[`foot.${side}`], rounded(0.1, 0.05, 0.2, 0.03), shade, 0, -0.035, 0.04, "robot.foot");
  }
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.receiveShadow = true;
  });
  let current = 1;
  return {
    root,
    joints,
    materials,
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
