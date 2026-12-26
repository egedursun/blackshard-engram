import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { mix } from "../../../character/pose";
import { GAMEROOM_GEAR, cueRest, rackSpots, type PoolLayout } from "../../../items/gameroom-gear";
import { bodyRot } from "../../face";
import { ANKLE } from "../../ik";
import { HELD_FADE, cutSeconds } from "../../play";
import { clonePose, frame, toWorld, type Foot, type Frame, type Held } from "../../frame";
import { calmBody, nudge, plantedFeet } from "../../stance";
import { spot } from "../../spots";
import { clamp01, smooth, spotOf } from "../kit";
import { fadeHeld, lookTo, reachTo, seg, step, toCam } from "../private/util";
import { stepPath } from "./steps";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase, Spot } from "../types";
import { BILLIARDS, at as ballAt, ghost, simulate, tableOf, type Track, type Vec2 } from "./billiards";
import { fade } from "../../../fx/glow";
import { aimHand, pinPalm } from "./hands";

const P = GAMEROOM_GEAR.pool;

export type Side = "E" | "R";
export type PlannedShot = { target: number; pocket: number; cut: number; spin: number; speed: number };

export const POOL = {
  enter: 6.2,
  exit: 3.0,
  slot: 5.6,
  backOff: 0.12,
  waitTurn: 0.5,
  watchUp: 1.3,
  shown: { face: 2, upright: 1 },
  sight: 0.85,
  rerack: 2.6,
  home: 1.4,
  reach: 0.75,
  chalkLean: 0.7,
  liftArc: 0.1,
  grabUp: 0.04,
  chalkUp: 0.035,
  cutRise: 0.4,
  pickup: { E: { root: [-0.5, 0.82] as [number, number], along: 1.067 }, R: { root: [0.5, -0.82] as [number, number], along: 0.407 } },
  elbowPick: [-0.7, -0.6, -0.3] as Vec3,
  wristPick: [0.6, 0, 0] as Vec3,
  elbowUp: [-0.8, -1, -0.2] as Vec3,
  wristUp: [0.1, 0, 0.2] as Vec3,
  elbowChalk: [0.6, -1, 0.15] as Vec3,
  wristChalk: [0.45, 0, -0.35] as Vec3,
  fade: 0.5,
  fadeAt: 0.6,
  slotMarks: [0, 1.4, 2.0, 2.3, 3.3, 3.45, 3.85, 3.96, 4.45, 4.85, 5.6],
  strike: 3.96,
  stroke: { back: 0.11, practice: 2, final: 0.15, through: 0.1 },
  tipGap: 0.012,
  bridge: 0.25,
  stretch: 0.95,
  felt: 0.09,
  ballClear: 0.13,
  bridgeTry: [0, -0.03, 0.03, -0.06, 0.06, -0.09],
  palmUp: 0.048,
  gripSide: 0.025,
  palmLeft: 0.032,
  grip: 0.96,
  tipEnd: 0.737,
  look: 0.35,
  root: { back: 0.8, edge: 0.15, side: 0.1 },
  toe: 0.16,
  clear: -0.03,
  open: -0.55,
  lean: { hips: 0.9, spine: 0.08, chest: 0.05, head: -0.36, drop: -0.025, back: -0.15 },
  feet: { L: [0.22, -0.06] as [number, number], R: [-0.1, -0.3] as [number, number], yawL: 0.35, yawR: -0.35 },
  elbowR: [-0.25, 0.55, -1] as Vec3,
  elbowL: [0.9, -0.2, 0.25] as Vec3,
  wristL: [0, 0, 0] as Vec3,
  wristR: [0.2, 0, 0] as Vec3,
  upright: { right: 0.24, ahead: 0.1, grip: 1.08, butt: 0.02 },
  restL: { right: 0.2, up: 1.0, ahead: 0.06 },
  elbowHip: [0.9, -0.4, -0.5] as Vec3,
  wristHip: [0.3, 0, -0.6] as Vec3,
  over: 0.08,
  overAt: 0.7,
  leanBy: 0.75,
  footSteps: { L: [0.05, 0.4], R: [0.35, 0.7] } as Record<"L" | "R", [number, number]>,
  footLift: 0.09,
  enterMarks: [0, 0.9, 1.6, 2.5, 3.1, 3.8, 4.5, 5.2, 6.2],
  exitMarks: [0, 0.8, 1.7, 2.2, 3.0],
  shooters: { alone: ["E", "E", "E", "E"] as Side[], duel: ["E", "R", "E", "R"] as Side[] },
  shots: {
    alone: [
      { target: 2, pocket: 0, cut: 0, spin: -0.6, speed: 1.416 },
      { target: 4, pocket: 0, cut: 0, spin: -0.6, speed: 1.262 },
      { target: 3, pocket: 1, cut: 0.03, spin: -0.8, speed: 1.085 },
      { target: 3, pocket: 0, cut: 0, spin: -0.4, speed: 1.489 },
    ] as PlannedShot[],
    duel: [
      { target: 2, pocket: 0, cut: 0.02, spin: 0.4, speed: 0.915 },
      { target: 4, pocket: 4, cut: 0, spin: 0.4, speed: 1.492 },
      { target: 3, pocket: 1, cut: 0, spin: -0.2, speed: 1.489 },
      { target: 1, pocket: 3, cut: 0, spin: 0.4, speed: 1.193 },
    ] as PlannedShot[],
  },
};

