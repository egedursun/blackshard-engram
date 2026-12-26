import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fade, fxMat } from "../../../fx/glow";
import { BENCH_SEAT } from "../../../items/corridor";
import { house } from "../../../house";
import { forwardOf } from "../../../layout";
import { spot } from "../../spots";
import { posture, toWorld, type Frame } from "../../frame";
import { fk, jointPoint } from "../../ik";
import { hunch, nudge, seatHips } from "../../stance";
import { DIM } from "../../../character/rig";
import { body, bump, CAMERA_HEADING, clamp01, num, seated, smooth, spotOf, vec, type Seat } from "../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot, Stopped } from "../types";
import { local, MOVE, origin, plantStep, posed, reachTo, sitDown, stand } from "./common";
import { baseExitTime, baseStop } from "../naptime";
import * as Facet from "../../../items/facet";

export const SEATS = {
  bench: { height: BENCH_SEAT - 0.012 + 0.03, z: 0.06, front: 0.32, feet: 0.44 },
  stool: { height: 0.42, z: 0.06, front: 0.48, feet: 0.5 },
  window: { height: 0.42, z: 0.05, front: 0.5, feet: 0.5 },
  garden: { height: BENCH_SEAT - 0.04 + 0.035, front: 0.48, feet: 0.48 },
  narrow: 1.0,
};

export const BENCH_MOVE = { enter: 2.0, loop: 6.0, exit: 2.0, lean: 0.55, knee: { up: 0.07, z: 0.36, x: 0.03 }, lace: 0.04 };
export const WINDOW_MOVE = {
  enter: 3.4,
  loop: 7.0,
  exit: 3.2,
  lightY: 1.75,
  lightZ: 0.7,
  lightSpan: 1.6,
  probe: 3,
  inset: 0.04,
  point: 0.46,
  pointing: "R" as "L" | "R",
  reachYaw: 0.25,
  reachEase: 0.15,
  elbow: [-1, -1, -0.3] as [number, number, number],
  inSteps: { out: 0.22, sit: 0.72 },
  outSteps: { turn: 0.3, rise: 0.75 },
  cut: 0.5,
  enterCut: 0.4,
  after: 0.8,
  handBlend: 0.45,
  exitBlend: 0.01,
  lookW: 0.55,
  farW: 0.45,
};
export const GARDEN_MOVE = { enter: 2.2, loop: 8.0, exit: 2.2, breath: 0.07, treeY: 1.5, treeInset: 0.55 };

const SEAT_ALLOW = [{ body: /^(hips|thigh\.[LR]|spine)$/, part: /^(bench\.(cushion|seat|slat)|seat\.cushion)$/ }];

type SeatKind = { height: number; front: number; feet: number; z?: number };

function seatFor(s: Spot): SeatKind {
  if (s.kind === "garden_bench") return SEATS.garden;
  if (s.kind === "window_seat") return SEATS.window;
  return s.place.w < SEATS.narrow ? SEATS.stool : SEATS.bench;
}

function wrap(a: number): number {
  let x = a % (Math.PI * 2);
  if (x > Math.PI) x -= Math.PI * 2;
  if (x < -Math.PI) x += Math.PI * 2;
  return x;
}

function modelYaw(s: Spot): number {
  const o = s.model(0, 0, 0);
  const z = s.model(0, 0, 1);
  return Math.atan2(z[0] - o[0], z[2] - o[2]);
}

export const TURN = { max: (39 * Math.PI) / 180, window: (75 * Math.PI) / 180, step: (3 * Math.PI) / 180, limit: (95 * Math.PI) / 180, pivot: 0.78, edge: 0.16, slide: 0.14, room: 0.95, knees: 0.9 };

