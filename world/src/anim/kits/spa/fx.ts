import * as THREE from "three";
import { BUBBLES, CABIN, CHAIR, CHANGING, POOL, RIPPLE, SAUNA, SAUNA_FX, SPA_TONES as T, STEAM, STEAM_FX, TUB } from "../../../items/spa/dims";
import { smooth } from "../../sequence";
import { clamp01 } from "../kit";
import type { FxState, FxUpdate, Live } from "../types";
import { doorOpen, SAUNA_BEATS } from "./cabins";
import { rollerAt } from "./rest";

const DOOR_SWING = 1.45;
// The changing cabin's leaf opens a full right angle inward, so it stands flat against the doorway's hinge side, clear
// of the arms of the engram dressing at the mirror; its framed edge is visible (items/spa/models.ts cabinShell), so a
// leaf left at 83 degrees would show the forearm passing through it.
const CHANGING_SWING = Math.PI / 2;

function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function local(live: Live, wx: number, wz: number): { x: number; z: number } {
  const p = live.place;
  const c = Math.cos(p.yaw);
  const s = Math.sin(p.yaw);
  const dx = wx - p.x;
  const dz = wz - p.z;
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}

function puffMesh(n: number, color: string, name: string, haze = 0): THREE.InstancedMesh {
  const mat = haze > 0 ? new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: haze, depthWrite: false, toneMapped: false }) : new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  mat.name = `spa.${name}`;
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, n);
  mesh.name = `fx.${name}`;
  // A haze (the steam room's steam, the sauna's löyly) is atmosphere: many faint puffs that build a soft cloud, not a
  // readable overlay, so tests/overlay-contrast.test.ts holds it to the atmosphere floor rather than the overlays' 30%.
  if (haze > 0) mesh.userData.atmosphere = true;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 3;
  const c = new THREE.Color(color);
  for (let i = 0; i < n; i++) mesh.setColorAt(i, c);
  return mesh;
}

const UP = new THREE.Vector3(0, 1, 0);
const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const pos = new THREE.Vector3();
const scl = new THREE.Vector3();
const tint = new THREE.Color();

function place(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, s: number, k: number, base: THREE.Color, spin = 0): void {
  if (k <= 0.002 || s <= 0) {
    m4.makeScale(0, 0, 0);
    mesh.setMatrixAt(i, m4);
    return;
  }
  q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), spin);
  m4.compose(pos.set(x, y, z), q, scl.set(s, s, s));
  mesh.setMatrixAt(i, m4);
  mesh.setColorAt(i, tint.copy(base).multiplyScalar(k));
}

function using(s: FxState, move: string): number {
  if (s.move !== move || s.phase === "idle") return 0;
  if (s.phase === "loop") return 1;
  if (s.phase === "enter") return s.k > 0.7 ? smooth((s.k - 0.7) / 0.3) : 0;
  return 1 - smooth(clamp01(s.k / 0.3));
}

export function doorFx(live: Live): FxUpdate {
  const prefix = live.kind === "sauna" ? "sauna" : live.kind === CHANGING.item ? "changing" : "steam";
  const door = live.part(`${prefix}.door`);
  const p = live.place;
  const centre = { x: live.kind === CHANGING.item ? CHANGING.door : CABIN.door.x, z: p.d / 2 };
  return (s: FxState) => {
    if (!door) return;
    const a = s.actor;
    const at = a ? local(live, a.x, a.y) : null;
    const open = at ? doorOpen({ x: at.x, y: at.z }, { x: centre.x, y: centre.z }) : 0;
    door.rotation.y = live.kind === CHANGING.item ? CHANGING_SWING * smooth(open) : -DOOR_SWING * smooth(open);
  };
}