const C = POOL;

export const POOL_LOOP = C.slot * 4 + C.rerack;

export type Mode = "alone" | "duel";

export type Script = { mode: Mode; L: PoolLayout; strikes: number[]; tracks: Track[]; starts: Vec2[][]; outs: boolean[][]; dirs: Vec2[]; cues: Vec2[]; rest: Vec2[] };

const scripts = new Map<string, Script>();

export function restBalls(): Vec2[] {
  return [P.cueBall, ...P.play, ...rackSpots()];
}

export function scriptOf(L: PoolLayout, mode: Mode): Script {
  const key = `${mode}:${L.w}:${L.d}`;
  const hit = scripts.get(key);
  if (hit) return hit;
  const rest = restBalls();
  let all = rest.map((p) => [p[0], p[1]] as Vec2);
  let out = all.map(() => false);
  const tracks: Track[] = [];
  const starts: Vec2[][] = [];
  const outs: boolean[][] = [];
  const dirs: Vec2[] = [];
  const cues: Vec2[] = [];
  const strikes: number[] = [];
  C.shots[mode].forEach((s, k) => {
    const d = ghost(L, all[0], all[s.target], s.pocket, s.cut);
    starts.push(all);
    outs.push(out);
    dirs.push(d);
    cues.push([all[0][0], all[0][1]]);
    strikes.push(k * C.slot + C.strike);
    const tr = simulate(L, all, out, 0, [d[0] * s.speed, d[1] * s.speed], s.spin);
    tracks.push(tr);
    all = tr.end;
    out = tr.out;
  });
  const sc: Script = { mode, L, strikes, tracks, starts, outs, dirs, cues, rest };
  scripts.set(key, sc);
  return sc;
}

export type Ball = { x: number; z: number; sink: number; opacity: number };

export function ballsAt(sc: Script, t: number): Ball[] {
  const n = sc.rest.length;
  const end = POOL_LOOP;
  const fadeOut = end - C.rerack + C.fadeAt;
  let k = -1;
  for (let i = 0; i < sc.strikes.length; i++) if (t >= sc.strikes[i]) k = i;
  const out: Ball[] = [];
  for (let i = 0; i < n; i++) {
    const rest = sc.rest[i];
    if (k < 0) {
      out.push({ x: rest[0], z: rest[1], sink: 0, opacity: 1 });
      continue;
    }
    const s = ballAt(sc.tracks[k], i, t - sc.strikes[k]);
    const last = sc.tracks[sc.tracks.length - 1];
    const moved = Math.hypot(last.end[i][0] - rest[0], last.end[i][1] - rest[1]) > 1e-4 || last.out[i];
    if (!moved || t < fadeOut) {
      out.push({ x: s.x, z: s.z, sink: s.sink, opacity: s.shown ? 1 : 0 });
      continue;
    }
    const a = clamp01((t - fadeOut) / C.fade);
    const b = clamp01((t - fadeOut - C.fade) / C.fade);
    if (b <= 0) out.push({ x: s.x, z: s.z, sink: s.sink, opacity: s.shown ? 1 - smooth(a) : 0 });
    else out.push({ x: rest[0], z: rest[1], sink: 0, opacity: smooth(b) });
  }
  return out;
}

function modeOf(move: string): Mode {
  return move === "pool" ? "alone" : "duel";
}

function sideOf(move: string): Side {
  return move === "pool.robot" ? "R" : "E";
}

export type Table = { s: Spot; L: PoolLayout; w(x: number, y: number, z: number): Vec3; dir(x: number, z: number): THREE.Vector3; local(p: Vec3): Vec2; yaw: number };

export function tableFor(s: Spot): Table {
  const L = tableOf(s.place.w, s.place.d);
  const c = Math.cos(s.place.yaw);
  const sn = Math.sin(s.place.yaw);
  return {
    s,
    L,
    yaw: s.place.yaw,
    w: (x, y, z) => s.model(x, y, z),
    dir: (x, z) => new THREE.Vector3(x * c + z * sn, 0, -x * sn + z * c),
    local: (p) => {
      const dx = p[0] - s.place.x;
      const dz = p[2] - s.place.z;
      return [dx * c - dz * sn, dx * sn + dz * c];
    },
  };
}


export type Cue = { tip: Vec3; dir: THREE.Vector3 };

export function cueHeld(f: Pick<Frame, "heading">, cue: Cue, opacity = 1): Held {
  const d = cue.dir.clone().normalize();
  const o: Vec3 = [cue.tip[0] - d.x * C.tipEnd, cue.tip[1] - d.y * C.tipEnd, cue.tip[2] - d.z * C.tipEnd];
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d);
  return { kind: "pool_cue", hand: "R", opacity, at: o, rot: bodyRot({ at: o, quat, grip: o }, f.heading) };
}

export function gripOf(cue: Cue, along = C.grip): Vec3 {
  const d = cue.dir.clone().normalize();
  return [cue.tip[0] - d.x * along, cue.tip[1] - d.y * along, cue.tip[2] - d.z * along];
}

