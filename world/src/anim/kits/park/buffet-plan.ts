import { HOT, type Poured } from "../../../items/beverages";
import { SERVED, type Meal } from "../../../items/meals";
import { STAGE_WALK_MMS, paceOf, walkMs, type WalkSpec } from "../../paced";
import type { LegTime } from "../types";

// The park buffet's timeline, shared by the engram's moves (buffet.ts), the buffet robot (station/park/buffet.ts) and
// the tests. No scene or station imports, so both lazy chunks can use it.
//
// A buffet move runs on one clock that starts when the engram stands at the kiosk's stand (the server walked it
// there: the move's first stop):
//   0 .. ORDER               the engram steps up to the counter and orders
//   ORDER .. ready           the buffet robot makes the order at the prep line and sets it on the counter
//   ready .. leave           the engram takes it off the counter, steps back and turns to its way
//   leave .. + walk(v)       it walks to the picnic place or the bench at its own pace
//   then                     the place's own beats (spread the blanket and sit; or sit on the bench), a quiet pause
//                            that takes up whatever the walk did not use (the walk's budget is the longest way to any
//                            copy of the place), and the meal or the cup made ready
// The exit packs up, pauses, walks back with the same budget and sets the basket or the thermos on the counter; the
// robot then takes it back to its rack (station/park/buffet.ts, after the move).

export const PARK_PICNIC = "park_picnic.";
export const PARK_THERMOS = "park_thermos.";
export const KIOSK = "park_kiosk";
export const PICNIC = "park_picnic";
export const BENCH = "park_bench";

// The hot drinks a thermos is filled with (items/park-menu.ts says which and why).
import { THERMOS_DRINKS } from "../../../items/park-menu";
export { THERMOS_DRINKS };

export const THERMOS_BEVERAGES: Poured[] = THERMOS_DRINKS.map((id) => {
  const b = HOT.find((x) => x.id === id);
  if (!b) throw new Error(`no hot drink ${id}`);
  return b;
});

// The buffet's lines for the move list (anim/ekb.ts): every id, its item and its stops.
export const BUFFET_LINES: { id: string; item: string }[] = [...SERVED.map((m) => ({ id: picnicMove(m), item: PICNIC })), ...THERMOS_DRINKS.map((id) => ({ id: thermosMove({ id }), item: BENCH }))];

export const BUFFET_STOPS: Record<string, string[]> = Object.fromEntries(BUFFET_LINES.map((l) => [l.id, [KIOSK, l.item, KIOSK]]));

export type BuffetOrder = { kind: "picnic"; meal: Meal } | { kind: "thermos"; drink: Poured };

export function picnicMove(m: Pick<Meal, "id">): string {
  return `${PARK_PICNIC}${m.id}`;
}

export function thermosMove(b: Pick<Poured, "id">): string {
  return `${PARK_THERMOS}${b.id}`;
}

export function buffetMove(move: string | null | undefined): boolean {
  return !!move && (move.startsWith(PARK_PICNIC) || move.startsWith(PARK_THERMOS));
}

export function orderOfPark(move: string | null | undefined): BuffetOrder | null {
  if (!move) return null;
  if (move.startsWith(PARK_PICNIC)) {
    const meal = SERVED.find((m) => picnicMove(m) === move);
    return meal ? { kind: "picnic", meal } : null;
  }
  if (move.startsWith(PARK_THERMOS)) {
    const drink = THERMOS_BEVERAGES.find((b) => thermosMove(b) === move);
    return drink ? { kind: "thermos", drink } : null;
  }
  return null;
}

// The thermos is filled at the coffee machine for coffee, beside the kettle for every tea.
export type Filler = "machine" | "kettle";

export function fillerOf(b: Pick<Poured, "prep">): Filler {
  return b.prep === "long" || b.prep === "drip" || b.prep === "chai" ? "machine" : "kettle";
}

// Whether a meal is eaten with cutlery the robot packs beside it.
export function hasCutlery(m: Pick<Meal, "utensil">): boolean {
  return m.utensil !== "hands";
}

// --- the buffet robot's beats, in seconds ---------------------------------------------------------------------------
// Every walk inside the kiosk has a fixed budget, so the same order always takes the same time.
export const ROBOT_STEPS = {
  out: 3.4,
  take: 1.8,
  move: 2.8,
  set: 1.0,
  lid: 0.9,
  dish: 1.6,
  side: 0.8,
  stir: 3.2,
  plate: 3.6,
  cutlery: 1.0,
  lay: 0.8,
  pick: 1.0,
  carry: 3.8,
  put: 1.4,
  home: 3.4,
  thermosTake: 1.4,
  thermosMove: 2.4,
  unscrew: 1.4,
  fill: { machine: 4.6, kettle: 5.2 } as Record<Filler, number>,
  screw: 1.4,
  // Taking a returned basket or thermos back to the rack: to the counter, take it, to the rack, put it, home.
  back: { reach: 1.6, take: 1.2, carry: 4.2, put: 1.4, home: 3.6 },
};

