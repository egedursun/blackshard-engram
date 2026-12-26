import type { Vec3 } from "../../../character/pose";
import { GAMEROOM_GEAR, PINBALL_FIELD, pinballLayout, type PinballLayout } from "../../../items/gameroom-gear";
import { forwardOf } from "../../../layout";
import { dirToWorld, type Frame } from "../../frame";
import { orient, type Aim } from "./orient";
import { nudge, plantedFeet } from "../../stance";
import { at, bump, clamp01, spotOf, standing } from "../kit";
import type { Ctx, FxState, Info, Kit, Live, Phase, Spot } from "../types";
import { lookTo, reachTo, step } from "../private/util";
import { smooth } from "../../sequence";

const P = GAMEROOM_GEAR.pinball;
const F = PINBALL_FIELD;

export const PINBALL = {
  enter: 1.6,
  loop: 14,
  exit: 1.3,
  step: 0.23,
  hinge: { hips: 0.3, spine: 0.14, chest: 0.08, head: -0.28 },
  plungeLean: 0.55,
  plungeCrouch: 0.01,
  feet: { spread: 0.15, forward: 0.0 },
  gravity: 9.81,
  sub: 1 / 960,
  rate: 120,
  max: 3.2,
  wall: 0.5,
  guide: 0.45,
  flip: { up: 22, down: 12, hold: 0.22, rest: 0.34, e: 0.35, reach: 0.028 },
  bumper: { e: 0.6, kick: 0.55, pop: 0.12 },
  friction: 0.04,
  plunge: { reach: [0, 0.35] as [number, number], pull: [0.35, 1.05] as [number, number], release: 1.05, snap: 0.04, launch: 1.08, back: [1.1, 1.5] as [number, number], free: 1.6, appear: 0.3 },
  balls: [
    { speed: 1.96, stop: 9.7, nudge: 4.9, aim: [0.76, 0.51, 0.42, 0.61, 0.37, 0.75] },
    { speed: 1.77, stop: 10.6, nudge: 6.9, aim: [0.65, 0.37, 0.43, 0.8, 0.61, 0.77] },
    { speed: 2.08, stop: 10.6, nudge: 5.5, aim: [0.75, 0.58, 0.43, 0.58, 0.46, 0.37] },
  ],
  nudgeKick: 0.16,
  nudgeSpan: 0.32,
  hipsNudge: 0.015,
  shake: 0.004,
  gap: 0.012,
  push: 0.006,
  elbowL: [0.9, -0.8, -0.6] as Vec3,
  elbowR: [-0.9, -0.8, -0.6] as Vec3,
  fingers: { down: 0.35, out: 0.1 },
  knobAim: { shoulder: [0.19, 1.3, 0.05] as Vec3, ahead: 0.2 },
  plungerElbow: [-0.6, -1, -0.3] as Vec3,
  grab: 0.005,
  corner: { out: 0.05, y: 0.92, ahead: 0.12 },
  via: { out: 0.07, y: 0.93, ahead: 0.04 },
  rest: { side: 0.06, up: 0.068, back: 0.05, down: 0.4, over: 0.03 },
  follow: 0.22,
  look: 0.85,
  roll: 0.035,
  drop: 0.05,
};

const K = PINBALL;

type Seg = { a: [number, number]; b: [number, number]; r: number; e: number; one?: [number, number] };

export type Ball = { xs: Float32Array; zs: Float32Array; live: Uint8Array; flips: [number, number, number][]; hits: [number, number][]; drain: number; nudge: number; launch: number };

function rotY(x: number, z: number, a: number): [number, number] {
  return [x * Math.cos(a) + z * Math.sin(a), -x * Math.sin(a) + z * Math.cos(a)];
}

