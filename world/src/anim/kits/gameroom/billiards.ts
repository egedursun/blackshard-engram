import { GAMEROOM_GEAR, poolLayout, type PoolLayout } from "../../../items/gameroom-gear";

export const BILLIARDS = {
  dt: 1 / 1000,
  sample: 1 / 120,
  roll: 0.5,
  stop: 0.006,
  cushion: 0.72,
  slide: 0.94,
  balls: 0.95,
  drop: { slide: 0.14, sink: 0.26, depth: 0.07 },
  limit: 4.0,
  spin: 0.16,
};

export type Vec2 = [number, number];

export type Ball = { p: Vec2; v: Vec2; in: number | null; pocket: number };

export type Track = { pockets: Vec2[]; start: Vec2[]; samples: Map<number, Vec2[]>; pocketed: Map<number, { t: number; at: Vec2; pocket: number }>; end: Vec2[]; out: boolean[]; length: number; hits: number[] };

export type Shot = { target: number; pocket: number; speed: number; cut: number; spin: number };

export type BallState = { x: number; z: number; sink: number; shown: boolean };

const P = GAMEROOM_GEAR.pool;

export function tableOf(w: number, d: number): PoolLayout {
  return poolLayout(w, d);
}

function len(v: Vec2): number {
  return Math.hypot(v[0], v[1]);
}

export function simulate(L: PoolLayout, start: Vec2[], out: boolean[], cue: number, vel: Vec2, spin = 0): Track {
  const B = BILLIARDS;
  const r = P.ball;
  const balls: Ball[] = start.map((p, i) => ({ p: [p[0], p[1]], v: [0, 0], in: out[i] ? 0 : null, pocket: -1 }));
  balls[cue].v = [vel[0], vel[1]];
  const samples = new Map<number, Vec2[]>();
  const pocketed = new Map<number, { t: number; at: Vec2; pocket: number }>();
  const hits: number[] = [];
  let english: { d: Vec2; v: number; left: number } | null = null;
  const every = Math.round(B.sample / B.dt);
  let t = 0;
  let step = 0;
  const record = () => {
    balls.forEach((b, i) => {
      if (b.in !== null && !pocketed.has(i)) return;
      const moved = samples.get(i);
      if (!moved && len(b.v) === 0) return;
      const list = moved ?? Array.from({ length: Math.round(step / every) }, () => [start[i][0], start[i][1]] as Vec2);
      list.push([b.p[0], b.p[1]]);
      samples.set(i, list);
    });
  };
  record();
  while (t < B.limit) {
    let moving = false;
    if (english && english.left > 0 && balls[cue].in === null) {
      const c = balls[cue];
      const dv = (english.v * B.dt) / B.spin;
      c.v = [c.v[0] + english.d[0] * dv, c.v[1] + english.d[1] * dv];
      english.left -= B.dt;
    }
    for (const b of balls) {
      if (b.in !== null) continue;
      const s = len(b.v);
      if (s === 0) continue;
      moving = true;
      const ns = Math.max(0, s - B.roll * B.dt);
      if (ns < B.stop) b.v = [0, 0];
      else b.v = [(b.v[0] / s) * ns, (b.v[1] / s) * ns];
      b.p = [b.p[0] + b.v[0] * B.dt, b.p[1] + b.v[1] * B.dt];
    }
    if (!moving) break;
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (a.in !== null) continue;
      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        if (b.in !== null) continue;
        if (len(a.v) === 0 && len(b.v) === 0) continue;
        const dx = b.p[0] - a.p[0];
        const dz = b.p[1] - a.p[1];
        const dist = Math.hypot(dx, dz);
        if (dist >= 2 * r || dist < 1e-9) continue;
        const n: Vec2 = [dx / dist, dz / dist];
        const rel = (a.v[0] - b.v[0]) * n[0] + (a.v[1] - b.v[1]) * n[1];
        if (rel > 0) {
          if (!english && (i === cue || j === cue) && spin !== 0) {
            const c = balls[cue];
            const s = len(c.v);
            english = { d: [c.v[0] / s, c.v[1] / s], v: s * spin, left: B.spin };
          }
          const k = ((1 + B.balls) / 2) * rel;
          a.v = [a.v[0] - k * n[0], a.v[1] - k * n[1]];
          b.v = [b.v[0] + k * n[0], b.v[1] + k * n[1]];
          if (i === cue && !hits.includes(j)) hits.push(j);
          if (j === cue && !hits.includes(i)) hits.push(i);
        }
        const push = (2 * r - dist) / 2;
        a.p = [a.p[0] - n[0] * push, a.p[1] - n[1] * push];
        b.p = [b.p[0] + n[0] * push, b.p[1] + n[1] * push];
      }
    }
    balls.forEach((b, i) => {
      if (b.in !== null) return;
      const hit = rails(L, b);
      if (hit >= 0) {
        b.in = t;
        b.pocket = hit;
        pocketed.set(i, { t, at: [b.p[0], b.p[1]], pocket: hit });
        b.v = [0, 0];
      }
    });
    t += B.dt;
    step++;
    if (step % every === 0) record();
  }
  if (step % every !== 0) record();
  const n = Math.max(1, ...[...samples.values()].map((s) => s.length));
  for (const list of samples.values()) while (list.length < n) list.push(list[list.length - 1]);
  return {
    pockets: L.pockets.map((q) => [q[0], q[1]] as Vec2),
    start: start.map((p) => [p[0], p[1]] as Vec2),
    samples,
    pocketed,
    end: balls.map((b) => [b.p[0], b.p[1]] as Vec2),
    out: balls.map((b, i) => out[i] || b.in !== null),
    length: (n - 1) * B.sample,
    hits,
  };
}

