import { DRINK, DRINK_MOVE, drinkDef, drinkOf } from "../anim/kits/kamp/drink";
import { capped } from "../anim/kits/kamp/geo";
import { legDur, type Leg } from "../anim/kits/kamp/trip";
import { BEVERAGE, once, beats, every, type Cue } from "./rules";
import { HAMMOCK, HAMMOCK_MOVE } from "../anim/kits/kamp/hammock";
import { SLEEP_MOVE, TENT_AT, TENT_DOOR, TENT_IN } from "../anim/kits/kamp/tent";
import { BREW, KAMP_COFFEE, coffeeDef } from "../anim/kits/kamp/coffee";
import { CLOSE, LIGHT } from "../anim/kits/kamp/fire";
import { CAMP_GUITAR, guitarDef, guitarOf } from "../anim/kits/kamp/guitar";
import { MARSH, marshDef, marshOf } from "../anim/kits/kamp/marshmallow";
import { GRILL, grillDef, grillMealOf } from "../anim/kits/kamp/grill";
import { FISH, FISHING, FISH_MOVE, STACK_BACK, fishDef } from "../anim/kits/kamp/fish";
import { FORK_BACK, MEAL, cookMarks } from "../anim/kits/kamp/meal";
import { pieceCount, type CampMeal } from "../fx/props/kamp-meals";

// The camp's drink sounds, all from the house sound set, each on the frame where it happens in the move
// (anim/kits/kamp/drink.ts): the cooler lid opening and shutting (the house fridge), the cup taken off its hook and
// hung back, the container out of the ice and back in, a bottle's or carton's cap flipped open and shut, the pour
// (fizzy or still), a can's tab, the camp chair taking the weight and letting it go, every sip, and the empty
// dropped into the crate. The walks between the cooler and the chair are the moves' own legs, timed at the act's
// walking speed, so the times after a walk move with it.
export const KAMP_SOUND = {
  lid: { open: { sound: "fridge-open", gain: 0.24 }, close: { sound: "fridge-close", gain: 0.24 } },
  cup: { sound: "cup-set", gain: 0.2 },
  ice: { sound: "ice-glass", gain: 0.22 },
  cap: { open: { sound: "jar-open", gain: 0.22 }, close: { sound: "jar-close", gain: 0.2 } },
  pour: { still: "pour-glass", fizzy: "pour-fizzy", gain: 0.28 },
  tab: { sound: "beer-cap", gain: 0.26 },
  chair: { sound: "chair-sit", gain: 0.22, sit: 0.88, rise: 0.08 },
  sip: { sound: "sip", gain: 0.28 },
  drop: { can: "dish-clink", sport: "cup-set", coconut: "cup-set", lidcup: "cup-set", gain: 0.22 } as Record<string, string | number>,
};

const S = KAMP_SOUND;
const half = (m: number[], i: number) => (m[i] + m[i + 1]) / 2;

// Where each leg of a phase starts, at a walking speed.
function starts(legs: Leg[], walk: number | null): number[] {
  const out: number[] = [];
  let a = 0;
  for (const l of legs) {
    out.push(a);
    a += legDur(l, walk);
  }
  return out;
}

