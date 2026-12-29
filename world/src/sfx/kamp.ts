import { DRINK, DRINK_MOVE, drinkDef, drinkOf } from "../anim/kits/kamp/drink";
import { capped } from "../anim/kits/kamp/geo";
import { legDur, type Leg } from "../anim/kits/kamp/trip";
import { BEVERAGE, once, beats, type Cue } from "./rules";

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

// Built once per move and walking speed: the director keeps track of a once cue that has played by the cue itself.
const BUILT = new Map<string, Cue[] | null>();

export function kampCues(move: string, walk: number | null = null): Cue[] | null {
  if (!move.startsWith(`${DRINK_MOVE}.`)) return null;
  const key = `${move}|${walk ?? ""}`;
  if (!BUILT.has(key)) BUILT.set(key, build(move, walk));
  return BUILT.get(key)!;
}

export const KAMP_CUE_SOUNDS = ["fridge-open", "fridge-close", "cup-set", "ice-glass", "jar-open", "jar-close", "pour-glass", "pour-fizzy", "beer-cap", "chair-sit", "sip", "dish-clink"];
