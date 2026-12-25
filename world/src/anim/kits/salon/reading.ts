import type { Vec3 } from "../../../character/pose";
import { house } from "../../../house";
import { MATTRESS_TOP, NIGHTSTAND_H } from "../../../items/private/bedroom";
import { forwardOf, type Point } from "../../../layout";
import { blend, dirToWorld, type Frame } from "../../frame";
import { add3, body, bump, held, lerp3, spotOf, type Seat } from "../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase } from "../types";
import { BOOK, closing, kindsIn, lookIn, turnPage } from "./book";
import { bow, crouchTo, fadeIn, grip, own, pivot, seg, show, sitDown, sm, standAt, standUp } from "./common";
import { frontCarry, openFrom, READ, READ_BLEND, seatedHold, seatedRead, sitCarry, upright } from "./multistop";

export const BED_READ = {
  turn: 0.6,
  take: 1.8,
  sit: 2.0,
  open: 0.8,
  loop: 4.0,
  close: 0.6,
  rise: 1.8,
  t: { reach: [0.2, 0.75], lift: [0.9, 1.5], step: [0.05, 0.5], back: [1.4, 1.8] } as Record<string, [number, number]>,
  step: 0.0,
  lean: 0.6,
  rest: 0.5,
  lift: 0.052,
  overhang: 0.06,
  turnAt: 0.2,
  top: 0.06,
  side: 0.22,
  ahead: 0.14,
  flip: [2.4, 3.6] as [number, number],
  crouch: 0.85,
};

export const BED_ENTER = BED_READ.turn + BED_READ.take + BED_READ.turn + BED_READ.sit + BED_READ.open;
export const BED_EXIT = BED_READ.close + BED_READ.rise + BED_READ.turn + BED_READ.take + BED_READ.turn;

type BedGeo = { stand: Point; look: number; seat: Seat; stand2: number; table: Vec3; face: number };

const geos = new Map<string, BedGeo>();

function bedGeo(ctx: Ctx): BedGeo {
  const s = spotOf(ctx);
  const hit = geos.get(s.id);
  if (hit) return hit;
  const alt = s.alt!;
  const box = house.obstacles
    .filter((o) => o.name === "komodin")
    .map((o) => o.box)
    .reduce((a, b) => (Math.hypot((b[0] + b[2]) / 2 - alt.stand.x, (b[1] + b[3]) / 2 - alt.stand.y) < Math.hypot((a[0] + a[2]) / 2 - alt.stand.x, (a[1] + a[3]) / 2 - alt.stand.y) ? b : a));
  const inset = BED_READ.top;
  const near = { x: Math.min(Math.max(alt.stand.x, box[0] + inset), box[2] - inset), y: Math.min(Math.max(alt.stand.y, box[1] + inset), box[3] - inset) };
  const face = Math.atan2(near.x - alt.stand.x, near.y - alt.stand.y);
  const g: BedGeo = {
    stand: alt.stand,
    look: alt.look,
    seat: { x: alt.pose.x, y: alt.pose.y, heading: alt.look, height: MATTRESS_TOP, feet: BED_READ.rest },
    stand2: Math.hypot(alt.stand.x - alt.pose.x, alt.stand.y - alt.pose.y),
    table: [near.x, NIGHTSTAND_H + BED_READ.lift, near.y],
    face,
  };
  geos.set(s.id, g);
  return g;
}

function takeStage(ctx: Ctx, g: BedGeo, t: number, reverse: boolean): Frame {
  const T = BED_READ.t;
  const k = reverse ? BED_READ.take - t : t;
  const toward = forwardOf(g.face);
  const d = BED_READ.step * (sm(k, T.step[0], T.step[1]) - sm(k, T.back[0], T.back[1]));
  const f = standAt({ x: g.stand.x + toward.x * d, y: g.stand.y + toward.y * d }, g.face, t);
  const dip = bump(k, T.reach[0], T.lift[1], 0.5);
  const feet = f.feet;
  crouchTo(f, BED_READ.crouch * dip);
  f.feet = feet;
  bow(f, BED_READ.lean * dip);
  const grab = add3(g.table, [0, 0.03, 0]);
  const reach = sm(k, T.reach[0], T.reach[1]);
  const lift = sm(k, T.lift[0], T.lift[1]);
  const carry = frontCarry(standAt(g.stand, g.face, t));
  const p = k >= T.reach[1] ? lerp3(grab, carry, lift) : lerp3(body(f, [-0.2, 0.9 + f.body.hips[1], 0.06]), grab, reach);
  f.hands.R = grip(p, { w: 1, elbow: [-0.8, -0.8, -0.2], wrist: [0.4 * lift - 0.5 * (1 - lift) * reach, 0, 0] });
  f.look = { p: g.table, w: 0.7 * (1 - lift) };
  const o = fadeIn(k, T.reach[1]);
  const look = lookIn(ctx);
  const back = look.size.w / 2 - BED_READ.overhang;
  const lying = add3(g.table, [-toward.x * back, look.size.t / 2, -toward.y * back]);
  const turn = sm(lift, BED_READ.turnAt, 1);
  if (o > 0.001) f.held = [held(kindsIn(ctx).book, null, o, { at: lerp3(lying, upright(ctx, carry), lift), rot: [0, (Math.PI / 2) * turn, (Math.PI / 2) * (1 - turn)] })];
  return f;
}

function bedTurn(ctx: Ctx, g: BedGeo, t: number, k: number, from: number, to: number): Frame {
  return sitCarry(ctx, pivot(standAt(g.stand, from, t), from, to, k), 1);
}

function bedRead(ctx: Ctx, g: BedGeo, t: number, open: number): Frame {
  return seatedRead(ctx, g.seat, t, open, BED_READ.rest);
}