export function camTurn(s: Spot): number {
  if (s.kind === "bench" && s.place.w < SEATS.narrow) return 0;
  const g = wrap(s.poseLook - CAMERA_HEADING);
  if (Math.abs(g) <= TURN.limit) return 0;
  if (s.kind !== "window_seat") return roomFor(s, -Math.sign(g) * TURN.max, TURN.room) ? -Math.sign(g) * TURN.max : 0;
  for (let a = TURN.window; a >= TURN.max; a -= TURN.step) if (roomFor(s, -Math.sign(g) * a, TURN.knees)) return -Math.sign(g) * a;
  return 0;
}

function roomFor(s: Spot, turn: number, room: number): boolean {
  const f = forwardOf(s.poseLook + turn);
  for (let d = 0; d < room; d += 0.02) {
    const x = s.pose.x + f.x * d;
    const y = s.pose.y + f.y * d;
    if (house.walls.some((w) => x >= w.box[0] && x <= w.box[2] && y >= w.box[1] && y <= w.box[3])) return false;
  }
  return true;
}

export function chairTurn(s: Spot): number {
  return s.kind === "window_seat" ? wrap(s.poseLook + camTurn(s) - modelYaw(s)) : 0;
}

export function swivelSeat(s: Spot, phi: number): Seat {
  const k = seatFor(s);
  const a = phi + chairTurn(s);
  const turned = s.kind === "window_seat" ? 0 : Math.abs(camTurn(s)) / TURN.max;
  const o = s.model(0, 0, 0);
  const ez = s.model(0, 0, 1);
  const z = (k.z ?? (s.pose.x - o[0]) * (ez[0] - o[0]) + (s.pose.y - o[2]) * (ez[2] - o[2])) + TURN.edge * turned;
  const ex = s.model(1, 0, 0);
  const fw = forwardOf(s.poseLook + camTurn(s));
  const side = -Math.sign(fw.x * (ex[0] - o[0]) + fw.y * (ex[2] - o[2])) * TURN.slide * turned;
  const p = s.model(z * Math.sin(a) + side, 0, z * Math.cos(a));
  return { x: p[0], y: p[2], heading: s.poseLook + camTurn(s) + phi, height: k.height, feet: k.feet };
}

export function seatSpot(s: Spot): Seat {
  return swivelSeat(s, 0);
}

function pivoted(s: Spot, k: number, t: number): Frame {
  const seat = seatSpot(s);
  return seated({ ...seat, heading: seat.heading - camTurn(s) * (1 - smooth(clamp01(k))) }, t);
}

function settle(s: Spot, st: Frame, k: number, t: number): Frame {
  const seat = seatSpot(s);
  const front = seatFor(s).front;
  if (!camTurn(s)) return sitDown(st, seat, front, k, t);
  if (k < TURN.pivot) return sitDown(st, { ...seat, heading: seat.heading - camTurn(s) }, front, k / TURN.pivot, t);
  return pivoted(s, (k - TURN.pivot) / (1 - TURN.pivot), t);
}

function seatedFrame(ctx: Ctx, phase: Phase, t: number, spans: { enter: number; exit: number }, loop: (s: Spot, f: Frame, t: number) => Frame): Frame {
  const s = spotOf(ctx);
  if (phase === "loop") return loop(s, seated(seatSpot(s), t), t);
  const st = posed(stand(s), t);
  if (phase === "enter") return settle(s, st, spans.enter > 0 ? t / spans.enter : 1, t);
  return settle(s, st, 1 - (spans.exit > 0 ? t / spans.exit : 1), t);
}

function seatMove(id: string, item: string, spans: { enter: number; loop: number; exit: number }, loop: (s: Spot, f: Frame, t: number) => Frame, extra: Partial<MoveDef> = {}): MoveDef {
  return {
    id,
    group: "idle_time",
    item,
    held: null,
    enter: spans.enter,
    loop: spans.loop,
    exit: spans.exit,
    facing: "item",
    allow: SEAT_ALLOW,
    frame: (ctx: Ctx, phase: Phase, t: number) => seatedFrame(ctx, phase, t, spans, loop),
    ...extra,
  };
}

