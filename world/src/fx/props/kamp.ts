import * as THREE from "three";
import { G, mat, put } from "../../items/kit";
import { HELD_CLOTH } from "../held";
import { STOCK, container, cup, food, plate, type Container, type GrillMeal } from "../../station/kamp/stock";
import type { PropBuild } from "./core";
import { addProps } from "./index";

// The camp's props in the hand: the cooler's plain containers, the camp cup and the drink in it as its own liquid,
// the tin plate and the grill food raw to done. Built with the camp's stock builders (station/kamp/stock.ts), so the
// prop the hand takes is the very piece that stood in the cooler, on the hook or on the shelf.

export const CONTAINERS: Container[] = ["bottle", "can", "carton", "jug", "sport", "coconut", "lidcup"];
export const GRILL_MEALS: GrillMeal[] = ["kofte", "kebab", "grilled_chicken", "grilled_salmon", "grilled_vegetables"];
export const COOK_STEPS = 4;

function named(name: string, g: THREE.Group): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  out.add(g);
  return out;
}

export function containerKind(c: Container, o: { open?: boolean; cap?: boolean } = {}): string {
  return `kamp.${c}${o.open ? ".open" : ""}${o.cap === false ? ".uncapped" : ""}`;
}

// The camp cup is always the empty cup; the drink in it is the liquid prop, tinted the drink's colour and stretched
// to its depth (anim/kits/kamp/drink.ts liquidIn).
export const CUP_KIND = "kamp.cup";
export const LIQUID_KIND = "kamp.liquid";

export function foodKind(meal: GrillMeal, cooked: number, onPlate: boolean): string {
  const n = Math.round(Math.max(0, Math.min(1, cooked)) * COOK_STEPS);
  return `kamp.${onPlate ? "plate" : "food"}.${meal}.c${n}`;
}

const PROPS: Record<string, PropBuild> = {
  "kamp.cup": () => named("kamp.cup", cup(null, 0)),
  "kamp.plate": () => named("kamp.plate", plate()),
};
for (const c of CONTAINERS)
  for (const o of [{}, { open: true }, { cap: false }]) {
    const kind = containerKind(c, o);
    PROPS[kind] = () => named(kind, container(c, o));
  }
// The liquid: the cup's inside, one metre tall (Held.stretch sets its depth), its colour the tint (HELD_CLOTH).
PROPS[LIQUID_KIND] = () => {
  const o = new THREE.Group();
  o.name = `prop.${LIQUID_KIND}`;
  const inner = STOCK.cup.w - STOCK.cup.wall * 2 - 0.002;
  put(o, G.box(inner, 1, inner), mat("#ffffff", { rough: 0.2 }), [0, 0.5, 0], { name: HELD_CLOTH });
  return o;
};
for (const m of GRILL_MEALS)
  for (let n = 0; n <= COOK_STEPS; n++) {
    const k = n / COOK_STEPS;
    PROPS[foodKind(m, k, false)] = () => named(foodKind(m, k, false), food(m, k));
    PROPS[foodKind(m, k, true)] = () => {
      const g = plate();
      const f = food(m, k);
      f.position.y = 0.003;
      g.add(f);
      return named(foodKind(m, k, true), g);
    };
  }

addProps(PROPS);