export type RobotStep = { id: string; dur: number };

export function robotSteps(o: BuffetOrder): RobotStep[] {
  const R = ROBOT_STEPS;
  if (o.kind === "picnic") {
    const tools: RobotStep[] = hasCutlery(o.meal)
      ? [
          { id: "toTray", dur: R.side },
          { id: "cutlery", dur: R.cutlery },
          { id: "fromTray", dur: R.side },
          { id: "lay", dur: R.lay },
        ]
      : [{ id: "toPack", dur: R.side }];
    return [
      { id: "out", dur: R.out },
      { id: "take", dur: R.take },
      { id: "toPack", dur: R.move },
      { id: "set", dur: R.set },
      { id: "open", dur: R.lid },
      { id: "toStack", dur: R.move },
      { id: "dish", dur: R.dish },
      { id: "backPack", dur: R.move },
      { id: "setDish", dur: R.set },
      { id: "toHob", dur: R.side },
      { id: "stir", dur: R.stir },
      { id: "plate", dur: R.plate },
      ...tools,
      { id: "close", dur: R.lid },
      { id: "pick", dur: R.pick },
      { id: "carry", dur: R.carry },
      { id: "put", dur: R.put },
    ];
  }
  return [
    { id: "out", dur: R.out },
    { id: "take", dur: R.thermosTake },
    { id: "toFill", dur: R.thermosMove },
    { id: "set", dur: R.set },
    { id: "unscrew", dur: R.unscrew },
    { id: "fill", dur: R.fill[fillerOf(o.drink)] },
    { id: "screw", dur: R.screw },
    { id: "pick", dur: R.pick },
    { id: "carry", dur: R.carry },
    { id: "put", dur: R.put },
  ];
}

export function prepSeconds(o: BuffetOrder): number {
  return robotSteps(o).reduce((s, x) => s + x.dur, 0);
}

// When each robot step starts, from the order's start (ORDER).
export function stepStart(o: BuffetOrder, id: string): number {
  let at = 0;
  for (const s of robotSteps(o)) {
    if (s.id === id) return at;
    at += s.dur;
  }
  throw new Error(`no step ${id}`);
}

export function backSeconds(): number {
  const B = ROBOT_STEPS.back;
  return B.reach + B.take + B.carry + B.put + B.home;
}

// --- the engram's beats --------------------------------------------------------------------------------------------
// The kiosk end of every buffet move: step up to the counter, order, take the order off the counter, step back, turn
// to the way; and on the way back the reverse, setting it down on the counter.
export const COUNTER = {
  step: 0.45,
  in: 0.9,
  order: 1.0,
  wait: 0.35,
  take: 1.2,
  grab: 0.45,
  back: 0.9,
  turn: 0.6,
  // The way back: turn to the counter, step in, set it down, step back to the stand.
  home: { turn: 0.6, in: 0.9, set: 1.2, back: 0.9 },
};

// The walk between the kiosk and the place: the house's stroll pace (twice the walking time, like `read`), and the
// budget is the longest way from the kiosk's stand to any copy's stand (tests/park/buffet-walk.test.ts holds every
// copy to it). A shorter way leaves a quiet pause at the place.
export const EASE = 2.0;
export const WAYS = { picnic: 12.0, bench: 27.0 };

export function waySpec(metres: number): WalkSpec {
  return { easeMm: Math.round(metres * EASE * 1000), minMs: 0, grainMs: 1 };
}

export function waySeconds(metres: number, walkMms: number | null | undefined): number {
  return walkMs(waySpec(metres), walkMms) / 1000;
}

export function budgetOf(o: BuffetOrder | "picnic" | "thermos", walkMms: number | null | undefined): number {
  const k = typeof o === "string" ? o : o.kind;
  return waySeconds(k === "picnic" ? WAYS.picnic : WAYS.bench, walkMms);
}

export const STAGE_WALK = STAGE_WALK_MMS;
export { paceOf };

