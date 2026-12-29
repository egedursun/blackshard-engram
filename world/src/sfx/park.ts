import { hasMove, move } from "../anim/kits";
import type { LegTime } from "../anim/kits/types";
import { walkMs } from "../anim/paced";
import { beats, once, type Cue, type When } from "./rules";

// The park's calm trips (anim/kits/park/calm-*.ts), all from the house sound set: the book or sketchbook sliding off the
// book exchange's shelf and back, the bench taking the weight, the pages turning as the hands turn them, the pencil on
// the page stroke by stroke, the book shut before getting up, the mat's cloth as it is unrolled and rolled up again,
// and a rustle getting down and up. The walks there and back are heard by the footstep layer (director steps). Each
// time is a leg of the move's server timeline (animations.json legs) and a time into it, so a cue moves with the walk's
// pace as the legs do. Yoga and meditation themselves are silent, like the house's yoga.

type At = { leg: "take" | "settle" | "leave" | "put"; at: number };

type Planned = { sound: string | string[]; at: At; gain: number };

const PAGES = ["page-turn-1", "page-turn-2", "page-turn-3"];

// The sketch loop's strokes (calm-sketch SKETCH: the first at 0.6 s, one every 2 s, each a 0.6 s look up and then
// drawing) up to the page turn at 21 s.
const STROKES = Array.from({ length: 10 }, (_, k) => 0.6 + k * 2.0 + 0.6);

export const PARK_TRIP_CUES: Record<string, { plan: Planned[]; loop: Cue[] }> = {
  "read.park_bench": {
    plan: [
      { sound: "paper-out", at: { leg: "take", at: 1.1 }, gain: 0.22 },
      { sound: "chair-sit", at: { leg: "settle", at: 1.7 }, gain: 0.32 },
      { sound: "book-close", at: { leg: "leave", at: 0.3 }, gain: 0.32 },
      { sound: "cloth", at: { leg: "leave", at: 1.4 }, gain: 0.22 },
      { sound: "paper", at: { leg: "put", at: 1.2 }, gain: 0.22 },
    ],
    // The two page turns of the reading loop (calm-read FLIPS), as the hand turns them.
    loop: [beats(PAGES, 8, [2.6, 6.5], 0.3)],
  },
  "read.park_lawn": {
    plan: [
      { sound: "paper-out", at: { leg: "take", at: 1.1 }, gain: 0.22 },
      { sound: "cloth", at: { leg: "settle", at: 2.4 }, gain: 0.24 },
      { sound: "book-close", at: { leg: "leave", at: 0.3 }, gain: 0.32 },
      { sound: "cloth", at: { leg: "leave", at: 1.8 }, gain: 0.22 },
      { sound: "paper", at: { leg: "put", at: 1.2 }, gain: 0.22 },
    ],
    loop: [beats(PAGES, 8, [2.6, 6.5], 0.3)],
  },
  park_sketch: {
    plan: [
      { sound: "paper-out", at: { leg: "take", at: 1.5 }, gain: 0.22 },
      { sound: "chair-sit", at: { leg: "settle", at: 1.8 }, gain: 0.32 },
      { sound: "paper", at: { leg: "leave", at: 0.4 }, gain: 0.2 },
      { sound: "cloth", at: { leg: "leave", at: 1.5 }, gain: 0.22 },
      { sound: "paper", at: { leg: "put", at: 1.5 }, gain: 0.22 },
    ],
    // Each stroke drawn after its look up, and the finished sheet turned over the spiral.
    loop: [beats("pencil", 24, STROKES, 0.24, [], 1.3), beats(PAGES, 24, [21.2], 0.3)],
  },
  park_yoga: {
    plan: [
      { sound: "cloth", at: { leg: "take", at: 1.0 }, gain: 0.18 },
      { sound: "cloth", at: { leg: "settle", at: 2.0 }, gain: 0.3 },
      { sound: "cloth", at: { leg: "leave", at: 3.2 }, gain: 0.28 },
      { sound: "cloth", at: { leg: "put", at: 1.2 }, gain: 0.18 },
    ],
    loop: [],
  },
  park_meditation: {
    plan: [
      { sound: "cloth", at: { leg: "take", at: 1.0 }, gain: 0.18 },
      { sound: "cloth", at: { leg: "settle", at: 1.9 }, gain: 0.3 },
      { sound: "cloth", at: { leg: "settle", at: 5.2 }, gain: 0.2 },
      { sound: "cloth", at: { leg: "leave", at: 0.6 }, gain: 0.2 },
      { sound: "cloth", at: { leg: "leave", at: 3.0 }, gain: 0.28 },
      { sound: "cloth", at: { leg: "put", at: 1.2 }, gain: 0.18 },
    ],
    loop: [],
  },
};

export const PARK_CUE_SOUNDS = ["paper-out", "paper", "chair-sit", "book-close", "cloth", "pencil", ...PAGES];

function legsOf(id: string): LegTime[] {
  // The move's own legs (the same ones animations.json records for the server); the shipped table keeps timings only.
  return hasMove(id) ? (move(id).legs ?? []) : [];
}

function legSeconds(l: LegTime, walkMms: number | null): number {
  if (l.kind !== "walk" || l.ease_mm === undefined) return l.dur;
  return walkMs({ easeMm: l.ease_mm, minMs: l.min_ms ?? 0, grainMs: l.grain_ms ?? 1 }, walkMms) / 1000;
}

function timeOf(legs: LegTime[], at: At, walkMms: number | null): { when: When; at: number } {
  const i = legs.findIndex((l) => l.kind === at.leg);
  if (i < 0) throw new Error(`no ${at.leg} leg`);
  const phase = legs[i].phase;
  let t = at.at;
  for (let k = 0; k < i; k++) if (legs[k].phase === phase) t += legSeconds(legs[k], walkMms);
  return { when: phase, at: t };
}

// Built once per move and pace: the director keeps track of a once cue that has played by the cue itself.
const BUILT = new Map<string, Cue[]>();

export function parkCues(move: string, walkMms: number | null = null): Cue[] | null {
  const plan = PARK_TRIP_CUES[move];
  if (!plan) return null;
  const key = `${move}:${walkMms ?? ""}`;
  let hit = BUILT.get(key);
  if (!hit) {
    const legs = legsOf(move);
    hit = [...plan.plan.map((p) => {
      const t = timeOf(legs, p.at, walkMms);
      return once(p.sound, t.when, t.at, p.gain);
    }), ...plan.loop];
    BUILT.set(key, hit);
  }
  return hit;
}
