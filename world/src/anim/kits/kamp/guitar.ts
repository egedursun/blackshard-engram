import { blend, type Frame } from "../../frame";
import { smooth } from "../../sequence";
import { nudge } from "../../stance";
import { clamp01, seated, standing } from "../kit";
import { lookTo } from "../private/util";
import { GUITAR_MOVE, bodyGrip, carryPose, guitarHands, heldOf, lapPose, neckGrip, onGuitar } from "../music/guitar";
import { sway } from "../music/common";
import { SCORES, barBeats, beatAt, loopSeconds } from "../music/score";
import { restHand } from "../bar/common";
import type { FxState, MoveDef, Spot } from "../types";
import { GUITAR_LID, KNEEL, kneeling, lidHand, mixPose, poseOf, type Pose } from "./chest";
import { SEAT, chairSit, seatOf } from "./seat";
import { CLOSE, FIRE_BACK, LIGHT, chestBack, chestLight, closeFrame, closeLidAt, fireCarry, fireLegs, fireOf, fireRise, fireSpan, fireState, fireBack, type FireState } from "./fire";
import { D, mix3, reach } from "./geo";
import { CUT, legAt, spanOf, tripMove, type CutFrom, type Leg, type TripCtx, type TripDef, type Walk } from "./trip";

// The guitar by the fire (the owner's decision of 29 Dec). The guitar comes out of its chest: kneeling at the guitar
// chest the engram lifts the lid and takes the guitar out of its felt bed by the neck and the body, gets up with it,
// walks to a camp chair and sits; it plays the music room's guitar, the same hands, chords and strums on the same
// score (anim/kits/music/guitar.ts, the `guitar` instrument's samples, sfx/ahead.ts). Then back to the chest, the
// guitar laid in its bed and the lid shut. When the fire is out it lights it first (`.light`: the supply chest's
// matches and kindling, anim/kits/kamp/fire.ts), so it is never played by a cold pit.

export const KAMP_GUITAR = "kamp_guitar";
export const LIGHT_SUFFIX = ".light";

const score = SCORES.guitar;

export const CAMP_GUITAR = {
  kneel: [0, 1.0],
  lid: [1.0, 1.8],
  reach: [1.8, 2.7],
  lift: [2.7, 4.2],
  take: 4.2,
  // Putting it back: down on the knee with it, laid in the bed, the hands off it, the lid shut, up.
  down: [0, 1.5],
  lay: [1.5, 2.1],
  release: [2.1, 2.6],
  shut: [2.6, 4.0],
  up: [4.0, 4.8],
  put: 4.8,
  // The lid is down at `shut` of the shut band; the hand leaves it after.
  shutAt: 0.6,
  // How much further the engram bows over the chest to reach into its bed.
  bow: 0.34,
  // The shared camp sit (seat.ts) and, seated, the guitar onto the lap.
  sit: SEAT.sit / 0.62,
  rise: SEAT.sit / 0.62,
  walk: 7.0,
  hop: 3.4,
  // The lid lifted by hand all the way to its hinges' stop, where it stands.
  raise: D.guitarChest.open,
} as const;

const C = CAMP_GUITAR;
// The neck is held further up than the music room's carry (its first fret), so the left hand reaches it lying in the
// chest's bed without stretching.
const FRET = 5;
const OPEN = D.guitarChest.open;

type Band = readonly [number, number];

function inBand(t: number, b: Band): number {
  return clamp01((t - b[0]) / (b[1] - b[0]));
}

function stockPose(ch: Spot): Pose {
  return poseOf(ch, D.guitarChest.guitar);
}

export function guitarLid(t: number): number {
  if (t < C.lid[0]) return 0;
  if (t < C.lid[1]) return C.raise * smooth(inBand(t, C.lid));
  return C.raise + (OPEN - C.raise) * smooth(clamp01((t - C.lid[1]) / 0.4));
}

// A hand-over between the guitar in its bed and in the hands: a short crossfade when both hands are on it.
const GRIP_AT = C.reach[0] + 0.8 * (C.reach[1] - C.reach[0]);
const LET_GO = C.lay[0] + 0.7 * (C.lay[1] - C.lay[0]);

function cross(t: number, at: number): number {
  return clamp01((t - (at - 0.075)) / 0.15);
}