// The picnic place's beats (anim/kits/park/buffet-picnic.ts), in seconds.
export const PICNIC_STEPS = {
  // The place: kneel at the basket on the grass, unstrap and lift the bundle, open the blanket out fold by fold, move
  // the basket onto it, sit down (the quiet pause after sitting takes up what the way did not use), open the basket,
  // take the meal onto the lap and its utensil out, settle to eat.
  enter: {
    toBasket: 1.4,
    set: 1.6,
    unstrap: 1.6,
    lift: 1.4,
    toOpen: 2.4,
    place: 1.8,
    u1: 1.4,
    u2: 1.4,
    u3: 1.5,
    u4: 1.9,
    u5: 2.0,
    smooth: 0.8,
    toShift: 4.0,
    shift: 2.4,
    toSeat: 2.4,
    sit: 2.6,
    open: 1.0,
    dish: 2.2,
    tools: 1.6,
    settle: 1.0,
  },
  // Packing up undoes it: the meal back in the basket (a pause after closing it), up, the basket off the blanket, the
  // blanket folded up fold by fold from the side each fold starts on, the bundle strapped back on the lid.
  exit: {
    down: 1.2,
    tools: 1.4,
    dish: 2.2,
    close: 0.8,
    rise: 2.4,
    toShift: 2.4,
    shift: 2.4,
    toSouth: 3.0,
    f1: 2.4,
    toWest: 3.8,
    f2: 2.4,
    toNear: 3.9,
    f3: 1.7,
    f4: 1.5,
    f5: 1.5,
    toBundle: 2.6,
    gather: 2.0,
    toStrap: 2.4,
    strap: 2.4,
    take: 1.4,
    toStand: 1.2,
  },
  loop: 3.2,
};

// The bench's beats (anim/kits/park/buffet-thermos.ts).
export const BENCH_STEPS = {
  enter: { sit: 2.6, set: 1.0, lift: 1.0, unscrew: 1.6, flip: 0.8, pour: 2.6, down: 1.0, settle: 0.6 },
  exit: { drain: 2.8, cap: 2.0, set: 0.8, rise: 2.4 },
  loop: 6.0,
};

// The thermos's sips and pours in its loop (anim/kits/park/buffet-thermos.ts plays them; the house's sound rules
// time their sounds from them).
export const SIP = {
  full: 0.8,
  drop: 0.15,
  low: 0.35,
  // One sip: up to the lips, drinking, down, resting (seconds into the loop's cycle).
  up: [0.6, 1.8] as [number, number],
  lips: [1.9, 3.5] as [number, number],
  down: [3.6, 4.8] as [number, number],
  // One pour: the thermos up from the seat and tipped over the cup, the level rising, back down.
  // Seat to lap, lap to tipped, the pour, tipped back to the lap, lap to the seat.
  lift: [0, 1.0] as [number, number],
  out: [1.0, 1.8] as [number, number],
  pour: [2.0, 3.8] as [number, number],
  back: [4.0, 4.8] as [number, number],
  seat: [4.8, 5.8] as [number, number],
  tilt: 1.95,
  // The thermos's mouth this high over the cup's rim while it pours: a hand's breadth of stream to see.
  over: 0.11,
};

// The cup's level at each loop cycle's start, and whether that cycle pours again instead of sipping: sips take it
// down a step a cycle; below `low` the next cycle pours it full again.
export function thermosCycle(c: number): { level: number; pour: boolean } {
  const seq: { level: number; pour: boolean }[] = [];
  let level = SIP.full;
  for (;;) {
    const pour = level < SIP.low;
    seq.push({ level, pour });
    level = pour ? SIP.full : level - SIP.drop;
    if (pour) break;
  }
  return seq[((c % seq.length) + seq.length) % seq.length];
}

export function thermosPeriod(): number {
  let n = 1;
  while (!thermosCycle(n - 1).pour) n++;
  return n;
}

// The engram's sounds that fall at the same moment whatever the place's copy and the walking pace (the kiosk end of
// the enter, every loop cycle, the start of the exit), for the house's sound rules (sfx/rules.ts); the buffet's layer
// plays the robot's and the rest of the engram's (anim/kits/park/buffet-sound.ts), which move with the way's length.
export type CueAt = { at: number; sound: string; gain: number };
export type BuffetCues = { enter: CueAt[]; exit: CueAt[]; loop: { len: number; at: CueAt[] } };

// The chewing after a bite (the house meal style's chew window, MEAL.chew.at).
export const CHEW_AT = 2.0;

