// The engram's tablet outside the house (TABLET.md; the server's body/tablet.rs): the `tablet` move lays the tablet
// over the play it holds (a paused activity, drawn still where the server held it) or over the engram standing, and
// the `tablet_seat.*` moves sit the engram at a station seat to play a board game on it.
import { blend, toRoot, toWorld, type Frame } from "../frame";
import { IN_PLACE } from "../ekb";
import { EXIT_BLEND, LAP_HALT, playAt } from "../play";
import { smooth } from "../sequence";
import { standing } from "./kit";
import { deskFrame } from "./seat";
import { kafePlan } from "./kafe/table";
import { DESK_SEAT } from "./kafe";
import { chairSit, lapLeft, lowered } from "./kamp/seat";
import { BAR_SEAT_EXIT, seatGeo } from "./barsokak/guest";
import { cutFrame, deskStop, seatedCut, tableRest } from "./kafe/guest";
import { dismounted, mounted, onStool } from "./bar/moves";
import { SEAT_BAR } from "./barsokak/plan";
import { holdTablet } from "./tablet/hold";
import { SET_DOWN, setDown } from "./tablet/setdown";
import { addEdges, SWIM_OUT, swimBase, swimHold, type SwimHold } from "./tablet/swim";
import { boardOnScreen, screenAt, TYPING } from "./tablet/screens";
import type { Ctx, Info, Kit, MoveDef, Phase, Spot } from "./types";
import "../../fx/props/tablet";

export const TABLET_MOVE = "tablet";
export const SEAT_MOVE = "tablet_seat";
export const TABLET_TIMES = { enter: 0.7, loop: 3, exit: 0.7 };
// How long the tablet takes to come out at a seat once the engram sits, and to go away before it stands.
const SEAT_HOLD = 0.7;
// How long a lap that braked under the tablet takes to settle from its stopped stride into a stand (s): its feet come
// together slowly enough that a sole on the ground never slides faster than a planted foot may.
const LAP_STAND = 1.2;

/// The play under the tablet, drawn still at the moment the server held it (or the engram standing where it is; a
/// lap stands where it was held).
export function baseOf(ctx: Ctx, t: number, up = 1, since: number | null = null): Frame {
  const held = ctx.tablet?.held;
  if (held) {
    // A lap held further on than the tablet's start (the server's LAP_HALT) brakes to it steadily from its pace: its
    // clock runs on, slowing to a stop at the hold, as its stride comes to a stand.
    const brake = ctx.tablet?.standing && ctx.tablet.start !== undefined ? 2 * (held.at - ctx.tablet.start) : 0;
    const s = since === null ? Infinity : since;
    const at = brake > 0 && s < brake ? ctx.tablet!.start! + s - (s * s) / (2 * brake) : held.at;
    const f = playAt({ ...held.play, stop: null }, at).frame;
    // A lap comes to a stand from its stride as the tablet comes out, and back into it as it goes away. Braking, its
    // own stride slows with its clock (its planted feet stay planted) and it stands once it has stopped.
    const k = brake > 0 && since !== null ? (s - brake) / LAP_STAND : up;
    if (!ctx.tablet?.standing) return f;
    const q = Math.min(1, Math.max(0, k));
    const stand = standing(f.x, f.y, f.heading, t);
    return brake > 0 ? stepped(f, stand, q) : blend(f, stand, smooth(q));
  }
  return standing(ctx.origin.x, ctx.origin.y, ctx.origin.heading, t);
}

// How high a foot lifts as it steps from a stopped stride into the stand, and back (m, at most).
const STEP_LIFT = 0.05;

/// A stopped stride `f` to the stand `g` at `k` (0 to 1) by steps: the body blends over, and each foot steps in turn
/// (the one off the ground first), lifted clear of the ground on its way, so a sole that is down never slides.
function stepped(f: Frame, g: Frame, k: number): Frame {
  const out = blend(f, g, smooth(k));
  const sides = (["L", "R"] as const).filter((side) => f.feet[side] && g.feet[side]);
  sides.sort((a, b) => f.feet[b]!.p[1] - f.feet[a]!.p[1]);
  const feet = { ...out.feet };
  sides.forEach((side, i) => {
    const a = f.feet[side]!;
    const b = g.feet[side]!;
    const u = smooth(Math.min(1, Math.max(0, 2 * k - i)));
    const far = Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]);
    const lift = Math.min(STEP_LIFT, far) * Math.sin(Math.PI * u);
    // The whole foot steps with its own `u` (its turn and its toe too, which turn the sole), not with the body.
    const mix = (x: number | undefined, y: number | undefined) => (x ?? 0) + ((y ?? 0) - (x ?? 0)) * u;
    feet[side] = {
      ...(u < 0.5 ? a : b),
      p: [a.p[0] + (b.p[0] - a.p[0]) * u, a.p[1] + (b.p[1] - a.p[1]) * u + lift, a.p[2] + (b.p[2] - a.p[2]) * u],
      knee: out.feet[side]?.knee,
      yaw: a.yaw === undefined && b.yaw === undefined ? undefined : mix(a.yaw, b.yaw),
      toe: a.toe === undefined && b.toe === undefined ? undefined : mix(a.toe, b.toe),
    };
  });
  return { ...out, feet };
}

