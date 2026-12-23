import { MATTRESS_TOP } from "../../../items/private/bedroom";
import { blend, type Frame } from "../../frame";
import { nudge, seatBody } from "../../stance";
import { seated, sitPhase, spotOf } from "../kit";
import type { Ctx, FxState, Info, Kit, MoveDef, Phase } from "../types";
import { clamp01, glide, lying, near, pt, reachTo, seg, smooth, stand } from "./util";

export const SLEEP = {
  enter: 4.6,
  loop: 4.0,
  exit: 4.0,
  edgeIn: 0.07,
  sitSide: 0.3,
  headIn: 0.62,
  tilt: 0.14,
  enterMarks: [0, 0.36, 0.62, 1],
  exitMarks: [0, 0.38, 0.64, 1],
  cutMarks: [0, 0.5, 0.76, 1],
  breath: 4.0,
  frontAt: 0.35,
  headroom: 0.14,
};

type Geo = { edge: { x: number; y: number; heading: number }; long: { x: number; y: number }; lie: { x: number; y: number; heading: number } };

function geo(ctx: Ctx): Geo {
  const s = spotOf(ctx);
  const [x0, , x1] = s.box;
  const east = s.stand.x > (x0 + x1) / 2;
  const edgeX = east ? x1 - SLEEP.edgeIn : x0 + SLEEP.edgeIn;
  const heading = s.poseLook;
  const lie = { x: s.pose.x + Math.sin(heading) * SLEEP.headroom, y: s.pose.y + Math.cos(heading) * SLEEP.headroom, heading };
  const edgeY = s.pose.y + SLEEP.sitSide * Math.cos(heading + Math.PI);
  return { edge: { x: edgeX, y: edgeY, heading: east ? Math.PI / 2 : -Math.PI / 2 }, long: { x: edgeX - (east ? 0.12 : -0.12), y: edgeY }, lie };
}

function edgeSeat(g: Geo, t: number): Frame {
  return seated({ x: g.edge.x, y: g.edge.y, heading: g.edge.heading, height: MATTRESS_TOP }, t);
}

function longSit(g: Geo, t: number): Frame {
  const p = seatBody(MATTRESS_TOP);
  nudge(p, "shin.L", -Math.PI / 2 + 0.06);
  nudge(p, "shin.R", -Math.PI / 2 + 0.06);
  nudge(p, "foot.L", -0.5);
  nudge(p, "foot.R", -0.5);
  nudge(p, "spine", -0.08);
  const f = stand(pt(g.long.x, g.long.y), g.lie.heading, t, 0, p);
  f.feet = {};
  const hip = MATTRESS_TOP + 0.08;
  reachTo(f, "L", near(f, -0.2, 0.12, hip + 0.04), 1, { elbow: [1, -0.4, -0.6] });
  reachTo(f, "R", near(f, 0.2, 0.12, hip + 0.04), 1, { elbow: [-1, -0.4, -0.6] });
  return f;
}

function asleep(g: Geo, t: number): Frame {
  const f = lying(g.lie.x, g.lie.y, g.lie.heading, MATTRESS_TOP, t);
  nudge(f.body, "hips", SLEEP.tilt);
  const breath = Math.sin((t / SLEEP.breath) * Math.PI * 2);
  nudge(f.body, "chest", -0.025 * breath);
  const top = MATTRESS_TOP + 0.24 + 0.012 * breath;
  reachTo(f, "L", near(f, -0.07, -0.22, top), 1, { elbow: [1, 0.4, 0], wrist: [0.4, 0, 0] });
  reachTo(f, "R", near(f, 0.07, -0.28, top + 0.01), 1, { elbow: [-1, 0.4, 0], wrist: [0.4, 0, 0] });
  return f;
}

function sleepFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const g = geo(ctx);
  if (phase === "loop") return asleep(g, t);
  const st = stand(s.stand, s.look, t);
  const seat = { x: g.edge.x, y: g.edge.y, heading: g.edge.heading, height: MATTRESS_TOP };
  if (phase === "enter") {
    const q = seg(t / SLEEP.enter, SLEEP.enterMarks);
    if (q.i === 0) return sitPhase(st, seat, q.k, t);
    if (q.i === 1) return swing(edgeSeat(g, t), longSit(g, t), q.k);
    return blend(longSit(g, t), asleep(g, t), smooth(q.k));
  }
  if (info.cut) {
    const k = t / SLEEP.exit;
    const q = seg(k, SLEEP.cutMarks);
    const from = info.from ?? asleep(g, 0);
    const end = sitPhase(st, seat, SLEEP.frontAt, t);
    const f = q.i === 0 ? swing(info.from ?? asleep(g, t), longSit(g, t), q.k) : q.i === 1 ? swing(longSit(g, t), edgeSeat(g, t), q.k) : sitPhase(st, seat, 1 - q.k * (1 - SLEEP.frontAt), t);
    return glide(f, from, end, k);
  }
  const q = seg(t / SLEEP.exit, SLEEP.exitMarks);
  if (q.i === 0) return blend(asleep(g, t), longSit(g, t), smooth(q.k));
  if (q.i === 1) return swing(longSit(g, t), edgeSeat(g, t), q.k);
  return sitPhase(st, seat, 1 - q.k, t);
}

function swing(a: Frame, b: Frame, k: number): Frame {
  return blend(a, b, smooth(clamp01(k)));
}

const sleep: MoveDef = {
  id: "sleep",
  group: "activity",
  item: "bed",
  held: null,
  enter: SLEEP.enter,
  loop: SLEEP.loop,
  exit: SLEEP.exit,
  facing: "pose",
  exitBlend: 0.2,
  allow: [{ body: /.*/, part: /^bed\.(mattress|duvet|throw|pillow)$/ }],
  frame: (ctx, phase, t, info) => {
    const f = sleepFrame(ctx, phase, t, info);
    const k = zzzAt(phase, t);
    if (k > 0) f.marks = [{ kind: "zzz", k }];
    return f;
  },
};

export function zzzStrength(st: FxState): number {
  if (st.move !== "sleep" || !st.actor) return 0;
  return zzzAt(st.phase, st.t);
}

export function zzzAt(phase: Phase | "idle", t: number): number {
  if (phase === "loop") return 1;
  if (phase === "enter") return smooth((t / SLEEP.enter - 0.85) / 0.15);
  if (phase === "exit") return 1 - smooth(t / SLEEP.exit / 0.25);
  return 0;
}

export const BED_KITS: Kit[] = [{ kind: "bed", moves: [sleep] }];