function bedSit(ctx: Ctx, g: BedGeo, q: number, t: number): Frame {
  const stand = standAt(g.stand, g.look, t);
  const sit = q * (BED_READ.sit + BED_READ.open);
  if (sit < BED_READ.sit) return sitCarry(ctx, sitDown(stand, g.seat, sit / BED_READ.sit, t, g.stand2), 1);
  const k = (sit - BED_READ.sit) / BED_READ.open;
  const top = bedRead(ctx, g, t, sm(k, 0.6, 1));
  const from = sitCarry(ctx, sitDown(stand, g.seat, 1, t, g.stand2), 1);
  const f = blend(from, top, sm(k, 0, 0.6));
  if (k >= 0.6) return f;
  const to = seatedHold(ctx, top, g.seat);
  const hb = sm(k, 0.05, 0.6);
  const start = from.hands.R?.p ?? to;
  const p = lerp3(start, add3(to, dirToWorld(top.heading, [-0.02, -0.01, 0])), hb);
  f.hands.R = grip(p, { elbow: [-0.8, -1, -0.3], wrist: [-0.7 * hb, 0, 0.4 * hb] });
  f.held = [held(kindsIn(ctx).book, null, 1, { at: lerp3(upright(ctx, start), to, hb), rot: openFrom(hb) })];
  return f;
}

export function bedside(seated: Frame): Vec3 {
  const p = body(seated, [-BED_READ.side, MATTRESS_TOP, BED_READ.ahead]);
  return [p[0], MATTRESS_TOP, p[2]];
}

function bedFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = bedGeo(ctx);
  const R = BED_READ;
  const seatedAt = R.turn + R.take;
  if (phase === "loop") {
    const f = bedRead(ctx, g, t, 1);
    return turnPage(f, ctx, seatedHold(ctx, f, g.seat), t, R.flip);
  }
  if (phase === "enter") {
    if (t < R.turn) {
      const f = pivot(standAt(g.stand, g.look, t), g.look, g.face, t / R.turn);
      return f;
    }
    if (t < seatedAt) return takeStage(ctx, g, t - R.turn, false);
    if (t < seatedAt + R.turn) return bedTurn(ctx, g, t, (t - seatedAt) / R.turn, g.face, g.look);
    return bedSit(ctx, g, (t - seatedAt - R.turn) / (R.sit + R.open), t);
  }
  const st = info.stopped;
  const stand = standAt(g.stand, g.look, t);
  if (info.cut) {
    const k = t / BED_EXIT;
    const sitting = !st || st.phase !== "enter" || st.t >= seatedAt + R.turn + R.sit;
    if (!sitting) {
      const from = info.from;
      const down = !!st && st.phase === "enter" && st.t >= seatedAt + R.turn;
      const h0 = from ? from.heading : g.look;
      const f = down ? standUp(stand, g.seat, k, t, g.stand2) : pivot(standAt(g.stand, h0, t), h0, g.look, sm(k, 0, 0.6));
      f.held = (from?.held ?? []).map((h) => held(h.kind, "R", h.opacity * (1 - sm(k, 0, 0.6)), { rot: h.rot })).filter((h) => h.opacity > 0.001);
      return f;
    }
    const pose = bedRead(ctx, g, 0, 1);
    const side = bedside(pose);
    const f = closing(standUp(stand, g.seat, seg(k, BOOK.cut.rise, 1), t, g.stand2), ctx, seatedHold(ctx, pose, g.seat), pose.heading, k, side);
    return f;
  }
  if (t < R.close) return bedRead(ctx, g, t, 1 - sm(t, 0, R.close));
  if (t < R.close + R.rise) {
    const k = (t - R.close) / R.rise;
    const f = sitCarry(ctx, standUp(stand, g.seat, k, t, g.stand2), 1);
    return f;
  }
  const a = R.close + R.rise;
  if (t < a + R.turn) return bedTurn(ctx, g, t, (t - a) / R.turn, g.look, g.face);
  if (t < a + R.turn + R.take) return takeStage(ctx, g, t - a - R.turn, true);
  return pivot(standAt(g.stand, g.face, t), g.face, g.look, (t - a - R.turn - R.take) / R.turn);
}

export const readBed: MoveDef = {
  id: "read.bed",
  exitBlend: READ_BLEND,
  group: "idle_time",
  item: "bed",
  held: "book",
  enter: BED_ENTER,
  loop: BED_READ.loop,
  exit: BED_EXIT,
  stops: ["bed.alt"],
  facing: "free",
  startAt: (s) => ({ x: s.alt!.stand.x, y: s.alt!.stand.y, heading: s.alt!.look }),
  allow: [
    { body: /^(hips|thigh\.[LR])$/, part: /^bed\.(mattress|duvet|quilt|frame|base)/ },
    { body: /^(hand|forearm)\.R$/, part: /^komodin\./ },
  ],
  frame: bedFrame,
};

export const READING_MOVES: MoveDef[] = [readBed];

export function readFx(live: Live) {
  const stack = live.parts("shelf.stack");
  const top = stack[stack.length - 1] ?? null;
  if (top) own([top]);
  return (st: FxState) => {
    if (!top) return;
    const R = READ;
    const active = st.move === "read" && st.phase !== "idle";
    let o = 1;
    if (active && st.phase === "enter") o = 1 - fadeIn(st.t, R.t.reach[1]);
    else if (active && st.phase === "loop") o = 0;
    else if (active && st.phase === "exit" && st.cut) o = sm(st.k, 0.7, 1);
    else if (active && st.phase === "exit") o = 1 - fadeIn(R.pull - (st.t - R.rise - R.turn - R.walk), R.t.reach[1]);
    show(top, o > 0.01, o);
  };
}
