import * as THREE from "three";
import { bitesOf, fork, line, float, pieces, piece, rod, tongs, trout, type GrillMeal } from "../../station/kamp/stock";
import { coolerLid } from "../../station/kamp/models";
import type { PropBuild } from "./core";
import { addProps } from "./index";

// The camp meals' props in the hand: each piece of a grill meal and the trout, at every cooking step and bite; the
// grill tongs; the camp fork, bare and with a bite of each meal on it; the rod, its line and the float. Built with
// the camp's stock builders (station/kamp/stock.ts), so a piece the hand takes is the very piece that lay in place;
// and the cooler's lid, which a meal draws while the engram works at the cooler, so the lid moves in the hand's time.

export type CampMeal = GrillMeal | "trout";

export const CAMP_MEALS: CampMeal[] = ["kofte", "kebab", "grilled_chicken", "grilled_salmon", "grilled_vegetables", "trout"];

export const COOK_STEPS = 4;

export const TONGS_KIND = "kamp.tongs";
export const FORK_KIND = "kamp.fork";
export const ROD_KIND = "kamp.rod";
export const LINE_KIND = "kamp.line";
export const FLOAT_KIND = "kamp.float";
export const LID_KIND = "kamp.cooler.lid";

// A bite of each meal, the colour of its cooked flesh.
export const BITE_TONE: Record<CampMeal, string> = { kofte: "#7a4228", kebab: "#8a4a2c", grilled_chicken: "#e8c49a", grilled_salmon: "#f0a07a", grilled_vegetables: "#c9a24a", trout: "#f3e3c8" };

export function pieceCount(meal: CampMeal): number {
  return meal === "trout" ? 1 : pieces(meal).length;
}

export function pieceKind(meal: CampMeal, i: number, step: number, bite: number): string {
  return `kamp.piece.${meal}.${i}.c${step}.b${bite}`;
}

export function biteKind(meal: CampMeal): string {
  return `${FORK_KIND}.${meal}`;
}

function named(name: string, g: THREE.Group): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  out.add(g);
  return out;
}

const PROPS: Record<string, PropBuild> = {
  [TONGS_KIND]: () => named(TONGS_KIND, tongs()),
  [FORK_KIND]: () => named(FORK_KIND, fork(null)),
  [ROD_KIND]: () => named(ROD_KIND, rod()),
  [LINE_KIND]: () => named(LINE_KIND, line()),
  [FLOAT_KIND]: () => named(FLOAT_KIND, float()),
  [LID_KIND]: () => named(LID_KIND, coolerLid()),
};
for (const meal of CAMP_MEALS) {
  PROPS[biteKind(meal)] = () => named(biteKind(meal), fork(BITE_TONE[meal]));
  for (let i = 0; i < pieceCount(meal); i++)
    for (let n = 0; n <= COOK_STEPS; n++)
      for (let b = 0; b < bitesOf(meal); b++) {
        const kind = pieceKind(meal, i, n, b);
        PROPS[kind] = () => named(kind, meal === "trout" ? trout(n / COOK_STEPS, b) : piece(meal, i, n / COOK_STEPS, b));
      }
}
addProps(PROPS);
