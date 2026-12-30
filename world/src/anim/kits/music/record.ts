import type { Vec3 } from "../../../character/pose";
import { buildDisc, deckTop, RECORD_SHELF, sleeveAt } from "../../../items/music-room";
import { house } from "../../../house";
import { forwardOf, type Point } from "../../../layout";
import { blend, dirToWorld, type Frame, type Held } from "../../frame";
import { copiesOf, walkRoute } from "../../spots";
import { nudge } from "../../stance";
import { add3, body, easedWalk, held, lerp3, pathOf, standing, walkSeconds, type Seat } from "../kit";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase, Spot } from "../types";
import { ahead, bow, crouchTo, grip, pivot, seatedOn, seg, show, sitDown, sm, standAt, standUp, stepTrack } from "../salon/common";

const shelfSpot = () => copiesOf("record_shelf")[0];
const chairSpot = () => copiesOf("listening_chair")[0];

export const SLEEVE = "record_sleeve";

const EASE = 2.0;
function standOf(kind: string): Point {
  const i = house.items.find((h) => h.item === kind);
  return i ? { x: i.stand[0], y: i.stand[1] } : { x: 0, y: 0 };
}

const WALK = walkSeconds(walkRoute(standOf("record_shelf"), standOf("listening_chair"))) * EASE;

export const NEEDLE = 3.6;

export const RECORD = {
  pick: 4.4,
  turn: 0.5,
  walk: WALK,
  sit: 2.6,
  loop: 4.8,
  rise: 2.0,
  back: 3.0,
  step: 0.12,
  near: 0.04,
  lean: 0.9,
  crouch: 0.6,
  lift: 0.05,
  grasp: 0.1,
  side: { pick: 0.12, deck: -0.32 },
  t: {
    reach: [0.25, 0.85] as [number, number],
    lift: [0.95, 1.6] as [number, number],
    over: [1.6, 2.2] as [number, number],
    slide: [2.2, 2.7] as [number, number],
    disc: 2.55,
    arm: [2.75, NEEDLE] as [number, number],
    hold: [NEEDLE, 4.2] as [number, number],
    shift: [1.5, 2.1] as [number, number],
    home: [3.75, 4.3] as [number, number],
  },
  r: { lift: [0.05, 0.6] as [number, number], take: 0.6, stow: [0.95, 1.6] as [number, number], push: [1.6, 2.4] as [number, number], back: [2.4, 3.0] as [number, number] },
  carry: { up: 1.0, out: 0.3 },
  lap: { up: 0.26, out: 0.34, tilt: 0.75, half: 0.15 },
  seat: { forward: 0.08, height: 0.43, feet: 0.5, front: 0.5, sit: 0.62 },
  nod: { beat: 0.6, head: 0.07, sway: 0.025, tap: 0.025 },
  armTurn: [0.0, 0.8] as [number, number],
  spin: 2.4,
};

export const RECORD_ENTER = RECORD.pick + RECORD.turn + RECORD.walk + RECORD.sit;
export const RECORD_EXIT = RECORD.rise + RECORD.turn + RECORD.walk + RECORD.back;

function size(s: Spot) {
  return { w: s.place.w, d: s.place.d };
}

function pickPoint(s: Spot): Vec3 {
  const P = RECORD_SHELF.pick;
  const [x, floor] = sleeveAt(size(s), P.col, P.row, P.at);
  return s.model(x, floor + RECORD_SHELF.sleeve.size / 2, 0);
}

function grabPoint(s: Spot): Vec3 {
  const P = RECORD_SHELF.pick;
  const [x, floor] = sleeveAt(size(s), P.col, P.row, P.at);
  return s.model(x, floor + RECORD_SHELF.sleeve.size - 0.01, RECORD_SHELF.sleeve.size / 2 - 0.02);
}

function platterPoint(s: Spot, up = 0): Vec3 {
  const Q = RECORD_SHELF.platter;
  return s.model(RECORD_SHELF.deck.x + Q.x, deckTop() + Q.h + Q.mat + up, Q.z);
}