function build(move: string, walk: number | null): Cue[] | null {
  const d = drinkOf(move);
  if (!d) return null;
  const def = drinkDef(d);
  const enter = starts(def.enter, walk);
  const exit = starts(def.exit, walk);
  const out: Cue[] = [];
  if (d.poured) {
    const m = DRINK.pourMarks;
    out.push(
      once(S.lid.open.sound, "enter", m[1], S.lid.open.gain),
      once(S.cup.sound, "enter", half(m, 3), S.cup.gain),
      once(S.ice.sound, "enter", half(m, 5), S.ice.gain),
      once(BEVERAGE.fizzy.includes(d.b.id) ? S.pour.fizzy : S.pour.still, "enter", m[9], S.pour.gain),
      once(S.ice.sound, "enter", half(m, 13), S.ice.gain),
      once(S.lid.close.sound, "enter", m[16], S.lid.close.gain),
    );
    if (capped(d.c)) out.push(once(S.cap.open.sound, "enter", half(m, 7), S.cap.open.gain), once(S.cap.close.sound, "enter", half(m, 11), S.cap.close.gain));
  } else {
    const m = DRINK.keepMarks;
    out.push(once(S.lid.open.sound, "enter", m[1], S.lid.open.gain), once(S.ice.sound, "enter", half(m, 3), S.ice.gain), once(S.lid.close.sound, "enter", m[7], S.lid.close.gain));
    if (d.c === "can") out.push(once(S.tab.sound, "enter", half(m, 8), S.tab.gain));
  }
  // Seated: the chair as the body comes down onto it, a sip on every sip of the loop, the last swallow, and the
  // chair as it gets up.
  const L = DRINK.loopMarks;
  out.push(
    once(S.chair.sound, "enter", enter[2] + DRINK.sit * S.chair.sit, S.chair.gain),
    beats(S.sip.sound, L[L.length - 1], [(L[1] + L[2]) / 2], S.sip.gain),
    once(S.sip.sound, "exit", exit[0] + ((L[1] + L[2]) / 2 / L[3]) * DRINK.finish, S.sip.gain),
    once(S.chair.sound, "exit", exit[1] + DRINK.rise * S.chair.rise, S.chair.gain * 0.75),
  );
  const back = exit[3];
  if (d.poured) out.push(once(S.cup.sound, "exit", back + 0.5 * DRINK.hang, S.cup.gain));
  else out.push(once(String(S.drop[d.c]), "exit", back + 0.6 * DRINK.drop, Number(S.drop.gain)));
  return out;
}

// ---- the fire pastimes and the coffee ----------------------------------------------------------------------------

// Their sounds, from the house set, each on its frame (anim/kits/kamp/fire.ts, marshmallow.ts, guitar.ts, coffee.ts).
// The fire's own crackle is the camp scene's (station/kamp/sound.ts, the CC0 loop `fire-crackle`) and the guitar's
// strums are the music room's instrument (sfx/ahead.ts). Moments left SILENT, and why: picking the kindling, the
// matchbox, a fork or the guitar off felt (no sound worth hearing); laying the bundle on the ash and dropping the spent
// match into it (soft ash takes it); the kindling catching (the crackle bed rises with the flames); lifting the cup
// off the stove table (lifting makes no sound; setting it down does).
export const FIRE_SOUND = {
  lid: { open: { sound: "wardrobe", gain: 0.18 }, close: { sound: "book-close", gain: 0.22 } },
  strike: { sound: "lighter", gain: 0.3 },
  fork: { sound: "cutlery-1", gain: 0.12 },
  bag: { sound: "paper", gain: 0.18 },
  rustle: { sound: "wrapper", gain: 0.16 },
  bite: { sound: "bite", gain: 0.22 },
  chew: { sound: "chew-soft", gain: 0.2 },
  tap: { sound: "tap-pull", gain: 0.22 },
  water: { sound: "pour-glass", gain: 0.2 },
  scoop: { sound: "scoop", gain: 0.2 },
  stir: { sound: "spoon-stir", gain: 0.2 },
  set: { sound: "cup-set", gain: 0.18 },
  knob: { sound: "switch-click", gain: 0.18 },
  burner: { sound: "lighter", gain: 0.24 },
  foam: { sound: "steam-hiss", gain: 0.12 },
  pour: { sound: "pour-cup", gain: 0.26 },
};

const F = FIRE_SOUND;
const mid = (b: readonly number[], k = 0.5) => b[0] + (b[1] - b[0]) * k;

// The fire part's cues from its start `at` (enter time): the supply chest's lid, the strike (the lighting only).
function fireCues(light: boolean, at: number): Cue[] {
  const L = LIGHT;
  const out: Cue[] = [once(F.lid.open.sound, "enter", at + mid(L.lidUp, 0.2), F.lid.open.gain)];
  if (light) out.push(once(F.strike.sound, "enter", at + mid(L.strike, 0.75), F.strike.gain));
  return out;
}