// The music room's carry, a little nearer the chest: the camp walks it a long way at a full stride.
function carryOf(f: Frame): Pose {
  const p = carryPose(f);
  const back = 0.05;
  return { at: [p.at[0] - back * Math.sin(f.heading), p.at[1], p.at[2] - back * Math.cos(f.heading)], quat: p.quat };
}

function grips(f: Frame, p: Pose, wL = 1, wR = 1): Frame {
  f.hands.L = { p: neckGrip(p, FRET), w: wL, elbow: [0.9, -0.6, -0.2], wrist: [0, -1.2, -0.3] };
  f.hands.R = { p: bodyGrip(p), w: wR, elbow: [-0.9, -0.6, -0.2], wrist: [0, 1.0, 0.3] };
  return f;
}

// At the guitar chest: kneel, the lid up, both hands on the guitar, up with it to the carry. The right hand comes to
// the lid's front edge as the engram goes down, so it meets the lid at rest; it bows further over the chest to reach
// into the bed, and straightens as it lifts the guitar out.
function bowAt(t: number, b0: number, b1: number, l0: number, l1: number): number {
  return C.bow * (smooth(clamp01((t - b0) / (b1 - b0))) - smooth(clamp01((t - l0) / (l1 - l0))));
}

function takeFrame(ch: Spot, t: number): Frame {
  const k = (b: Band) => inBand(t, b);
  const down = t < C.kneel[1] ? smooth(k(C.kneel)) : t < C.lift[0] ? 1 : 1 - smooth(k(C.lift));
  const bow = bowAt(t, C.lid[1] - 0.2, C.reach[0] + 0.6, C.lift[0] + 0.2, C.lift[1] - 0.1);
  const f = kneeling(ch.stand, ch.look, down, KNEEL.lean + 0.15 + bow, t);
  const rest = { R: restHand(f, "R"), L: restHand(f, "L") };
  const lid = guitarLid(t);
  const stock = stockPose(ch);
  const toLid = 0.4;
  if (t >= toLid && t < C.lid[1]) {
    const q = clamp01((t - toLid) / (C.lid[0] - toLid));
    reach(f, "R", t < C.lid[0] ? mix3(rest.R, lidHand(ch, GUITAR_LID, 0), smooth(q), 0.05) : lidHand(ch, GUITAR_LID, lid), smooth(clamp01(q * 1.5)));
  } else if (t >= C.lid[1] && t < C.reach[1]) {
    const q = k(C.reach);
    const g = grips(f, stock, 1, 1);
    const from = lidHand(ch, GUITAR_LID, C.raise);
    const m = smooth(Math.min(1, q / 0.8));
    g.hands.L = { ...g.hands.L!, p: mix3(rest.L, g.hands.L!.p, m, 0.05), w: smooth(Math.min(1, q / 0.5)) };
    g.hands.R = { ...g.hands.R!, p: mix3(from, g.hands.R!.p, m, 0.05) };
    const o = cross(t, GRIP_AT);
    if (o > 0) g.held = [heldOf(f, stock, o)];
  } else if (t >= C.lift[0]) {
    const p = mixPose(stock, carryOf(f), k(C.lift), 0.08);
    grips(f, p);
    f.held = [heldOf(f, p)];
  }
  lookTo(f, stock.at, 0.6);
  return f;
}

// The lid through a put: standing at `lid0` until the shut, brought down over most of it.
function shutAngle(lid0: number, t: number): number {
  return lid0 * (1 - smooth(Math.min(1, inBand(t, C.shut) / C.shutAt)));
}