function cueFromGrip(grip: Vec3, dir: THREE.Vector3, along = C.grip): Cue {
  const d = dir.clone().normalize();
  return { tip: [grip[0] + d.x * along, grip[1] + d.y * along, grip[2] + d.z * along], dir: d };
}

export type Stance = { root: { x: number; y: number; heading: number }; ball: Vec3; d: THREE.Vector3; dir3: THREE.Vector3; address: Vec3; bridge: Vec3; palmL: Vec3; target: Vec3 };

const ELEV = 0.12;

export type Root = { root: Vec2; heading: number; back: number };

export function stanceOf(tb: Table, side: Side, cue: Vec2, d2: Vec2, target: Vec2, balls: Vec2[] = [], at: Root | null = null): Stance {
  const L = tb.L;
  const ball = tb.w(cue[0], L.ballY, cue[1]);
  const d = tb.dir(d2[0], d2[1]).normalize();
  const dir3 = new THREE.Vector3(d.x * Math.cos(ELEV), -Math.sin(ELEV), d.z * Math.cos(ELEV)).normalize();
  const gap = P.ball + C.tipGap;
  const address: Vec3 = [ball[0] - dir3.x * gap, ball[1] - dir3.y * gap, ball[2] - dir3.z * gap];
  const r = at ?? rootFor(L, side, cue, d2);
  const bAlong = bridgeFor(L, cue, d2, C.bridge + Math.max(0, r.back - C.stretch), balls);
  const bridgeXZ: Vec3 = [ball[0] - d.x * bAlong, 0, ball[2] - d.z * bAlong];
  const cueY = address[1] + (bAlong - gap) * Math.tan(ELEV);
  const bridge: Vec3 = [bridgeXZ[0], cueY, bridgeXZ[2]];
  const lft = new THREE.Vector3(d.z, 0, -d.x);
  const palmL: Vec3 = [bridge[0] + lft.x * C.palmLeft, L.bedTop + C.palmUp, bridge[2] + lft.z * C.palmLeft];
  const rootXZ = tb.w(r.root[0], 0, r.root[1]);
  const heading = r.heading + tb.yaw;
  return { root: { x: rootXZ[0], y: rootXZ[2], heading }, ball, d, dir3, address, bridge, palmL, target: tb.w(target[0], L.ballY, target[1]) };
}

export function bridgeFor(L: PoolLayout, cue: Vec2, d2: Vec2, want: number, balls: Vec2[]): number {
  const free = (b: number) => {
    const p: Vec2 = [cue[0] - d2[0] * b + d2[1] * C.palmLeft, cue[1] - d2[1] * b - d2[0] * C.palmLeft];
    if (Math.abs(p[0]) > L.xc - C.felt || Math.abs(p[1]) > L.zc - C.felt) return false;
    if (L.pockets.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < P.pocket + C.felt)) return false;
    return balls.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) > C.ballClear || Math.hypot(q[0] - cue[0], q[1] - cue[1]) < 1e-6);
  };
  for (const dv of C.bridgeTry) if (free(want + dv)) return want + dv;
  return want;
}

export function rootFor(L: PoolLayout, side: Side, cue: Vec2, d2: Vec2): { root: Vec2; heading: number; back: number } {
  const sign = side === "E" ? 1 : -1;
  const edge = L.d / 2 + C.root.edge;
  const heading = Math.atan2(d2[0], d2[1]) + C.open;
  const at = (b: number): Vec2 => [cue[0] - d2[0] * b + d2[1] * C.root.side, cue[1] - d2[1] * b - d2[0] * C.root.side];
  let back = Math.max(C.root.back, (edge - sign * cue[1]) / Math.max(0.2, -sign * d2[1]));
  for (let i = 0; i < 30 && !clearOfTable(L, at(back), heading); i++) back += 0.02;
  return { root: at(back), heading, back };
}

export function clearOfTable(L: PoolLayout, root: Vec2, heading: number): boolean {
  const o = { x: root[0], y: root[1], heading };
  for (const ft of Object.values(stanceFeet())) {
    if (!ft) continue;
    const yaw = ft.yaw ?? 0;
    for (const reach of [0, C.toe]) {
      const p = toWorld(o, [ft.p[0] + Math.sin(yaw) * reach, 0, ft.p[2] + Math.cos(yaw) * reach]);
      if (Math.abs(p[0]) < L.w / 2 + C.clear && Math.abs(p[2]) < L.d / 2 + C.clear) return false;
    }
  }
  return true;
}

function stanceFeet(): Partial<Record<"L" | "R", Foot>> {
  const F = C.feet;
  return {
    L: { p: [F.L[0], ANKLE, F.L[1]], knee: [0.1, 0, 1], yaw: F.yawL },
    R: { p: [F.R[0], ANKLE, F.R[1]], knee: [-0.15, 0, 1], yaw: F.yawR },
  };
}

function leanPose(t: number, k: number): ReturnType<typeof calmBody> {
  const p = clonePose(calmBody(t));
  const Lp = C.lean;
  nudge(p, "hips", Lp.hips * k);
  nudge(p, "spine", Lp.spine * k);
  nudge(p, "chest", Lp.chest * k);
  nudge(p, "head", Lp.head * k);
  p.hips = [p.hips[0], p.hips[1] + Lp.drop * k, p.hips[2] + Lp.back * k];
  return p;
}