function marshBuild(light: boolean, walk: number | null): Cue[] {
  const def = marshDef(light);
  const enter = starts(def.enter, walk);
  const exit = starts(def.exit, walk);
  const i = (k: string) => def.enter.findIndex((l) => l.kind === k);
  const P = MARSH.pick;
  const W = MARSH.stow;
  const len = MARSH.skewer[1] - MARSH.skewer[0];
  const skewTake = 0.2 * len;
  return [
    ...fireCues(light, 0),
    once(F.fork.sound, "enter", enter[i("pick")] + mid(P.fork, 0.75), F.fork.gain),
    once(F.bag.sound, "enter", enter[i("pick")] + mid(P.bag, 0.75), F.bag.gain),
    once(F.lid.close.sound, "enter", enter[i("close")] + MARSH.close.down[1], F.lid.close.gain),
    once(S.chair.sound, "enter", enter[i("sit")] + SEAT_SIT * S.chair.sit, S.chair.gain),
    once(F.rustle.sound, "enter", enter[i("skewer")] + skewTake, F.rustle.gain),
    beats(F.bite.sound, MARSH.loop, [MARSH.bite], F.bite.gain),
    beats(F.chew.sound, MARSH.loop, [MARSH.bite + 0.45], F.chew.gain),
    beats(F.rustle.sound, MARSH.loop, [MARSH.skewer[0] + skewTake], F.rustle.gain),
    once(F.bag.sound, "exit", exit[0] + 0.5, F.bag.gain),
    once(S.chair.sound, "exit", exit[0] + MARSH.bagUp + SEAT_SIT * S.chair.rise, S.chair.gain * 0.75),
    once(F.lid.open.sound, "exit", exit[2] + mid(W.lid, 0.2), F.lid.open.gain),
    once(F.fork.sound, "exit", exit[2] + mid(W.fork, 0.75), F.fork.gain),
    once(F.bag.sound, "exit", exit[2] + mid(W.bag, 0.75), F.bag.gain),
    once(F.lid.close.sound, "exit", exit[2] + W.shut[0] + 0.7 * (W.shut[1] - W.shut[0]) * 0.7, F.lid.close.gain),
  ];
}

function guitarBuild(light: boolean, walk: number | null): Cue[] {
  const def = guitarDef(light);
  const enter = starts(def.enter, walk);
  const exit = starts(def.exit, walk);
  const i = (k: string) => def.enter.findIndex((l) => l.kind === k);
  const C = CAMP_GUITAR;
  const out: Cue[] = [];
  if (light) out.push(...fireCues(true, 0), once(F.lid.close.sound, "enter", enter[i("close")] + CLOSE.down[1], F.lid.close.gain));
  out.push(
    once(F.lid.open.sound, "enter", enter[i("take")] + mid(C.lid, 0.2), F.lid.open.gain),
    once(S.chair.sound, "enter", enter[i("sit")] + SEAT_SIT * S.chair.sit, S.chair.gain),
    once(S.chair.sound, "exit", exit[0] + (1 - 0.62) * C.rise + SEAT_SIT * S.chair.rise, S.chair.gain * 0.75),
    once(F.lid.close.sound, "exit", exit[2] + C.shut[0] + 0.6 * (C.shut[1] - C.shut[0]), F.lid.close.gain),
  );
  return out;
}

function coffeeBuild(walk: number | null): Cue[] {
  const def = coffeeDef();
  const exit = starts(def.exit, walk);
  const enter = starts(def.enter, walk);
  const W = BREW;
  const L = DRINK.loopMarks;
  return [
    once(F.tap.sound, "enter", mid(W.tapOpen, 0.5), F.tap.gain),
    once(F.water.sound, "enter", W.fill[0] + 0.2, F.water.gain),
    once(F.tap.sound, "enter", mid(W.tapShut, 0.5), F.tap.gain),
    once(F.scoop.sound, "enter", W.spoonUp[0], F.scoop.gain),
    once(F.stir.sound, "enter", W.stir[0] + 0.1, F.stir.gain),
    once(F.set.sound, "enter", W.setOn[1] - 0.1, F.set.gain),
    once(F.knob.sound, "enter", mid(W.knobOn, 0.5), F.knob.gain),
    once(F.burner.sound, "enter", mid(W.knobOn, 0.7), F.burner.gain),
    once(F.foam.sound, "enter", W.heat[1] - 1.6, F.foam.gain),
    once(F.knob.sound, "enter", mid(W.knobOff, 0.5), F.knob.gain),
    once(F.pour.sound, "enter", W.pour[0] + 0.45, F.pour.gain),
    once(F.set.sound, "enter", W.putBack[0] + 0.7, F.set.gain),
    once(S.chair.sound, "enter", enter[2] + DRINK.sit * S.chair.sit, S.chair.gain),
    beats(S.sip.sound, L[L.length - 1], [(L[1] + L[2]) / 2], S.sip.gain),
    once(S.sip.sound, "exit", exit[0] + ((L[1] + L[2]) / 2 / L[3]) * DRINK.finish, S.sip.gain),
    once(S.chair.sound, "exit", exit[1] + DRINK.rise * S.chair.rise, S.chair.gain * 0.75),
    once(F.set.sound, "exit", exit[3] + 0.58 * BREW.set, F.set.gain),
  ];
}

