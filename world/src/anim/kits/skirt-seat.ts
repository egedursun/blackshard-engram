import * as THREE from "three";
import { boxOf, meshes, type Nearby, type SkirtSeat } from "../../character/clothes";

// A skirt on a seated body (character/clothes.ts SkirtSeat, loaded with the moves). Sitting with the shins crossed in
// front (a picnic blanket, the park's meditation), the lap tiers (turned with the thighs to lie flat forward) would lie
// through the crossed shins and feet, and the centre's front panel would stop where they cross it, so:
// - the tiers gather up to `least` of their length and ride up over the shins and feet as little as clears them (`most`
//   and `step` their rise, `gap` the room they keep), so they bunch on the lap clear of the eating arm too;
// - a front panel the shins would stop, or a hand resting just over them near the middle would break up (holding a
//   bowl on the lap), rises to `gap` over the highest of them (a hand within `middle` of the middle and `hand` over the
//   shins; a hand out on a knee stays over the panel).
export const CROSS = { most: 1.0, step: 0.05, least: 0.5, gap: 0.004, hand: 0.12, middle: 0.18 };

const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXES = Array.from({ length: 15 }, () => new THREE.Vector3());
const EDGES = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const UNIT = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];

// Whether an axis-aligned box (centre c, half sizes h) and a box given by its 8 corners (corner i at bits x=4, y=2,
// z=1) overlap: the separating axis test over both boxes' axes and their crossings.
export function boxesMeet(c: number[], h: number[], pts: THREE.Vector3[]): boolean {
  EDGES[0].subVectors(pts[4], pts[0]).normalize();
  EDGES[1].subVectors(pts[2], pts[0]).normalize();
  EDGES[2].subVectors(pts[1], pts[0]).normalize();
  let n = 0;
  for (const u of UNIT) AXES[n++].copy(u);
  for (const e of EDGES) AXES[n++].copy(e);
  for (const u of UNIT) for (const e of EDGES) AXES[n++].copy(u).cross(e);
  for (let k = 0; k < n; k++) {
    const ax = AXES[k];
    if (ax.lengthSq() < 1e-10) continue;
    const r = h[0] * Math.abs(ax.x) + h[1] * Math.abs(ax.y) + h[2] * Math.abs(ax.z);
    const m = c[0] * ax.x + c[1] * ax.y + c[2] * ax.z;
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of pts) {
      const v = p.dot(ax);
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    if (hi < m - r || lo > m + r) return false;
  }
  return true;
}

type Leg = { thigh: THREE.Object3D; shin: THREE.Object3D; foot: THREE.Object3D };
type Obstacle = { n: number; stop: number; x: number[]; y: number[]; z: number[] };
type Fit = {
  hipsJ: THREE.Object3D;
  drape: THREE.Object3D;
  legs: Leg[];
  inHips: (top: THREE.Object3D, j: THREE.Object3D, out: THREE.Vector3) => THREE.Vector3;
  obstacles: Obstacle[];
};