function benchLoop(s: Spot, f: Frame, t: number): Frame {
  const B = BENCH_MOVE;
  const seat = seatSpot(s);
  const hipY = seatHips(seat.height) + DIM.hipHeight;
  const cross = bump(t, 0.9, 5.2, 3.1);
  const tie = bump(t, 1.6, 4.5, 2.1);
  const r = f.feet.R;
  if (r && cross > 0) {
    const top: Vec3 = [B.knee.x, hipY + B.knee.up, B.knee.z];
    const lift = Math.sin(cross * Math.PI) * 0.12;
    r.p = [r.p[0] + (top[0] - r.p[0]) * cross, r.p[1] + (top[1] - r.p[1]) * cross + lift, r.p[2] + (top[2] - r.p[2]) * cross];
    const k0 = r.knee ?? [-0.15, 0.3, 1];
    r.knee = [k0[0] + (-1 - k0[0]) * cross, k0[1] + (0.4 - k0[1]) * cross, k0[2] + (0.6 - k0[2]) * cross];
    r.yaw = 0.9 * cross;
    r.toe = -0.2 * cross;
  }
  f.body = hunch(f.body, B.lean * cross);
  if (tie > 0) {
    const loopA = Math.sin(t * 7) * B.lace;
    const loopB = Math.cos(t * 7) * B.lace;
    const shoe: Vec3 = [B.knee.x - 0.02, hipY + B.knee.up + 0.08, B.knee.z + 0.03];
    reachTo(f, "L", body(f, [shoe[0] + 0.05 + loopA * 0.5, shoe[1] + loopB * 0.4, shoe[2] + 0.02]), tie, { elbow: [0.8, -1, -0.2], wrist: [0.6, 0, -0.4] });
    reachTo(f, "R", body(f, [shoe[0] - 0.06 - loopB * 0.5, shoe[1] + loopA * 0.4, shoe[2] + 0.02]), tie, { elbow: [-0.8, -1, -0.2], wrist: [0.6, 0, 0.4] });
  }
  f.look = { p: body(f, [B.knee.x, hipY, B.knee.z + 0.1]), w: 0.7 * cross };
  return f;
}

export const bench = seatMove("bench", "bench", BENCH_MOVE, benchLoop, { face: 1 });

export function windowDepth(s: Spot): number {
  const h = modelYaw(s);
  const f = { x: Math.sin(h), y: Math.cos(h) };
  const c = { x: (s.box[0] + s.box[2]) / 2, y: (s.box[1] + s.box[3]) / 2 };
  for (let d = 0; d < WINDOW_MOVE.probe; d += 0.01) {
    const x = c.x + f.x * d;
    const y = c.y + f.y * d;
    if (house.walls.some((w) => x >= w.box[0] && x <= w.box[2] && y >= w.box[1] && y <= w.box[3])) return d - WINDOW_MOVE.inset;
  }
  return WINDOW_MOVE.lightZ;
}

export function lightAt(t: number): number {
  return num(t, [
    [0, -1],
    [2.0, -1],
    [5.6, 1],
    [WINDOW_MOVE.loop, 1],
  ]);
}

function windowLoop(s: Spot, f: Frame, t: number): Frame {
  const W = WINDOW_MOVE;
  const u = lightAt(t);
  const light = s.model(u * W.lightSpan * 0.5, W.lightY, windowDepth(s));
  const follow = bump(t, 2.2, 6.0, 2.6);
  const head = body(f, [0, 1.25, 0.1]);
  const dir = new THREE.Vector3(light[0] - head[0], light[1] - head[1], light[2] - head[2]).normalize().multiplyScalar(W.point);
  const sh = body(f, [-0.18, 1.07, 0.05]);
  const o = new THREE.Vector3(...body(f, [0, 0, 0]));
  const axis = (v: Vec3) => new THREE.Vector3(...body(f, v)).sub(o);
  const [side, up, fwd] = [axis([1, 0, 0]), axis([0, 1, 0]), axis([0, 0, 1])];
  const yaw = Math.atan2(dir.dot(side), dir.dot(fwd));
  const lean = Math.asin(Math.max(-1, Math.min(1, dir.dot(up) / W.point)));
  const kept = W.reachYaw - W.reachEase * Math.log1p(Math.exp((W.reachYaw - yaw) / W.reachEase));
  const aim = new THREE.Vector3(...sh)
    .addScaledVector(side, W.point * Math.sin(kept) * Math.cos(lean))
    .addScaledVector(up, W.point * Math.sin(lean))
    .addScaledVector(fwd, W.point * Math.cos(kept) * Math.cos(lean));
  reachTo(f, W.pointing, [aim.x, aim.y, aim.z], follow, { elbow: W.elbow, wrist: [-0.2, 0, 0] });
  const far = s.model(0.4 * Math.sin(t * 0.6), W.lightY, windowDepth(s));
  f.look = follow > 0.05 ? { p: light, w: W.lookW } : { p: far, w: W.farW };
  return f;
}