// Back at the guitar chest: down with it, laid in its bed, the hands off it, the lid shut, up. `lid0` is how far the
// lid stands open (a cut before the guitar was out closes it from where it was).
function putFrame(ch: Spot, t: number, lid0 = OPEN): Frame {
  const k = (b: Band) => inBand(t, b);
  const down = t < C.down[1] ? smooth(k(C.down)) : t < C.up[0] ? 1 : 1 - smooth(k(C.up));
  const bow = bowAt(t, C.down[0] + 0.1, C.down[1] - 0.2, C.shut[0] + 0.3, C.shut[1] - 0.2);
  // A little further over the chest to take the standing lid at its top.
  const over = 0.16 * (smooth(clamp01((t - C.release[0]) / 0.5)) - smooth(clamp01((t - C.shut[0] - 0.2) / 0.6)));
  const f = kneeling(ch.stand, ch.look, down, KNEEL.lean + 0.15 + bow + over, t);
  const rest = { R: restHand(f, "R"), L: restHand(f, "L") };
  const stock = stockPose(ch);
  const laid = grips(kneeling(ch.stand, ch.look, 1, KNEEL.lean + 0.15 + bow, t), stock);
  if (t < C.lay[1]) {
    // Down with it: the take's lift backwards (takeFrame), so the guitar comes to its bed as the body kneels; then the
    // hands let go of it there.
    const p = t < C.down[1] ? mixPose(stock, carryOf(f), 1 - k(C.down), 0.08) : stock;
    grips(f, p);
    const o = 1 - cross(t, LET_GO);
    f.held = o > 0 ? [heldOf(f, p, o)] : [];
  } else if (t < C.release[1]) {
    // Off the guitar: both hands lift away to rest.
    const q = smooth(k(C.release));
    reach(f, "L", mix3(laid.hands.L!.p, rest.L, q, 0.04), 1 - q);
    reach(f, "R", mix3(laid.hands.R!.p, lidHand(ch, GUITAR_LID, lid0), q, 0.06), 1);
    f.held = [];
  } else if (t < C.shut[1]) {
    // The right hand brings the lid down from where it stood, then lets go of it shut.
    const q = k(C.shut);
    const angle = shutAngle(lid0, t);
    const off = smooth(clamp01((q - C.shutAt) / (1 - C.shutAt)));
    reach(f, "R", mix3(lidHand(ch, GUITAR_LID, angle), rest.R, off, 0.04), 1 - off);
    f.held = [];
  } else f.held = [];
  lookTo(f, stock.at, 0.5);
  return f;
}

// Seated with the guitar: sitting down with it, the playing, getting up with it.
function playing(chair: Spot, t: number): Frame {
  const M = GUITAR_MOVE;
  const total = score.bars * score.meter;
  const beat = beatAt(score, t);
  const f = seated(seatOf(chair), t);
  nudge(f.body, "spine", M.lean);
  nudge(f.body, "chest", 0.02, sway(beat, total, M.sway, 2));
  nudge(f.body, "head", 0.22 + 0.03 * Math.sin((beat % 1) * Math.PI * 2), 0.3);
  const p = lapPose(f);
  guitarHands(f, p, beat);
  f.held = [heldOf(f, p)];
  f.look = { p: onGuitar(p, [0.25, 0, 0]), w: 0.6 };
  return f;
}

// Sitting down with the guitar held in the carry, then, seated, brought onto the lap and into the first frame of the
// playing (the music room's way, anim/kits/music/guitar.ts approach()); rising is the same backwards.
const SETTLE = 0.62;

function settled(chair: Spot, k: number, t: number): Frame {
  const f = chairSit(chair, 1, t);
  const work = playing(chair, 0);
  const q = smooth(clamp01(k));
  const out = blend(f, work, q);
  const p = mixPose(carryOf(f), lapPose(work), q);
  out.hands.L = { ...work.hands.L!, p: mix3(neckGrip(p, FRET), work.hands.L!.p, q) };
  out.hands.R = { ...work.hands.R!, p: mix3(bodyGrip(p), work.hands.R!.p, q) };
  out.held = [heldOf(out, p)];
  return out;
}

function sitting(chair: Spot, q: number, t: number): Frame {
  if (q >= SETTLE) return settled(chair, (q - SETTLE) / (1 - SETTLE), t);
  const f = chairSit(chair, q / SETTLE, t);
  const p = carryOf(f);
  grips(f, p);
  f.held = [heldOf(f, p)];
  return f;
}

function rising(chair: Spot, q: number, t: number): Frame {
  const off = 1 - SETTLE;
  if (q < off) return settled(chair, 1 - q / off, t);
  const f = chairSit(chair, 1 - (q - off) / SETTLE, t);
  const p = carryOf(f);
  grips(f, p);
  f.held = [heldOf(f, p)];
  return f;
}

// Standing with the guitar in the carry, for the walks.
function carrying(f: Frame): Frame {
  const p = carryOf(f);
  grips(f, p);
  f.held = [heldOf(f, p)];
  return f;
}