/// The held swim's place, from the swim's own clock where it was held (on the edges table's half-second grid, as the
/// server reads it).
function swimOf(ctx: Ctx): SwimHold | null {
  const held = ctx.tablet?.held;
  if (!ctx.tablet?.swim || !held || !ctx.spot) return null;
  const pf = playAt({ ...held.play, stop: null }, held.at);
  const loopT = pf.phase === "loop" ? Math.floor(pf.t / SWIM_OUT.step) * SWIM_OUT.step : 0;
  return swimHold(ctx.spot, loopT);
}

/// What comes before the tablet's take-out and after its put-away: the set-down (and pick-up), or the swim to the
/// edge and the climb out (and back in).
function preOf(ctx: Ctx): number {
  if (ctx.tablet?.swim) return ctx.tablet.swim.seconds + SWIM_OUT.climb;
  return ctx.tablet?.setDown ? SET_DOWN.span : 0;
}

/// The body the tablet is held over at `t` of the move: before the take-out (setting down, swimming out), while out,
/// and after the put-away (picking up, getting back in).
function underAt(ctx: Ctx, phase: Phase, t: number, local: number): Frame {
  const swim = swimOf(ctx);
  const pre = preOf(ctx);
  const X = TABLET_TIMES.exit;
  if (swim) {
    // From the stroke it was held at, and back to it: the frozen swim eases into the swim out and from the swim back.
    const held = baseOf(ctx, local);
    if (phase === "enter" && t < pre) return easeFrom(held, swimBase(swim, "enter", t), t);
    if (phase === "exit" && t > X) return easeFrom(held, swimBase(swim, "exit", t - X), pre + X - t);
    return swimBase(swim, "loop", local);
  }
  const up = phase === "enter" ? (t - pre) / TABLET_TIMES.enter : phase === "exit" ? 1 - t / X : 1;
  const base = baseOf(ctx, local, up, phase === "exit" ? null : local);
  if (!ctx.tablet?.setDown) return base;
  if (phase === "enter" && t < pre) return setDown(base, t / SET_DOWN.span);
  if (phase === "exit" && t > X) return setDown(base, 1 - (t - X) / SET_DOWN.span);
  return setDown(base, 1);
}

function local(phase: Phase, t: number, info: Info, m: { enter: number; loop: number }): number {
  return phase === "loop" ? m.enter + info.cycle * m.loop + t : phase === "exit" ? m.enter + info.cycle * m.loop + (info.stopped?.t ?? 0) + t : t;
}

function withScreen(ctx: Ctx, base: Frame, k: number, t: number, held = false): Frame {
  const board = !!ctx.board?.view;
  const screen = screenAt(ctx.tablet, board, t - (ctx.tablet?.since ?? 0));
  const f = holdTablet(base, { k, t, screen: screen.state, typing: ctx.tablet?.tool === TYPING, held });
  if (screen.kind === "game") f.held.push(...boardOnScreen(base, ctx.board, Math.min(1, k * 2)));
  return f;
}

const EASE_SWIM = 0.6;
const LET_GO = 1e-4;

function easeFrom(held: Frame, f: Frame, t: number): Frame {
  return t < EASE_SWIM ? blend(held, f, smooth(Math.max(0, t) / EASE_SWIM)) : f;
}

function tabletFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const pre = preOf(ctx);
  const E = TABLET_TIMES.enter;
  const X = TABLET_TIMES.exit;
  const k = phase === "enter" ? (t - pre) / E : phase === "exit" ? 1 - t / X : 1;
  const at = local(phase, t, info, { enter: pre + E, loop: TABLET_TIMES.loop });
  const now = (ctx.started ?? 0) + at;
  const under = underAt(ctx, phase, t, at);
  // The put-away's last instant (k within float error of 0, as the play after it starts) has let go: no hands, so
  // the play after it is not blended from a weightless hand (the blend held it at its rest point at full weight).
  return k > LET_GO ? withScreen(ctx, under, k, now, true) : under;
}

const varied = new Map<string, MoveDef>();

