// The engram's tablet outside the house (TABLET.md; the server's body/tablet.rs): the `tablet` move lays the tablet
// over the play it holds (a paused activity, drawn still where the server held it) or over the engram standing, and
// the `tablet_seat.*` moves sit the engram at a station seat to play a board game on it.
import type { Frame } from "../frame";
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
import { boardOnScreen, screenAt, TYPING } from "./tablet/screens";
import type { Ctx, Info, Kit, MoveDef, Phase, Spot } from "./types";
import "../../fx/props/tablet";

export const TABLET_MOVE = "tablet";
export const SEAT_MOVE = "tablet_seat";
export const TABLET_TIMES = { enter: 0.7, loop: 3, exit: 0.7 };
// How long the tablet takes to come out at a seat once the engram sits, and to go away before it stands.
const SEAT_HOLD = 0.7;

/// The play under the tablet, drawn still at the moment the server held it (or the engram standing where it is).
export function baseOf(ctx: Ctx, t: number): Frame {
  const held = ctx.tablet?.held;
  if (held) return playAt({ ...held.play, stop: null }, held.at).frame;
  return standing(ctx.origin.x, ctx.origin.y, ctx.origin.heading, t);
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

export const TABLET: MoveDef = {
  id: TABLET_MOVE,
  group: "tool",
  item: IN_PLACE,
  held: "tablet",
  enter: TABLET_TIMES.enter,
  loop: TABLET_TIMES.loop,
  exit: TABLET_TIMES.exit,
  facing: "free",
  frame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
    const k = phase === "enter" ? t / TABLET_TIMES.enter : phase === "exit" ? 1 - t / TABLET_TIMES.exit : 1;
    const at = local(phase, t, info, TABLET_TIMES);
    const now = (ctx.started ?? 0) + at;
    return withScreen(ctx, baseOf(ctx, at), k, now);
  },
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
  const own = kits.find((k) => k.kind === "tablet");
  if (!own || own.moves.some((m) => m.id.startsWith(`${SEAT_MOVE}.park_bench`))) return;
  own.moves.push(...benchMoves((id) => all.find((m) => m.id === id)!));
}