const SEAT_SIT = DRINK.sit;

function fireBuild(move: string, walk: number | null): Cue[] | null {
  const m = marshOf(move);
  if (m !== null) return marshBuild(m, walk);
  const g = guitarOf(move);
  if (g !== null) return guitarBuild(g, walk);
  if (move === KAMP_COFFEE) return coffeeBuild(walk);
  return null;
}

export const FIRE_CUE_SOUNDS = [...new Set(Object.values(F).flatMap((v) => ("sound" in v ? [v.sound] : [v.open.sound, v.close.sound])))];

// Resting at the camp (anim/kits/kamp/hammock.ts, tent.ts), from the house sound set. The hammock: the cushion as the
// body comes down onto the bed, the cloth as the legs swing in and out, the ropes creaking at each end of the swing
// (twice a swing, on the bed's turn) and as the weight comes off. The tent: the canvas brushing the body as the head and
// then the hips go through the door (in and out), the sleeping bag as it sits down by it, lies back, settles onto it
// and, asleep, now and then as in the house bed (rules.ts sleep), and the bag again as it gets off and up. The tents'
// door flaps (station/kamp/flaps.ts) are SILENT: a canvas flap rolling up is next to soundless, its moments are the
// door brushes above whenever the engram goes through, and a scene's door has no sound hook of its own.
export const KAMP_REST_SOUND = {
  cushion: { sound: "cushion-sit", gain: 0.24 },
  cloth: { sound: "cloth", gain: 0.2 },
  creak: { sound: "swing-creak", gain: 0.1 },
  sheets: { sound: "sheets", gain: 0.3 },
};

function hammockCues(): Cue[] {
  const R = KAMP_REST_SOUND;
  const H = HAMMOCK;
  const into = H.sit + H.lie + H.settle;
  const seated = H.sit * 0.8;
  const legs = H.sit + H.lie * 0.4;
  // The exit is the way in backwards (from lying): the legs out, then the weight off the bed as it stands.
  const back = (at: number) => into - at;
  const ends = [0.25, 0.75, 1.25, 1.75].map((k) => k * H.period);
  return [
    once(R.cushion.sound, "enter", seated, R.cushion.gain),
    once(R.creak.sound, "enter", seated + 0.2, R.creak.gain),
    once(R.cloth.sound, "enter", legs, R.cloth.gain),
    beats(R.creak.sound, H.loop, ends, R.creak.gain),
    once(R.cloth.sound, "exit", back(legs), R.cloth.gain),
    once(R.creak.sound, "exit", back(seated), R.creak.gain),
  ];
}

function tentCues(): Cue[] {
  const R = KAMP_REST_SOUND;
  const A = TENT_AT;
  const back = (at: number) => TENT_IN - at;
  return [
    once(R.cloth.sound, "enter", A.door(TENT_DOOR.head), R.cloth.gain),
    once(R.cloth.sound, "enter", A.door(TENT_DOOR.hips), R.cloth.gain * 0.8),
    once(R.sheets.sound, "enter", A.sit, R.sheets.gain * 0.8),
    once(R.sheets.sound, "enter", A.lie, R.sheets.gain),
    once(R.sheets.sound, "enter", A.bag, R.sheets.gain),
    every(R.sheets.sound, [24, 40], 0.18, 12),
    once(R.sheets.sound, "exit", back(A.bag), R.sheets.gain),
    once(R.sheets.sound, "exit", back(A.lie), R.sheets.gain),
    once(R.cloth.sound, "exit", back(A.sit), R.cloth.gain),
    once(R.cloth.sound, "exit", back(A.door(TENT_DOOR.hips)), R.cloth.gain * 0.8),
    once(R.cloth.sound, "exit", back(A.door(TENT_DOOR.head)), R.cloth.gain),
  ];
}

