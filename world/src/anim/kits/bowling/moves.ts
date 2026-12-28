import type { Pose, Vec3 } from "../../../character/pose";
import { ALLEY, laneZ } from "../../../items/bowling/dims";
import { frame, toRoot, type Frame, type Held } from "../../frame";
import { ANKLE } from "../../ik";
import { calmBody, crouchBody, nudge, plantedFeet, STANCE } from "../../stance";
import { clamp01, easedSpeed, pathOf, seated, sitPhase, smooth, spotOf, standing, walkAlong } from "../kit";
import { fadeHeld, local, lookTo, reachTo } from "../private/util";
import { stepPath } from "../gameroom/steps";
import type { Ctx, Info, MoveDef, Origin, Phase } from "../types";
import { BOWL_HOUSE, demoPlan, geoOf, physOf, planOf, type Geo, type Plan, type Roll } from "./plan";
import { PIVOT, ballAt, cachedScript, segAt, type Look, type Seg } from "./script";

const H = BOWL_HOUSE;

export const BOWL_MOVE = {
  id: "bowling_game",
  carry: { up: 1.12, ahead: 0.42, grip: 0.1, elbow: [-0.9, -0.6, -0.3] as Vec3 },
  swing: [
    [0, [0, 1.12, 0.42]],
    [0.08, [0.08, 1.0, 0.47]],
    [0.2, [0.2, 0.96, 0.47]],
    [0.42, [0.27, 0.8, 0.08]],
    [0.66, [0.27, 0.98, -0.32]],
    [0.88, [0.26, 0.48, 0.14]],
    [1, [H.side, H.release, H.reach]],
  ] as [number, Vec3][],
  balance: [-0.42, 1.0, 0.18] as Vec3,
  followUp: [0.18, 1.45, 0.7] as Vec3,
  crouch: { from: 0.55, depth: 0.7, lean: 1.7, hips: -0.42, rise: 0.8, roll: 0.25 },
  palm: [0, 0.095, -0.035] as Vec3,
  steps: { r1: [0, 0.2], l2: [0.2, 0.45], r3: [0.45, 0.72], slide: [0.72, 1] } as Record<string, [number, number]>,
  feet: { r1: 0.3, l2: 0.56, r3: 0.95, slide: 1.4, x: STANCE.footX, trail: 0.06, toe: 0.05, lift: 0.07, off: 0.15 },
  pick: { depth: 0.35, lean: 2.3, head: -0.4, fall: 0.8, lift: 0.7, back: 0.06, ahead: 0.33 },
  watch: 0.6,
};

const B = BOWL_MOVE;

type Lane = { geo: Geo; plan: Plan; now: number; ls: number };

function clockOf(ctx: Pick<Ctx, "started">, phase: Phase, t: number, cycle: number): number {
  return (ctx.started ?? 0) + (phase === "enter" ? t : H.enter + cycle * H.demo.cycle + t);
}

function laneOf(ctx: Ctx, phase: Phase, t: number, info: Info): Lane {
  const geo = geoOf(spotOf(ctx));
  const plan = (ctx.board ? planOf(ctx.board) : null) ?? demoPlan(ctx.started ?? 0, info.cycle);
  return { geo, plan, now: clockOf(ctx, phase, t, info.cycle), ls: (ctx.started ?? 0) + H.enter };
}

function keyed(keys: [number, Vec3][], u: number): Vec3 {
  if (u <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [b, vb] = keys[i];
    if (u <= b) {
      const [a, va] = keys[i - 1];
      const k = smooth((u - a) / Math.max(1e-6, b - a));
      return [va[0] + (vb[0] - va[0]) * k, va[1] + (vb[1] - va[1]) * k, va[2] + (vb[2] - va[2]) * k];
    }
  }
  return keys[keys.length - 1][1];
}

function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function ballHeld(at: Vec3): Held {
  return { kind: "bowling_ball", hand: null, at, opacity: 1 };
}

