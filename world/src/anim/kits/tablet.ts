// The engram's tablet outside the house (TABLET.md; the server's body/tablet.rs): the `tablet` move lays the tablet
// over the play it holds (a paused activity, drawn still where the server held it) or over the engram standing, and
// the `tablet_seat.*` moves sit the engram at a station seat to play a board game on it.
import { blend, type Frame } from "../frame";
import { IN_PLACE } from "../ekb";
import { playAt } from "../play";
import { smooth } from "../sequence";
import { standing } from "./kit";
import { deskFrame } from "./seat";
import { kafePlan } from "./kafe/table";
import { chairSit } from "./kamp/seat";
import { BAR_SEAT_EXIT, seatGeo } from "./barsokak/guest";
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

/// The play under the tablet, drawn still at the moment the server held it (or the engram standing where it is; a
/// lap stands where it was held).
export function baseOf(ctx: Ctx, t: number, up = 1): Frame {
  const held = ctx.tablet?.held;
  if (held) {
    const f = playAt({ ...held.play, stop: null }, held.at).frame;
    // A lap comes to a stand from its stride as the tablet comes out, and back into it as it goes away.
    return ctx.tablet?.standing ? blend(f, standing(f.x, f.y, f.heading, t), smooth(Math.min(1, Math.max(0, up)))) : f;
  }
  return standing(ctx.origin.x, ctx.origin.y, ctx.origin.heading, t);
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
  const base = baseOf(ctx, local, up);
  if (!ctx.tablet?.setDown) return base;
  if (phase === "enter" && t < pre) return setDown(base, t / SET_DOWN.span);
  if (phase === "exit" && t > X) return setDown(base, 1 - (t - X) / SET_DOWN.span);
  return setDown(base, 1);
}

function local(phase: Phase, t: number, info: Info, m: { enter: number; loop: number }): number {
  return phase === "loop" ? m.enter + info.cycle * m.loop + t : phase === "exit" ? m.enter + info.cycle * m.loop + (info.stopped?.t ?? 0) + t : t;
}

function withScreen(ctx: Ctx, base: Frame, k: number, t: number): Frame {
  const board = !!ctx.board?.view;
  const screen = screenAt(ctx.tablet, board, t - (ctx.tablet?.since ?? 0));
  const f = holdTablet(base, { k, t, screen: screen.state, typing: ctx.tablet?.tool === TYPING });
  if (screen.kind === "game") f.held.push(...boardOnScreen(base, ctx.board, Math.min(1, k * 2)));
  return f;
}

const EASE_SWIM = 0.6;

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
  return k > 0 ? withScreen(ctx, under, k, now) : under;
}

const varied = new Map<string, MoveDef>();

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
  spans: { set_down: SET_DOWN.span, pick_up: SET_DOWN.span, climb: SWIM_OUT.climb },
  // The move timed for its variant: a set-down first and a pick-up after, or a swim to an edge and a climb.
  vary(key: string): MoveDef {
    let m = varied.get(key);
    if (!m) {
      const pre = key === "set_down" ? SET_DOWN.span : key.startsWith("swim:") ? Number(key.slice(5)) / 1000 + SWIM_OUT.climb : 0;
      m = { ...TABLET, enter: TABLET_TIMES.enter + pre, exit: TABLET_TIMES.exit + pre };
      varied.set(key, m);
    }
    return m;
  },
  frame: tabletFrame,
};

type SeatBase = { item: string; enter: number; exit: number; frame(s: Spot, phase: Phase, t: number, info: Info): Frame };

// How each station seat is sat on, from the seat's own kit: the café's and the restaurant's chairs as the café's
// guests sit, the camp's chair, a bar stool as the bar's guests mount it.
const SEATS: SeatBase[] = [
  ...["cafe_table", "restoran_table"].map(
    (item): SeatBase => ({
      item,
      enter: 3.4,
      exit: 3,
      frame: (s, phase, t, info) => deskFrame(s, kafePlan(s), phase, t, 3.4, 3, info, (f) => f),
    }),
  ),
  {
    item: "kamp_chair",
    enter: 3.2,
    exit: 3.2,
    frame: (s, phase, t) => chairSit(s, phase === "enter" ? t / 3.2 : phase === "exit" ? 1 - t / 3.2 : 1, t),
  },
  {
    item: "bar_stool",
    enter: SEAT_BAR.mount,
    exit: BAR_SEAT_EXIT,
    frame: (s, phase, t) => {
      const g = seatGeo(s, "counter");
      if (phase === "enter") return mounted(g, t, t / SEAT_BAR.mount);
      if (phase === "exit") return dismounted(g, t, t / BAR_SEAT_EXIT);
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

function seatMove(item: string, enter: number, exit: number, base: (ctx: Ctx, phase: Phase, t: number, info: Info) => Frame): MoveDef {
  const m: MoveDef = {
    id: `${SEAT_MOVE}.${item}`,
    group: "idle_time",
    item,
    held: "tablet",
    enter,
    loop: TABLET_TIMES.loop,
    exit,
    facing: "free",
    frame(ctx, phase, t, info) {
      const at = local(phase, t, info, m);
      const now = (ctx.started ?? 0) + at;
      const f = base(ctx, phase, t, info);
      const k = phase === "enter" ? 0 : phase === "exit" ? 1 - smooth(Math.min(1, t / SEAT_HOLD)) : smooth(Math.min(1, (info.cycle * m.loop + t) / SEAT_HOLD));
      return k > 0 ? withScreen(ctx, f, k, now) : f;
    },
  };
  return m;
}

let benches: MoveDef[] | null = null;

/// The bench moves, made once the moves they sit with exist (the registry's other kits).
export function benchMoves(byId: (id: string) => MoveDef): MoveDef[] {
  benches ??= BENCHES.map(([item, id]) => {
    const b = byId(id);
    return seatMove(item, b.enter, b.exit, (ctx, phase, t, info) => (phase === "loop" ? b.frame({ ...ctx, move: id }, "loop", 0, info) : b.frame({ ...ctx, move: id }, phase, t, info)));
  });
  return benches;
}

export const SEAT_MOVES: MoveDef[] = SEATS.map((s) => seatMove(s.item, s.enter, s.exit, (ctx, phase, t, info) => s.frame(ctx.spot!, phase, t, info)));

export const KITS: Kit[] = [{ kind: "tablet", moves: [TABLET, ...SEAT_MOVES] }];

/// Adds the bench moves to the tablet's kit, from the registry's other kits (kits/index.ts).
export function addBenches(kits: Kit[]): void {
  const all = kits.flatMap((k) => k.moves);
  addEdges(all);
  const own = kits.find((k) => k.kind === "tablet");
  if (!own || own.moves.some((m) => m.id.startsWith(`${SEAT_MOVE}.park_bench`))) return;
  own.moves.push(...benchMoves((id) => all.find((m) => m.id === id)!));
}