export function armTip(swing: number): [number, number] {
  const A = RECORD_SHELF.arm;
  const a = A.rest + (A.play - A.rest) * swing;
  return [RECORD_SHELF.deck.x + A.x + Math.sin(a) * (A.len + 0.012), A.z + Math.cos(a) * (A.len + 0.012)];
}

function armPoint(s: Spot, swing: number): Vec3 {
  const [x, z] = armTip(swing);
  return s.model(x, deckTop() + RECORD_SHELF.arm.h + 0.025, z);
}

export function swingAt(t: number): number {
  return sm(t, RECORD.t.arm[0] + 0.25, RECORD.t.arm[1]);
}

function carryPoint(f: Frame): Vec3 {
  return body(f, [0, RECORD.carry.up + f.body.hips[1], RECORD.carry.out]);
}

function sleeveHeld(at: Vec3, yaw: number, tilt: number, opacity = 1): Held {
  return held(SLEEVE, null, opacity, { at, rot: [tilt, yaw, 0] });
}

function twoHands(f: Frame, c: Vec3, half: number, w = 1): void {
  f.hands.L = grip(add3(c, dirToWorld(f.heading, [half, -0.02, 0])), { w, elbow: [0.8, -0.9, -0.2], wrist: [0, 0, -0.3] });
  f.hands.R = grip(add3(c, dirToWorld(f.heading, [-half, -0.02, 0])), { w, elbow: [-0.8, -0.8, -0.2], wrist: [0, 0, 0.3] });
}

function shuffle(s: Spot, fwd: Track, aside: Track, t: number): Frame {
  const p = ahead(s.pose, s.poseLook, fwd.d, aside.d);
  const f = standing(p.x, p.y, s.poseLook, t);
  const q = Math.max(fwd.moving > 0 && fwd.moving < 1 ? fwd.moving : 0, aside.moving > 0 && aside.moving < 1 ? aside.moving : 0);
  if (q <= 0 || q >= 1) return f;
  const lift = Math.sin(q * Math.PI * 2);
  const foot = f.feet[lift > 0 ? "L" : "R"];
  if (foot) foot.p = [foot.p[0], foot.p[1] + RECORD.lift * Math.abs(lift), foot.p[2]];
  return f;
}

type Track = { d: number; moving: number; back: number };

function atShelf(s: Spot, t: number): Frame {
  const T = RECORD.t;
  const S = RECORD.side;
  const f = shuffle(s, stepTrack(t, [[0.05, 0.45, RECORD.near], [T.shift[0], T.shift[1], RECORD.step], [T.home[0], T.home[1], 0]]), stepTrack(t, [[0.05, 0.45, S.pick], [T.shift[0], T.shift[1], S.deck], [T.home[0], T.home[1], 0]]), t);
  crouchTo(f, RECORD.crouch * (sm(t, T.reach[0] - 0.1, T.reach[1]) - sm(t, T.lift[0] + 0.25, T.lift[1] + 0.1)));
  return bow(f, RECORD.lean * (sm(t, T.reach[0], T.reach[1]) - sm(t, T.lift[0], T.lift[1]) * 0.7 + sm(t, T.over[0], T.over[1]) * 0.4 - sm(t, T.arm[1], T.hold[1]) * 0.7));
}

function side(f: Frame, c: Vec3, sx: number): Vec3 {
  return add3(c, dirToWorld(f.heading, [sx * RECORD.lap.half, -0.02, 0]));
}

function top(c: Vec3, f?: Frame, edge = 0): Vec3 {
  const S = RECORD_SHELF.sleeve;
  const p = add3(c, [0, S.size / 2 - 0.02, 0]);
  return f && edge > 0 ? add3(p, dirToWorld(f.heading, [0, 0, -(S.size / 2 - 0.02) * edge])) : p;
}

const R_ARM = { elbow: [-0.8, -0.8, -0.2] as Vec3, wrist: [0, 0, 0.3] as Vec3 };
const L_ARM = { elbow: [0.8, -0.9, -0.2] as Vec3, wrist: [0, 0, -0.3] as Vec3 };