export function buffetCues(o: BuffetOrder): BuffetCues {
  const T = timesOf(o);
  if (o.kind === "picnic") {
    const X = PICNIC_STEPS.exit;
    const cutlery = hasCutlery(o.meal);
    return {
      enter: [{ at: T.grab, sound: "cloth", gain: 0.1 }],
      exit: [...(cutlery ? [{ at: X.down + X.tools * 0.85, sound: "cutlery-2", gain: 0.2 }] : []), { at: X.down + X.tools + X.dish * 0.85, sound: "dish-clink", gain: 0.17 }, { at: X.down + X.tools + X.dish + X.close * 0.8, sound: "cloth", gain: 0.1 }],
      loop: { len: PICNIC_STEPS.loop, at: [...(cutlery ? [{ at: 0.3, sound: "cutlery-1", gain: 0.22 }] : []), { at: CHEW_AT, sound: "chew-soft", gain: 0.26 }] },
    };
  }
  const X = BENCH_STEPS.exit;
  // The loop's cycles differ (sips, and every few cycles a refill from the thermos), so its sounds are the buffet
  // layer's moments (thermosLoopCues), not house beat cues, which repeat every cycle alike.
  return {
    enter: [{ at: T.grab, sound: "cup-set", gain: 0.15 }],
    exit: [{ at: 1.0, sound: "sip", gain: 0.3 }, { at: X.drain + 1.5, sound: "jar-close", gain: 0.2 }],
    loop: { len: BENCH_STEPS.loop, at: [] },
  };
}

// The thermos loop's sounds over its whole period (a sip each sipping cycle; the cup set down, the pour and the cup
// taken up again in a refill cycle), in seconds from the start of a period.
export function thermosLoopCues(): { len: number; at: CueAt[] } {
  const L = BENCH_STEPS.loop;
  const n = thermosPeriod();
  const at: CueAt[] = [];
  for (let c = 0; c < n; c++) {
    if (!thermosCycle(c).pour) at.push({ at: c * L + SIP.lips[0] + 0.1, sound: "sip", gain: 0.3 });
    else at.push({ at: c * L + SIP.lift[1] - 0.2, sound: "cup-set", gain: 0.15 }, { at: c * L + SIP.pour[0] + 0.05, sound: "pour-cup", gain: 0.28 }, { at: c * L + SIP.seat[1] - 0.2, sound: "cup-set", gain: 0.15 });
  }
  return { len: L * n, at };
}

const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

// Whole milliseconds, so the legs the server adds up and the move's own times agree to the millisecond.
const ms = (v: number) => Math.round(v * 1000) / 1000;

export type Times = {
  // Move time when the robot starts, when the order stands on the counter and the robot has let go of it, when the
  // engram's hand closes on it, and when the engram leaves the counter's stand on its way.
  order: number;
  ready: number;
  grab: number;
  leave: number;
  // The walk's budget at this pace, the place's own beats before the pause, the whole enter.
  walk: number;
  place: number;
  enter: number;
  // The exit: the place's beats, the walk's budget, the counter's, the whole exit, and when the hand lets go of the
  // order on the counter (the robot's return starts from there).
  pack: number;
  home: number;
  exit: number;
  handed: number;
};

export function timesOf(o: BuffetOrder, walkMms: number | null | undefined = null): Times {
  const C = COUNTER;
  const order = C.order;
  const ready = order + prepSeconds(o);
  const grab = ready + C.wait + C.take * C.grab;
  const leave = ms(ready + C.wait + C.take + C.back + C.turn);
  const walk = budgetOf(o, walkMms);
  const place = ms(o.kind === "picnic" ? sum(PICNIC_STEPS.enter) : sum(BENCH_STEPS.enter));
  const pack = ms(o.kind === "picnic" ? sum(PICNIC_STEPS.exit) : sum(BENCH_STEPS.exit));
  const home = ms(sum(C.home));
  const exit = ms(pack + walk + home);
  const handed = exit - C.home.back - C.home.set * 0.3;
  return { order, ready, grab, leave, walk, place, enter: ms(leave + walk + place), pack, home, exit, handed };
}

export function timesOfMove(move: string, walkMms: number | null | undefined = null): Times {
  const o = orderOfPark(move);
  if (!o) throw new Error(`not a buffet move: ${move}`);
  return timesOf(o, walkMms);
}

// The legs the server times the move by (like the house `eat`): the kiosk end, the paced walk, the place's beats; and
// back. `station` is the kind of the stop each leg happens at.
export function legsOf(o: BuffetOrder, walkMms: number | null): LegTime[] {
  const T = timesOf(o, walkMms);
  const place = o.kind === "picnic" ? PICNIC : BENCH;
  const spec = waySpec(o.kind === "picnic" ? WAYS.picnic : WAYS.bench);
  const paced = { ease_mm: spec.easeMm, min_ms: spec.minMs, grain_ms: spec.grainMs };
  return [
    { phase: "enter", kind: "kiosk", station: KIOSK, dur: T.leave },
    { phase: "enter", kind: "walk", station: place, dur: T.walk, ...paced },
    { phase: "enter", kind: "place", station: place, dur: T.place },
    { phase: "exit", kind: "pack", station: place, dur: T.pack },
    { phase: "exit", kind: "walk", station: KIOSK, dur: T.walk, ...paced },
    { phase: "exit", kind: "kiosk", station: KIOSK, dur: T.home },
  ];
}
