import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { G, M, mat } from "../kit";
import { BRAND, GEM, NEUTRAL, TONES, mixHex } from "../../scene/theme";

const T = TONES.robots;

export const MOP_BODY = {
  w: 0.34,
  skirt: { w: 0.32, h: 0.016, y: 0.006 },
  shell: { h: 0.064, y: 0.022, bevel: 0.02 },
  cap: { w: 0.3, h: 0.006, y: 0.0865 },
  bumper: { w: 0.3, h: 0.03, d: 0.03, y: 0.026, z: 0.163 },
  front: { w: 0.18, h: 0.006, d: 0.004, y: 0.041, z: 0.1805 },
  turret: { r: 0.05, h: 0.028, y: 0.093, z: 0.03 },
  window: { w: 0.03, h: 0.008, d: 0.004 },
  ring: { ri: 0.055, ro: 0.064, y: 0.0935 },
  brush: { r: 0.045, t: 0.003, w: 0.008, y: 0.008, x: -0.13, z: 0.13 },
  pad: { w: 0.3, h: 0.008, d: 0.1, y: 0.002, z: -0.125 },
  spin: { turret: 1, brush: 5 },
};

export const MOP_LIGHT = {
  charging: T.charge,
  ready: BRAND.cyan,
  going: GEM.ice,
  mopping: BRAND.cyan,
  scanning: BRAND.violet,
  yielding: BRAND.warning,
  frozen: T.dim,
};

export type Part = { name: string; geo: THREE.BufferGeometry; mat: THREE.Material; at: THREE.Matrix4; spin?: number; lit?: boolean };

function at(x: number, y: number, z: number, rx = 0): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, 0)), new THREE.Vector3(1, 1, 1));
}

let brushGeo: THREE.BufferGeometry | null = null;
let windowGeo: THREE.BufferGeometry | null = null;

function brush(): THREE.BufferGeometry {
  const B = MOP_BODY.brush;
  brushGeo ??= mergeGeometries(
    [0, 1, 2].map((k) => G.box(B.r, B.t, B.w).clone().translate(B.r / 2, 0, 0).rotateY((k * Math.PI * 2) / 3)),
    false,
  )!;
  return brushGeo;
}

function turretWindow(): THREE.BufferGeometry {
  const B = MOP_BODY;
  windowGeo ??= G.box(B.window.w, B.window.h, B.window.d).clone().translate(0, 0, B.turret.r + B.window.d / 2);
  return windowGeo;
}

export function mopParts(): Part[] {
  const B = MOP_BODY;
  const shell = mat(T.plate, { rough: 0.32 });
  const cap = mat(mixHex(T.plate, T.seam, 0.3), { rough: 0.6 });
  const dark = mat(T.deck, { rough: 0.45 });
  const pad = mat(mixHex(T.pad, GEM.ice, 0.35), { rough: 0.95 });
  const glass = mat(T.deck, { rough: 0.1, metal: 0.2, emissive: T.screenGlow, glow: 0.5 });
  const light = new THREE.MeshBasicMaterial({ color: NEUTRAL.white, toneMapped: false });
  return [
    { name: "mop.pad", geo: G.rbox(B.pad.w, B.pad.h, B.pad.d, 0.004), mat: pad, at: at(0, B.pad.y + B.pad.h / 2, B.pad.z) },
    { name: "mop.skirt", geo: G.rbox(B.skirt.w, B.skirt.h, B.skirt.w, 0.01), mat: M.dark(), at: at(0, B.skirt.y + B.skirt.h / 2, 0) },
    { name: "mop.brush", geo: brush(), mat: M.dark(), at: at(B.brush.x, B.brush.y, B.brush.z), spin: B.spin.brush },
    { name: "mop.shell", geo: G.bev(B.w, B.shell.h, B.w, B.shell.bevel), mat: shell, at: at(0, B.shell.y + B.shell.h / 2, 0) },
    { name: "mop.cap", geo: G.rbox(B.cap.w, B.cap.h, B.cap.w, 0.004), mat: cap, at: at(0, B.cap.y + B.cap.h / 2, 0) },
    { name: "mop.bumper", geo: G.rbox(B.bumper.w, B.bumper.h, B.bumper.d, 0.008), mat: dark, at: at(0, B.bumper.y + B.bumper.h / 2, B.bumper.z) },
    { name: "mop.turret", geo: G.facet(B.turret.r, B.turret.r, B.turret.h, 12), mat: dark, at: at(0, B.turret.y + B.turret.h / 2, B.turret.z), spin: B.spin.turret },
    { name: "mop.window", geo: turretWindow(), mat: glass, at: at(0, B.turret.y + B.turret.h * 0.55, B.turret.z), spin: B.spin.turret },
    { name: "glow.mop.ring", geo: G.ring(B.ring.ri, B.ring.ro, 24), mat: light, at: at(0, B.ring.y, B.turret.z, -Math.PI / 2), lit: true },
    { name: "glow.mop.front", geo: G.box(B.front.w, B.front.h, B.front.d), mat: light, at: at(0, B.front.y + B.front.h / 2, B.front.z), lit: true },
  ];
}

export function buildMop(): THREE.Group {
  const g = new THREE.Group();
  g.name = "mop_robot";
  for (const p of mopParts()) {
    const m = new THREE.Mesh(p.geo, p.mat);
    m.name = p.name;
    m.applyMatrix4(p.at);
    g.add(m);
  }
  return g;
}

export class MopFleet {
  readonly group = new THREE.Group();
  private readonly parts: { part: Part; mesh: THREE.InstancedMesh }[];
  private readonly base = new THREE.Matrix4();
  private readonly spin = new THREE.Matrix4();
  private readonly out = new THREE.Matrix4();
  private readonly colour = new THREE.Color();

  constructor(readonly count: number) {
    this.group.name = "mops";
    this.parts = mopParts().map((part) => {
      const mesh = new THREE.InstancedMesh(part.geo, part.mat, count);
      mesh.name = part.name;
      mesh.castShadow = !part.name.startsWith("glow.");
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      if (part.lit) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
      this.group.add(mesh);
      return { part, mesh };
    });
  }

  place(n: number, x: number, z: number, heading: number, spin: number, light: string, level: number): void {
    this.base.makeRotationY(heading).setPosition(x, 0, z);
    for (const { part, mesh } of this.parts) {
      if (part.spin) {
        const p = new THREE.Vector3().setFromMatrixPosition(part.at);
        this.spin.makeTranslation(p.x, p.y, p.z).multiply(new THREE.Matrix4().makeRotationY(spin * part.spin)).multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z)).multiply(part.at);
        this.out.multiplyMatrices(this.base, this.spin);
      } else this.out.multiplyMatrices(this.base, part.at);
      mesh.setMatrixAt(n, this.out);
      if (part.lit) mesh.setColorAt(n, this.colour.set(light).multiplyScalar(level));
    }
  }

  commit(): void {
    for (const { mesh } of this.parts) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const { mesh } of this.parts) mesh.dispose();
  }
}
