import type { Vec3 } from "../../../character/pose";
import { PIANO, itemPoint, pianoKey } from "../../../items/music";
import type { Frame } from "../../frame";
import { nudge } from "../../stance";
import { clamp01, spotOf } from "../kit";
import { deskChair, deskMove, planOf, type DeskOpts } from "../review/common";
import { spot } from "../../spots";
import type { Ctx, FxState, Kit, Live, MoveDef, Spot } from "../types";
import { arc, mixHands, restOf, sway, track } from "./common";
import { SCORES, barBeats, beatAt, loopSeconds } from "./score";

export const PIANO_MOVE = {
  desk: { workGap: 0.19, extraIn: 1.2, extraOut: 0.9 } as DeskOpts,
  hover: 0.028,
  lift: 0.05,
  press: 0.016,
  wrist: { pitch: 0.18, dip: 0.22, roll: 0.12 },
  elbow: { L: [0.85, -0.55, -0.35] as Vec3, R: [-0.85, -0.55, -0.35] as Vec3 },
  lean: 0.1,
  sway: 0.05,
  nod: 0.05,
  look: { up: 0.04, ahead: 0.02 },
  clear: 0.12,
  drop: 0.1,
};

const score = SCORES.piano;

export function pianoTarget(s: Spot, note: number, down = 0, lift = 0): Vec3 {
  const k = pianoKey(note);
  return itemPoint(s, k[0], k[1] + PIANO_MOVE.hover + lift - down, k[2]);
}

export function pianoHands(s: Spot, f: Frame, beat: number): Frame {
  const M = PIANO_MOVE;
  for (const side of ["L", "R"] as const) {
    const tr = track(score, side, beat);
    const from = tr.from?.pitch ?? (side === "L" ? 48 : 72);
    const to = tr.to?.pitch ?? from;
    const a = pianoTarget(s, from, M.press * tr.press);
    const b = pianoTarget(s, to);
    const p = arc(a, b, tr.move, M.lift);
    const sx = side === "L" ? 1 : -1;
    f.hands[side] = { p, w: 1, elbow: M.elbow[side], wrist: [M.wrist.pitch + M.wrist.dip * tr.press - 0.1 * Math.sin(Math.PI * tr.move), 0, sx * M.wrist.roll] };
  }
  return f;
}

function pianoWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const M = PIANO_MOVE;
  const total = score.bars * score.meter;
  const beat = beatAt(score, t);
  nudge(f.body, "spine", M.lean);
  nudge(f.body, "chest", 0.03 + Math.abs(sway(beat, total, M.sway * 0.4, 2)), sway(beat, total, M.sway));
  nudge(f.body, "head", M.nod * Math.max(0, Math.cos(((beat % score.meter) / score.meter) * Math.PI * 2)) * 0.5, -sway(beat, total, M.sway * 0.6));
  pianoHands(s, f, beat);
  const mid = itemPoint(s, 0, PIANO.desk.y + M.look.up, PIANO.desk.z + M.look.ahead);
  f.look = { p: mid, w: 0.85 };
  return f;
}

function rest(ctx: Ctx, f: Frame): Frame {
  return restOf(f, planOf(spotOf(ctx), PIANO_MOVE.desk).height);
}

export const piano: MoveDef = deskMove(
  "piano",
  "piano",
  loopSeconds(score),
  PIANO_MOVE.desk,
  (ctx, f, t) => pianoWork(ctx, f, t),
  {
    in: (ctx, f, k) => mixHands(rest(ctx, f), f, clamp01(k), PIANO_MOVE.clear, PIANO_MOVE.drop),
    out: (ctx, f, k) => mixHands(rest(ctx, f), f, 1 - clamp01(k), PIANO_MOVE.clear, PIANO_MOVE.drop),
    cut: (ctx, f) => rest(ctx, f),
  },
  {
    group: "idle_time",
    held: null,
    beats: barBeats(score),
    allow: [
      { body: /^(hips|thigh\.[LR])$/, part: /^bench\.(cushion|frame)$/ },
      { body: /^hand\.[LR]$/, part: /^piano\.(key|key\.black|keybed)$/ },
    ],
  },
);

export function pianoFx(live: Live) {
  const s = spot(live.id);
  return (st: FxState) => deskChair(live, st, s, PIANO_MOVE.desk);
}

export const PIANO_KIT: Kit = { kind: "piano", moves: [piano], fx: pianoFx };

