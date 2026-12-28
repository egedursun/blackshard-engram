import type { ItemFx } from "../anim/actor";
import { binShown } from "../anim/kits/chores/kitchen";
import { DISHES } from "../anim/kits/chores/kitchen/dishes";
import { TRASH } from "../anim/kits/chores/kitchen/trash";
import { WIPE } from "../anim/kits/chores/kitchen/wipe";
import { MAKE_BED, MAKE_MARKS } from "../anim/kits/chores/linen/bed";
import { CLEAN_MARKS, SCRUB } from "../anim/kits/chores/linen/bath";
import { FOLD, IRON } from "../anim/kits/chores/linen/board";
import { laundryShown } from "../anim/kits/chores/linen/laundry";
import { DUST } from "../anim/kits/chores/floor/dust";
import { MOP, MOP_LOOP } from "../anim/kits/chores/floor/mop";
import { SWEEP } from "../anim/kits/chores/floor/sweep";
import { WINDOW } from "../anim/kits/chores/floor/windows";
import { PANEL_MOVE, SCRUB as PLANT_SCRUB, TANK } from "../anim/kits/plant/common";
import { beats, once, type Cue } from "./rules";

export type Edge = { read: (fx: ItemFx) => number; to: "on" | "off"; sounds: string[]; gain: number };

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

const lastOf = (m: number[]) => m[m.length - 1];

const D = DISHES.loopMarks;
const B = MAKE_BED.marks;
const F = FOLD.marks;
const S = SCRUB.loopMarks;
const sweepLoop = SWEEP.stroke * 2;
const windowLoop = WINDOW.stroke * WINDOW.columns.length;
const dustLoop = DUST.span * DUST.levels.length;
const scrubbed = MOP.eight * MOP.eights;
const plump = MAKE_MARKS.exit[4];
const spray = CLEAN_MARKS.enter[8];

export const CHORE_SOUNDS = {
  lead: 0.05,
  dustWipe: 0.5,
  mopDip: 0.05,
  pillow: (j: number) => plump + (MAKE_BED.spans.plump * (j + 0.5)) / MAKE_BED.pillow.pulses,
};

