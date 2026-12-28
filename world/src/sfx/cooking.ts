import { COOKING, dishesOf, type CookMethod } from "../cooking/menu";
import { COOK, exitOf, planOf, stepTimeline } from "../anim/kits/cooking/moves";
import { MOVE_CUES, once, type Cue } from "./rules";
import { paceOf, walkMs } from "../anim/paced";
import type { LegTime } from "../anim/kits/types";

export type CookHit = { sound: string; at: number; gain: number };

const pantry = (m: string) => dishesOf(m).filter((d) => d.source === "studio_pantry").length * 2 > dishesOf(m).length;

export function stepSounds(step: string, method: string): CookHit[] {
  switch (step) {
    case "take":
      return pantry(method)
        ? [
            { sound: "jar-open", at: 0.6, gain: 0.26 },
            { sound: "jar-close", at: 2.8, gain: 0.24 },
          ]
        : [
            { sound: "fridge-open", at: 0.3, gain: 0.3 },
            { sound: "fridge-close", at: 2.9, gain: 0.3 },
          ];
    case "wash":
      return [
        { sound: "tap-pull", at: 0.35, gain: 0.26 },
        { sound: "tap-loop", at: 0.5, gain: 0.24 },
        { sound: "tap-pull", at: 2.95, gain: 0.22 },
      ];
    case "chop":
      return [
        { sound: "chop", at: 0.5, gain: 0.34 },
        { sound: "chop", at: 2.0, gain: 0.3 },
      ];
    case "fill":
    case "slice":
      return [{ sound: "chop", at: 0.4, gain: 0.28 }];
    case "oven_out":
      return [
        { sound: "oven-door", at: 0.2, gain: 0.32 },
        { sound: "chop", at: 3.0, gain: 0.26 },
      ];
    case "vessel_on":
      return [
        { sound: "cup-set", at: 1.3, gain: 0.26 },
        { sound: "switch-click", at: 1.8, gain: 0.24 },
        { sound: "pour-cup", at: 2.4, gain: 0.24 },
      ];
    case "pour":
      return method === "prep" ? [{ sound: "pour-cup", at: 0.8, gain: 0.24 }] : [{ sound: "sizzle", at: 0.9, gain: 0.34 }];
    case "stir":
      return method === "prep" ? [{ sound: "whisk", at: 0.3, gain: 0.3 }] : [{ sound: "spoon-stir", at: 0.3, gain: 0.28 }];
    case "flip":
      return [{ sound: "sizzle", at: method === "grill" ? 1.2 : 1.5, gain: 0.34 }];
    case "knob":
      return [{ sound: "switch-click", at: 0.9, gain: 0.26 }];
    case "stir_wait":
      return [
        { sound: "spoon-stir", at: 0.2, gain: 0.26 },
        { sound: "jar-close", at: 2.6, gain: 0.22 },
        { sound: "simmer-loop", at: 3.0, gain: 0.26 },
      ];
    case "ladle":
      return [
        { sound: "scoop", at: 0.8, gain: 0.26 },
        { sound: "dish-clink", at: 2.4, gain: 0.26 },
      ];
    case "arrange":
      return method === "grill" ? [{ sound: "sizzle", at: 1.0, gain: 0.32 }] : [];
    case "oven_in":
      return [
        { sound: "oven-door", at: 0.3, gain: 0.32 },
        { sound: "oven-door", at: 2.9, gain: 0.26 },
      ];
    case "finish":
      return [{ sound: "simmer-loop", at: 1.5, gain: 0.26 }];
    case "basket_down":
      return [{ sound: "fryer", at: 1.8, gain: 0.32 }];
    case "shake":
      return [{ sound: "fryer", at: 1.2, gain: 0.3 }];
    case "plate":
      return [{ sound: "dish-clink", at: 1.8, gain: 0.28 }];
    default:
      return [];
  }
}

export const SILENT_STEPS = ["set_down", "watch", "shape", "lift", "knead", "roll_out", "lay_sheet", "roll_up", "press", "drain", "garnish"];

function eatLoop(): Cue[] {
  return (MOVE_CUES.eat ?? []).filter((c) => c.kind === "every");
}

export function methodCues(m: CookMethod, walkMms: number | null = null): Cue[] {
  const plan = planOf(m.id, walkMms);
  const out: Cue[] = [];
  for (const s of stepTimeline(m.id, dishesOf(m.id)[0].id, walkMms)) for (const h of stepSounds(s.move, m.id)) out.push(once(h.sound, "enter", Math.round((s.at + h.at) * 100) / 100, h.gain));
  out.push(once("chair-sit", "enter", Math.round((plan.enter - COOK.dine + 2.9) * 100) / 100, 0.3));
  out.push(...eatLoop());
  out.push(once("chair-sit", "exit", 0.4, 0.22));
  out.push(once("dish-clink", "exit", Math.round((COOK.leave + plan.exitWalk + 0.9) * 100) / 100, 0.26));
  void exitOf;
  return out;
}

export const COOK_CUES: Record<string, Cue[]> = Object.fromEntries(COOKING.methods.map((m) => [m.move, methodCues(m)]));

const PACED_CUES = new Map<string, Cue[]>();

export function cookCues(move: string | null, walkMms: number | null = null): Cue[] | null {
  if (!move || !COOK_CUES[move]) return null;
  const v = paceOf(walkMms);
  if (v === paceOf(null)) return COOK_CUES[move];
  const key = `${move}:${v}`;
  let hit = PACED_CUES.get(key);
  if (!hit) {
    hit = methodCues(COOKING.methods.find((m) => m.move === move)!, v);
    PACED_CUES.set(key, hit);
  }
  return hit;
}

export function eatCueShift(move: string, walkMms: number | null | undefined, legs: LegTime[] | undefined): { after: number; by: number } | null {
  if ((move !== "eat" && !move.startsWith("eat.")) || !legs) return null;
  const walk = legs.find((l) => l.phase === "enter" && l.kind === "walk");
  if (!walk || walk.ease_mm === undefined) return null;
  const spec = { easeMm: walk.ease_mm, minMs: walk.min_ms ?? 0, grainMs: walk.grain_ms ?? 100 };
  const by = (walkMs(spec, walkMms) - walkMs(spec, null)) / 1000;
  return by === 0 ? null : { after: legs[0].dur, by };
}

export function shiftCues(cues: Cue[], shift: { after: number; by: number } | null): Cue[] {
  if (!shift) return cues;
  return cues.map((c) => (c.kind === "once" && c.when === "enter" && c.at >= shift.after ? { ...c, at: Math.round((c.at + shift.by) * 100) / 100 } : c));
}

export const NEW_COOK_SOUNDS = ["chop", "sizzle", "fryer", "oven-door", "whisk"];
