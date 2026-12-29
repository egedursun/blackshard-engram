import * as THREE from "three";
import { G, M, mat } from "../kit";
import { BRAND, GEM, NEUTRAL, TONES, mixHex } from "../../scene/theme";

const T = TONES.robots;

export const MOP_BODY = {
  w: 0.34,
  bumper: { h: 0.03, y: 0.016, out: 0.006 },
  chassis: { h: 0.1, y: 0.024 },
  deck: { w: 0.27, h: 0.01, y: 0.1245 },
  puck: { r: 0.045, h: 0.022, y: 0.135 },
  strip: { w: 0.2, h: 0.006, d: 0.03, y: 0.1355, z: 0.108 },
  visor: { w: 0.2, h: 0.026, d: 0.008, y: 0.082, z: 0.174 },
  front: { w: 0.22, h: 0.012, d: 0.005, y: 0.042, z: 0.1725 },
  pad: { w: 0.3, h: 0.012, d: 0.15, y: 0.003, z: -0.085 },
  ring: { ri: 0.05, ro: 0.056, y: 0.158 },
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

export type Part = { name: string; geo: THREE.BufferGeometry; mat: THREE.Material; at: THREE.Matrix4; spin?: boolean; lit?: boolean };

function at(x: number, y: number, z: number, rx = 0): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, 0)), new THREE.Vector3(1, 1, 1));
}

export function mopParts(): Part[] {
  const B = MOP_BODY;
  const shell = mat(T.plate, { rough: 0.34 });
  const deck = mat(T.deck, { rough: 0.32, metal: 0.1 });
  const pad = mat(mixHex(T.pad, GEM.ice, 0.25), { rough: 0.85 });
  const visor = mat(T.deck, { rough: 0.08, metal: 0.2, emissive: T.screenGlow, glow: 0.7 });
  const light = new THREE.MeshBasicMaterial({ color: NEUTRAL.white, toneMapped: false });
  const ring = M.glow(TONES.holo.slice, 1.0);
  return [
    { name: "mop.pad", geo: G.rbox(B.pad.w, B.pad.h, B.pad.d, 0.004), mat: pad, at: at(0, B.pad.y + B.pad.h / 2, B.pad.z) },
    { name: "mop.bumper", geo: G.rbox(B.w + B.bumper.out, B.bumper.h, B.w + B.bumper.out, 0.008), mat: M.dark(), at: at(0, B.bumper.y + B.bumper.h / 2, 0) },
    { name: "mop.chassis", geo: G.rbox(B.w, B.chassis.h, B.w, 0.014), mat: shell, at: at(0, B.chassis.y + B.chassis.h / 2, 0) },
    { name: "mop.deck", geo: G.rbox(B.deck.w, B.deck.h, B.deck.w, 0.004), mat: deck, at: at(0, B.deck.y + B.deck.h / 2, 0) },
    { name: "mop.puck", geo: G.facet(B.puck.r, B.puck.r, B.puck.h, 8), mat: M.steel(), at: at(0, B.puck.y + B.puck.h / 2, -0.03), spin: true },
    { name: "mop.visor", geo: G.box(B.visor.w, B.visor.h, B.visor.d), mat: visor, at: at(0, B.visor.y + B.visor.h / 2, B.visor.z) },
    { name: "glow.mop.strip", geo: G.box(B.strip.w, B.strip.h, B.strip.d), mat: light, at: at(0, B.strip.y + B.strip.h / 2, B.strip.z), lit: true },
    { name: "glow.mop.front", geo: G.box(B.front.w, B.front.h, B.front.d), mat: light, at: at(0, B.front.y + B.front.h / 2, B.front.z), lit: true },
    { name: "glow.mop.ring", geo: G.ring(B.ring.ri, B.ring.ro, 16), mat: ring, at: at(0, B.ring.y, -0.03, -Math.PI / 2), spin: true },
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
        this.spin.makeTranslation(p.x, p.y, p.z).multiply(new THREE.Matrix4().makeRotationY(spin)).multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z)).multiply(part.at);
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
