import { BENCH_STEPS, COUNTER, PICNIC_STEPS, ROBOT_STEPS, fillerOf, hasCutlery, robotSteps, type BuffetOrder, type Times } from "./buffet-plan";
import { cookingOf } from "../kafe/times";
import { EAT } from "../salon/multistop";
import { SIP, pours } from "./buffet-thermos";

// The buffet's sounds, all from the house sound set (assets/sfx.json), as moments on the move's clock: the robot's
// work at the prep line and the counter, and the engram's handling of the basket, the blanket, the meal, the thermos
// and the cup. The buffet's layer (station/park/buffet.ts) plays them where they happen; the robot's steps and servos
// are the café robots' (station/kafe/sound.ts). Moments that make no sound are left out on purpose and listed in
// SILENT with the reason.

export type Moment = { at: number; sound: string; gain: number; where: "robot" | "kiosk" | "place" };

export const BUFFET_SOUND = {
  // Wicker creaks when the basket is lifted or its lid moves; it lands softly; the blanket is cloth.
  lift: { sound: "swing-creak", gain: 0.1 },
  land: { sound: "cloth", gain: 0.16 },
  buckle: { sound: "switch-click", gain: 0.12 },
  shake: { sound: "sheets", gain: 0.28 },
  dish: { sound: "dish-clink", gain: 0.17 },
  cutlery: { sound: "cutlery-2", gain: 0.2 },
  clinks: ["cutlery-1", "cutlery-2", "cutlery-3"],
  chew: { sound: "chew-soft", gain: 0.26 },
  flask: { sound: "cup-set", gain: 0.15 },
  open: { sound: "jar-open", gain: 0.2 },
  shut: { sound: "jar-close", gain: 0.2 },
  pour: { sound: "pour-cup", gain: 0.28 },
  sip: { sound: "sip", gain: 0.3 },
  bench: { sound: "chair-sit", gain: 0.28 },
  sizzle: { sound: "sizzle", gain: 0.3 },
  espresso: { sound: "espresso", gain: 0.32 },
};

export const SILENT: Record<string, string> = {
  walk: "The engram's steps on the park's paths and lawn are the house footsteps the screen already plays for every walk.",
  pot: "The cook's pot held still on the burner makes no sound of its own (no spoon in it), as at the café.",
  pan: "Turning the food out of the pan onto the dish is silent, as at the café: the food slides out.",
  sitPicnic: "Lowering onto a blanket on the grass is soft; the blanket's cloth sound covers it.",
  pause: "The quiet moment on the blanket or the bench is the park's own ambience.",
  hand: "A meal eaten by hand has no cutlery to clink; its sounds are the chewing.",
};

const S = BUFFET_SOUND;
const m = (at: number, s: { sound: string; gain: number }, where: Moment["where"]): Moment => ({ at, sound: s.sound, gain: s.gain, where });

// The robot's sounds for an order, in move time (its work starts at ORDER).
export function robotMoments(o: BuffetOrder, T: Pick<Times, "order">): Moment[] {
  const out: Moment[] = [];
  let at = T.order;
  const R = ROBOT_STEPS;
  for (const s of robotSteps(o)) {
    const pick = (k: number, x: { sound: string; gain: number }) => out.push(m(at + s.dur * k, x, "robot"));
    if (o.kind === "picnic") {
      if (s.id === "take" || s.id === "pick") pick(0.5, S.lift);
      if (s.id === "set" || s.id === "put") pick(0.75, S.land);
      if (s.id === "open" || s.id === "close") pick(0.6, S.lift);
      if (s.id === "dish" || s.id === "setDish") pick(0.6, S.dish);
      if (s.id === "stir" && cookingOf(o.meal) === "pan") pick(0.15, S.sizzle);
      if (s.id === "plate" && cookingOf(o.meal) === "pot") pick(0.4, S.pour);
      if (s.id === "cutlery" || s.id === "lay") pick(0.6, S.cutlery);
    } else {
      if (s.id === "take" || s.id === "set" || s.id === "pick" || s.id === "put") pick(0.7, S.flask);
      if (s.id === "unscrew") pick(0.2, S.open);
      if (s.id === "screw") pick(0.7, S.shut);
      if (s.id === "fill") pick(fillerOf(o.drink) === "machine" ? 0.5 / R.fill.machine : 1.7 / R.fill.kettle, fillerOf(o.drink) === "machine" ? S.espresso : S.pour);
    }
    at += s.dur;
  }
  return out;
}

