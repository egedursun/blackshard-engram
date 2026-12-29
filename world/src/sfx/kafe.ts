import { KAFE_DRINK, KAFE_EAT, SERVE } from "../anim/kits/kafe/plan";
import { timesOfMove } from "../anim/kits/kafe/times";
import { beverage } from "../items/beverages";
import { every, once, type Cue } from "./rules";

// The guest's sounds at the café, all from the house sound set: the chair as the guest sits and rises, the order
// set down on the table at the moment the robot lets go, cutlery and chewing or sips while eating or drinking.
// The robots' own steps, servos and pass set-downs are station/kafe/sound.ts.
export const KAFE_SOUND = {
  sit: 2.1,
  rise: 0.9,
  set: { plate: { sound: "cup-set", gain: 0.28 }, glass: { sound: "glass-set", gain: 0.3 }, cup: { sound: "cup-set", gain: 0.3 } },
  chair: 0.3,
};

const sit = once("chair-sit", "enter", KAFE_SOUND.sit, KAFE_SOUND.chair);
const rise = once("chair-sit", "exit", KAFE_SOUND.rise, KAFE_SOUND.chair * 0.75);
const clinks = every(["cutlery-1", "cutlery-2", "cutlery-3"], [2.4, 4.6], 0.3, 0.8);
const chew = every("chew-soft", [5, 9], 0.3, 3);
const sips = every("sip", [SERVE.loop.sip * 1.4, SERVE.loop.sip * 2.4], 0.3, 1.5);

// Built once per move: the director keeps track of a once cue that has played by the cue itself, so a cue made
// afresh on every frame would play on every frame.
const BUILT = new Map<string, Cue[] | null>();

export function kafeCues(move: string): Cue[] | null {
  if (!BUILT.has(move)) BUILT.set(move, build(move));
  return BUILT.get(move)!;
}

function build(move: string): Cue[] | null {
  if (move.startsWith(KAFE_EAT)) {
    const S = KAFE_SOUND.set.plate;
    return [sit, once(S.sound, "enter", timesOfMove(move).handed, S.gain), clinks, chew, once("cutlery-1", "exit", 0.2, 0.3), rise];
  }
  if (move.startsWith(KAFE_DRINK)) {
    const b = beverage(move.slice(KAFE_DRINK.length));
    const S = b?.served === "hot" ? KAFE_SOUND.set.cup : KAFE_SOUND.set.glass;
    return [sit, once(S.sound, "enter", timesOfMove(move).handed, S.gain), sips, rise];
  }
  return null;
}

export const KAFE_CUE_SOUNDS = ["chair-sit", "cup-set", "glass-set", "cutlery-1", "cutlery-2", "cutlery-3", "chew-soft", "sip"];
