import type { Vec3 } from "../../../character/pose";
import { BAR } from "../../../items/bar";
import { DRINKS, type Drink } from "../../../items/drinks";
import { along as alongOf, toCam } from "../private/util";
import { rightOf } from "../../../layout";
import { blend, type Frame, type Held } from "../../frame";
import { BAR_ALLOW, barLeft, dismounted, drinkKind, glassHold, inHandHeld, mix, mounted, onStool, putAt, sipping } from "../bar/moves";
import { BAR_MOVE, type BarGeo } from "../bar/common";
import { nudge } from "../../stance";
import { spotOf } from "../kit";
import { sm } from "../salon/common";
import { clamp01 as clamp, fadeHeld, lookTo, reachTo, smooth, stand, step } from "../private/util";
import type { Allow, Ctx, Info, MoveDef, Phase, Spot } from "../types";
import { SEAT_BAR, STREET_BAR, counterMove, tableMove } from "./plan";
import { stoolTimes, tableTimes, type BarTimes } from "./times";

// The guest's side of a bar order at Kafe sokak: mount a stool at the counter or at a high table with the house bar's
// mount, wait while the bartender makes the drink in view (and the waiter brings it to a high table), take the glass
// that is set down in front of the guest, then sip with the house bar's sip. The glass stays where it was put down
// when the guest leaves; the bartender or the waiter clears it afterwards (station/barsokak).

export type BarSeat = "counter" | "table";

const geos = new Map<string, BarGeo>();

// A seat as the house bar's moves see it: the stool, the side the guest faces, where it comes from and where the
// glass stands (on the counter or the high table, ahead of the guest and to its right, at the counter's height).
export function seatGeo(s: Spot, at: BarSeat): BarGeo {
  const key = `${s.id}:${at}`;
  const hit = geos.get(key);
  if (hit && hit.s === s) return hit;
  const front = s.poseLook;
  const G = at === "counter" ? SEAT_BAR.counter : SEAT_BAR.table;
  // At the counter the guest sits turned a little towards the camera, as at the house bar (its face stays in view);
  // the glass then stands in front of its drinking shoulder. At a high table it faces the table and the camera.
  const heading = at === "counter" ? toCam(front, BAR_MOVE.swivel) : front;
  const shoulder = alongOf(s.pose, heading, BAR_MOVE.shoulder.ahead, BAR_MOVE.shoulder.side);
  const side = at === "counter" ? (shoulder.x - s.pose.x) * rightOf(front).x + (shoulder.y - s.pose.y) * rightOf(front).y : G.right;
  const p = alongOf(s.pose, front, G.forward, side);
  const zero = (): Vec3 => [0, 0, 0];
  const g: BarGeo = {
    s,
    H: BAR.counterH,
    station: zero,
    under: zero,
    counter: () => ({ p: s.stand, heading: front }),
    slot: (index: number, kind: string) => ({ at: zero(), root: { p: s.stand, heading: front }, index, kind }),
    seat: { x: s.pose.x, y: s.pose.y, heading, height: BAR.stool.seat, feet: BAR_MOVE.feet.fwd },
    front,
    aside: s.stand,
    guest: [p.x, BAR.counterH + BAR_MOVE.rest.lift, p.y],
    path: [],
    shelf: null,
  };
  geos.set(key, g);
  return g;
}

// The glass standing in front of the guest, turned with the seat (its world yaw is the seat's facing), so the
// bartender's, the waiter's and the guest's copies of it always stand alike.
export function glassAt(d: Drink, g: BarGeo, level: number, heading: number, opacity = 1): Held {
  return { kind: drinkKind(d, level), hand: null, opacity, at: g.guest, rot: [0, g.seat.heading - heading, 0] };
}

