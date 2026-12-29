import { DRINK, DRINK_MOVE, drinkDef, drinkOf } from "../anim/kits/kamp/drink";
import { capped } from "../anim/kits/kamp/geo";
import { legDur, type Leg } from "../anim/kits/kamp/trip";
import { BEVERAGE, once, beats, every, type Cue } from "./rules";
import { HAMMOCK, HAMMOCK_MOVE } from "../anim/kits/kamp/hammock";
import { SLEEP_MOVE, TENT_AT, TENT_DOOR, TENT_IN } from "../anim/kits/kamp/tent";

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
  drop: { can: "dish-clink", sport: "cup-set", coconut: "cup-set", gain: 0.22 } as Record<string, string | number>,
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

const REST: Record<string, () => Cue[]> = { [HAMMOCK_MOVE]: hammockCues, [SLEEP_MOVE]: tentCues };

// Built once per move and walking speed: the director keeps track of a once cue that has played by the cue itself.
const BUILT = new Map<string, Cue[] | null>();

export function kampCues(move: string, walk: number | null = null): Cue[] | null {
  const rest = REST[move];
  if (rest) {
    if (!BUILT.has(move)) BUILT.set(move, rest());
    return BUILT.get(move)!;
  }
  if (!move.startsWith(`${DRINK_MOVE}.`)) return null;
  const key = `${move}|${walk ?? ""}`;
  if (!BUILT.has(key)) BUILT.set(key, build(move, walk));
  return BUILT.get(key)!;
}

export const KAMP_CUE_SOUNDS = ["fridge-open", "fridge-close", "cup-set", "ice-glass", "jar-open", "jar-close", "pour-glass", "pour-fizzy", "beer-cap", "chair-sit", "sip", "dish-clink", "cushion-sit", "cloth", "swing-creak", "sheets"];
