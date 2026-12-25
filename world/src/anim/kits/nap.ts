import type { Vec3 } from "../../character/pose";
import { blend, type Frame } from "../frame";
import { fk, jointPoint } from "../ik";
import { nudge } from "../stance";
import { swivelSeat, windowSeat, NAP_WINDOW } from "./corridor/seats";
import { body, bump, clamp01, lerp3, mark, ramp, seated, smooth, spotOf, type Seat } from "./kit";
import { curled, swing } from "./private/room";
import { sitDown, standAt, standUp } from "./salon/common";
import { HANDHELD, handheld, LOUNGE, lounge, loungePose, seatAt, SPIN, spin } from "./salon/seating";
import { NAP, napSpans, baseExitTime, baseStop, earlyStop, type Spans } from "./naptime";
import { EXIT_BLEND } from "../play";
import type { Allow, Ctx, Info, Kit, MoveDef, Phase } from "./types";

type NapSeat = {
  id: string;
  item: string;
  base: Spans;
  blend: number;
  ease?: number;
  face?: number;
  facing: MoveDef["facing"];
  allow: Allow[];
  enter(ctx: Ctx, t: number, info: Info): Frame;
  exit(ctx: Ctx, t: number, info: Info): Frame;
  rest(ctx: Ctx): Frame;
  doze(ctx: Ctx, t: number): Frame;
};

const LEANS = /^(spine|chest|neck|head|upperArm\.[LR])$/;

function wave(t: number): number {
  return Math.sin((t / NAP.loop) * Math.PI * 2);
}

function breathe(f: Frame, t: number): Frame {
  const b = wave(t);
  const B = NAP.breath;
  nudge(f.body, "spine", -B.spine * b);
  nudge(f.body, "chest", -B.chest * b);
  nudge(f.body, "head", B.head * b);
  return f;
}

function nod(f: Frame): Frame {
  nudge(f.body, "head", NAP.tilt.pitch, 0, NAP.tilt.roll);
  return f;
}

function recline(f: Frame): Frame {
  const R = NAP.recline;
  nudge(f.body, "hips", R.hips);
  nudge(f.body, "spine", R.spine);
  nudge(f.body, "chest", R.chest);
  nudge(f.body, "neck", R.neck);
  nudge(f.body, "head", R.head);
  return f;
}

function headAt(f: Frame, local: Vec3): Vec3 {
  const p = jointPoint(fk(f.body), "head", local);
  return body(f, [p.x, p.y, p.z]);
}

function chestAt(f: Frame, local: Vec3): Vec3 {
  const p = jointPoint(fk(f.body), "chest", local);
  return body(f, [p.x, p.y, p.z]);
}

function asleep(f: Frame, lids: number, z: number): Frame {
  f.lids = clamp01(lids);
  f.marks = z > 0.001 ? [mark("doze", z * NAP.doze.k)] : [];
  return f;
}

function stretch(f: Frame, k: number, cut: boolean): Frame {
  const S = NAP.stretch;
  const w = bump(k, S.span[0], S.span[1], 0.15);
  if (w <= 0) return f;
  nudge(f.body, "chest", -S.arch * w);
  nudge(f.body, "head", -S.arch * w);
  if (cut) return f;
  for (const side of ["L", "R"] as const) {
    const h = f.hands[side];
    if (!h) continue;
    const x = side === "L" ? 1 : -1;
    const up = chestAt(f, [x * S.side, S.up, S.ahead]);
    f.hands[side] = { ...h, p: lerp3(h.p, up, w), elbow: lerp3(h.elbow ?? [x, -1, -0.3], [x, 0.4, 0], w), wrist: lerp3(h.wrist ?? [0, 0, 0], [0, 0, 0], w) };
  }
  return f;
}

function napFrame(n: NapSeat) {
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    if (phase === "loop") return asleep(n.doze(ctx, t), 1, 1);
    if (phase === "enter") {
      if (t < n.base.enter) return asleep(n.enter(ctx, t, info), 0, 0);
      const k = clamp01((t - n.base.enter) / NAP.settle);
      return asleep(blend(n.rest(ctx), n.doze(ctx, 0), smooth(k)), ramp(k, ...NAP.lids.close), ramp(k, ...NAP.doze.enter));
    }
    const st = info.stopped;
    const early = earlyStop(n.base, st);
    const mapped: Info = { ...info, stopped: baseStop(n.base, st), from: early ? info.from : n.rest(ctx) };
    const slept = early ? 0 : st && st.phase === "enter" ? smooth(clamp01((st.t - n.base.enter) / NAP.settle)) : 1;
    const lying = blend(n.rest(ctx), n.doze(ctx, 0), slept);
    if (info.cut) {
      const span = NAP.wake + n.base.exit;
      const q = t / span;
      const start = early && info.from ? info.from : lying;
      const bt = n.base.exit * (1 - Math.pow(1 - q, n.ease ?? 1));
      const f = stretch(blend(start, n.exit(ctx, bt, mapped), smooth(Math.min(1, q / n.blend))), q / NAP.cut, true);
      return asleep(f, slept * (1 - ramp(q, ...NAP.lids.cut)), slept * (1 - ramp(q, ...NAP.doze.exit)));
    }
    const bt = baseExitTime(n.base, t, st, false);
    if (bt !== null) return asleep(n.exit(ctx, bt, mapped), 0, 0);
    const k = t / NAP.wake;
    const f = stretch(blend(lying, n.rest(ctx), smooth(k)), k, false);
    return asleep(f, slept * (1 - ramp(k, ...NAP.lids.open)), slept * (1 - ramp(k, ...NAP.doze.exit)));
  };
}

