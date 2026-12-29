import { SERVE, servedOf } from "../anim/kits/kafe/plan";
import { timesOfMove } from "../anim/kits/kafe/times";
import { BAR_MOVE } from "../anim/kits/bar/common";
import { barSeatMove } from "../anim/kits/barsokak/plan";
import { barTimesOfMove } from "../anim/kits/barsokak/times";
import { beverage } from "../items/beverages";
import { BAR, beats, every, once, type Cue } from "./rules";

// The guest's sounds at the café and the restaurant, all from the house sound set: the chair as the guest sits and
// rises, the order set down on the table at the moment the robot lets go, cutlery and chewing or sips while eating or
// drinking. At the bar: the glass set down in front of the guest as the bartender or the waiter lets go, the house
// bar's sip on every sip and its set-down as the guest puts the glass back; mounting and leaving the stool are
// silent, as at the house bar. The robots' own steps, servos, set-downs and the bartender's ritual are
// station/kafe/sound.ts and station/barsokak/service.ts.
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

const barSip = beats(BAR.sip.sounds, BAR_MOVE.loopMarks[BAR_MOVE.loopMarks.length - 1], [BAR_MOVE.loopMarks[3]], BAR.sip.gain);

function build(move: string): Cue[] | null {
  if (barSeatMove(move)) return [once("glass-set", "enter", barTimesOfMove(move).handed, KAFE_SOUND.set.glass.gain), barSip, once(BAR.put.sounds, "exit", BAR.put.at, BAR.put.gain)];
  const v = servedOf(move);
  if (!v) return null;
  if (move.startsWith(v.eat)) {
    const S = KAFE_SOUND.set.plate;
    return [sit, once(S.sound, "enter", timesOfMove(move).handed, S.gain), clinks, chew, once("cutlery-1", "exit", 0.2, 0.3), rise];
  }
  if (move.startsWith(v.drink)) {
    const b = beverage(move.slice(v.drink.length));
    const S = b?.served === "hot" ? KAFE_SOUND.set.cup : KAFE_SOUND.set.glass;
    return [sit, once(S.sound, "enter", timesOfMove(move).handed, S.gain), sips, rise];
  }
  return null;
}

export const KAFE_CUE_SOUNDS = ["chair-sit", "cup-set", "glass-set", "cutlery-1", "cutlery-2", "cutlery-3", "chew-soft", "sip"];