// The robot taking a returned basket or thermos back to the rack, in seconds from the start of that job.
export function returnMoments(kind: "picnic" | "thermos"): Moment[] {
  const B = ROBOT_STEPS.back;
  const x = kind === "picnic" ? { take: S.lift, put: S.land } : { take: S.flask, put: S.flask };
  return [m(B.reach + B.take * 0.5, x.take, "robot"), m(B.reach + B.take + B.carry + B.put * 0.7, x.put, "robot")];
}

// The engram's own sounds in the enter and the exit (move time of that phase), for a copy whose way takes `own`.
export function engramMoments(o: BuffetOrder, T: Times, own: number): { enter: Moment[]; exit: Moment[] } {
  const C = COUNTER;
  const grab = T.grab;
  const pause = Math.max(0, T.walk - own);
  const enter: Moment[] = [m(grab, o.kind === "picnic" ? S.lift : S.flask, "kiosk")];
  const exit: Moment[] = [];
  const place = T.leave + own;
  const handed = T.handed;
  if (o.kind === "picnic") {
    const E = PICNIC_STEPS.enter;
    let at = place;
    const st: Record<string, number> = {};
    for (const [k, v] of Object.entries(E)) {
      st[k] = at;
      at += v;
      if (k === "sit") at += pause;
    }
    enter.push(m(st.set + E.set * 0.7, S.land, "place"), m(st.unstrap + E.unstrap * 0.55, S.buckle, "place"), m(st.unfold + E.unfold * 0.5, S.shake, "place"), m(st.lay + 0.25, S.shake, "place"), m(st.sit + E.sit * 0.8, S.land, "place"), m(st.open + E.open * 0.5, S.lift, "place"), m(st.dish + E.dish * 0.85, S.dish, "place"));
    if (hasCutlery(o.meal)) enter.push(m(st.tools + E.tools * 0.85, S.cutlery, "place"));
    const X = PICNIC_STEPS.exit;
    at = 0;
    const xs: Record<string, number> = {};
    for (const [k, v] of Object.entries(X)) {
      xs[k] = at;
      at += v;
      if (k === "close") at += pause;
    }
    if (hasCutlery(o.meal)) exit.push(m(xs.tools + X.tools * 0.85, S.cutlery, "place"));
    exit.push(m(xs.dish + X.dish * 0.85, S.dish, "place"), m(xs.close + X.close * 0.8, S.lift, "place"), m(xs.lift + X.lift * 0.6, S.shake, "place"), m(xs.fold + X.fold * 0.7, S.land, "place"), m(xs.strap + X.strap * 0.75, S.buckle, "place"), m(xs.take + X.take * 0.4, S.lift, "place"));
  } else {
    const E = BENCH_STEPS.enter;
    let at = place;
    const st: Record<string, number> = {};
    for (const [k, v] of Object.entries(E)) {
      st[k] = at;
      at += v;
      if (k === "set") at += pause;
    }
    enter.push(m(st.sit + E.sit * 0.85, S.bench, "place"), m(st.set + E.set * 0.7, S.flask, "place"), m(st.unscrew + 0.35, S.open, "place"), m(st.pour + 0.75, S.pour, "place"), m(st.down + E.down * 0.75, S.flask, "place"));
    const X = BENCH_STEPS.exit;
    exit.push(m(1.0, S.sip, "place"), m(X.drain + 1.5, S.shut, "place"), m(X.drain + X.cap + X.set + pause + 0.4, S.bench, "place"));
  }
  exit.push(m(handed - C.home.set * 0.0, o.kind === "picnic" ? S.land : S.flask, "kiosk"));
  return { enter, exit };
}

// The engram's sounds in a loop cycle: picnic bites (a clink as the cutlery dips, chewing every other bite) and the
// thermos's sips or pours.
export function loopMoments(o: BuffetOrder, cycle: number): Moment[] {
  if (o.kind === "picnic") {
    const out: Moment[] = [];
    if (hasCutlery(o.meal)) out.push({ at: 0.3, sound: S.clinks[cycle % S.clinks.length], gain: 0.22, where: "place" });
    if (cycle % 2 === 0) out.push(m(EAT.bite[1] + 0.1, S.chew, "place"));
    return out;
  }
  if (pours(cycle)) return [m(SIP.lift[1] - 0.2, S.flask, "place"), m(SIP.pour[0] + 0.05, S.pour, "place"), m(SIP.seat[1] - 0.2, S.flask, "place")];
  return [m(SIP.lips[0] + 0.1, S.sip, "place")];
}

export function buffetSounds(): string[] {
  const out = new Set<string>(S.clinks);
  for (const v of Object.values(S)) if (!Array.isArray(v)) out.add(v.sound);
  return [...out];
}