// The camp meals (anim/kits/kamp/grill.ts, fish.ts, meal.ts), from the house sound set. At the cooler the lid as it
// opens and shuts (the house fridge) and the tin plate off and onto the ice; at the grill each piece (or the trout)
// sizzling as it goes onto the grate and as it is turned, the second side's sizzle, each piece onto the tin plate, the
// tongs off and back on the shelf and the fork out of its tin (cutlery); the chair as the body comes down and as it gets
// up; a fork's pick and a chew on every bite, the fork laid on the plate; at the end the fork back into its tin, the
// plate back onto the ice or the stack. Fishing: the float landing on the water, the strike and the trout coming out
// (the house's water steps, quiet). SILENT, with reasons: the rod lifted off and hung back on its rack (a rod on a
// rubber hook makes next to no sound), the float riding and dipping (no sound at three metres), the reel (the house
// set has no reel or ratchet; a switch or button click would read as a device), the trout taken off the hook (a hand
// on a wet fish), the trout let back into the pond on a cut (its splash is the cut's, and the director plays no cues
// for a cut). The eating loop's pick and chew are its beats, so the resting turns once only the last two bites are
// left keep them too (the director's beats play every turn of the loop); the finish's two bites have their own.
export const KAMP_MEAL_SOUND = {
  sizzle: { sound: "sizzle", gain: 0.24 },
  tongs: { sound: "cutlery-1", gain: 0.16 },
  fork: { sound: "cutlery-2", gain: 0.16 },
  pick: { sound: "cutlery-3", gain: 0.12 },
  chew: { sound: "chew-soft", gain: 0.2 },
  plate: { sound: "dish-clink", gain: 0.18 },
  water: { sound: "water-step", gain: 0.14 },
};

const MS = KAMP_MEAL_SOUND;

// The cooking at the grill from `at` (the cook leg's start) for `meal`: the turns, the second side, the serving, the
// tongs back, the fork out.
function cookCues(meal: CampMeal, at: number): Cue[] {
  const n = pieceCount(meal);
  const m = cookMarks(n);
  const out: Cue[] = [once(MS.sizzle.sound, "enter", at + MEAL.cook * 0.5, MS.sizzle.gain * 0.8)];
  for (let i = 0; i < n; i++) out.push(once(MS.sizzle.sound, "enter", at + m[1 + i] + MEAL.turn * 0.5, MS.sizzle.gain));
  out.push(once(MS.sizzle.sound, "enter", at + m[1 + n] + MEAL.cook * 0.5, MS.sizzle.gain * 0.8));
  for (let i = 0; i < n; i++) out.push(once(MS.plate.sound, "enter", at + m[2 + n + i] + MEAL.serve * 0.6, MS.plate.gain * 0.7));
  const back = 2 * n + 2;
  out.push(once(MS.tongs.sound, "enter", at + m[back] + MEAL.tongsBack * 0.6, MS.tongs.gain), once(MS.fork.sound, "enter", at + m[back + 1] + MEAL.forkTake * 0.45, MS.fork.gain));
  return out;
}

// Seated: the chair, every bite, the last two bites, the fork laid down, the chair as it gets up.
function eatCues(sitAt: number, finishAt: number, riseAt: number): Cue[] {
  const L = MEAL.loopMarks;
  const loop = L[L.length - 1];
  const pick = (L[1] + L[2]) / 2;
  const chew = L[4];
  const span = MEAL.finish - 1.2;
  const inFinish = (t: number, k: number) => finishAt + ((k * loop + t) / (2 * loop)) * span;
  return [
    once(S.chair.sound, "enter", sitAt + MEAL.sit * S.chair.sit, S.chair.gain),
    beats([MS.pick.sound], loop, [pick], MS.pick.gain),
    beats([MS.chew.sound], loop, [chew], MS.chew.gain),
    once(MS.pick.sound, "exit", inFinish(pick, 0), MS.pick.gain),
    once(MS.chew.sound, "exit", inFinish(chew, 0), MS.chew.gain),
    once(MS.pick.sound, "exit", inFinish(pick, 1), MS.pick.gain),
    once(MS.chew.sound, "exit", inFinish(chew, 1), MS.chew.gain),
    once(MS.plate.sound, "exit", finishAt + span + 0.72, MS.plate.gain * 0.7),
    once(S.chair.sound, "exit", riseAt + MEAL.rise * S.chair.rise, S.chair.gain * 0.75),
  ];
}