export const CHORE_CUES: Record<string, Cue[]> = {
  dishes: [beats("dish-clink", lastOf(D), [D[1], D[6]], 0.3), beats("sponge-scrub", lastOf(D), [D[3]], 0.3), beats("tap-loop", lastOf(D), [D[4]], 0.26, [], D[5] - D[4])],
  wipe_table: [beats("cloth-wipe", WIPE.loop, range(WIPE.circles).map((i) => (i * WIPE.loop) / WIPE.circles), 0.26)],
  make_bed: [
    once("sheets", "enter", MAKE_MARKS.enter[4], 0.3),
    beats("sheets", MAKE_BED.loop, [B[1]], 0.3),
    beats("sheets", MAKE_BED.loop, [B[3], B[4]], 0.2),
    ...range(MAKE_BED.pillow.pulses).map((j) => once("pillow", "exit", CHORE_SOUNDS.pillow(j), 0.24)),
  ],
  fold: [beats("cloth", lastOf(F), [F[1], F[4], F[5], F[6]], 0.24), beats("cloth", lastOf(F), [F[8]], 0.16)],
  iron: [beats("iron-glide", IRON.loop, range(IRON.strokes).map((i) => (i * IRON.loop) / IRON.strokes + CHORE_SOUNDS.lead), 0.26), beats("iron-steam", IRON.loop, [CHORE_SOUNDS.lead], 0.18)],
  trash: [beats("trash-bag", TRASH.loop, [0], 0.14)],
  sweep: [beats("broom", sweepLoop, [0, SWEEP.stroke].map((x) => x + CHORE_SOUNDS.lead), 0.3)],
  dust: [beats("cloth-wipe", dustLoop, range(DUST.levels.length).flatMap((i) => [i * DUST.span + CHORE_SOUNDS.lead, i * DUST.span + (DUST.span - DUST.move) * CHORE_SOUNDS.dustWipe]), 0.2)],
  mop: [
    beats("mop", MOP_LOOP, range(MOP.eights * 2).map((j) => (j * MOP.eight) / 2 + CHORE_SOUNDS.lead), 0.3),
    beats("bucket", MOP_LOOP, [scrubbed + MOP.dip * (MOP.span[0] + CHORE_SOUNDS.mopDip * (MOP.span[1] - MOP.span[0]))], 0.3),
  ],
  clean_bathroom: [
    ...range(SCRUB.squirts).map((j) => once("spray-bottle", "enter", spray + (SCRUB.marks.spray * j) / SCRUB.squirts, 0.3)),
    beats("scrub-brush", SCRUB.loop, [S[1], S[1] + ((S[2] - S[1]) * 2) / SCRUB.upper.turns, S[3], S[3] + ((S[4] - S[3]) * 2) / SCRUB.lower.turns], 0.3),
  ],
  windows: [beats("squeegee", windowLoop, range(WINDOW.columns.length).map((i) => i * WINDOW.stroke + CHORE_SOUNDS.lead), 0.3)],
  scrubber_filter: [
    once("door-open", "enter", PLANT_SCRUB.marks.swing[0], 0.22),
    once("paper-out", "enter", PLANT_SCRUB.marks.pull[0], 0.24),
    once("pneumatic-tube", "enter", PLANT_SCRUB.marks.fade[0], 0.22),
    once("robot-lift", "enter", PLANT_SCRUB.marks.feed[0], 0.16),
    once("paper-out", "enter", PLANT_SCRUB.marks.insert[0] + 0.4, 0.24),
    beats("button", PLANT_SCRUB.loop, PLANT_SCRUB.presses.map(([a, b]) => (a + b) / 2), 0.16),
    once("door-close", "exit", PLANT_SCRUB.close.shut[0] + 0.3, 0.22),
  ],
  tank_check: [beats("switch-click", TANK.loop, [TANK.valve[0] + 0.45, TANK.valve[1] - 0.4], 0.24), beats("console-beep-1", TANK.loop, [TANK.tap[0] + 0.5, TANK.tap[0] + 0.9], 0.16)],
  power_check: [
    once("door-open", "enter", PANEL_MOVE.marks.swing[0], 0.22),
    beats("switch-click", PANEL_MOVE.loop, PANEL_MOVE.flicks.map(([a, b]) => (a + b) / 2), 0.26),
    once("door-close", "exit", PANEL_MOVE.close.shut[0] + 0.3, 0.22),
  ],
};

export const CHORE_EDGES: Record<string, Edge[]> = {
  trash: [
    { read: (fx) => (binShown(fx).bag ? 1 : 0), to: "off", sounds: ["trash-bag"], gain: 0.3 },
    { read: (fx) => (binShown(fx).bag ? 1 : 0), to: "on", sounds: ["trash-bag"], gain: 0.24 },
    { read: (fx) => binShown(fx).flap, to: "off", sounds: ["bin-lid"], gain: 0.22 },
    { read: (fx) => binShown(fx).lid, to: "off", sounds: ["bin-lid"], gain: 0.3 },
  ],
  laundry: [{ read: (fx) => laundryShown(fx).spin, to: "on", sounds: ["button"], gain: 0.3 }],
};

export const CHORE_FLOWS: Record<string, { sound: string; gain: number; fade: number; on: (fx: ItemFx) => boolean }> = {
  laundry: { sound: "washer-loop", gain: 0.34, fade: 1.6, on: (fx) => laundryShown(fx).spin > 0 },
};

export function edgeHit(e: Edge, was: number | undefined, now: number): boolean {
  if (was === undefined) return false;
  return e.to === "on" ? was <= 0 && now > 0 : was > 0 && now <= 0;
}