export function guitarDef(light: boolean): TripDef {
  const chestAt = light ? 1 : 0;
  const chairAt = chestAt + 1;
  const stops = light ? ["kamp_chest", "kamp_guitar_chest", "kamp_chair", "kamp_guitar_chest"] : ["kamp_guitar_chest", "kamp_chair", "kamp_guitar_chest"];
  const enter: Leg[] = [];
  if (light) {
    enter.push(...fireLegs(true, 0));
    enter.push({ kind: "close", at: 0, dur: CLOSE.dur, frame: (c, lt) => closeFrame(c.spots[0], lt) });
    enter.push({ kind: "walk", from: 0, to: 1, budget: C.hop, carry: (_c, f) => f } as Walk);
  }
  enter.push({ kind: "take", at: chestAt, dur: C.take, frame: (c, lt) => takeFrame(c.spots[chestAt], lt) });
  enter.push({ kind: "walk", from: chestAt, to: chairAt, budget: C.walk, carry: (_c, f) => carrying(f) } as Walk);
  enter.push({ kind: "sit", at: chairAt, dur: C.sit, frame: (c, lt, t) => sitting(c.spots[chairAt], lt / C.sit, t) });
  const exit: Leg[] = [
    { kind: "rise", at: chairAt, dur: C.rise, frame: (c, lt, t) => rising(c.spots[chairAt], lt / C.rise, t) },
    { kind: "walk", from: chairAt, to: chairAt + 1, budget: C.walk, carry: (_c, f) => carrying(f) } as Walk,
    { kind: "put", at: chairAt + 1, dur: C.put, frame: (c, lt) => putFrame(c.spots[chairAt + 1], lt) },
  ];
  const id = light ? `${KAMP_GUITAR}${LIGHT_SUFFIX}` : KAMP_GUITAR;
  // Where a cut found it: still in the fire part (tidied at the supply chest), still at the guitar chest before the
  // guitar is out (the lid shut), or with the guitar (back to its chest).
  const fireLegCount = light ? 2 : 0;
  const inFire = (from: CutFrom) => light && from.phase === "enter" && from.leg < fireLegCount + 1;
  const fireAtCut = (c: TripCtx, from: CutFrom): FireState => {
    const lt = from.leg < fireLegCount ? spanOf(enter.slice(0, from.leg), c.walk) + from.lt : LIGHT.total;
    return fireState(true, lt);
  };
  const hasGuitar = (from: CutFrom) => {
    if (from.phase !== "enter") return true;
    const take = enter.findIndex((l) => l.kind === "take");
    return from.leg > take || (from.leg === take && from.lt >= GRIP_AT);
  };
  return {
    id,
    item: "kamp_chair",
    held: "guitar",
    group: "idle_time",
    stops,
    enter,
    loop: loopSeconds(score),
    work: (c, t) => playing(c.spots[chairAt], t),
    exit,
    cut: {
      riseDur: C.rise,
      rise: (c, from, q, t) => {
        // In the fire part (the trip's last stop is the guitar chest): up out of the lighting with what is in hand, or
        // the supply chest shut as it was being shut; then the walk (by way of the supply chest, `via`) to the last stop.
        if (inFire(from)) {
          const ch = c.spots[0];
          if (from.leg === fireLegCount) return closeFrame(ch, Math.min(CLOSE.dur, from.lt + q * C.rise));
          return fireRise({ ch, fp: fireOf(ch) }, fireAtCut(c, from), from.info.from, q * C.rise, t);
        }
        const seatedThen = from.phase === "loop" || (from.phase === "enter" && enter[from.leg]?.kind === "sit") || (from.phase === "exit" && from.leg === 0);
        return seatedThen ? rising(c.spots[chairAt], q, t) : null;
      },
      carry: (c, from, f) => {
        if (inFire(from) && from.leg < fireLegCount) {
          const ch = c.spots[0];
          return fireCarry({ ch, fp: fireOf(ch) }, fireAtCut(c, from), f);
        }
        return hasGuitar(from) ? carrying(f) : f;
      },
      putDur: C.put,
      here: (_c, from) => from.phase === "enter" && enter[from.leg]?.kind === "take" && !hasGuitar(from),
      // Stopped while lighting: the matches and the kindling go back in the supply chest on the way.
      via: {
        stop: (_c, from) => (inFire(from) && from.leg < fireLegCount ? 0 : null),
        dur: FIRE_BACK.dur,
        frame: (c, from, lt, t) => {
          const ch = c.spots[0];
          return fireBack({ ch, fp: fireOf(ch) }, fireAtCut(c, from), lt, t);
        },
        carry: (_c, _from, f) => {
          f.held = [];
          return f;
        },
      },
      put: (c, from, lt, t) => {
        const ch = c.spots[light ? 3 : 2];
        if (!hasGuitar(from) && enter[from.leg]?.kind !== "take") {
          // On the way to the guitar chest, the chests already shut: it stands where it walked back to.
          const f = standing(ch.stand.x, ch.stand.y, ch.look, t);
          f.held = [];
          return f;
        }
        if (!hasGuitar(from)) {
          // At the guitar chest before the guitar was out: the lid comes down, up off the knee.
          const lid0 = guitarLid(from.lt);
          const f = putFrame(ch, C.release[1] + Math.min(lt, C.put - C.release[1]), lid0);
          return f;
        }
        return putFrame(ch, Math.min(lt, C.put));
      },
    },
    extra: { beats: barBeats(score) },
  };
}