function addressFrame(st: Stance, t: number, slide: number, lookAt: Vec3, lookW = C.look): Frame {
  const f = frame(st.root.x, st.root.y, st.root.heading, leanPose(t, 1));
  f.feet = stanceFeet();
  const tip: Vec3 = [st.address[0] - st.dir3.x * slide, st.address[1] - st.dir3.y * slide, st.address[2] - st.dir3.z * slide];
  const cue: Cue = { tip, dir: st.dir3 };
  const g = gripOf(cue);
  reachTo(f, "R", [g[0] - st.d.z * C.gripSide, g[1], g[2] + st.d.x * C.gripSide], 1, { elbow: C.elbowR, wrist: C.wristR });
  reachTo(f, "L", st.palmL, 1, { elbow: C.elbowL, wrist: C.wristL });
  f.held = [cueHeld(f, cue)];
  lookTo(f, lookAt, lookW);
  return bridgeHands(f, st);
}

function bridgeHands(f: Frame, st: Stance): Frame {
  const fwd = new THREE.Vector3(st.d.x, -0.25, st.d.z);
  aimHand(f, "L", fwd, new THREE.Vector3(0, -1, 0));
  const lft = new THREE.Vector3(st.d.z, 0, -st.d.x);
  aimHand(f, "R", new THREE.Vector3(0, -1, 0).addScaledVector(st.d, -0.25), lft);
  pinPalm(f, "L");
  return pinPalm(f, "R");
}

function uprightCue(f: Pick<Frame, "x" | "y" | "heading">): Cue {
  const U = C.upright;
  const butt = toWorld(f, [-U.right, U.butt, U.ahead + 0.04]);
  const top = toWorld(f, [-U.right, U.butt + P.cue, U.ahead - 0.04]);
  const dir = new THREE.Vector3(top[0] - butt[0], top[1] - butt[1], top[2] - butt[2]).normalize();
  return { tip: [butt[0] + dir.x * (P.cue + 0.012), butt[1] + dir.y * (P.cue + 0.012), butt[2] + dir.z * (P.cue + 0.012)], dir };
}

function uprightGrip(f: Pick<Frame, "x" | "y" | "heading">): Vec3 {
  const cue = uprightCue(f);
  return gripOf(cue, P.cue + 0.012 - C.upright.grip);
}

export function uprightFrame(o: { x: number; y: number; heading: number }, t: number): Frame {
  const f = frame(o.x, o.y, o.heading, calmBody(t));
  f.feet = plantedFeet();
  const cue = uprightCue(f);
  reachTo(f, "R", uprightGrip(f), 1, { elbow: [-0.8, -1, -0.2], wrist: [0.1, 0, 0.2] });
  hip(f, 1);
  pinPalm(f, "R");
  f.held = [cueHeld(f, cue)];
  return f;
}

function hipAt(f: Pick<Frame, "x" | "y" | "heading">): Vec3 {
  return toWorld(f, [C.restL.right, C.restL.up, C.restL.ahead]);
}

function hip(f: Frame, w: number): Frame {
  if (w <= 0) return f;
  return reachTo(f, "L", hipAt(f), w, { elbow: C.elbowHip, wrist: C.wristHip });
}

function downFrame(st: Stance, t: number, k: number, lookAt: Vec3): Frame {
  const up = uprightFrame(st.root, t);
  const dn = addressFrame(st, t, 0, lookAt);
  const q = smooth(clamp01(k / C.leanBy));
  const f = frame(st.root.x, st.root.y, st.root.heading, mix(up.body, dn.body, q));
  const fu = up.feet;
  const fd = dn.feet;
  f.feet = {};
  for (const side of ["L", "R"] as const) {
    const a = fu[side]!;
    const b = fd[side]!;
    const w = C.footSteps[side];
    const s = clamp01((k - w[0]) / (w[1] - w[0]));
    const e = smooth(s);
    const lift = Math.sin(Math.PI * s) * C.footLift;
    f.feet[side] = { p: [a.p[0] + (b.p[0] - a.p[0]) * e, a.p[1] + (b.p[1] - a.p[1]) * e + lift, a.p[2] + (b.p[2] - a.p[2]) * e], knee: b.knee, yaw: (a.yaw ?? 0) + ((b.yaw ?? 0) - (a.yaw ?? 0)) * e };
  }
  const cu = uprightCue(up);
  const cd: Cue = { tip: st.address, dir: st.dir3 };
  const gu = uprightGrip(up);
  const gd = gripOf(cd);
  const qa = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), cu.dir);
  const qb = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), cd.dir);
  const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(qa.clone().slerp(qb, q));
  const grip: Vec3 = [gu[0] + (gd[0] - gu[0]) * q, gu[1] + (gd[1] - gu[1]) * q + 0.08 * Math.sin(Math.PI * q), gu[2] + (gd[2] - gu[2]) * q];
  const along = P.cue + 0.012 - C.upright.grip + (C.grip - (P.cue + 0.012 - C.upright.grip)) * q;
  const cue = cueFromGrip(grip, dir, along);
  const side = C.gripSide * q;
  reachTo(f, "R", [grip[0] - st.d.z * side, grip[1], grip[2] + st.d.x * side], 1, { elbow: lerp3(up.hands.R!.elbow!, C.elbowR, q), wrist: lerp3(up.hands.R!.wrist!, dn.hands.R!.wrist!, q) });
  const lk = clamp01((k - 0.15) / 0.85);
  const start = hipAt(f);
  const above: Vec3 = [st.palmL[0], st.palmL[1] + C.over, st.palmL[2]];
  const palm = lk < C.overAt ? mix3(start, above, lk / C.overAt) : mix3(above, st.palmL, (lk - C.overAt) / (1 - C.overAt));
  reachTo(f, "L", palm, 1, { elbow: lerp3(C.elbowHip, C.elbowL, smooth(lk)), wrist: lerp3(C.wristHip, dn.hands.L!.wrist!, smooth(lk)) });
  f.held = [cueHeld(f, cue)];
  lookTo(f, lookAt, C.sight * q);
  pinPalm(f, "L");
  return pinPalm(f, "R");
}