function fit(raw: Record<string, unknown>): ReturnType<SkirtSeat["fit"]> {
  const s = raw as unknown as Fit;
  const C = CROSS;
  // The lap tiers in the drape's own frame (centre, half sizes) and the lower legs' boxes in their joints.
  const tiers = s.drape.children.filter((m): m is THREE.Mesh => (m as THREE.Mesh).isMesh).map((m) => {
    const b = boxOf(m);
    return { c: [b.x, b.y, b.z], h: [b.w / 2, b.h / 2 + C.gap, b.d / 2 + C.gap] };
  });
  const scaled = tiers.map(() => ({ c: [0, 0, 0], h: [0, 0, 0] }));
  // Every piece of them: a long sock's band splits the shin in two (clothes.ts socks).
  const lows = s.legs
    .flatMap((l) => [...meshes(l.shin, "body.knee"), ...meshes(l.shin, "body.shin"), ...meshes(l.foot, "body.shoe")])
    .map((m) => ({ j: m.parent!, b: boxOf(m) }));
  const pts = lows.map(() => Array.from({ length: 8 }, () => new THREE.Vector3()));
  const blocked = (tilt: number, len = 1) => {
    lows.forEach(({ j, b }, k) => {
      for (let i = 0; i < 8; i++) {
        const p = pts[k][i].set(b.x + (i & 4 ? b.w : -b.w) / 2, b.y + (i & 2 ? b.h : -b.h) / 2, b.z + (i & 1 ? b.d : -b.d) / 2);
        s.inHips(s.hipsJ, j, p).sub(s.drape.position).applyAxisAngle(AXIS_X, -tilt);
      }
    });
    tiers.forEach((a, i) => {
      const b = scaled[i];
      b.c[0] = a.c[0];
      b.c[1] = a.c[1] * len;
      b.c[2] = a.c[2];
      b.h[0] = a.h[0];
      b.h[1] = (a.h[1] - C.gap) * len + C.gap;
      b.h[2] = a.h[2];
    });
    for (const p of pts) for (const t of scaled) if (boxesMeet(t.c, t.h, p)) return true;
    return false;
  };
  return {
    ride(from) {
      if (!blocked(from)) return [from, 1];
      for (let up = 0; up <= C.most + 1e-9; up += C.step) if (!blocked(from - up, C.least)) return [from - up, C.least];
      return [from - C.most, C.least];
    },
    lift(from, shins, front, d) {
      if (!blocked(from)) return [0, 0];
      const map = (o: Obstacle, axis: number, i: number) => {
        const m = shins[o.n];
        return m[axis] + m[3 + axis] * o.x[(i >> 2) & 1] + m[6 + axis] * o.y[(i >> 1) & 1] + m[9 + axis] * o.z[i & 1];
      };
      const top = (o: Obstacle) => Math.max(...Array.from({ length: 8 }, (_, i) => map(o, 2, i)));
      let high = -Infinity;
      for (const o of s.obstacles) if (o.stop === 1) high = Math.max(high, top(o));
      const shin = high;
      // The hands' places among the skirt's obstacles (clothes.ts limbs: hand.L, hand.R).
  let lap = 0;
      for (const o of s.obstacles)
        if (o.n === 4 || o.n === 7) {
          const t = top(o);
          const near = Math.min(...Array.from({ length: 8 }, (_, i) => Math.abs(map(o, 0, i))));
          if (t <= shin + C.hand && near <= C.middle) {
            high = Math.max(high, t);
            lap = 1;
          }
        }
      return [Math.max(0, high + C.gap + d - front), lap];
    },
  };
}

const TO_PLATE = new THREE.Matrix4();
const FROM_WORLD = new THREE.Matrix4();

// The things near the skirt (Nearby: each a box's centre, axes and half sizes), the ones within `reach` of their own
// size from the hips, as their 8 corners in the centre panel's frame (the drape's place on the hips, tilted `tilt`).
function gather(near: Nearby, tilt: number, drape: THREE.Object3D, hips: THREE.Object3D, reach: number, items: Float64Array): [Float64Array, number] {
  let count = 0;
  if (near.count === 0) return [items, 0];
  TO_PLATE.makeRotationX(tilt).setPosition(drape.position).premultiply(hips.matrixWorld);
  FROM_WORLD.copy(TO_PLATE).invert();
  const w = hips.matrixWorld.elements;
  const e = FROM_WORLD.elements;
  const b = near.boxes;
  for (let k = 0; k < near.count; k++) {
    const o = k * 15;
    const r = Math.sqrt(b[o + 12] * b[o + 12] + b[o + 13] * b[o + 13] + b[o + 14] * b[o + 14]) + reach;
    const dx = b[o] - w[12];
    const dy = b[o + 1] - w[13];
    const dz = b[o + 2] - w[14];
    if (dx * dx + dy * dy + dz * dz > r * r) continue;
    if ((count + 1) * 24 > items.length) {
      const grown = new Float64Array(items.length * 2);
      grown.set(items);
      items = grown;
    }
    for (let i = 0; i < 8; i++) {
      const sx = (i >> 2) & 1 ? 1 : -1;
      const sy = (i >> 1) & 1 ? 1 : -1;
      const sz = i & 1 ? 1 : -1;
      const x = b[o] + sx * b[o + 12] * b[o + 3] + sy * b[o + 13] * b[o + 6] + sz * b[o + 14] * b[o + 9];
      const y = b[o + 1] + sx * b[o + 12] * b[o + 4] + sy * b[o + 13] * b[o + 7] + sz * b[o + 14] * b[o + 10];
      const z = b[o + 2] + sx * b[o + 12] * b[o + 5] + sy * b[o + 13] * b[o + 8] + sz * b[o + 14] * b[o + 11];
      const q = count * 24 + i * 3;
      items[q] = e[0] * x + e[4] * y + e[8] * z + e[12];
      items[q + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      items[q + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
    count++;
  }
  return [items, count];
}

export const skirtSeat: SkirtSeat = { fit, gather };