export const GUITAR_MOVES: MoveDef[] = [tripMove(guitarDef(false)), tripMove(guitarDef(true))];

export function guitarOf(move: string | null | undefined): boolean | null {
  if (move === KAMP_GUITAR) return false;
  if (move === `${KAMP_GUITAR}${LIGHT_SUFFIX}`) return true;
  return null;
}

// The guitar chest's state at a play's time, for its fx: the lid, and the guitar in its bed (1) or in the hands (0).
export function guitarChestShown(st: Pick<FxState, "move" | "phase" | "t" | "cut" | "stopped" | "walk">): { lid: number; guitar: number } | null {
  const light = guitarOf(st.move);
  if (light === null || st.phase === "idle") return null;
  const def = guitarDef(light);
  const takeAt = def.enter.findIndex((l) => l.kind === "take");
  if (st.phase === "enter") {
    const { k, lt } = legAt(def.enter, st.t, st.walk);
    if (k < takeAt) return { lid: 0, guitar: 1 };
    if (k === takeAt) return { lid: guitarLid(lt), guitar: 1 - cross(lt, GRIP_AT) };
    return { lid: OPEN, guitar: 0 };
  }
  if (st.phase === "loop") return { lid: OPEN, guitar: 0 };
  const exit = spanOf(def.exit, st.walk);
  if (st.cut && st.stopped && st.stopped.phase === "enter") {
    const { k, lt } = legAt(def.enter, st.stopped.t, st.walk);
    if (k < takeAt) return { lid: 0, guitar: 1 };
    if (k === takeAt && lt < GRIP_AT) {
      const lid0 = guitarLid(lt);
      return { lid: shutAngle(lid0, C.release[1] + Math.min(st.t, C.put - C.release[1])), guitar: 1 };
    }
  }
  const putAt = st.cut ? exit - C.put - CUT.settle : exit - C.put;
  const lt = st.t - putAt;
  if (lt < 0) return { lid: OPEN, guitar: 0 };
  return { lid: shutAngle(OPEN, lt), guitar: cross(lt, LET_GO) };
}

// The supply chest during a `.light` play (the lighting, the lid shut after), for its fx.
export function supplyChestShown(st: Pick<FxState, "move" | "phase" | "t" | "cut" | "stopped" | "walk">, def: TripDef, light: boolean): { lid: number; kindling: number; box: number } | null {
  if (!light || st.phase === "idle") return null;
  const fire = fireSpan(true);
  if (st.phase === "enter") {
    if (st.t < fire) return chestLight(st.t);
    const close = st.t - fire;
    if (close < CLOSE.dur) return { lid: closeLidAt(D.chest.open, close), kindling: 1, box: 1 };
    return { lid: 0, kindling: 1, box: 1 };
  }
  // A cut in the lighting: the matches and kindling go back once it is at the chest again (after the rise and the step).
  if (st.phase === "exit" && st.cut && st.stopped?.phase === "enter" && st.stopped.t < fire) return chestBack(fireState(true, st.stopped.t), st.t - (CAMP_GUITAR.rise + CUT.stepTime));
  if (st.phase === "exit" && st.cut && st.stopped?.phase === "enter" && st.stopped.t < fire + CLOSE.dur) return { lid: closeLidAt(D.chest.open, Math.min(CLOSE.dur, st.stopped.t - fire + st.t)), kindling: 1, box: 1 };
  void def;
  return { lid: 0, kindling: 1, box: 1 };
}