export function windowTurn(s: Spot): number {
  return wrap(Math.atan2(s.stand.x - s.pose.x, s.stand.y - s.pose.y) - s.poseLook - camTurn(s));
}

function cutSpan(st: Stopped | null): number {
  return st && st.phase === "enter" ? WINDOW_MOVE.enterCut : WINDOW_MOVE.cut;
}

function seatedAtStop(st: Stopped | null): boolean {
  const W = WINDOW_MOVE;
  if (!st) return true;
  if (st.phase === "loop") return true;
  if (st.phase === "enter") return st.t / W.enter >= W.inSteps.sit;
  return st.t / W.exit < W.outSteps.turn;
}

export function windowAngle(s: Spot, phase: Phase | "idle", t: number, cut: boolean, stopped: Stopped | null, after = 0): number {
  const W = WINDOW_MOVE;
  const c = chairTurn(s);
  const d = windowTurn(s) + c;
  if (phase === "loop") return c;
  if (phase === "enter") {
    const k = t / W.enter;
    if (k < W.inSteps.out) return d * smooth(k / W.inSteps.out);
    if (k < W.inSteps.sit) return d;
    return d + (c - d) * smooth((k - W.inSteps.sit) / (1 - W.inSteps.sit));
  }
  const at = stopped ? windowAngle(s, stopped.phase, stopped.t, false, null) : 0;
  const early = !!stopped && stopped.phase === "enter" && stopped.t / W.enter < W.inSteps.out;
  if (phase === "idle") return cut && !early ? d * (1 - smooth(after / W.after)) : 0;
  const k = t / W.exit;
  if (cut) {
    if (early) return at * (1 - smooth(k));
    return at + (d - at) * smooth(Math.min(1, k / cutSpan(stopped)));
  }
  if (k < W.outSteps.turn) return c + (d - c) * smooth(k / W.outSteps.turn);
  if (k < W.outSteps.rise) return d;
  return d * (1 - smooth((k - W.outSteps.rise) / (1 - W.outSteps.rise)));
}

function windowFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const f = windowBase(ctx, phase, t, info);
  const from = info.from;
  if (phase !== "exit" || !from) return f;
  const k = smooth(Math.min(1, t / WINDOW_MOVE.exit / WINDOW_MOVE.handBlend));
  const sk = fk(posture(f));
  for (const side of ["L", "R"] as const) {
    const a = from.hands[side];
    const b = f.hands[side];
    if (!a || !b || a.w < 0.999) continue;
    const mix = (x?: Vec3, y?: Vec3) => (x && y ? ([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * k) as Vec3) : y);
    if (side !== WINDOW_MOVE.pointing) {
      f.hands[side] = { ...b, p: mix(a.p, b.p)! };
      continue;
    }
    const sh = new THREE.Vector3(...toWorld(f, jointPoint(sk, `upperArm.${side}`).toArray()));
    const da = new THREE.Vector3(...a.p).sub(sh);
    const db = new THREE.Vector3(...b.p).sub(sh);
    const len = da.length() + (db.length() - da.length()) * k;
    const way = new THREE.Quaternion().setFromUnitVectors(da.clone().normalize(), db.clone().normalize());
    const p = da.normalize().applyQuaternion(new THREE.Quaternion().slerp(way, k)).multiplyScalar(len).add(sh);
    f.hands[side] = { ...b, p: [p.x, p.y, p.z], elbow: mix(a.elbow, b.elbow), wrist: mix(a.wrist, b.wrist) };
  }
  return f;
}

