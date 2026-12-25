import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { BLOCK, facePoint } from "../../../character/rig";
import { heldMatrix } from "../../../fx/held";
import { TERRACE_PROPS, TERRACE_TONES } from "../../../fx/props/terrace";
import { fxPerPx } from "../../../fx/view";
import { mat } from "../../../items/kit";
import { rootMatrix, type Solved } from "../../frame";
import { smooth } from "../../sequence";

export const SMOKE = {
  count: 24,
  detail: 1,
  life: 3.4,
  every: 0.3,
  rise: 0.2,
  drift: 0.06,
  wobble: 0.025,
  r: [0.004, 0.032] as [number, number],
  exhale: { n: 7, every: 0.07, speed: 0.3, life: 2.2, r: [0.01, 0.055] as [number, number], spread: 0.2 },
  opacity: 0.3,
  far: 0.02,
  color: TERRACE_TONES.smoke,
  ember: { r: 0.0055, base: 0.6, draw: 3.2 },
  vent: { y: 3.6 },
};

export type Source = { key: string; at: Vec3; k: number };
export type Exhale = { at: Vec3; dir: Vec3; k: number };

type Puff = { born: number; life: number; at: THREE.Vector3; v: THREE.Vector3; r0: number; r1: number; seed: number };

export type Smoke = {
  mesh: THREE.Mesh;
  ember: THREE.Mesh;
  update(time: number, sources: Source[], exhale: Exhale | null, ember: { at: Vec3; k: number } | null): void;
  alive(time: number): number;
  vertices(): number;
};

const base = new THREE.IcosahedronGeometry(1, SMOKE.detail);
const BASE = base.getAttribute("position").array as Float32Array;
const PER = BASE.length / 3;