function pickStage(s: Spot, t: number): Frame {
  const T = RECORD.t;
  const f = atShelf(s, t);
  const grab = grabPoint(s);
  const restR = body(f, [-0.2, 0.9 + f.body.hips[1], 0.06]);
  const restL = body(f, [0.2, 0.9 + f.body.hips[1], 0.06]);
  const carry = add3(carryPoint(f), [0, -0.06, 0]);
  const plat = platterPoint(s, 0.18);
  if (t < T.lift[0]) {
    f.hands.R = grip(lerp3(restR, grab, sm(t, T.reach[0], T.reach[1])), R_ARM);
    f.look = { p: pickPoint(s), w: 0.7 };
    if (t >= T.reach[1]) f.held = [sleeveHeld(pickPoint(s), Math.PI / 2, 0, sm(t, T.reach[1], T.reach[1] + RECORD.grasp))];
    return f;
  }
  if (t < T.over[0]) {
    const k = sm(t, T.lift[0], T.lift[1]);
    const out = lerp3(pickPoint(s), carry, k);
    const up: Vec3 = [out[0], out[1] + 0.12 * Math.sin(Math.PI * k), out[2]];
    f.hands.R = grip(lerp3(grab, top(up, f, 1 - k), sm(t, T.lift[0], T.lift[0] + 0.2)), R_ARM);
    f.held = [sleeveHeld(up, (Math.PI / 2) * (1 - k), 0)];
    f.look = { p: up, w: 0.6 };
    return f;
  }
  if (t < T.arm[0]) {
    const k = sm(t, T.over[0], T.over[1]);
    const c = lerp3(carry, plat, k);
    const tilt = -1.1 * sm(t, T.slide[0], T.slide[1]);
    const j = sm(t, T.over[0], T.over[0] + 0.4);
    f.hands.R = grip(lerp3(top(c), side(f, c, -1), j), R_ARM);
    f.hands.L = grip(lerp3(restL, side(f, c, 1), j), { ...L_ARM, w: j });
    f.held = [sleeveHeld(c, 0, tilt)];
    f.look = { p: platterPoint(s), w: 0.8 };
    return f;
  }
  const away = add3(carryPoint(f), dirToWorld(f.heading, [0.04, 0.0, -0.06]));
  const c = lerp3(plat, away, sm(t, T.arm[0], T.arm[0] + 0.4));
  const tilt = -1.1 * (1 - sm(t, T.arm[0], T.arm[0] + 0.4));
  const arm = armPoint(s, swingAt(t));
  const back = sm(t, T.hold[0], T.hold[1]);
  const hold = lerp3(c, carryPoint(f), back);
  const r = back > 0 ? lerp3(arm, side(f, hold, -1), back) : lerp3(side(f, plat, -1), arm, sm(t, T.arm[0], T.arm[1] - 0.3));
  f.hands.R = grip(r, R_ARM);
  f.hands.L = grip(side(f, hold, 1), L_ARM);
  f.held = [sleeveHeld(hold, 0, tilt)];
  f.look = { p: arm, w: 0.7 * (1 - back) };
  return f;
}

function carrying(f: Frame): Frame {
  const c = carryPoint(f);
  twoHands(f, c, RECORD.lap.half);
  f.held = [sleeveHeld(c, 0, 0)];
  return f;
}

function route(back: boolean) {
  return back ? walkRoute(chairSpot().stand, shelfSpot().stand) : walkRoute(shelfSpot().stand, chairSpot().stand);
}

function turnStage(t: number, back: boolean): Frame {
  const from = back ? chairSpot() : shelfSpot();
  const a = pathOf(route(back));
  const h0 = Math.atan2(a.points[1].x - a.points[0].x, a.points[1].y - a.points[0].y);
  return carrying(pivot(standAt(from.stand, from.look, t), from.look, h0, t / RECORD.turn));
}

function walkStage(q: number, t: number, back: boolean): Frame {
  return carrying(easedWalk(pathOf(route(back)), q, RECORD.walk, t, back ? shelfSpot().look : chairSpot().look));
}