function lerp3(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function strokeOffset(u: number): number {
  const S = C.stroke;
  const m = C.slotMarks;
  if (u < m[3]) return 0;
  if (u < m[4]) {
    const ph = ((u - m[3]) / (m[4] - m[3])) * S.practice;
    return S.back * (0.5 - 0.5 * Math.cos((ph - Math.floor(ph)) * Math.PI * 2));
  }
  if (u < m[5]) return 0;
  if (u < m[6]) return S.final * smooth((u - m[5]) / (m[6] - m[5]));
  if (u < m[7]) return S.final - (S.final + C.tipGap) * Math.pow((u - m[6]) / (m[7] - m[6]), 1.5);
  if (u < m[8]) {
    const k = (u - m[7]) / (m[8] - m[7]);
    return -C.tipGap - (S.through - C.tipGap) * (1 - (1 - k) * (1 - k));
  }
  return -S.through;
}

export function strokeAt(u: number): number {
  return strokeOffset(u);
}

export type Where = { x: number; y: number; heading: number };

function shotFrame(tb: Table, sc: Script, slotK: number, side: Side, u: number, t: number, from: Where): Frame {
  const st = stanceAt(tb, sc, slotK, side);
  return shotWith(tb, st, side, u, t, from, (tt) => {
    const b = ballsAt(sc, tt);
    return tb.w(b[0].x, tb.L.ballY, b[0].z);
  });
}

export function shotWith(tb: Table, st: Stance, side: Side, u: number, t: number, from: Where, ballNow: (tt: number) => Vec3): Frame {
  const m = C.slotMarks;
  if (u < m[1]) return walkUpright(from, st.root, u / m[1], t, awayOf(tb, side));
  if (u < m[2]) return downFrame(st, t, (u - m[1]) / (m[2] - m[1]), st.ball);
  if (u < m[8]) return addressFrame(st, t, strokeOffset(u), u < m[7] ? st.ball : ballNow(t), C.sight);
  if (u < m[9]) return addressFrame(st, t, -C.stroke.through, st.target, C.sight);
  return downFrame(st, t, 1 - (u - m[9]) / (m[10] - m[9]), st.target);
}

function stanceAt(tb: Table, sc: Script, k: number, side: Side): Stance {
  return stanceOf(tb, side, sc.cues[k], sc.dirs[k], sc.starts[k][C.shots[sc.mode][k].target], sc.starts[k].filter((_, i) => !sc.outs[k][i]));
}

export function walkUpright(a: Where, b: Where, k: number, t: number, away: THREE.Vector3 | null = null): Frame {
  const off = away ? C.backOff : 0;
  const a2: Where = { x: a.x + (away?.x ?? 0) * off, y: a.y + (away?.z ?? 0) * off, heading: a.heading };
  const b2: Where = { x: b.x + (away?.x ?? 0) * off, y: b.y + (away?.z ?? 0) * off, heading: b.heading };
  const f = stepPath([a, a2, b2, b], k, (o) => frameAt(o, t));
  const c = uprightFrame({ x: f.x, y: f.y, heading: f.heading }, t);
  f.hands = { R: c.hands.R, L: c.hands.L };
  f.held = c.held;
  return f;
}

export function awayOf(tb: Table, side: Side): THREE.Vector3 {
  return tb.dir(0, side === "E" ? 1 : -1).normalize();
}

export function homeOf(tb: Pick<Table, "s">, side: Side): Where {
  const s = tb.s;
  if (side === "R" && s.alt) return { x: s.alt.pose.x, y: s.alt.pose.y, heading: toCam(s.alt.look, C.waitTurn) };
  return { x: s.pose.x, y: s.pose.y, heading: toCam(s.poseLook, C.waitTurn) };
}

function endOfSlot(tb: Table, sc: Script, k: number, side: Side): Where {
  if (k >= 0 && C.shooters[sc.mode][k] === side) return stanceAt(tb, sc, k, side).root;
  return homeOf(tb, side);
}

function waiting(tb: Table, sc: Script, side: Side, t: number, u: number, from: Where): Frame {
  const home = homeOf(tb, side);
  const b = ballsAt(sc, t)[0];
  const watch = tb.w(b.x, C.watchUp, b.z);
  const walk = Math.hypot(from.x - home.x, from.y - home.y) > 0.02;
  const f = walk && u < C.home ? walkUpright(from, home, u / C.home, t, awayOf(tb, side)) : uprightFrame(home, t);
  lookTo(f, watch, 0.5 * smooth(clamp01((u - (walk ? C.home : 0)) / 0.6)));
  return f;
}

function loopFrame(tb: Table, mode: Mode, side: Side, t: number): Frame {
  const sc = scriptOf(tb.L, mode);
  const k = Math.min(4, Math.floor(t / C.slot));
  const u = t - k * C.slot;
  const from = endOfSlot(tb, sc, k - 1, side);
  if (k >= 4) return rerackFrame(tb, sc, side, t, u, from);
  if (C.shooters[mode][k] !== side) return waiting(tb, sc, side, t, u, from);
  return shotFrame(tb, sc, k, side, u, t, from);
}

function rerackFrame(tb: Table, sc: Script, side: Side, t: number, u: number, from: Where): Frame {
  const f = waiting(tb, sc, side, t, u, from);
  const twist = Math.sin(clamp01((u - C.home) / (C.rerack - C.home)) * Math.PI * 2) * 0.04 * bumpOf(u, C.home, C.rerack);
  if (f.hands.R) f.hands.R = { ...f.hands.R, twist };
  const rest = restBalls();
  lookTo(f, tb.w(rest[1][0], tb.L.ballY, rest[1][1]), 0.45 * bumpOf(u, C.home, C.rerack));
  return f;
}

function bumpOf(u: number, a: number, b: number): number {
  return Math.sin(Math.PI * clamp01((u - a) / (b - a)));
}

type Pickup = { root: Where; grab: Vec3; hand: Vec3; along: number; lying: Cue; chalk: Vec3 };

function pickupOf(tb: Table, side: Side): Pickup {
  const rest = cueRest(tb.L, side === "E" ? 0 : 1);
  const butt = tb.w(rest.butt[0], rest.butt[1], rest.butt[2]);
  const tipW = tb.w(rest.tip[0], rest.tip[1], rest.tip[2]);
  const lying: Cue = { tip: tipW, dir: new THREE.Vector3(tipW[0] - butt[0], tipW[1] - butt[1], tipW[2] - butt[2]).normalize() };
  const pick = C.pickup[side];
  const grab = gripOf(lying, pick.along);
    const r = tb.w(pick.root[0], 0, pick.root[1]);
  const chalk = chalkSpot(tb, side);
  return { root: { x: r[0], y: r[2], heading: side === "R" && tb.s.alt ? tb.s.alt.look : tb.s.poseLook }, grab, hand: [grab[0], grab[1] + C.grabUp, grab[2]], along: pick.along, lying, chalk: [chalk[0], chalk[1] + C.chalkUp, chalk[2]] };
}

function leaning(o: Where, t: number, k: number): Frame {
  const f = frame(o.x, o.y, o.heading, leanPose(t, C.reach * k));
  f.feet = plantedFeet();
  return f;
}

function lift(pk: Pickup, t: number, k: number): Frame {
  const f = leaning(pk.root, t, 1 - smooth(k));
  const up = uprightFrame(pk.root, t);
  const cu = uprightCue(up);
  const gu = uprightGrip(up);
  const qa = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), pk.lying.dir);
  const qb = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), cu.dir);
  const q = smooth(k);
  const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(qa.clone().slerp(qb, q));
  const hand: Vec3 = [pk.hand[0] + (gu[0] - pk.hand[0]) * q, pk.hand[1] + (gu[1] - pk.hand[1]) * q + C.liftArc * Math.sin(Math.PI * q), pk.hand[2] + (gu[2] - pk.hand[2]) * q];
  const grip: Vec3 = [hand[0], hand[1] - C.grabUp * (1 - q), hand[2]];
  const along = pk.along + (P.cue + 0.012 - C.upright.grip - pk.along) * q;
  reachTo(f, "R", hand, 1, { elbow: lerp3(C.elbowPick, C.elbowUp, q), wrist: lerp3(C.wristPick, C.wristUp, q) });
  hip(f, smooth(clamp01((k - 0.4) / 0.6)));
  f.held = [cueHeld(f, cueFromGrip(grip, dir, along))];
  lookTo(f, grip, 0.5 * (1 - q));
  return f;
}

