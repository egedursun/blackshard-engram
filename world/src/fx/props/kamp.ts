import * as THREE from "three";
import { G, mat, put } from "../../items/kit";
import { HELD_CLOTH } from "../held";
import { container, cup, food, liquidInside, plate, type Container, type GrillMeal } from "../../station/kamp/stock";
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
// The open jug's and the ready-made cup's drinks, the same way: the vessel empty, its drink its own liquid, so the
// level falls as the jug pours and as the engram sips through the straw.
export const JUG_LIQUID_KIND = "kamp.jug.liquid";
export const LIDCUP_LIQUID_KIND = "kamp.lidcup.liquid";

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
// How rough the camp's liquids are: satin, so a dark drink (coffee, cola) shows its own colour from the default camera
// instead of mirroring the sky.
export const LIQUID_ROUGH = 0.9;

// How much a camp liquid is lit by its own colour (fx/held.ts tint): a drink deep in a cup or a cezve, in its walls'
// shadow and seen through the pavilion's glass, still reads as its own colour.
export const LIQUID_GLOW = 0.35;

// A liquid: a vessel's inside, one metre tall (Held.stretch sets its depth), its colour the tint (HELD_CLOTH).
function liquid(kind: string, c: "cup" | "jug" | "lidcup"): PropBuild {
  return () => {
    const o = new THREE.Group();
    o.name = `prop.${kind}`;
    const inside = liquidInside(c);
    put(o, G.box(inside.w, 1, inside.d), mat("#ffffff", { rough: LIQUID_ROUGH }), [0, 0.5, 0], { name: HELD_CLOTH }).userData.selfLit = LIQUID_GLOW;
    return o;
  };
}
PROPS[LIQUID_KIND] = liquid(LIQUID_KIND, "cup");
PROPS[JUG_LIQUID_KIND] = liquid(JUG_LIQUID_KIND, "jug");
PROPS[LIDCUP_LIQUID_KIND] = liquid(LIDCUP_LIQUID_KIND, "lidcup");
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