export function listenSeat(): Seat {
  const s = chairSpot();
  const f = forwardOf(s.poseLook);
  const S = RECORD.seat;
  return { x: s.pose.x + f.x * S.forward, y: s.pose.y + f.y * S.forward, heading: s.poseLook, height: S.height, feet: S.feet };
}

function lapPoint(f: Frame): Vec3 {
  const L = RECORD.lap;
  return body(f, [0, RECORD.seat.height + L.up + 0.124, L.out]);
}

function listening(t: number): Frame {
  const N = RECORD.nod;
  const f = seatedOn(listenSeat(), t, 0, RECORD.seat.feet);
  const beat = (t / N.beat) * Math.PI * 2;
  nudge(f.body, "spine", -0.06);
  nudge(f.body, "head", 0.22 + N.head * Math.max(0, Math.sin(beat)));
  f.body.joints.chest[2] += N.sway * Math.sin(beat / 2);
  const c = lapPoint(f);
  twoHands(f, c, RECORD.lap.half);
  const foot = f.feet.R;
  if (foot) foot.p = [foot.p[0], foot.p[1] + N.tap * Math.max(0, Math.sin(beat)), foot.p[2]];
  f.held = [sleeveHeld(c, 0, RECORD.lap.tilt)];
  f.look = { p: c, w: 0.6 };
  return f;
}

function sitStage(q: number, t: number): Frame {
  const chair = chairSpot();
  const stand = standAt(chair.stand, chair.look, t);
  const seat = listenSeat();
  const S = RECORD.seat;
  if (q < S.sit) {
    const f = sitDown(stand, seat, q / S.sit, t, S.front);
    return carrying(f);
  }
  const k = sm((q - S.sit) / (1 - S.sit), 0, 1);
  const top = listening(0);
  const f = blend(carrying(seatedOn(seat, t, 0, S.feet)), top, k);
  const c = lerp3(carryPoint(seatedOn(seat, t, 0, S.feet)), lapPoint(top), k);
  twoHands(f, c, RECORD.lap.half);
  f.held = [sleeveHeld(c, 0, RECORD.lap.tilt * k)];
  return f;
}

function riseStage(k: number, t: number, from: number): Frame {
  const chair = chairSpot();
  const f = standUp(standAt(chair.stand, chair.look, t), listenSeat(), k, t, RECORD.seat.front);
  const b = sm(k, 0, RECORD.seat.sit * 0.6);
  const N = RECORD.nod;
  const beat = (from / N.beat) * Math.PI * 2;
  nudge(f.body, "spine", -0.06 * (1 - b));
  nudge(f.body, "head", (0.22 + N.head * Math.max(0, Math.sin(beat))) * (1 - b));
  f.body.joints.chest[2] += N.sway * Math.sin(beat / 2) * (1 - b);
  const c = lerp3(lapPoint(f), carryPoint(f), b);
  twoHands(f, c, RECORD.lap.half);
  f.held = [sleeveHeld(c, 0, RECORD.lap.tilt * (1 - b))];
  return f;
}