function chalkHeld(p: Vec3, spin = 0): Held {
  return { kind: "pool_chalk", hand: "L", opacity: 1, at: [p[0], p[1] - C.chalkUp, p[2]], rot: [0, spin, 0] };
}

export function enterFrame(tb: Table, side: Side, t: number): Frame {
  const home = homeOf(tb, side);
  const pk = pickupOf(tb, side);
  const q = seg(t, C.enterMarks);
  if (q.i === 0) {
    const f = step(frameAt(home, t), frameAt(pk.root, t), q.k);
    lookTo(f, pk.grab, 0.6 * smooth(q.k));
    return f;
  }
  if (q.i === 1) {
    const f = leaning(pk.root, t, smooth(q.k));
    reachTo(f, "R", pk.hand, smooth(q.k), { elbow: C.elbowPick, wrist: C.wristPick });
    lookTo(f, pk.grab, 0.7);
    return f;
  }
  if (q.i === 2) return lift(pk, t, q.k);
  const up = uprightFrame(pk.root, t);
  const tip = uprightCue(up).tip;
  const rubAt: Vec3 = [tip[0], tip[1] + C.chalkUp, tip[2]];
  const arm = { elbow: C.elbowChalk, wrist: C.wristChalk };
  if (q.i === 3) {
    const k = smooth(q.k);
    const f = leaning(pk.root, t, C.chalkLean * bumpOf(q.k, 0, 2));
    f.hands.R = up.hands.R;
    f.held = up.held;
    reachTo(f, "L", mix3(hipAt(f), pk.chalk, q.k, 0.05), 1, { elbow: lerp3(C.elbowHip, arm.elbow, k), wrist: lerp3(C.wristHip, arm.wrist, k) });
    lookTo(f, pk.chalk, 0.6 * k);
    if (q.k > 0.92) f.held.push(chalkHeld(pk.chalk));
    return f;
  }
  if (q.i === 4) {
    const k = smooth(q.k);
    const f = leaning(pk.root, t, C.chalkLean * (1 - k));
    f.hands.R = up.hands.R;
    f.held = up.held;
    const p = mix3(pk.chalk, rubAt, k, 0.06);
    reachTo(f, "L", p, 1, arm);
    f.held.push(chalkHeld(p));
    lookTo(f, p, 0.6);
    return f;
  }
  if (q.i === 5) {
    const rub = Math.sin(q.k * Math.PI * 6) * 0.01;
    const p: Vec3 = [rubAt[0] + rub, rubAt[1], rubAt[2] + rub * 0.5];
    reachTo(up, "L", p, 1, arm);
    up.held.push(chalkHeld(p, rub * 30));
    lookTo(up, tip, 0.6);
    return up;
  }
  if (q.i === 6) {
    const k = smooth(q.k);
    const f = leaning(pk.root, t, C.chalkLean * k);
    f.hands.R = up.hands.R;
    f.held = up.held;
    const p = mix3(rubAt, pk.chalk, k, 0.06);
    reachTo(f, "L", p, 1, arm);
    if (q.k < 0.95) f.held.push(chalkHeld(p));
    lookTo(f, pk.chalk, 0.5);
    return f;
  }
  const back = leaning(pk.root, t, C.chalkLean * (1 - smooth(q.k / 0.3)));
  back.hands.R = up.hands.R;
  back.held = up.held;
  const kk = smooth(clamp01(q.k / 0.3));
  reachTo(back, "L", mix3(pk.chalk, hipAt(back), q.k / 0.3, 0.05), 1, { elbow: lerp3(arm.elbow, C.elbowHip, kk), wrist: lerp3(arm.wrist, C.wristHip, kk) });
  const f = walkUpright(pk.root, home, clamp01((q.k - 0.3) / 0.7), t, awayOf(tb, side));
  if (q.k < 0.3) return back;
  return f;
}