// Seated and empty-handed: a slow look round the bar, then towards the glass as it comes.
function waiting(g: BarGeo, T: BarTimes, t: number): Frame {
  const f = onStool(g, t);
  const L = SEAT_BAR.look;
  const sway = Math.sin((t / L.period) * Math.PI * 2) * L.around;
  const idle = alongOf({ x: g.seat.x, y: g.seat.y }, g.front + sway, 2, 0);
  const toward = sm(t, T.arrive - 1.6, T.arrive - 0.8) * (1 - sm(t, T.handed, T.handed + 0.6));
  const p: Vec3 = [idle.x + (g.guest[0] - idle.x) * toward, L.up + (g.guest[1] + 0.2 - L.up) * toward, idle.y + (g.guest[2] - idle.y) * toward];
  lookTo(f, p, 0.5 * sm(t, SEAT_BAR.mount, SEAT_BAR.mount + 0.8));
  return f;
}

function served(T: BarTimes, info: Info): boolean {
  const st = info.stopped;
  return !st || st.phase !== "enter" || st.t >= T.set;
}

function enterFrame(g: BarGeo, d: Drink, T: BarTimes, t: number): Frame {
  if (t < SEAT_BAR.mount) {
    const f = mounted(g, t, t / SEAT_BAR.mount);
    f.held = [];
    return f;
  }
  const f = waiting(g, T, t);
  if (t < T.set) return f;
  if (t < T.handed) {
    f.held = [glassAt(d, g, 1, f.heading, sm(t, T.set, T.set + SEAT_BAR.show))].filter((h) => h.opacity > 0.001);
    return f;
  }
  // The hand goes to the glass (the house bar's rest grip) and the body settles into the sip's first pose.
  const q = clamp((t - T.handed) / (T.enter - T.handed));
  const out = blend(f, sipping(g, d, 0), smooth(q));
  out.held = [glassAt(d, g, 1, out.heading)];
  return out;
}

function exitFrame(g: BarGeo, d: Drink, T: BarTimes, t: number, info: Info): Frame {
  const M = BAR_MOVE;
  const st = info.stopped;
  const seatedNow = !st || st.phase !== "enter" || st.t >= SEAT_BAR.mount * 0.5;
  if (info.cut && !seatedNow) {
    // Still mounting: back off the stool to the stand; nothing was served yet.
    const from = info.from ?? mounted(g, 0, 0);
    const f = step(from, stand(g.aside, g.front, t), clamp(t / (M.place + M.rise)));
    f.held = [];
    return f;
  }
  const has = served(T, info);
  const inHand = !st || st.phase === "loop" || st.t >= T.handed;
  const left = barLeft(st, info.cycle);
  const down = glassAt(d, g, left, 0);
  const yaw = g.seat.heading;
  if (info.cut) {
    // Cut while seated: the house bar's cut. The body eases off the stool from wherever it was, and the hand puts the
    // glass straight down where it stands and lets go; the glass stays there.
    const k = clamp(t / BAR_SEAT_EXIT);
    const base = dismounted(g, t, k);
    const from = info.from ?? sipping(g, d, 0);
    const f = k < M.cutSettle ? blend(from, base, smooth(k / M.cutSettle)) : base;
    nudge(f.body, "spine", M.reachLean * Math.sin(Math.PI * clamp(k / 0.8)));
    const h = from.hands.R;
    let hand: Vec3 | null = null;
    if (h && h.w > 1e-3) {
      const a: Vec3 = [h.p[0], h.p[1] + (from.rootY ?? 0), h.p[2]];
      hand = mix(a, putAt(g, d), k / M.cutPut[0]);
      reachTo(f, "R", hand, 1 - smooth(clamp((k - M.cutPut[0]) / (M.cutPut[1] - M.cutPut[0]))), { elbow: h.elbow ?? M.elbowR });
    }
    if (!has) f.held = [];
    else if (inHand && hand && k < M.cutPut[0]) f.held = [inHandHeld(f, d, glassHold(f, d, hand), left)];
    else f.held = [{ ...down, kind: drinkKind(d, inHand ? left : 1), rot: [0, yaw - f.heading, 0] }];
    return f;
  }
  if (t < M.place) {
    const k = t / M.place;
    const base = blend(info.from ?? sipping(g, d, 0), onStool(g, t), smooth(Math.min(1, k * 2)));
    // The house bar's lean into the counter as the glass goes down.
    nudge(base.body, "spine", M.reachLean * Math.sin(Math.PI * clamp(k / 0.9)));
    if (!has) {
      base.held = [];
      return base;
    }
    if (!inHand) {
      base.held = [glassAt(d, g, 1, base.heading)];
      return base;
    }
    const fromHand = info.from?.hands.R ? ([info.from.hands.R.p[0], info.from.hands.R.p[1] + (info.from.rootY ?? 0), info.from.hands.R.p[2]] as Vec3) : putAt(g, d);
    const lap = onStool(g, t).hands.R!;
    const p = k < 0.7 ? mix(fromHand, putAt(g, d), k / 0.6) : mix(putAt(g, d), lap.p, (k - 0.7) / 0.3);
    const e = clamp((k - 0.7) / 0.3);
    reachTo(base, "R", p, 1, { elbow: mix(M.elbowR, lap.elbow ?? M.elbowR, e), wrist: mix([0, 0, 0], lap.wrist ?? [0, 0, 0], e) });
    base.held = [k < 0.7 ? inHandHeld(base, d, glassHold(base, d, p), left) : { ...down, rot: [0, yaw - base.heading, 0] }];
    return base;
  }
  const f = dismounted(g, t, (t - M.place) / M.rise);
  f.held = has ? [{ ...down, kind: drinkKind(d, inHand ? left : 1), rot: [0, yaw - f.heading, 0] }] : [];
  return f;
}