// The exit's blend from the stop frame is over within the put-away: the tablet's exit starts on the hold the loop
// stopped on, so the blend has nothing to hide, and a hand the put-away hands back to the paused play (set down,
// swimming) is never blended from the hold after it let go of the tablet (the blend took that hand from its rest
// point at the default elbow, and the arm turned 40° in a frame).
function exitBlendOf(exit: number): number {
  return Math.min(EXIT_BLEND, (0.9 * TABLET_TIMES.exit) / exit);
}

export const TABLET: MoveDef = {
  id: TABLET_MOVE,
  group: "tool",
  item: IN_PLACE,
  held: "tablet",
  enter: TABLET_TIMES.enter,
  loop: TABLET_TIMES.loop,
  exit: TABLET_TIMES.exit,
  facing: "free",
  // The spans the server times the tablet by (body/tablet.rs): the set-down, the pick-up and the climb out of the pool.
  spans: { set_down: SET_DOWN.span, pick_up: SET_DOWN.span, climb: SWIM_OUT.climb, halt: LAP_HALT },
  // The move timed for its variant: a set-down first and a pick-up after, or a swim to an edge and a climb.
  vary(key: string): MoveDef {
    let m = varied.get(key);
    if (!m) {
      const pre = key === "set_down" ? SET_DOWN.span : key.startsWith("swim:") ? Number(key.slice(5)) / 1000 + SWIM_OUT.climb : 0;
      m = { ...TABLET, enter: TABLET_TIMES.enter + pre, exit: TABLET_TIMES.exit + pre, exitBlend: exitBlendOf(TABLET_TIMES.exit + pre) };
      varied.set(key, m);
    }
    return m;
  },
  frame: tabletFrame,
};

function campSit(chair: Spot, k: number, t: number): Frame {
  const f = chairSit(chair, k, t);
  const q = smooth(Math.min(1, Math.max(0, (lowered(k) - 0.25) / 0.75)));
  const w = smooth(Math.min(1, Math.max(0, (k - 0.4) / 0.2)));
  const left = lapLeft(f, q);
  const local = toRoot(f, left);
  const right = toWorld(f, [-local[0], local[1], local[2]]);
  f.hands.L = { p: left, w, elbow: [0.6, -1, -0.4] };
  f.hands.R = { p: right, w, elbow: [-0.6, -1, -0.4] };
  return f;
}

/// How far an enter got before the play was stopped (1 when it was stopped seated).
function sat(info: Info, enter: number): number {
  const st = info.stopped;
  return st && st.phase === "enter" ? Math.min(1, st.t / enter) : 1;
}

type SeatBase = { item: string; enter: number; exit: number; frame(s: Spot, phase: Phase, t: number, info: Info): Frame };

// How each station seat is sat on, from the seat's own kit: the café's and the restaurant's chairs as the café's
// guests sit, the camp's chair, a bar stool as the bar's guests mount it.
const SEATS: SeatBase[] = [
  ...["cafe_table", "restoran_table"].map(
    (item): SeatBase => ({
      item,
      enter: DESK_SEAT.enter,
      exit: DESK_SEAT.exit,
      // Its whole getting up even when cut (the move walks out): the desk's own unhurried rise, not its cut.
      // Getting up from the table as the café's own guests do once seated: back out of the table, aside, to the stand
      // (the desk's sideways rise would sweep the knees through a narrow table's leg).
      frame: (s, phase, t, info) =>
        phase === "exit" && seatedCut(true, info.stopped)
          ? cutFrame(s, kafePlan(s), Math.min(1, t / DESK_SEAT.exit), t)
          : deskFrame(s, kafePlan(s), phase, t, DESK_SEAT.enter, DESK_SEAT.exit, { ...info, cut: phase === "exit", stopped: deskStop(info.stopped) }, (f) => tableRest(f, s, kafePlan(s))),
    }),
  ),
  {
    item: "kamp_chair",
    enter: 3.2,
    exit: 3.2,
    // Up from as far down as it got: an enter stopped early gets up from there. The hands come in between the chair's
    // arms to the lap as the camp's own sitting does (kamp/drink.ts sitFrame).
    frame: (s, phase, t, info) => campSit(s, phase === "enter" ? t / 3.2 : phase === "exit" ? sat(info, 3.2) * (1 - t / 3.2) : 1, t),
  },
  {
    item: "bar_stool",
    enter: SEAT_BAR.mount,
    exit: BAR_SEAT_EXIT,
    frame: (s, phase, t, info) => {
      const g = seatGeo(s, "counter");
      if (phase === "enter") return mounted(g, t, t / SEAT_BAR.mount);
      if (phase === "exit") {
        const up = sat(info, SEAT_BAR.mount);
        return up < 1 ? mounted(g, t, up * (1 - t / BAR_SEAT_EXIT)) : dismounted(g, t, t / BAR_SEAT_EXIT);
      }
      return onStool(g, t);
    },
  },
];