function frameAt(o: Where, t: number): Frame {
  const f = frame(o.x, o.y, o.heading, calmBody(t));
  f.feet = plantedFeet();
  return f;
}

function mix3(a: Vec3, b: Vec3, k: number, lift = 0): Vec3 {
  const q = smooth(clamp01(k));
  return [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q + lift * Math.sin(Math.PI * clamp01(k)), a[2] + (b[2] - a[2]) * q];
}

export function chalkSpot(tb: Pick<Table, "w" | "L">, side: Side): Vec3 {
  const c = P.chalk[side === "E" ? 0 : 1];
  return tb.w(c[0], tb.L.top + P.chalkSize / 2, c[1] * tb.L.railZ);
}

export function exitFrame(tb: Table, side: Side, t: number, info: Info): Frame {
  const home = homeOf(tb, side);
  if (info.cut) {
    const from = info.from;
    const k = clamp01(t / C.exit);
    const base = from ? { x: from.x, y: from.y, heading: from.heading } : home;
    return k < C.cutRise ? frameAt(base, t) : step(frameAt(base, t), frameAt(home, t), (k - C.cutRise) / (1 - C.cutRise));
  }
  const pk = pickupOf(tb, side);
  const q = seg(t, C.exitMarks);
  if (q.i === 0) return walkUpright(home, pk.root, q.k, t, awayOf(tb, side));
  if (q.i === 1) return lift(pk, t, 1 - q.k);
  if (q.i === 2) {
    const f = leaning(pk.root, t, 1 - smooth(q.k));
    reachTo(f, "R", pk.hand, 1 - smooth(q.k), { elbow: C.elbowPick, wrist: C.wristPick });
    lookTo(f, pk.grab, 0.6 * (1 - q.k));
    return f;
  }
  return step(frameAt(pk.root, t), frameAt(home, t), q.k);
}

function ownSlot(move: string, t: number): number | null {
  const k = Math.min(4, Math.floor(t / C.slot));
  return k < 4 && C.shooters[modeOf(move)][k] === sideOf(move) ? t - k * C.slot : null;
}

export function sighting(move: string, t: number): boolean {
  const u = ownSlot(move, t);
  const m = C.slotMarks;
  return u !== null && u >= m[1] && u < m[10];
}

function openness(move: string, t: number): number {
  const u = ownSlot(move, t);
  const m = C.slotMarks;
  if (u === null || u < m[1] || u >= m[10]) return 1;
  if (u < m[2]) return 1 - smooth((u - m[1]) / (m[2] - m[1]));
  if (u < m[9]) return 0;
  return smooth((u - m[9]) / (m[10] - m[9]));
}