function windowBase(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const W = WINDOW_MOVE;
  const s = spotOf(ctx);
  const front = SEATS.window.front;
  const d = windowTurn(s);
  const st = posed(stand(s), t);
  const out = posed(origin(s.stand.x, s.stand.y, swivelSeat(s, d).heading), t);
  const phi = windowAngle(s, phase, t, info.cut, info.stopped) - chairTurn(s);
  if (phase === "loop") return windowLoop(s, seated(swivelSeat(s, 0), t), t);
  if (phase === "enter") {
    const k = t / W.enter;
    if (k < W.inSteps.out) return st;
    if (k < W.inSteps.sit) return sitDown(st, swivelSeat(s, d), front, (k - W.inSteps.out) / (W.inSteps.sit - W.inSteps.out), t);
    return seated(swivelSeat(s, phi), t);
  }
  const k = t / W.exit;
  if (info.cut) {
    const stp = info.stopped;
    if (stp && stp.phase === "enter" && stp.t / W.enter < W.inSteps.out) return plantStep(st, out, k);
    if (!seatedAtStop(stp) && stp) {
      const k0 = stp.phase === "enter" ? (stp.t / W.enter - W.inSteps.out) / (W.inSteps.sit - W.inSteps.out) : 1 - (stp.t / W.exit - W.outSteps.turn) / (W.outSteps.rise - W.outSteps.turn);
      if (k0 < MOVE.sitTurn) return plantStep(sitDown(st, swivelSeat(s, d), front, Math.max(0, k0), t), out, k);
      return sitDown(out, swivelSeat(s, d), front, Math.max(0, k0 * (1 - k)), t);
    }
    const wc = cutSpan(stp);
    if (k < wc) return seated(swivelSeat(s, phi), t);
    return sitDown(out, swivelSeat(s, d), front, 1 - (k - wc) / (1 - wc), t);
  }
  if (k < W.outSteps.turn) return seated(swivelSeat(s, phi), t);
  if (k < W.outSteps.rise) return sitDown(out, swivelSeat(s, d), front, 1 - (k - W.outSteps.turn) / (W.outSteps.rise - W.outSteps.turn), t);
  return out;
}

export const windowSeat: MoveDef = {
  id: "window_seat",
  group: "idle_time",
  item: "window_seat",
  held: null,
  enter: WINDOW_MOVE.enter,
  loop: WINDOW_MOVE.loop,
  exit: WINDOW_MOVE.exit,
  facing: "item",
  face: 1,
  exitBlend: WINDOW_MOVE.exitBlend,
  allow: SEAT_ALLOW,
  frame: windowFrame,
};

function windowFx(live: Live) {
  const W = WINDOW_MOVE;
  const star = new THREE.Group();
  star.name = "fx.passing";
  const core = new THREE.Mesh(Facet.ball(0.05), fxMat("#fff3c4", 3.0));
  const tail = new THREE.Mesh(Facet.cylinder(0.004, 0.03, 0.6, 8), fxMat("#bfe9ff", 1.6, 0.6));
  tail.rotation.z = Math.PI / 2;
  tail.position.x = -0.32;
  core.name = tail.name = "fx.passing";
  star.add(core, tail);
  live.overlay.add(star);
  const sp = spot(live.id);
  const depth = windowDepth(sp);
  return (st: FxState) => {
    live.model.rotation.y =
      st.move === "window_seat" || st.move === "sit_brief.window_seat" ? windowAngle(sp, st.phase, st.t, st.cut, st.stopped, st.after) : st.move === NAP_WINDOW ? napWindowAngle(sp, st) : 0;
    const on = st.move === "window_seat" && st.phase === "loop";
    const u = on ? lightAt(st.t) : -1;
    star.position.set(u * W.lightSpan * 0.5, W.lightY, depth);
    fade(star, on ? bump(st.t, 1.9, 5.9, 3.2) : 0);
  };
}

