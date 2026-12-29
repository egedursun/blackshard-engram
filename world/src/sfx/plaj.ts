import { GUEST, dished, loopOf, plajOrderOf, settleOf, timesOf } from "../anim/kits/plaj/buffet-plan";
import { FOOD, every, once, type Cue } from "./rules";

// The engram's sounds for a beach buffet order, all from the house set: the order lifted off the counter as the hand
// closes on it, cutlery and chewing while a meal or the ice cream is eaten, a snack's wrapper and its crunch or chew,
// sips while drinking, and the empties set back down on the counter. Each time is a fixed beat of the order's own
// timeline (buffet-plan.ts timesOf at the act's walking speed): the counter's beats from the start of the enter and the
// end of the exit, the eating beats in the loop. Sitting down on the lounger and getting up are SILENT: the walk to the
// lounger is as long as that lounger's own route, so the sit has no fixed time in the move, and a padded cushion under
// a body in swimwear is below what the camera hears. The robot's own sounds are station/plaj/buffet.ts.
export const PLAJ_SOUND = { lift: 0.24, set: { glass: 0.3, plate: 0.28 } };

const clinks = every(["cutlery-1", "cutlery-2", "cutlery-3"], [2.4, 4.6], 0.26, 0.8);
const chew = every("chew-soft", [5, 9], 0.28, 3);
const crunch = every("chew-crunch", [5, 9], 0.26, 2);

// Built once per move and pace: the director tracks a once cue that has played by the cue itself, so a cue made afresh
// on every frame would play on every frame.
const BUILT = new Map<string, Cue[] | null>();

export function plajCues(move: string, walkMms: number | null = null): Cue[] | null {
  const key = `${move}:${walkMms ?? ""}`;
  if (!BUILT.has(key)) BUILT.set(key, build(move, walkMms));
  return BUILT.get(key)!;
}

function build(move: string, walkMms: number | null): Cue[] | null {
  const o = plajOrderOf(move);
  if (!o) return null;
  const T = timesOf(o, walkMms);
  const glass = o.kind === "drink";
  const set = glass ? { sound: "glass-set", gain: PLAJ_SOUND.set.glass } : { sound: "cup-set", gain: PLAJ_SOUND.set.plate };
  const lift = once(set.sound, "enter", T.grab, PLAJ_SOUND.lift);
  const down = once(set.sound, "exit", T.exit - GUEST.home.back - GUEST.home.set * 0.4, set.gain);
  const eating: Cue[] = glass
    ? [every("sip", [loopOf(o) * 1.4, loopOf(o) * 2.4], 0.3, 1.5)]
    : o.kind === "snack"
      ? [once("wrapper", "enter", T.enter - settleOf(o) * 0.6, 0.26), FOOD.crunch.includes(o.snack.id) ? crunch : chew]
      : dished(o)
        ? [clinks, chew]
        : [];
  return [lift, ...eating, down];
}

export const PLAJ_CUE_SOUNDS = ["glass-set", "cup-set", "cutlery-1", "cutlery-2", "cutlery-3", "chew-soft", "chew-crunch", "sip", "wrapper"];