// The benches, from the station's own sitting moves there (the park's bench, the gallery's benches, the beach's
// sunset bench): their sitting down and getting up, and their seated pose under the tablet.
const BENCHES: [string, string][] = [
  ["park_bench", "park_bench"],
  ["galeri_bench", "galeri_sit_bench"],
  ["galeri_pool_seat", "galeri_sit_pool"],
  ["plaj_sunset_bench", "plaj_sunset"],
];

function seatMove(item: string, enter: number, exit: number, base: (ctx: Ctx, phase: Phase, t: number, info: Info) => Frame, full = false): MoveDef {
  const m: MoveDef = {
    id: `${SEAT_MOVE}.${item}`,
    group: "idle_time",
    item,
    held: "tablet",
    enter,
    loop: TABLET_TIMES.loop,
    exit,
    facing: "free",
    // The camp chair's getting up is a real walk out of the seat (a cut's second fails the snaps gate), so it plays
    // in full also when cut; the café's and the restaurant's chairs and the bar's stool hold a cut (cinema.test.ts).
    // A bench gets up as the bench's own move does.
    walkOut: full,
    frame(ctx, phase, t, info) {
      const at = local(phase, t, info, m);
      const now = (ctx.started ?? 0) + at;
      // The seat's own move sees the frame it was stopped at without the tablet (which this move lays on itself).
      const from = info.from ? { ...info.from, held: info.from.held.filter((h) => !h.kind.startsWith("tablet")) } : null;
      const f = base(ctx, phase, t, { ...info, from });
      const out = (into: number) => smooth(Math.min(1, into / SEAT_HOLD));
      // Put away from as far out as it was when the play stopped (not out at all, stopped while sitting down), over
      // the whole exit when it is cut (a cut plays the exit's frames over its own shorter span, so the screen is away
      // by its end).
      const st = info.stopped;
      const was = !st || st.phase === "enter" ? (st ? 0 : 1) : out(info.cycle * m.loop + st.t);
      const k = phase === "enter" ? 0 : phase === "exit" ? was * (1 - smooth(Math.min(1, t / (info.cut ? m.exit : SEAT_HOLD)))) : out(info.cycle * m.loop + t);
      return k > 0 ? withScreen(ctx, f, k, now) : f;
    },
  };
  return m;
}

let benches: MoveDef[] | null = null;

// A seat's own move whose contacts (the chair's seat, the stool's ring, the table's edge) the tablet's seat move allows.
const SEAT_LIKE: Record<string, string> = { cafe_table: "kafe_drink.water", restoran_table: "restoran_drink.water", bar_stool: "barsokak_drink.beer", kamp_chair: "kamp_guitar" };

/// The bench moves, made once the moves they sit with exist (the registry's other kits).
export function benchMoves(byId: (id: string) => MoveDef): MoveDef[] {
  benches ??= BENCHES.map(([item, id]) => {
    const b = byId(id);
    const m = seatMove(item, b.enter, b.exit, (ctx, phase, t, info) => (phase === "loop" ? b.frame({ ...ctx, move: id }, "loop", 0, info) : b.frame({ ...ctx, move: id }, phase, t, info)));
    // The bench's own move's exit blend and the contacts it allows (sitting on its slats), as it gets up the same way.
    return Object.assign(m, { exitBlend: b.exitBlend, allow: b.allow, walkOut: b.walkOut });
  });
  for (const s of SEAT_MOVES) {
    const like = SEAT_LIKE[s.item!];
    const b = like ? byId(like) : null;
    if (b?.allow && !s.allow) s.allow = b.allow;
    if (b?.exitBlend !== undefined && s.exitBlend === undefined) s.exitBlend = b.exitBlend;
  }
  return benches;
}

// The seats whose getting up a cut's second cannot hold (measured: the camp chair's cut fails the snaps gate).
const FULL_EXIT = new Set(["kamp_chair"]);

export const SEAT_MOVES: MoveDef[] = SEATS.map((s) => seatMove(s.item, s.enter, s.exit, (ctx, phase, t, info) => s.frame(ctx.spot!, phase, t, info), FULL_EXIT.has(s.item)));

export const KITS: Kit[] = [{ kind: "tablet", moves: [TABLET, ...SEAT_MOVES] }];

/// Adds the bench moves to the tablet's kit, from the registry's other kits (kits/index.ts).
export function addBenches(kits: Kit[]): void {
  const all = kits.flatMap((k) => k.moves);
  addEdges(all);
  const own = kits.find((k) => k.kind === "tablet");
  if (!own || own.moves.some((m) => m.id.startsWith(`${SEAT_MOVE}.park_bench`))) return;
  own.moves.push(...benchMoves((id) => all.find((m) => m.id === id)!));
}