export function smokeLayer(parent: THREE.Object3D, vent: THREE.Vector3): Smoke {
  const n = SMOKE.count;
  const pos = new Float32Array(n * PER * 3);
  const nor = new Float32Array(n * PER * 3);
  for (let i = 0; i < n; i++)
    for (let v = 0; v < PER; v++) {
      const x = BASE[v * 3];
      const y = BASE[v * 3 + 1];
      const z = BASE[v * 3 + 2];
      const l = Math.hypot(x, y, z) || 1;
      nor.set([x / l, y / l, z / l], (i * PER + v) * 3);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  const mesh = new THREE.Mesh(geo, mat(SMOKE.color, { rough: 1, opacity: SMOKE.opacity, depthWrite: false }));
  mesh.name = "fx.smoke";
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 4;
  mesh.visible = false;
  parent.add(mesh);
  const ember = new THREE.Mesh(new THREE.SphereGeometry(SMOKE.ember.r, 10, 8), mat(TERRACE_TONES.ember, { rough: 0.4, glow: SMOKE.ember.base }).clone());
  ember.name = "fx.ember";
  ember.castShadow = false;
  ember.visible = false;
  parent.add(ember);
  const puffs: (Puff | null)[] = new Array(n).fill(null);
  const last = new Map<string, number>();
  let ring = 0;
  let breath = -Infinity;
  let breathCount = 0;
  let lastTime = -Infinity;
  const spawn = (p: Puff) => {
    puffs[ring] = p;
    ring = (ring + 1) % n;
  };
  const hash = (i: number) => {
    const x = Math.sin(i * 91.7 + 13.1) * 43758.5453;
    return x - Math.floor(x);
  };
  let seed = 0;
  const toVent = new THREE.Vector3();
  const write = (time: number) => {
    const p = new THREE.Vector3();
    let shown = 0;
    for (let i = 0; i < n; i++) {
      const q = puffs[i];
      const age = q ? time - q.born : -1;
      let r = 0;
      if (q && age >= 0 && age < q.life) {
        const u = age / q.life;
        r = (q.r0 + (q.r1 - q.r0) * Math.sqrt(u)) * smooth(Math.min(1, u / 0.08)) * (1 - smooth((u - 0.7) / 0.3));
        toVent.set(vent.x - q.at.x, 0, vent.z - q.at.z);
        const far = toVent.length();
        if (far > 1e-6) toVent.multiplyScalar(Math.min(1, SMOKE.drift * age * age / far));
        p.copy(q.at).addScaledVector(q.v, age).add(toVent);
        p.y += SMOKE.rise * age;
        p.x += SMOKE.wobble * Math.sin(q.seed * 6.3 + age * 2.1) * u;
        p.z += SMOKE.wobble * Math.cos(q.seed * 4.1 + age * 1.7) * u;
        if (r > 1e-5) shown++;
      }
      const o = i * PER * 3;
      for (let v = 0; v < PER; v++) {
        pos[o + v * 3] = p.x + BASE[v * 3] * r;
        pos[o + v * 3 + 1] = p.y + BASE[v * 3 + 1] * r;
        pos[o + v * 3 + 2] = p.z + BASE[v * 3 + 2] * r;
      }
    }
    geo.getAttribute("position").needsUpdate = true;
    return shown;
  };
  const clear = () => {
    puffs.fill(null);
    last.clear();
    breath = -Infinity;
    breathCount = 0;
  };
  return {
    mesh,
    ember,
    update(time, sources, exhale, glow) {
      const far = fxPerPx() > SMOKE.far;
      if (glow && glow.k >= 0) {
        ember.visible = true;
        ember.position.set(glow.at[0], glow.at[1], glow.at[2]);
        const m = ember.material as THREE.MeshStandardMaterial;
        m.emissiveIntensity = SMOKE.ember.base + SMOKE.ember.draw * glow.k;
        ember.scale.setScalar(1 + 0.35 * glow.k);
      } else ember.visible = false;
      if (far || time < lastTime - 0.5) clear();
      lastTime = time;
      if (far) {
        mesh.visible = false;
        return;
      }
      for (const s of sources) {
        if (s.k <= 0.01) continue;
        const prev = last.get(s.key) ?? -Infinity;
        if (time - prev < SMOKE.every / Math.max(0.35, s.k)) continue;
        last.set(s.key, time);
        seed++;
        spawn({ born: time, life: SMOKE.life * (0.8 + 0.4 * hash(seed)), at: new THREE.Vector3(...s.at), v: new THREE.Vector3((hash(seed + 1) - 0.5) * 0.02, 0, (hash(seed + 2) - 0.5) * 0.02), r0: SMOKE.r[0], r1: SMOKE.r[1] * (0.7 + 0.5 * s.k), seed: hash(seed + 3) });
      }
      if (exhale && exhale.k > 0 && exhale.k < 1) {
        if (time - breath > SMOKE.exhale.every * SMOKE.exhale.n * 3) breathCount = 0;
        if (breathCount < SMOKE.exhale.n && time - breath >= SMOKE.exhale.every) {
          breath = time;
          breathCount++;
          seed++;
          const d = new THREE.Vector3(...exhale.dir).normalize();
          const side = new THREE.Vector3(-d.z, 0, d.x).multiplyScalar((hash(seed) - 0.5) * SMOKE.exhale.spread);
          spawn({ born: time, life: SMOKE.exhale.life, at: new THREE.Vector3(...exhale.at), v: d.multiplyScalar(SMOKE.exhale.speed * (0.7 + 0.5 * hash(seed + 1))).add(side), r0: SMOKE.exhale.r[0], r1: SMOKE.exhale.r[1], seed: hash(seed + 2) });
        }
      }
      const shown = write(time);
      mesh.visible = shown > 0;
    },
    alive(time) {
      return puffs.filter((q) => q && time - q.born >= 0 && time - q.born < q.life).length;
    },
    vertices: () => n * PER,
  };
}

export function tipOf(a: Solved, kinds: string[], local: Vec3): Vec3 | null {
  const h = a.held.find((x) => kinds.includes(x.kind) && x.opacity > 0.2);
  if (!h) return null;
  const p = new THREE.Vector3(...local).applyMatrix4(heldMatrix(a, h));
  return [p.x, p.y, p.z];
}

export function mouthOf(a: Solved): { at: Vec3; dir: Vec3 } {
  const head = rootMatrix(a.x, a.y, a.heading, a.rootY).multiply(a.skeleton.head);
  const m = facePoint(BLOCK, "mouth");
  const p = new THREE.Vector3(m[0], m[1], m[2] + 0.01).applyMatrix4(head);
  const d = new THREE.Vector3(0, -0.15, 1).transformDirection(head);
  return { at: [p.x, p.y, p.z], dir: [d.x, d.y, d.z] };
}

export const EMBER_AT = {
  cigarette: [0, TERRACE_PROPS.cigarette.palm, -TERRACE_PROPS.cigarette.len / 2 - TERRACE_PROPS.cigarette.ember - 0.001] as Vec3,
  cigar: [0, TERRACE_PROPS.cigar.palm, -TERRACE_PROPS.cigar.len / 2 - TERRACE_PROPS.cigar.ember * 1.6 - 0.001] as Vec3,
};