function stowStage(s: Spot, t: number): Frame {
  const R = RECORD.r;
  const S = RECORD.side;
  const f = shuffle(s, stepTrack(t, [[0, 0.4, RECORD.step], [R.stow[0], R.stow[0] + 0.55, RECORD.near], [R.back[0], R.back[1], 0]]), stepTrack(t, [[0, 0.4, S.deck], [R.stow[0], R.stow[0] + 0.55, S.pick], [R.back[0], R.back[1], 0]]), t);
  crouchTo(f, RECORD.crouch * (sm(t, R.stow[0] + 0.1, R.push[0] + 0.1) - sm(t, R.push[1], R.back[1])));
  bow(f, RECORD.lean * (sm(t, 0, 0.5) * 0.4 + sm(t, R.stow[0], R.push[0]) * 0.6 - sm(t, R.back[0], R.back[1])));
  const plat = platterPoint(s, 0.18);
  const carry = carryPoint(f);
  const restR = body(f, [-0.2, 0.9 + f.body.hips[1], 0.06]);
  const restL = body(f, [0.2, 0.9 + f.body.hips[1], 0.06]);
  if (t < R.stow[0]) {
    const k = sm(t, R.lift[0], R.lift[1]);
    const c = lerp3(carry, plat, k);
    twoHands(f, c, RECORD.lap.half);
    f.held = [sleeveHeld(c, 0, -1.1 * sm(t, R.lift[1] - 0.1, R.stow[0]))];
    f.look = { p: platterPoint(s), w: 0.8 };
    return f;
  }
  const front = add3(pickPoint(s), dirToWorld(f.heading, [0, 0.1, -0.22]));
  if (t < R.push[0]) {
    const k = sm(t, R.stow[0], R.stow[1]);
    const c = lerp3(plat, front, k);
    const j = sm(t, R.stow[0], R.stow[0] + 0.35);
    f.hands.R = grip(lerp3(side(f, c, -1), top(c, f, k), j), R_ARM);
    f.hands.L = grip(lerp3(side(f, c, 1), restL, j), { ...L_ARM, w: 1 - j });
    f.held = [sleeveHeld(c, (Math.PI / 2) * k, -1.1 * (1 - sm(t, R.stow[0], R.stow[0] + 0.3)))];
    f.look = { p: pickPoint(s), w: 0.7 };
    return f;
  }
  const k = sm(t, R.push[0], R.push[1]);
  const c = lerp3(front, pickPoint(s), k);
  const done = sm(t, R.back[0], R.back[1]);
  f.hands.R = grip(lerp3(top(c, f, 1), restR, done), { ...R_ARM, w: 1 - done });
  if (t < R.back[0] + RECORD.grasp) f.held = [sleeveHeld(c, Math.PI / 2, 0, 1 - sm(t, R.back[0], R.back[0] + RECORD.grasp))];
  f.look = { p: pickPoint(s), w: 0.7 * (1 - done) };
  return f;
}

function keep(from: Frame | null, k: number): Held[] {
  return (from?.held ?? []).map((h) => ({ ...h, opacity: h.opacity * (1 - sm(k, 0, 0.6)) })).filter((h) => h.opacity > 0.001);
}

const TO_CHAIR = RECORD.pick + RECORD.turn + RECORD.walk;

function recordFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const shelf = ctx.stops[0] ?? shelfSpot();
  const R = RECORD;
  if (phase === "loop") return listening(t);
  if (phase === "enter") {
    if (t < R.pick) return pickStage(shelf, t);
    if (t < R.pick + R.turn) return turnStage(t - R.pick, false);
    if (t < TO_CHAIR) return walkStage((t - R.pick - R.turn) / R.walk, t, false);
    return sitStage((t - TO_CHAIR) / R.sit, t);
  }
  const st = info.stopped;
  if (info.cut) {
    const sitting = !st || st.phase !== "enter" || st.t >= TO_CHAIR;
    if (!sitting) {
      const from = info.from;
      const f = standAt(from ? { x: from.x, y: from.y } : shelf.stand, from ? from.heading : shelf.look, t);
      const k = sm(t / RECORD_EXIT, 0, 1);
      for (const hand of ["L", "R"] as const) {
        const h = from?.hands[hand];
        if (h) f.hands[hand] = grip(h.p, { w: h.w * (1 - k), elbow: h.elbow ?? (hand === "L" ? L_ARM.elbow : R_ARM.elbow), wrist: h.wrist ?? [0, 0, 0] });
      }
      f.held = keep(from, k);
      return f;
    }
    const q = st && st.phase === "enter" ? (st.t - TO_CHAIR) / R.sit : 1;
    const k = seg(t, 0, RECORD_EXIT);
    const lift = q < R.seat.sit ? 1 - (q / R.seat.sit) * (1 - k) : k;
    const f = q < R.seat.sit ? carrying(standUp(standAt(chairSpot().stand, chairSpot().look, t), listenSeat(), lift, t, R.seat.front)) : riseStage(lift, t, st && st.phase === "loop" ? st.t : 0);
    f.held = keep(f, sm(t, RECORD_EXIT * 0.4, RECORD_EXIT));
    return f;
  }
  if (t < R.rise) return riseStage(t / R.rise, t, R.loop);
  if (t < R.rise + R.turn) return turnStage(t - R.rise, true);
  if (t < R.rise + R.turn + R.walk) return walkStage((t - R.rise - R.turn) / R.walk, t, true);
  return stowStage(shelf, t - R.rise - R.turn - R.walk);
}