export function steamPuff(i: number, time: number, n: number): { x: number; y: number; z: number; s: number; k: number } {
  const L = STEAM_FX.life;
  const u = (((time + (i / n) * L) / L) % 1 + 1) % 1;
  const a = hash(i);
  const b = hash(i + 17);
  const c = hash(i + 41);
  const ox = STEAM.outlet.x;
  const oz = STEAM.outlet.z + 0.1;
  const x = ox - (0.4 + 2.2 * a) * smooth(u);
  const z = oz + (-0.4 + 1.5 * b) * smooth(u) * 0.8;
  const y = STEAM_FX.low + (STEAM_FX.top - STEAM_FX.low) * Math.pow(u, 0.8) * (0.55 + 0.45 * c);
  const s = STEAM_FX.size * (1 + STEAM_FX.grow * u) * Math.sqrt(Math.sin(Math.PI * u));
  const k = STEAM.opacity;
  return { x: Math.max(-1.4, Math.min(1.45, x)), y, z: Math.max(-1.05, Math.min(1.05, z)), s, k };
}

export function steamFx(live: Live, door: FxUpdate): FxUpdate {
  const n = STEAM.puffs;
  const mesh = puffMesh(n, T.steam, "steam.puff", STEAM.opacity);
  live.overlay.add(mesh);
  const base = new THREE.Color(T.steam);
  let level = 0;
  let last = Number.NaN;
  return (s: FxState) => {
    door(s);
    const want = using(s, "steam_room");
    const dt = Number.isNaN(last) ? 1 : Math.max(0, Math.min(1, s.time - last));
    last = s.time;
    level += (want - level) * Math.min(1, dt * 1.2 + (want === level ? 1 : 0));
    if (Math.abs(want - level) < 0.01) level = want;
    for (let i = 0; i < n; i++) {
      const p = steamPuff(i, s.time, n);
      place(mesh, i, p.x, p.y, p.z, p.s * level, 1, base, i * 0.7);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.visible = level > 0.002;
  };
}

export function loylyAt(t: number): number {
  const [p0] = SAUNA_BEATS.pour;
  if (t < p0) return -1;
  return t - p0;
}

export function ladleFx(live: Live, door: FxUpdate): FxUpdate {
  const rest = live.part("sauna.ladle.rest");
  const n = SAUNA_FX.puffs;
  const mesh = puffMesh(n, T.steam, "sauna.puff", SAUNA_FX.opacity);
  live.overlay.add(mesh);
  const base = new THREE.Color(T.steam);
  const sx = (SAUNA.stove.x[0] + SAUNA.stove.x[1]) / 2;
  const sz = (SAUNA.stove.z[0] + SAUNA.stove.z[1]) / 2;
  const top = SAUNA.stove.h + SAUNA.stove.stones;
  return (s: FxState) => {
    door(s);
    const B = SAUNA_BEATS;
    const inLoop = s.move === "sauna" && s.phase === "loop";
    const holding = inLoop && s.t >= B.scoop[0] + 0.7 && s.t <= B.back[0] + 0.9;
    if (rest) rest.visible = !holding;
    const age = inLoop ? loylyAt(s.t) : -1;
    for (let i = 0; i < n; i++) {
      const born = (i / n) * 0.9;
      const u = (age - born) / SAUNA_FX.life;
      if (age < 0 || u < 0 || u > 1) {
        place(mesh, i, 0, 0, 0, 0, 0, base);
        continue;
      }
      const a = hash(i + 3);
      const b = hash(i + 9);
      place(mesh, i, sx + (a - 0.5) * 0.4 - u * 0.3, top + 0.05 + u * 0.9, sz + (b - 0.5) * 0.35 + u * 0.2, SAUNA_FX.size * (1 + 1.6 * u) * Math.sqrt(Math.sin(Math.PI * u)), 1, base, i);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.visible = age >= 0 && age < SAUNA_FX.life + 1;
  };
}

export function tubFx(live: Live): FxUpdate {
  const n = BUBBLES.count;
  const mesh = puffMesh(n, T.caustic, "tub.bubble");
  live.overlay.add(mesh);
  const base = new THREE.Color(T.caustic);
  const ix = TUB.shell.x[1] - TUB.coping - 0.08;
  const iz0 = TUB.shell.z[0] + TUB.coping + 0.08;
  const iz1 = TUB.shell.z[1] - TUB.coping - 0.08;
  return (s: FxState) => {
    const on = using(s, "jacuzzi");
    for (let i = 0; i < n; i++) {
      const a = hash(i);
      const b = hash(i + 5);
      const life = 0.9 + hash(i + 11) * 0.7;
      const u = (((s.time + a * life) / life) % 1 + 1) % 1;
      const x = -ix + a * 2 * ix + Math.sin(s.time * 3 + i) * 0.015;
      const z = iz0 + b * (iz1 - iz0);
      const y = TUB.water - BUBBLES.depth + BUBBLES.depth * u;
      place(mesh, i, x, y, z, BUBBLES.size * (0.7 + 0.6 * hash(i + 2)), BUBBLES.opacity * on * Math.sin(Math.PI * Math.min(1, u * 1.15)), base, i);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.visible = on > 0.002;
  };
}

export function poolFx(live: Live): FxUpdate {
  const n = RIPPLE.rings;
  const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), n * 4);
  bars.name = "fx.pool.ripple";
  bars.frustumCulled = false;
  bars.castShadow = false;
  bars.renderOrder = 3;
  live.overlay.add(bars);
  const base = new THREE.Color(T.caustic);
  for (let i = 0; i < n * 4; i++) bars.setColorAt(i, base);
  const rings: { x: number; z: number; born: number }[] = [];
  let next = Number.NaN;
  const hx = live.place.w / 2 - POOL.inset;
  const hz = live.place.d / 2 - POOL.inset;
  return (s: FxState) => {
    const a = s.actor;
    const inWater = s.move === "swim" && s.phase !== "idle" && a !== null && a.rootY < POOL.water - 0.2;
    if (inWater && a) {
      if (Number.isNaN(next) || s.time < next - RIPPLE.life * 2) next = s.time;
      if (s.time >= next) {
        const at = local(live, a.x + Math.sin(a.heading) * RIPPLE.ahead, a.y + Math.cos(a.heading) * RIPPLE.ahead);
        rings.push({ x: Math.max(-hx + 0.2, Math.min(hx - 0.2, at.x)), z: Math.max(-hz + 0.2, Math.min(hz - 0.2, at.z)), born: s.time });
        while (rings.length > n) rings.shift();
        next = s.time + RIPPLE.every;
      }
    }
    const y = POOL.water + 0.006;
    for (let r = 0; r < n; r++) {
      const ring = rings[r];
      const u = ring ? (s.time - ring.born) / RIPPLE.life : 2;
      const k = u >= 0 && u <= 1 ? RIPPLE.opacity * (1 - u) * smooth(Math.min(1, u * 6)) : 0;
      const half = RIPPLE.start + RIPPLE.grow * u;
      for (let e = 0; e < 4; e++) {
        const i = r * 4 + e;
        if (!ring || k <= 0.002) {
          m4.makeScale(0, 0, 0);
          bars.setMatrixAt(i, m4);
          continue;
        }
        const a = (e * Math.PI) / 2;
        const x = ring.x + Math.sin(a) * half;
        const z = ring.z + Math.cos(a) * half;
        q.setFromAxisAngle(UP, a);
        m4.compose(pos.set(Math.max(-hx, Math.min(hx, x)), y, Math.max(-hz, Math.min(hz, z))), q, scl.set(half * 2 + RIPPLE.band, 0.004, RIPPLE.band));
        bars.setMatrixAt(i, m4);
        bars.setColorAt(i, tint.copy(base).multiplyScalar(k));
      }
    }
    bars.instanceMatrix.needsUpdate = true;
    if (bars.instanceColor) bars.instanceColor.needsUpdate = true;
    bars.visible = rings.some((r) => s.time - r.born <= RIPPLE.life);
  };
}

export function chairFx(live: Live): FxUpdate {
  const back = live.part("chair.back");
  const roller = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.02), new THREE.MeshBasicMaterial({ color: T.roller, transparent: true, opacity: 0.9, toneMapped: false }));
  roller.name = "fx.chair.roller";
  roller.visible = false;
  back?.add(roller);
  return (s: FxState) => {
    const on = s.move === "massage.chair" && s.phase === "loop";
    roller.visible = on;
    if (on) roller.position.set(0, 0.12 + (CHAIR.back.len - 0.28) * rollerAt(s.t), 0.09);
  };
}