export function shown(f: Frame, w: number): Frame {
  f.face = C.shown.face * w;
  f.upright = C.shown.upright * w;
  return f;
}

function poolFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const tb = tableFor(spotOf(ctx));
  const mode = modeOf(ctx.move);
  const side = sideOf(ctx.move);
  const engram = side === "E";
  if (phase === "enter") return engram ? shown(enterFrame(tb, side, t), smooth(t / C.enter)) : enterFrame(tb, side, t);
  if (phase === "loop") return engram ? shown(loopFrame(tb, mode, side, t), openness(ctx.move, t)) : loopFrame(tb, mode, side, t);
  return exitFrame(tb, side, t, info);
}

export type TableShown = { balls: Ball[]; cue: [boolean, boolean]; chalk: [boolean, boolean] };

export function tableShown(s: Spot, st: Pick<FxState, "move" | "phase" | "t" | "k" | "cycle" | "cut" | "stopped">): TableShown {
  const tb = tableFor(s);
  const rest = restBalls().map((p) => ({ x: p[0], z: p[1], sink: 0, opacity: 1 }));
  const idle: TableShown = { balls: rest, cue: [true, true], chalk: [true, true] };
  if (!st.move || !st.move.startsWith("pool") || st.phase === "idle") return idle;
  const mode = modeOf(st.move);
  const duel = mode === "duel";
  const sc = scriptOf(tb.L, mode);
  const holding = (phase: Phase, t: number): [boolean, boolean] => {
    const taken = phase === "loop" || (phase === "enter" && t >= C.enterMarks[2]);
    const back = phase === "exit" && !st.cut && t >= C.exitMarks[2];
    const held = taken || (phase === "exit" && !back);
    return [!held, duel ? !held : true];
  };
  const chalked = (phase: Phase, t: number): [boolean, boolean] => {
    const inHand = phase === "enter" && t >= C.enterMarks[3] + (C.enterMarks[4] - C.enterMarks[3]) * 0.92 && t < C.enterMarks[6] + (C.enterMarks[7] - C.enterMarks[6]) * 0.95;
    return [!inHand, duel ? !inHand : true];
  };
  if (st.phase === "enter") return { balls: rest, cue: holding("enter", st.t), chalk: chalked("enter", st.t) };
  if (st.phase === "loop") return { balls: ballsAt(sc, st.t), cue: holding("loop", st.t), chalk: [true, true] };
  if (st.cut && st.stopped) {
    const m = POOL_MOVES.find((x) => x.id === st.move)!;
    const back = st.k >= HELD_FADE;
    const was = st.stopped;
    const balls = was.phase === "loop" ? ballsAt(sc, Math.min(was.t + st.k * cutSeconds(m), C.slot * 4 - 0.01)) : rest;
    return { balls, cue: back ? [true, true] : holding(was.phase, was.t), chalk: back ? [true, true] : chalked(was.phase, was.t) };
  }
  return { balls: rest, cue: holding("exit", st.t), chalk: [true, true] };
}

function poolFx(live: Live) {
  const s = spot(live.id);
  const tb = tableFor(s);
  const named = (n: string) => live.part(n);
  const balls: (THREE.Object3D | null)[] = [named("pool.ball.cue"), ...P.play.map((_, k) => named(`pool.ball.play.${k}`))];
  const rackParts = live.parts("pool.ball").filter((o) => o.name === "pool.ball");
  const all = [...balls, ...rackParts];
  for (const o of all) {
    const m = o as THREE.Mesh | null;
    if (m && m.isMesh) m.material = (m.material as THREE.Material).clone();
  }
  const cues = [named("pool.rest.0"), named("pool.rest.1")];
  const chalks = [named("pool.chalk.0"), named("pool.chalk.1")];
  return (st: FxState) => {
    const v = tableShown(s, st);
    v.balls.forEach((b, i) => {
      const o = all[i];
      if (!o) return;
      o.position.set(b.x, tb.L.ballY - BILLIARDS.drop.depth * b.sink, b.z);
      fade(o, b.opacity * (1 - (b.sink >= 1 ? 1 : 0)));
    });
    cues.forEach((c, i) => {
      if (c) c.visible = v.cue[i];
    });
    chalks.forEach((c, i) => {
      if (c) c.visible = v.chalk[i];
    });
  };
}

const shared = { group: "idle_time" as const, item: "pool_table", held: "pool_cue", enter: C.enter, loop: POOL_LOOP, exit: C.exit, facing: "item" as const, exitBlend: 0.35 };

const ALLOW = [
  { body: /^hand\.L$/, part: /^pool\.(bed|chalk\.\d)$/ },
  { body: /^(hand|forearm)\.R$/, part: /^pool\.(cue|tip)$/ },
];

export const POOL_MOVES: MoveDef[] = [
  { id: "pool", ...shared, allow: ALLOW, frame: fadeHeld(poolFrame) },
  { id: "pool.duel", ...shared, allow: ALLOW, frame: fadeHeld(poolFrame) },
  { id: "pool.robot", ...shared, group: "robot", allow: ALLOW, startAt: (s) => ({ x: s.alt!.stand.x, y: s.alt!.stand.y, heading: s.alt!.look }), frame: fadeHeld(poolFrame) },
];

export const POOL_KITS: Kit[] = [{ kind: "pool_table", moves: POOL_MOVES, fx: poolFx }];