export function flipperAngle(side: number, t: number, flips: [number, number, number][]): { a: number; w: number } {
  const sx = side === 0 ? -1 : 1;
  const rest = sx * F.flipper.rest;
  const up = -sx * F.flipper.up;
  const span = F.flipper.rest + F.flipper.up;
  let k = 0;
  let w = 0;
  for (const [s, t0, t1] of flips) {
    if (s !== side || t < t0) continue;
    const rise = Math.min(1, (t - t0) * K.flip.up / span);
    if (t < t1) {
      k = rise;
      w = rise < 1 ? K.flip.up : 0;
    } else {
      const top = Math.min(1, (t1 - t0) * K.flip.up / span);
      const fall = Math.max(0, top - (t - t1) * K.flip.down / span);
      k = fall;
      w = fall > 0 ? -K.flip.down : 0;
    }
  }
  return { a: rest + (up - rest) * k, w: -sx * w };
}

function tipOf(L: PinballLayout, side: number, a: number): [number, number] {
  const sx = side === 0 ? -1 : 1;
  const [px, pz] = L.pivots[side];
  const [dx, dz] = rotY(-sx * F.flipper.len, 0, a);
  return [px + dx, pz + dz];
}

function closest(p: [number, number], a: [number, number], b: [number, number]): { c: [number, number]; u: number } {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const u = clamp01(((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz));
  return { c: [a[0] + dx * u, a[1] + dz * u], u };
}

function walls(L: PinballLayout): Seg[] {
  const top = -L.hz;
  const segs: Seg[] = [
    { a: [-L.hx, top], b: [-L.hx, L.hz], r: 0.006, e: K.wall },
    { a: [L.hx, top], b: [L.hx, L.hz], r: 0.006, e: K.wall },
    { a: [-L.hx, top], b: [L.hx, top], r: 0.006, e: K.wall },
    { a: [L.laneX, top + F.laneTop], b: [L.laneX, L.hz], r: 0.005, e: K.wall },
    { a: [L.hx, top + F.chamfer[0]], b: [L.hx - F.chamfer[0], top], r: 0.006, e: K.wall },
    { a: [-L.hx, top + F.chamfer[1]], b: [-L.hx + F.chamfer[1], top], r: 0.006, e: K.wall },
    { a: [L.laneX, top + F.laneTop], b: [L.hx, top + F.gate], r: 0.004, e: K.wall, one: [0, -1] },
  ];
  for (const side of [0, 1]) {
    const sx = side === 0 ? -1 : 1;
    const [px, pz] = L.pivots[side];
    segs.push({ a: [side === 0 ? -L.hx : L.laneX, pz - F.guide.rise], b: [px + sx * F.guide.gap, pz - F.guide.lift], r: 0.008, e: K.guide });
  }
  return segs;
}

function collide(p: [number, number], v: [number, number], s: Seg, R: number): boolean {
  const { c } = closest(p, s.a, s.b);
  let nx = p[0] - c[0];
  let nz = p[1] - c[1];
  const d = Math.hypot(nx, nz);
  if (d >= R + s.r || d < 1e-9) return false;
  nx /= d;
  nz /= d;
  if (s.one && nx * s.one[0] + nz * s.one[1] <= 0) return false;
  p[0] = c[0] + nx * (R + s.r);
  p[1] = c[1] + nz * (R + s.r);
  const vn = v[0] * nx + v[1] * nz;
  if (vn < 0) {
    v[0] -= (1 + s.e) * vn * nx;
    v[1] -= (1 + s.e) * vn * nz;
  }
  return true;
}

const sims = new Map<string, Ball>();

export function ballPlan(w: number, d: number, cycle: number): Ball {
  const n = ((cycle % K.balls.length) + K.balls.length) % K.balls.length;
  const key = `${w.toFixed(3)}:${d.toFixed(3)}:${n}`;
  const hit = sims.get(key);
  if (hit) return hit;
  const ball = simulate(w, d, K.balls[n]);
  sims.set(key, ball);
  return ball;
}

export function simulate(w: number, d: number, B: (typeof K.balls)[number]): Ball {
  const L = pinballLayout(w, d);
  const segs = walls(L);
  const R = F.ball;
  const count = Math.ceil(K.loop * K.rate) + 1;
  const xs = new Float32Array(count);
  const zs = new Float32Array(count);
  const live = new Uint8Array(count);
  const flips: [number, number, number][] = [];
  const hits: [number, number][] = [];
  const p: [number, number] = [L.rest[0], L.rest[1]];
  const v: [number, number] = [0, 0];
  const lastFlip = [-9, -9];
  let shot = 0;
  let drain = K.loop;
  let gone = false;
  const pull = (t: number) => F.plunger.pull * smooth(clamp01((t - K.plunge.pull[0]) / (K.plunge.pull[1] - K.plunge.pull[0])));
  for (let i = 0; i < count; i++) {
    const t = i / K.rate;
    if (t < K.plunge.launch) {
      xs[i] = L.rest[0];
      zs[i] = L.rest[1] + (t < K.plunge.release ? pull(t) : F.plunger.pull * (1 - clamp01((t - K.plunge.release) / K.plunge.snap)));
      live[i] = 1;
      continue;
    }
    if (t - 1 / K.rate < K.plunge.launch) {
      p[0] = L.rest[0];
      p[1] = L.rest[1];
      v[0] = 0;
      v[1] = -B.speed;
    }
    const steps = Math.round(1 / K.rate / K.sub);
    for (let k = 0; k < steps && !gone; k++) {
      const st = t + k * K.sub;
      v[1] += K.gravity * Math.sin(P.slope) * K.sub;
      const damp = 1 - K.friction * K.sub;
      v[0] *= damp;
      v[1] *= damp;
      if (Math.abs(st - B.nudge) < K.sub / 2) {
        v[1] -= K.nudgeKick;
        v[0] += K.nudgeKick * 0.3 * (p[0] > 0 ? -1 : 1);
      }
      p[0] += v[0] * K.sub;
      p[1] += v[1] * K.sub;
      for (const s of segs) collide(p, v, s, R);
      F.bumpers.forEach(([bx, bz], j) => {
        const dx = p[0] - bx;
        const dz = p[1] - bz;
        const dd = Math.hypot(dx, dz);
        const min = F.bumper + R;
        if (dd >= min || dd < 1e-9) return;
        const nx = dx / dd;
        const nz = dz / dd;
        p[0] = bx + nx * min;
        p[1] = bz + nz * min;
        const vn = v[0] * nx + v[1] * nz;
        if (vn < 0) {
          v[0] -= (1 + K.bumper.e) * vn * nx;
          v[1] -= (1 + K.bumper.e) * vn * nz;
        }
        v[0] += nx * K.bumper.kick;
        v[1] += nz * K.bumper.kick;
        if (!hits.length || st - hits[hits.length - 1][0] > K.bumper.pop || hits[hits.length - 1][1] !== j) hits.push([st, j]);
      });
      for (const side of [0, 1]) {
        const sx = side === 0 ? -1 : 1;
        const { a, w } = flipperAngle(side, st, flips);
        const piv = L.pivots[side];
        const tip = tipOf(L, side, a);
        const { c, u } = closest(p, piv, tip);
        const r = F.flipper.r - (F.flipper.r - 0.006) * u;
        let nx = p[0] - c[0];
        let nz = p[1] - c[1];
        const dd = Math.hypot(nx, nz);
        if (st < B.stop && st - lastFlip[side] > K.flip.rest && (side === 0 || st > K.plunge.free)) {
          const restTip = tipOf(L, side, sx * F.flipper.rest);
          const q = closest(p, piv, restTip);
          const gap = Math.hypot(p[0] - q.c[0], p[1] - q.c[1]);
          const aim = B.aim[shot % B.aim.length];
          if (gap < R + K.flip.reach && q.u >= aim && p[1] < q.c[1] && v[1] > -0.4) {
            flips.push([side, st, st + K.flip.hold]);
            lastFlip[side] = st;
            shot++;
          }
        }
        if (dd >= R + r || dd < 1e-9) continue;
        nx /= dd;
        nz /= dd;
        p[0] = c[0] + nx * (R + r);
        p[1] = c[1] + nz * (R + r);
        const rx = c[0] - piv[0];
        const rz = c[1] - piv[1];
        const cvx = w * rz;
        const cvz = -w * rx;
        const vn = (v[0] - cvx) * nx + (v[1] - cvz) * nz;
        if (vn < 0) {
          v[0] -= (1 + K.flip.e) * vn * nx;
          v[1] -= (1 + K.flip.e) * vn * nz;
        }
      }
      const sp = Math.hypot(v[0], v[1]);
      if (sp > K.max) {
        v[0] *= K.max / sp;
        v[1] *= K.max / sp;
      }
      if (p[1] > L.hz - F.apron + R && p[0] < L.laneX) {
        gone = true;
        drain = st;
      }
    }
    xs[i] = p[0];
    zs[i] = p[1];
    live[i] = gone ? 0 : 1;
  }
  return { xs, zs, live, flips, hits, drain, nudge: B.nudge, launch: K.plunge.launch };
}

export function ballAt(b: Ball, t: number): { x: number; z: number; on: boolean } {
  const f = clamp01(t / K.loop) * (b.xs.length - 1);
  const i = Math.floor(f);
  const j = Math.min(b.xs.length - 1, i + 1);
  const k = f - i;
  return { x: b.xs[i] + (b.xs[j] - b.xs[i]) * k, z: b.zs[i] + (b.zs[j] - b.zs[i]) * k, on: b.live[i] === 1 };
}

function seen(b: Ball, t: number): { x: number; z: number } {
  const n = 8;
  let x = 0;
  let z = 0;
  let c = 0;
  for (let i = 0; i < n; i++) {
    const at = t - (K.follow * i) / n;
    const s = ballAt(b, Math.max(0, at));
    if (!s.on) continue;
    x += s.x;
    z += s.z;
    c++;
  }
  if (!c) {
    const L = ballAt(b, K.plunge.launch - 0.01);
    return { x: L.x, z: L.z };
  }
  return { x: x / c, z: z / c };
}

export function fieldWorld(s: Spot, x: number, y: number, z: number): Vec3 {
  const c = Math.cos(P.slope);
  const n = Math.sin(P.slope);
  return s.model(x, P.legs + 0.06 + y * c - z * n, y * n + z * c);
}

export function buttonAt(s: Spot, side: number, push = 0): Vec3 {
  const sx = side === 0 ? -1 : 1;
  return s.model(sx * (s.place.w / 2 + 0.016 + K.gap - push), P.legs + F.button.y, s.place.d / 2 - F.button.back);
}

export function knobAt(s: Spot, pull: number): Vec3 {
  const L = pinballLayout(s.place.w, s.place.d);
  return fieldWorld(s, L.plunger[0], P.body * F.plunger.height, L.plunger[1] - F.plunger.inset + F.plunger.knob + pull + K.grab);
}

export function pressed(b: Ball, side: number, t: number): number {
  let k = 0;
  for (const [s, t0, t1] of b.flips) if (s === side) k = Math.max(k, bump(t, t0 - 0.03, t1 + 0.04, t1 - t0));
  return k;
}

export function pullAt(t: number): number {
  const Q = K.plunge;
  if (t < Q.pull[0]) return 0;
  if (t < Q.release) return F.plunger.pull * smooth(clamp01((t - Q.pull[0]) / (Q.pull[1] - Q.pull[0])));
  return F.plunger.pull * (1 - clamp01((t - Q.release) / Q.snap));
}

function posed(s: Spot, t: number): Frame {
  const f = forwardOf(s.look);
  const f0 = standing(s.stand.x + f.x * K.step, s.stand.y + f.y * K.step, s.look, t);
  f0.feet = plantedFeet(K.feet.spread, K.feet.forward);
  return hinge(f0, 1);
}

function hinge(f: Frame, k: number): Frame {
  const H = K.hinge;
  nudge(f.body, "hips", H.hips * k);
  nudge(f.body, "spine", H.spine * k);
  nudge(f.body, "chest", H.chest * k);
  nudge(f.body, "head", H.head * k);
  return f;
}

function holdButton(f: Frame, s: Spot, side: number, push: number): void {
  const p = buttonAt(s, side, push * K.push);
  if (side === 0) reachTo(f, "L", p, 1, { elbow: K.elbowL });
  else reachTo(f, "R", p, 1, { elbow: K.elbowR });
}

function buttonAim(f: Frame, side: number): Aim {
  const sx = side === 0 ? -1 : 1;
  const fw = dirToWorld(f.heading, [0, 0, 1]);
  const right = dirToWorld(f.heading, [-1, 0, 0]);
  return { fingers: [fw[0] + right[0] * sx * K.fingers.out, -K.fingers.down, fw[2] + right[2] * sx * K.fingers.out], palm: [-right[0] * sx, 0, -right[2] * sx] };
}

function playing(s: Spot, t: number, cycle: number): Frame {
  const f = posed(s, t);
  const b = ballPlan(s.place.w, s.place.d, cycle);
  const pl = pressed(b, 0, t);
  const pr = pressed(b, 1, t);
  const nk = bump(t, b.nudge - K.nudgeSpan / 2, b.nudge + K.nudgeSpan / 2, 0.05);
  f.body.hips = [f.body.hips[0], f.body.hips[1], f.body.hips[2] + K.hipsNudge * nk];
  nudge(f.body, "chest", -K.drop * nk, 0, K.roll * (pr - pl));
  const Q = K.plunge;
  const onKnob = Math.min(smooth(clamp01((t - Q.reach[0]) / (Q.reach[1] - Q.reach[0]))), 1 - smooth(clamp01((t - Q.back[0]) / (Q.back[1] - Q.back[0]))));
  if (onKnob > 0) {
    hinge(f, -K.plungeLean * onKnob);
    f.body.hips = [f.body.hips[0], f.body.hips[1] - K.plungeCrouch * onKnob, f.body.hips[2]];
  }
  holdButton(f, s, 0, pl);
  if (onKnob > 0) {
    const b = buttonAt(s, 0, pl * K.push);
    const r = cornerRest(s);
    const lift: Vec3 = [b[0], r[1] + K.rest.over, b[2]];
    reachTo(f, "L", onKnob < 0.5 ? mix(b, lift, onKnob / 0.5) : mix(lift, r, (onKnob - 0.5) / 0.5), 1, { elbow: K.elbowL });
  }
  if (onKnob > 0) {
    const knob = knobAt(s, pullAt(t));
    const btn = buttonAt(s, 1);
    const via = plungeVia(s);
    const p = onKnob < 0.5 ? mix(btn, via, onKnob / 0.5) : mix(via, knob, (onKnob - 0.5) / 0.5);
    reachTo(f, "R", p, 1, { elbow: lerpV(K.elbowR, K.plungerElbow, onKnob) });
  } else holdButton(f, s, 1, pr);
  const fw = dirToWorld(f.heading, [0, 0, 1]);
  const R = buttonAim(f, 1);
  const shoulder = at(f, K.knobAim.shoulder[0], K.knobAim.shoulder[1], K.knobAim.shoulder[2]);
  const knobAt3 = f.hands.R!.p;
  const left = dirToWorld(f.heading, [1, 0, 0]);
  const knobAim: Aim = { fingers: [knobAt3[0] - shoulder[0] + fw[0] * K.knobAim.ahead, knobAt3[1] - shoulder[1], knobAt3[2] - shoulder[2] + fw[2] * K.knobAim.ahead], palm: left };
  const L0 = buttonAim(f, 0);
  const rest: Aim = { fingers: [fw[0], -K.rest.down, fw[2]], palm: [0, -1, 0] };
  orient(f, { L: onKnob > 0 ? { fingers: lerpV(L0.fingers, rest.fingers, onKnob), palm: lerpV(L0.palm, rest.palm, onKnob) } : L0, R: onKnob > 0 ? { fingers: lerpV(R.fingers, knobAim.fingers, onKnob), palm: lerpV(R.palm, knobAim.palm, onKnob) } : R });
  const seenAt = seen(b, t);
  const eye = fieldWorld(s, seenAt.x, pinballLayout(s.place.w, s.place.d).fieldY, seenAt.z);
  lookTo(f, eye, K.look);
  return f;
}

export function cornerAt(s: Spot, side: number): Vec3 {
  const sx = side === 0 ? -1 : 1;
  return s.model(sx * (s.place.w / 2 + K.corner.out), K.corner.y, s.place.d / 2 + K.corner.ahead);
}

function cornerRest(s: Spot): Vec3 {
  return fieldWorld(s, -s.place.w / 2 + K.rest.side, P.body + K.rest.up, s.place.d / 2 - K.rest.back);
}

function plungeVia(s: Spot): Vec3 {
  return s.model(s.place.w / 2 + K.via.out, K.via.y, s.place.d / 2 + K.via.ahead);
}

function mix(a: Vec3, b: Vec3, k: number): Vec3 {
  return lerpV(a, b, smooth(clamp01(k)));
}

function approach(f: Frame, s: Spot, u: number): Frame {
  for (const side of [0, 1]) {
    const hand = side === 0 ? "L" : "R";
    const elbow = side === 0 ? K.elbowL : K.elbowR;
    const via = cornerAt(s, side);
    if (u < 0.5) reachTo(f, hand, via, smooth(clamp01(u / 0.5)), { elbow });
    else reachTo(f, hand, mix(via, buttonAt(s, side), (u - 0.5) / 0.5), 1, { elbow });
  }
  const q = smooth(clamp01((u - 0.2) / 0.8));
  const down = (side: number): Aim => {
    const a = buttonAim(f, side);
    const inward = dirToWorld(f.heading, [side === 0 ? -1 : 1, 0, 0]);
    return { fingers: lerpV([0, -1, 0], a.fingers, q), palm: lerpV(inward, a.palm, q) };
  };
  orient(f, { L: down(0), R: down(1) });
  return f;
}

function lerpV(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function home(s: Spot, t: number): Frame {
  return standing(s.stand.x, s.stand.y, s.look, t);
}

function pinballFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "loop") return playing(s, t % K.loop, Math.floor(t / K.loop));
  if (phase === "enter") return approach(step(home(s, t), playing(s, 0, 0), t / K.enter), s, t / K.enter);
  const from = info.stopped?.phase === "enter" ? info.stopped.t / K.enter : 1;
  const k = t / K.exit;
  return approach(step(playing(s, 0, 0), home(s, t), 1 - from * (1 - k)), s, from * (1 - k));
}