function napMove(n: NapSeat): MoveDef {
  const spans = napSpans(n.base);
  return {
    id: n.id,
    group: "idle_time",
    item: n.item,
    held: null,
    enter: spans.enter,
    loop: spans.loop,
    exit: spans.exit,
    facing: n.facing,
    face: n.face,
    exitBlend: NAP.exitBlend,
    allow: n.allow,
    frame: napFrame(n),
  };
}

const sofa: NapSeat = {
  id: "nap.sofa",
  item: "sofa",
  base: { enter: LOUNGE.enter, exit: LOUNGE.exit },
  blend: lounge.exitBlend ?? EXIT_BLEND,
  facing: "free",
  allow: lounge.allow ?? [],
  enter: (ctx, t, info) => lounge.frame(ctx, "enter", t, info),
  exit: (ctx, t, info) => lounge.frame(ctx, "exit", t, info),
  rest: (ctx) => loungePose(spotOf(ctx), 0),
  doze(ctx, t) {
    const f = nod(breathe(loungePose(spotOf(ctx), 0), t));
    for (const side of ["L", "R"] as const) {
      const h = f.hands[side];
      if (h) f.hands[side] = { ...h, p: headAt(f, [side === "L" ? 0.11 : -0.11, 0.13, -0.16]) };
    }
    return f;
  },
};

function chair(id: string, item: string, seatOf: (ctx: Ctx) => Seat, front: number, allow: Allow[]): NapSeat {
  return {
    id,
    item,
    base: { enter: NAP.sit, exit: NAP.rise },
    blend: EXIT_BLEND,
    facing: "item",
    allow,
    enter(ctx, t) {
      const s = spotOf(ctx);
      return sitDown(standAt(s.stand, s.look, t), seatOf(ctx), t / NAP.sit, t, front);
    },
    exit(ctx, t, info) {
      const s = spotOf(ctx);
      const st = info.stopped;
      const stand = standAt(s.stand, s.look, t);
      if (st && st.phase === "enter" && st.t < NAP.sit) return sitDown(stand, seatOf(ctx), (st.t / NAP.sit) * (1 - t / NAP.rise), t, front);
      return standUp(stand, seatOf(ctx), t / NAP.rise, t, front);
    },
    rest: (ctx) => seated(seatOf(ctx), 0),
    doze: (ctx, t) => nod(breathe(recline(seated(seatOf(ctx), 0)), t)),
  };
}

const armchair = chair("nap.armchair", "armchair", (ctx) => seatAt(spotOf(ctx), HANDHELD.seat, HANDHELD.height, HANDHELD.rest), HANDHELD.front, [
  ...(handheld.allow ?? []),
  { body: LEANS, part: /^armchair\.(back|backcushion|pillow|arm)$/ },
]);

const swivel = chair("nap.swivel_chair", "swivel_chair", (ctx) => seatAt(spotOf(ctx), SPIN.forward, SPIN.seat), SPIN.front, [
  ...(spin.allow ?? []),
  { body: LEANS, part: /^swivel\.(back|backpad|arms|armpad)$/ },
]);

const hanging: NapSeat = {
  id: "nap.hanging_chair",
  item: "hanging_chair",
  base: { enter: swing.enter, exit: swing.exit },
  blend: swing.exitBlend ?? EXIT_BLEND,
  ease: NAP.ease.hanging,
  face: swing.face,
  facing: "pose",
  allow: swing.allow ?? [],
  enter: (ctx, t, info) => swing.frame(ctx, "enter", t, info),
  exit: (ctx, t, info) => swing.frame(ctx, "exit", t, info),
  rest: (ctx) => curled(ctx, 0, 0),
  doze: (ctx, t) => nod(breathe(curled(ctx, 0, 0), t)),
};

const window: NapSeat = {
  id: NAP_WINDOW,
  item: "window_seat",
  base: { enter: windowSeat.enter, exit: windowSeat.exit },
  blend: windowSeat.exitBlend ?? EXIT_BLEND,
  face: windowSeat.face,
  facing: "item",
  allow: [...(windowSeat.allow ?? []), { body: LEANS, part: /^seat\.(back|backcushion|arm)$/ }],
  enter: (ctx, t, info) => windowSeat.frame(ctx, "enter", t, info),
  exit: (ctx, t, info) => windowSeat.frame(ctx, "exit", t, info),
  rest: (ctx) => seated(swivelSeat(spotOf(ctx), 0), 0),
  doze: (ctx, t) => nod(breathe(recline(seated(swivelSeat(spotOf(ctx), 0), 0)), t)),
};

export const NAP_SEATS = [sofa, armchair, swivel, hanging, window];

export const NAP_MOVES: MoveDef[] = NAP_SEATS.map(napMove);

export const KITS: Kit[] = [{ kind: "nap", moves: NAP_MOVES }];
