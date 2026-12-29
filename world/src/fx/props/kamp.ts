import * as THREE from "three";
import { BEVERAGES } from "../../items/beverages";
import { container, cup, food, plate, type Container, type GrillMeal } from "../../station/kamp/stock";
import type { PropBuild } from "./core";
import { FILL_STEPS } from "./beverages";
import { addProps } from "./index";

// The camp's props in the hand: the cooler's plain containers, the camp cup with a drink in it at every fill step,
// the tin plate and the grill food raw to done. Built with the camp's stock builders (station/kamp/stock.ts), so the
// prop the hand takes is the very piece that stood in the cooler, on the hook or on the shelf.

export const CONTAINERS: Container[] = ["bottle", "can", "carton", "jug", "sport", "coconut"];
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

export function cupKind(id: string | null, level: number): string {
  if (!id || level <= 0) return "kamp.cup";
  const n = Math.max(1, Math.min(FILL_STEPS, Math.round(level * FILL_STEPS)));
  return n >= FILL_STEPS ? `kamp.cup.${id}` : `kamp.cup.${id}.f${n}`;
}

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
for (const b of BEVERAGES.filter((x) => x.served === "cold"))
  for (let n = 1; n <= FILL_STEPS; n++) {
    const kind = cupKind(b.id, n / FILL_STEPS);
    PROPS[kind] = () => named(kind, cup(b.colour, n / FILL_STEPS));
  }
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