export type PinShown = { ball: { x: number; z: number; scale: number }; flip: [number, number]; buttons: [number, number]; pull: number; shake: number; pops: number[] };

export function pinShown(st: FxState, w: number, d: number): PinShown {
  const L = pinballLayout(w, d);
  const rest = { x: L.rest[0], z: L.rest[1], scale: 1 };
  const idle: PinShown = { ball: rest, flip: [-F.flipper.rest, F.flipper.rest], buttons: [0, 0], pull: 0, shake: 0, pops: F.bumpers.map(() => 0) };
  if (st.move !== "pinball" || st.phase === "idle") return idle;
  if (st.phase === "enter") return idle;
  if (st.phase === "exit") {
    const from = st.stopped?.phase === "loop" ? ballAt(ballPlan(w, d, Math.floor(st.stopped.t / K.loop)), st.stopped.t % K.loop) : null;
    if (!from || !from.on) return { ...idle, ball: { ...rest, scale: smooth(clamp01(st.k * 2)) } };
    const fade = clamp01(st.k * 3);
    return fade < 1 ? { ...idle, ball: { x: from.x, z: from.z, scale: 1 - smooth(fade) } } : { ...idle, ball: { ...rest, scale: smooth(clamp01(st.k * 2 - 1)) } };
  }
  const tt = st.t % K.loop;
  const round = Math.floor(st.t / K.loop);
  const b = ballPlan(w, d, round);
  const at = ballAt(b, tt);
  const appear = st.cycle > 0 || round > 0 ? smooth(clamp01(tt / K.plunge.appear)) : 1;
  const pops = F.bumpers.map((_, j) => b.hits.filter(([, hj]) => hj === j).reduce((m, [ht]) => Math.max(m, bump(tt, ht, ht + K.bumper.pop, 0)), 0));
  return {
    ball: { x: at.x, z: at.z, scale: at.on ? appear : 0 },
    flip: [flipperAngle(0, tt, b.flips).a, flipperAngle(1, tt, b.flips).a],
    buttons: [pressed(b, 0, tt), pressed(b, 1, tt)],
    pull: pullAt(tt),
    shake: bump(tt, b.nudge - K.nudgeSpan / 2, b.nudge + K.nudgeSpan / 2, 0.05),
    pops,
  };
}