export const NAP_WINDOW = "nap.window_seat";

const WINDOW_SPANS = { enter: WINDOW_MOVE.enter, exit: WINDOW_MOVE.exit };

export function napWindowAngle(s: Spot, st: Pick<FxState, "phase" | "t" | "cut" | "stopped" | "after">): number {
  const stop = baseStop(WINDOW_SPANS, st.stopped);
  if (st.phase === "enter") return st.t < WINDOW_MOVE.enter ? windowAngle(s, "enter", st.t, false, null) : windowAngle(s, "loop", 0, false, null);
  if (st.phase === "exit") {
    const bt = baseExitTime(WINDOW_SPANS, st.t, st.stopped, st.cut);
    return bt === null ? windowAngle(s, "loop", 0, false, null) : windowAngle(s, "exit", bt, st.cut, stop);
  }
  if (st.phase === "idle") return windowAngle(s, "idle", 0, st.cut, stop, st.after);
  return windowAngle(s, "loop", 0, false, null);
}

function trees(s: Spot): Vec3[] {
  const out: { p: Vec3; d: number }[] = [];
  const f = forwardOf(s.poseLook + camTurn(s));
  for (const o of house.obstacles) {
    if (o.name !== "bahce") continue;
    const w = o.box[2] - o.box[0];
    const d = o.box[3] - o.box[1];
    const c = { x: (o.box[0] + o.box[2]) / 2, y: (o.box[1] + o.box[3]) / 2 };
    const span = Math.max(w, d) / 2 - GARDEN_MOVE.treeInset;
    for (const k of [-1, 1]) {
      const p = { x: c.x + (w > d ? k * span : 0), y: c.y + (w > d ? 0 : k * span) };
      const dx = p.x - s.pose.x;
      const dy = p.y - s.pose.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 4.5 && dx * f.x + dy * f.y > -0.2 * dist) out.push({ p: [p.x, GARDEN_MOVE.treeY, p.y], d: dist });
    }
  }
  const cam = forwardOf(CAMERA_HEADING);
  const side = (x: { p: Vec3 }) => ((x.p[0] - s.pose.x) * cam.x + (x.p[2] - s.pose.y) * cam.y > 0 ? 0 : 1);
  return out.sort((a, b) => side(a) - side(b) || a.d - b.d).map((x) => x.p);
}

function gardenLoop(s: Spot, f: Frame, t: number): Frame {
  const G = GARDEN_MOVE;
  const ts = trees(s);
  const ahead = local(f, 0, 1.3, 3);
  const a = ts[0] ?? ahead;
  const b = ts[1] ?? ahead;
  const look = vec(t, [
    [0, ahead],
    [0.6, a],
    [2.4, a],
    [3.2, b],
    [4.8, b],
    [5.4, ahead],
    [G.loop, ahead],
  ]);
  f.look = { p: look, w: 0.85 };
  const breath = bump(t, 5.4, 7.8, 0.6);
  nudge(f.body, "chest", -G.breath * 2 * breath);
  nudge(f.body, "spine", -G.breath * breath);
  nudge(f.body, "head", -0.12 * breath);
  f.body.hips = [f.body.hips[0], f.body.hips[1] + 0.005 * breath, f.body.hips[2]];
  for (const side of ["L", "R"] as const) {
    const h = f.hands[side];
    if (h) h.p = [h.p[0], h.p[1] + 0.03 * breath, h.p[2]];
  }
  return f;
}

export const garden = seatMove("garden", "garden_bench", GARDEN_MOVE, gardenLoop);

export const SEAT_FX: Record<string, (live: Live) => (st: FxState) => void> = { window_seat: windowFx };