export const recordMove: MoveDef = {
  id: "listen_music.record_shelf",
  group: "idle_time",
  item: "record_shelf",
  held: SLEEVE,
  enter: RECORD_ENTER,
  loop: RECORD.loop,
  exit: RECORD_EXIT,
  stops: ["record_shelf", "listening_chair", "record_shelf"],
  facing: "free",
  exitBlend: 0.12,
  allow: [
    { body: /^(hips|thigh\.[LR])$/, part: /^listenchair\.(seat|arm|base)$/ },
    { body: /^shin\.[LR]$/, part: /^listenchair\.(seat|base)$/ },
    { body: /^(hand|forearm)\.R$/, part: /^(shelf\.(pick|sleeve|side|top|board)|turntable\.(tonearm|arm|head|weight|pivot))/ },
  ],
  frame: recordFrame,
};

export function playing(st: Pick<FxState, "move" | "phase" | "t" | "cut">): number {
  if (st.move !== recordMove.id) return 0;
  if (st.phase === "enter") return st.t >= NEEDLE ? 1 : 0;
  if (st.phase === "loop") return 1;
  return 0;
}

export function discShown(st: Pick<FxState, "move" | "phase" | "t" | "cut">): number {
  if (st.move !== recordMove.id) return 0;
  if (st.phase === "enter") return st.t >= RECORD.t.disc ? 1 : 0;
  if (st.phase === "loop") return 1;
  if (st.phase === "exit") {
    if (st.cut) return 1 - sm(st.t, RECORD_EXIT * 0.4, RECORD_EXIT);
    return st.t < RECORD.rise + RECORD.turn + RECORD.walk + RECORD.r.take ? 1 : 0;
  }
  return 0;
}

export function pickedOut(st: Pick<FxState, "move" | "phase" | "t" | "cut">): boolean {
  if (st.move !== recordMove.id) return false;
  if (st.phase === "enter") return st.t >= RECORD.t.reach[1];
  if (st.phase === "loop") return true;
  if (st.phase === "exit") return st.cut || st.t < RECORD.rise + RECORD.turn + RECORD.walk + RECORD.r.back[0];
  return false;
}

export function recordFx(live: Live) {
  const arm = live.part("turntable.tonearm");
  const spinners = [...live.parts("turntable.platter"), ...live.parts("turntable.mat")];
  const pick = live.part("shelf.pick");
  const disc = buildDisc();
  disc.name = "fx.record";
  const Q = RECORD_SHELF.platter;
  disc.position.set(RECORD_SHELF.deck.x + Q.x, deckTop() + Q.h + Q.mat, Q.z);
  live.overlay.add(disc);
  const A = RECORD_SHELF.arm;
  const rest = arm ? arm.position.y : 0;
  let angle = 0;
  let last = 0;
  return (st: FxState) => {
    const play = playing(st);
    const shown = discShown(st);
    const dt = Math.min(0.1, Math.max(0, st.time - last));
    last = st.time;
    if (play > 0) angle += dt * RECORD.spin;
    else angle = 0;
    for (const s of spinners) s.rotation.y = angle;
    disc.rotation.y = angle;
    show(disc, shown > 0.001, shown);
    const swing = st.move === recordMove.id ? (st.phase === "enter" ? swingAt(st.t) : st.phase === "loop" ? 1 : 1 - sm(st.t, RECORD.armTurn[0], RECORD.armTurn[1])) : 0;
    if (arm) {
      arm.rotation.y = A.rest + (A.play - A.rest) * swing;
      arm.position.y = rest - A.drop * (play > 0 ? 1 : 0);
    }
    if (pick) pick.visible = !pickedOut(st);
  };
}

export const RECORD_KIT: Kit = { kind: "record_shelf", moves: [recordMove], fx: recordFx };