function carry(f: Frame): Frame {
  const C = B.carry;
  const ball = local(f, 0, C.up, C.ahead);
  reachTo(f, "R", local(f, C.grip, C.up, C.ahead), 1, { elbow: C.elbow, wrist: [0, 0, 0.4] });
  reachTo(f, "L", local(f, -C.grip, C.up - 0.01, C.ahead), 1, { elbow: [-C.elbow[0], C.elbow[1], C.elbow[2]], wrist: [0, 0, -0.4] });
  f.held = [ballHeld(ball)];
  return f;
}

function lookOf(f: Frame, lane: Lane, look: Look): Frame {
  const g = lane.geo;
  if (look === "ball") {
    const b = laneBall(lane, lane.now);
    if (b) return lookTo(f, b, B.watch);
  }
  const pins = g.w(0, laneZ(18.6));
  return lookTo(f, [pins.x, 0.3, pins.y], look === "pins" ? 0.7 : 0.45);
}

export function laneBall(lane: Lane, now: number): Vec3 | null {
  const sc = cachedScript(lane.plan, lane.geo, lane.ls);
  const owner = [...sc.releases].reverse().find((r) => !r.roll.engram && now >= r.at);
  const b = ballAt(sc, now);
  const pick = (roll: Roll, release: number): Vec3 | null => ballOnLane(lane.geo, roll, now - release);
  if (b.where === "lane" && b.roll && b.release !== undefined) return pick(b.roll, b.release);
  if (owner) return pick(owner.roll, owner.at);
  return null;
}

export function ballOnLane(g: Geo, r: Roll, wall: number): Vec3 | null {
  if (!r.full || wall < 0) return null;
  const tau = physOf(wall, r.pinsFrom);
  const i = tau * r.fps;
  const pts = r.full.ball;
  if (i >= pts.length - 1) return null;
  const a = Math.floor(i);
  const k = i - a;
  const x = pts[a][0] + (pts[a + 1][0] - pts[a][0]) * k;
  const y = pts[a][1] + (pts[a + 1][1] - pts[a][1]) * k;
  const p = g.w(x, laneZ(y));
  return [p.x, ALLEY.lane.bedH + ALLEY.ball.r, p.y];
}

function seatFrame(g: Geo, t: number): Frame {
  return seated(g.seat, t);
}

function rising(g: Geo, k: number, t: number): Frame {
  return sitPhase(standing(g.seatFront.x, g.seatFront.y, g.seatFront.heading, t), g.seat, 1 - clamp01(k), t, true);
}

function sitting(g: Geo, k: number, t: number): Frame {
  return sitPhase(standing(g.seatFront.x, g.seatFront.y, g.seatFront.heading, t), g.seat, clamp01(k), t, true);
}

function stood(o: Origin, t: number): Frame {
  return standing(o.x, o.y, o.heading, t);
}