function rails(L: PoolLayout, b: Ball): number {
  const r = P.ball;
  const B = BILLIARDS;
  const [x, z] = b.p;
  if (Math.abs(z) > L.zc - r) {
    const side = Math.sign(z);
    if (Math.abs(x) < L.gap) return L.pockets.findIndex((q) => q[0] === 0 && Math.sign(q[1]) === side);
    if (Math.abs(x) > L.longSpan) return corner(L, x, z);
    b.p = [x, side * (L.zc - r) - (z - side * (L.zc - r))];
    b.v = [b.v[0] * B.slide, -b.v[1] * B.cushion];
  }
  if (Math.abs(b.p[0]) > L.xc - r) {
    const side = Math.sign(b.p[0]);
    if (Math.abs(b.p[1]) > L.endSpan) return corner(L, b.p[0], b.p[1]);
    b.p = [side * (L.xc - r) - (b.p[0] - side * (L.xc - r)), b.p[1]];
    b.v = [-b.v[0] * B.cushion, b.v[1] * B.slide];
  }
  return -1;
}

function corner(L: PoolLayout, x: number, z: number): number {
  return L.pockets.findIndex((q) => q[0] !== 0 && Math.sign(q[0]) === Math.sign(x) && Math.sign(q[1]) === Math.sign(z));
}

export function ghost(L: PoolLayout, from: Vec2, ball: Vec2, pocket: number, cut = 0): Vec2 {
  const q = L.aims[pocket];
  const aim: Vec2 = [q[0] - ball[0], q[1] - ball[1]];
  const a = len(aim);
  const n: Vec2 = [aim[0] / a, aim[1] / a];
  const g: Vec2 = [ball[0] - n[0] * 2 * P.ball, ball[1] - n[1] * 2 * P.ball];
  const side: Vec2 = [-n[1], n[0]];
  const tgt: Vec2 = [g[0] + side[0] * cut, g[1] + side[1] * cut];
  const d: Vec2 = [tgt[0] - from[0], tgt[1] - from[1]];
  const dl = len(d);
  return [d[0] / dl, d[1] / dl];
}

export function at(track: Track, i: number, t: number): BallState {
  const B = BILLIARDS;
  const pk = track.pocketed.get(i);
  const list = track.samples.get(i);
  if (!list) return { x: track.start[i][0], z: track.start[i][1], sink: 0, shown: !track.out[i] };
  if (pk && t >= pk.t) {
    const k = Math.min(1, (t - pk.t) / B.drop.slide);
    const q = track.pockets[pk.pocket];
    const sink = Math.min(1, (t - pk.t) / B.drop.sink);
    return { x: pk.at[0] + (q[0] - pk.at[0]) * k, z: pk.at[1] + (q[1] - pk.at[1]) * k, sink, shown: sink < 1 };
  }
  const f = Math.max(0, t) / B.sample;
  const k = Math.min(list.length - 1, Math.floor(f));
  const n = Math.min(list.length - 1, k + 1);
  const u = Math.min(1, f - k);
  return { x: list[k][0] + (list[n][0] - list[k][0]) * u, z: list[k][1] + (list[n][1] - list[k][1]) * u, sink: 0, shown: true };
}