export const BAR_SEAT_EXIT = BAR_MOVE.place + BAR_MOVE.rise;

const TABLE_ALLOW: Allow[] = [
  { body: /^(hand|forearm)\.[LR]$/, part: /^bartable\.(top|edge)$/ },
  { body: /^(hips|thigh\.[LR]|shin\.[LR])$/, part: /^barstool\.(seat|ring|column)$/ },
  { body: /^(foot|shin)\.[LR]$/, part: /^barstool\.(ring|base)$/ },
];

function moveOf(id: string, item: string, d: Drink, at: BarSeat, T: BarTimes): MoveDef {
  const faded = fadeHeld((ctx: Ctx, phase: Phase, t: number, info: Info) => {
    const g = seatGeo(spotOf(ctx), at);
    if (phase === "loop") return sipping(g, d, t, info.cycle);
    return exitFrame(g, d, T, t, info);
  });
  return {
    id,
    group: "activity",
    item,
    held: drinkKind(d),
    enter: T.enter,
    loop: BAR_MOVE.loopMarks[BAR_MOVE.loopMarks.length - 1],
    exit: BAR_SEAT_EXIT,
    facing: "free",
    exitBlend: 0.1,
    // A second drink at the same seat is handed over seated, as at the café's tables.
    seated: SEAT_BAR.mount,
    allow: at === "counter" ? BAR_ALLOW : TABLE_ALLOW,
    // The glass's level steps down a sip at a time: the house bar's cross-fade between levels (fadeHeld) while the
    // guest sips and puts it down; in the enter the glass fades in on its own as it is set down.
    frame: (ctx: Ctx, phase: Phase, t: number, info: Info) => (phase === "enter" ? enterFrame(seatGeo(spotOf(ctx), at), d, T, t) : faded(ctx, phase, t, info)),
  };
}

export const BAR_COUNTER_MOVES: MoveDef[] = DRINKS.map((d) => moveOf(counterMove(d), STREET_BAR.stool, d, "counter", stoolTimes(d)));

export const BAR_TABLE_MOVES: MoveDef[] = DRINKS.map((d) => moveOf(tableMove(d), STREET_BAR.table, d, "table", tableTimes(d)));