function pinballFx(live: Live) {
  const w = live.place.w;
  const d = live.place.d;
  const ball = live.part("pin.ball");
  const pivots = live.parts("pin.flipperpivot");
  const buttons = live.parts("glow.flipperbutton");
  const shooter = live.part("pin.shooter");
  const cabinet = live.part("pin.cabinet");
  const caps = live.parts("glow.bumper");
  const L = pinballLayout(w, d);
  const bx = buttons.map((b) => b.position.x);
  const sz = shooter ? shooter.position.z : 0;
  const cz = cabinet ? cabinet.position.z : 0;
  const by = L.fieldY + F.ball;
  return (st: FxState) => {
    const v = pinShown(st, w, d);
    if (ball) {
      ball.position.set(v.ball.x, by, v.ball.z);
      ball.scale.setScalar(Math.max(0.001, v.ball.scale));
      ball.visible = v.ball.scale > 0.01;
    }
    pivots.forEach((p, i) => {
      p.rotation.y = v.flip[i < 1 ? 0 : 1];
    });
    buttons.forEach((b, i) => {
      const sx = b.position.x < 0 || bx[i] < 0 ? -1 : 1;
      b.position.x = bx[i] - sx * K.push * v.buttons[sx < 0 ? 0 : 1];
    });
    if (shooter) shooter.position.z = sz + v.pull;
    if (cabinet) cabinet.position.z = cz - K.shake * v.shake;
    caps.forEach((c, i) => {
      c.scale.y = 1 + 0.8 * (v.pops[i] ?? 0);
    });
  };
}

export const PINBALL_KITS: Kit[] = [
  {
    kind: "pinball_machine",
    moves: [
      {
        id: "pinball",
        group: "idle_time",
        item: "pinball_machine",
        held: null,
        enter: K.enter,
        loop: K.loop * K.balls.length,
        exit: K.exit,
        facing: "free",
        exitBlend: 0.2,
        allow: [
          { body: /^hand\.[LR]$/, part: /^(glow\.flipperbutton|pin\.(body|knob|plunger))$/ },
          { body: /^(forearm|hand)\.[LR]$/, part: /^(pin\.body|glow\.pin)$/ },
        ],
        frame: pinballFrame,
      },
    ],
    fx: pinballFx,
  },
];