function walking(s: Extract<Seg, { kind: "walk" }>, now: number, t: number): Frame {
  const v = now - s.t0;
  const span = s.t1 - s.t0;
  const from = s.from;
  const to = s.to;
  const pts = s.path;
  const make = (o: Origin) => (s.ball ? carry(stood(o, t)) : stood(o, t));
  const d = pts.slice(1).reduce((a, q, i) => a + Math.hypot(q.x - pts[i].x, q.y - pts[i].y), 0);
  if (d < 0.02) return stepPath([from, to], clamp01(v / span), make);
  const n = pts.length;
  const dir0 = Math.atan2(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  const dir1 = Math.atan2(pts[n - 1].x - pts[n - 2].x, pts[n - 1].y - pts[n - 2].y);
  const face = { x: from.x, y: from.y, heading: dir0 };
  const arrive = { x: to.x, y: to.y, heading: dir1 };
  if (v < PIVOT) return stepPath([from, face], v / PIVOT, make);
  const mid = span - 2 * PIVOT;
  if (v >= PIVOT + mid) return stepPath([arrive, to], (v - PIVOT - mid) / PIVOT, make);
  const p = pathOf(pts);
  const f = walkAlong(p, p.length * smooth(clamp01((v - PIVOT) / mid)), t, undefined, dir0, undefined, undefined, easedSpeed(p.length, mid));
  return s.ball ? carry(f) : f;
}

function pickBody(k: number): Pose {
  const P = B.pick;
  const p = crouchBody(P.depth * k, P.lean);
  nudge(p, "head", P.head * k);
  p.hips = [p.hips[0], p.hips[1], p.hips[2] - P.back * k];
  return p;
}

function picking(g: Geo, s: Extract<Seg, { kind: "pick" }>, now: number): Frame {
  const k = clamp01((now - s.t0) / (s.t1 - s.t0));
  const q = s.put ? 1 - k : k;
  const bend = q < H.grip ? smooth(clamp01(q / (H.grip * B.pick.fall))) : 1 - smooth(clamp01((q - H.grip) / ((1 - H.grip) * B.pick.lift)));
  const f = frame(g.ret.x, g.ret.y, g.ret.heading, pickBody(bend));
  f.feet = plantedFeet();
  const C = B.carry;
  const onRet = g.ball;
  const lifted = q < H.grip ? 0 : 1 - bend;
  const ahead = B.pick.ahead + (C.ahead - B.pick.ahead) * lifted;
  const chest = local(f, 0, C.up, ahead);
  const ball: Vec3 = [onRet[0] + (chest[0] - onRet[0]) * lifted, onRet[1] + (chest[1] - onRet[1]) * lifted, onRet[2] + (chest[2] - onRet[2]) * lifted];
  const reach = q < H.grip ? smooth(q / H.grip) : 1;
  const side = local(f, 1, 0, 0);
  const dx = (side[0] - f.x) * (ALLEY.ball.r + 0.005);
  const dz = (side[2] - f.y) * (ALLEY.ball.r + 0.005);
  const mix = (a: Vec3, b: Vec3): Vec3 => [a[0] + (b[0] - a[0]) * lifted, a[1] + (b[1] - a[1]) * lifted, a[2] + (b[2] - a[2]) * lifted];
  const r = mix([ball[0] + dx, ball[1] + 0.01, ball[2] + dz], local(f, C.grip, C.up, ahead));
  const l = mix([ball[0] - dx, ball[1] + 0.01, ball[2] - dz], local(f, -C.grip, C.up - 0.01, ahead));
  reachTo(f, "R", r, reach, { elbow: mix([-0.9, -0.7, -0.2], C.elbow), wrist: [0, 0, 0.4] });
  reachTo(f, "L", l, reach, { elbow: mix([0.9, -0.7, -0.2], [-C.elbow[0], C.elbow[1], C.elbow[2]]), wrist: [0, 0, -0.4] });
  lookTo(f, ball, 0.8 * (1 - lifted * 0.6));
  f.held = q >= H.grip ? [ballHeld(ball)] : [];
  return f;
}

function footTrack(u: number): { l: number; r: number; liftL: number; liftR: number; sliding: boolean } {
  const S = B.steps;
  const F = B.feet;
  const span = (a: [number, number]) => clamp01((u - a[0]) / (a[1] - a[0]));
  const k1 = span(S.r1);
  const k2 = span(S.l2);
  const k3 = span(S.r3);
  const k4 = span(S.slide);
  const r = k3 > 0 ? F.r1 + (F.r3 - F.r1) * smooth(k3) : F.r1 * smooth(k1);
  const l = k4 > 0 ? F.l2 + (F.slide - F.l2) * (1 - (1 - k4) ** 2) : F.l2 * smooth(k2);
  const liftR = (k1 > 0 && k1 < 1 ? Math.sin(Math.PI * k1) : 0) + (k3 > 0 && k3 < 1 ? Math.sin(Math.PI * k3) : 0);
  const liftL = k2 > 0 && k2 < 1 ? Math.sin(Math.PI * k2) : 0;
  return { l, r, liftL, liftR, sliding: k4 > 0 && k4 < 1 };
}

function stepFoot(from: Vec3, to: Vec3, s: number): Vec3 {
  const F = B.feet;
  const h = smooth(clamp01((s - F.off) / (1 - 2 * F.off)));
  const v = smooth(s);
  return [from[0] + (to[0] - from[0]) * h, from[1] + (to[1] - from[1]) * v + Math.sin(Math.PI * s) * F.lift, from[2] + (to[2] - from[2]) * h];
}

function rootTrack(u: number): number {
  const ft = footTrack(u);
  const end = H.run;
  const mid = (ft.l + ft.r) / 2;
  const w = smooth(clamp01((u - 0.72) / 0.28));
  return Math.min(end, mid * (1 - w) + end * w);
}

function delivery(g: Geo, from: Origin, to: Origin, u: number, t: number, follow: number): Frame {
  const C = B.crouch;
  const d = u < 1 ? rootTrack(u) : H.run;
  const along = clamp01(d / H.run);
  const root = { x: from.x + (to.x - from.x) * along, y: from.y + (to.y - from.y) * along, heading: g.heading };
  const fu = u < 1 ? u : 1;
  const sink = smooth(clamp01((fu - C.from) / (1 - C.from)));
  const back = follow - H.follow - H.hold;
  const rec = back > 0 ? smooth(clamp01(back / H.recover)) : 0;
  const rise = back > 0 ? smooth(clamp01(back / (H.recover * C.rise))) : 0;
  const depth = C.depth * sink * (1 - rise);
  const f = frame(root.x, root.y, root.heading, depth > 0.001 ? crouchBody(depth, C.lean) : calmBody(t));
  if (depth > 0.001) {
    nudge(f.body, "spine", 0, 0, C.roll * depth);
    nudge(f.body, "chest", 0, 0, C.roll * depth);
  }
  const ft = footTrack(fu);
  const base = { x: from.x, y: from.y, heading: g.heading };
  const at = (dist: number, side: number, lift: number): Vec3 => {
    const w = local(base, side, 0, dist);
    return [w[0], ANKLE + lift, w[2]];
  };
  const F = B.feet;
  const trailed = smooth(clamp01((fu - 0.8) / 0.2));
  const trail = trailed * (1 - rec);
  const lw = at(ft.l, -F.x * (1 - trailed * 0.6), ft.liftL * F.lift);
  const rw = at(ft.r - trailed * 0.12, F.x + trailed * F.trail, ft.liftR * F.lift + trailed * F.toe);
  const restFeet = plantedFeet();
  const pr = toRoot(f, rw);
  const pl = toRoot(f, lw);
  if (rec > 0) {
    const lp = restFeet.L!.p;
    const rp = restFeet.R!.p;
    f.feet = { L: { p: stepFoot(pl, lp, clamp01(rec * 2 - 1)), knee: [0.12, 0, 1] }, R: { p: stepFoot(pr, rp, clamp01(rec * 2)), knee: [-0.12, 0, 1] } };
  } else f.feet = { L: { p: pl, knee: [0.12, 0, 1], slide: ft.sliding }, R: { p: pr, knee: [-0.12, 0, 1], toe: trail * 0.6, slide: trail > 0 && trail < 1 } };
  if (follow <= 0 && u < 1) {
    const ballLocal = keyed(B.swing, u);
    const ball = local(f, ballLocal[0], ballLocal[1], ballLocal[2]);
    const palm = add3(ballLocal, B.palm);
    reachTo(f, "R", local(f, palm[0], palm[1], palm[2]), 1, { elbow: [-0.6, -0.8, -0.3], wrist: [0, 0, 0.3] });
    const bal = smooth(clamp01((u - 0.18) / 0.3));
    const lb: Vec3 = [-B.carry.grip + (B.balance[0] + B.carry.grip) * bal, B.carry.up + (B.balance[1] - B.carry.up) * bal + C.hips * depth, B.carry.ahead + (B.balance[2] - B.carry.ahead) * bal];
    reachTo(f, "L", local(f, lb[0], lb[1], lb[2]), 1, { elbow: [0.9, -0.5, -0.2], wrist: [0, 0, -0.4] });
    f.held = [ballHeld(ball)];
    const pins = g.w(0, laneZ(18.6));
    lookTo(f, [pins.x, 0.25, pins.y], 0.7);
    return f;
  }
  const rel = add3(keyed(B.swing, 1), B.palm);
  const up = smooth(clamp01(follow / H.follow));
  const drop = C.hips * depth;
  const hand: Vec3 = [rel[0] + (B.followUp[0] - rel[0]) * up, rel[1] + (B.followUp[1] + drop - rel[1]) * up, rel[2] + (B.followUp[2] - rel[2]) * up];
  const w = 1 - rec;
  reachTo(f, "R", local(f, hand[0], hand[1], hand[2]), w, { elbow: [-0.5, -0.4, -0.2], wrist: [0, 0, 0.2] });
  reachTo(f, "L", local(f, B.balance[0], B.balance[1] + drop, B.balance[2]), w, { elbow: [0.9, -0.5, -0.2], wrist: [0, 0, -0.4] });
  f.held = [];
  return f;
}

function frameOf(lane: Lane, s: Seg, t: number): Frame {
  const g = lane.geo;
  const now = lane.now;
  const k = clamp01((now - s.t0) / Math.max(1e-6, s.t1 - s.t0));
  switch (s.kind) {
    case "seat":
      return lookOf(seatFrame(g, t), lane, "ball");
    case "rise":
      return rising(g, k, t);
    case "sit":
      return sitting(g, k, t);
    case "walk":
      return walking(s, now, t);
    case "pick":
      return picking(g, s, now);
    case "ready":
      return lookOf(carry(stood(s.at, t)), lane, "pins");
    case "stand": {
      const f = stood(s.at, t);
      if (s.ball) carry(f);
      return lookOf(f, lane, s.look);
    }
    case "approach":
      return delivery(g, s.from, s.to, k, t, 0);
    case "follow": {
      const f = delivery(g, s.from, s.at, 1, t, now - s.t0);
      return lookOf(f, lane, "ball");
    }
  }
}

function enterFrame(lane: Lane, t: number): Frame {
  const g = lane.geo;
  const f = stood(g.stand, t);
  return lookOf(f, lane, "lane");
}

function exitFrame(ctx: Ctx, lane: Lane, t: number, info: Info): Frame {
  const g = lane.geo;
  const k = clamp01(t / H.exit);
  const stop = info.stopped;
  const from = info.from;
  if (!from) return stood(g.stand, t);
  const stopAt = stop && stop.phase === "loop" ? clockOf(ctx, "loop", stop.t, 0) : null;
  const sc = cachedScript(lane.plan, g, lane.ls);
  const seg = stopAt !== null ? segAt(sc, stopAt) : null;
  const sittingNow = seg && (seg.kind === "seat" || seg.kind === "sit" || seg.kind === "rise");
  const start: Origin = sittingNow ? g.seatFront : { x: from.x, y: from.y, heading: from.heading };
  if (sittingNow) {
    const riseK = H.rise / H.exit;
    if (k < riseK) return rising(g, k / riseK, t);
    return stepPath([start, g.stand], (k - riseK) / (1 - riseK), (o) => stood(o, t));
  }
  return stepPath([start, g.stand], k, (o) => stood(o, t));
}

function body(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const lane = laneOf(ctx, phase, t, info);
  if (phase === "enter") return enterFrame(lane, t);
  if (phase === "exit") return exitFrame(ctx, lane, t, info);
  const sc = cachedScript(lane.plan, lane.geo, lane.ls);
  return frameOf(lane, segAt(sc, lane.now), t);
}

export const bowlingFrame = fadeHeld(body);

export const bowlingMove: MoveDef = {
  id: B.id,
  group: "idle_time",
  item: "bowling_lane",
  held: "bowling_ball",
  enter: H.enter,
  loop: H.demo.cycle,
  exit: H.exit,
  facing: "free",
  walkOut: true,
  allow: [{ body: /^(hips|thigh\.[LR]|spine)$/, part: /^seat\.(cushion|backpad)$/ }],
  frame: bowlingFrame,
};