function grillCues(meal: CampMeal, walk: number | null): Cue[] {
  const def = grillDef(meal);
  const enter = starts(def.enter, walk);
  const exit = starts(def.exit, walk);
  const T = GRILL.takeMarks;
  const P = GRILL.putMarks;
  const n = pieceCount(meal);
  const out: Cue[] = [
    once(S.lid.open.sound, "enter", T[1], S.lid.open.gain),
    once(S.ice.sound, "enter", half(T, 3), S.ice.gain),
    once(S.lid.close.sound, "enter", T[8], S.lid.close.gain),
    once(MS.tongs.sound, "enter", enter[2] + GRILL.loadStart * 0.32, MS.tongs.gain),
  ];
  for (let i = 0; i < n; i++) out.push(once(MS.sizzle.sound, "enter", enter[2] + GRILL.loadStart + (i + 0.55) * GRILL.load, MS.sizzle.gain));
  out.push(...cookCues(meal, enter[3]), ...eatCues(enter[5], exit[0], exit[1]));
  const F = FORK_BACK.marks;
  out.push(
    once(MS.fork.sound, "exit", exit[3] + F[5] - 0.1, MS.fork.gain),
    once(S.lid.open.sound, "exit", exit[5] + P[1], S.lid.open.gain),
    once(S.ice.sound, "exit", exit[5] + half(P, 4), S.ice.gain),
    once(S.lid.close.sound, "exit", exit[5] + P[6], S.lid.close.gain),
  );
  return out;
}

function fishCues(walk: number | null): Cue[] {
  const def = fishDef();
  const enter = starts(def.enter, walk);
  const exit = starts(def.exit, walk);
  const m = FISH.marks;
  const K = FISHING;
  const L = FISH.load;
  const F = FORK_BACK.marks;
  const B = STACK_BACK.marks;
  return [
    once(MS.water.sound, "enter", m[K.wait], MS.water.gain * 0.6),
    once(MS.water.sound, "enter", m[K.strike] + 0.1, MS.water.gain),
    once(MS.water.sound, "enter", m[K.land] + 0.35, MS.water.gain * 1.2),
    once(MS.sizzle.sound, "enter", enter[2] + L[1] + 0.3, MS.sizzle.gain),
    once(MS.plate.sound, "enter", enter[2] + L[3], MS.plate.gain * 0.7),
    once(MS.tongs.sound, "enter", enter[2] + L[6] - 0.1, MS.tongs.gain),
    ...cookCues("trout", enter[3]),
    ...eatCues(enter[5], exit[0], exit[1]),
    once(MS.fork.sound, "exit", exit[3] + F[5] - 0.1, MS.fork.gain),
    once(MS.plate.sound, "exit", exit[3] + F[F.length - 1] + B[4], MS.plate.gain),
  ];
}

const REST: Record<string, () => Cue[]> = { [HAMMOCK_MOVE]: hammockCues, [SLEEP_MOVE]: tentCues };

// Built once per move and walking speed: the director keeps track of a once cue that has played by the cue itself.
const BUILT = new Map<string, Cue[] | null>();

export function kampCues(move: string, walk: number | null = null): Cue[] | null {
  const rest = REST[move];
  if (rest) {
    if (!BUILT.has(move)) BUILT.set(move, rest());
    return BUILT.get(move)!;
  }
  const meal = grillMealOf(move);
  const fire = !move.startsWith(`${DRINK_MOVE}.`) && !meal && move !== FISH_MOVE;
  if (fire && marshOf(move) === null && guitarOf(move) === null && move !== KAMP_COFFEE) return null;
  const key = `${move}|${walk ?? ""}`;
  if (!BUILT.has(key)) BUILT.set(key, meal ? grillCues(meal, walk) : move === FISH_MOVE ? fishCues(walk) : fire ? fireBuild(move, walk) : build(move, walk));
  return BUILT.get(key)!;
}

export const KAMP_CUE_SOUNDS = [
  ...new Set([
    ...["fridge-open", "fridge-close", "cup-set", "ice-glass", "jar-open", "jar-close", "pour-glass", "pour-fizzy", "beer-cap", "chair-sit", "sip", "dish-clink"],
    ...["cushion-sit", "cloth", "swing-creak", "sheets"],
    ...["sizzle", "cutlery-1", "cutlery-2", "cutlery-3", "chew-soft", "water-step"],
    ...FIRE_CUE_SOUNDS,
  ]),
];
