import * as THREE from "three";
import { G, mat, put } from "../../items/kit";
import { HELD_CLOTH } from "../held";
import { addProps } from "./index";
import { buildDish, buildTool, lookOf, mealKind, vessel } from "./meals";
import { BEACH_MEALS, ICE_CREAM } from "../../anim/kits/plaj/buffet-plan";

// The beach buffet's own props: the cold tray each meal is kept in (in the kiosk's cold cabinet, a steel 1/9
// gastronorm with its food), and each meal's empty house vessel that the food is turned out onto. Box-built, blocky.

export const TRAY = {
  // A 1/9 gastronorm (108 × 176 mm): narrow, so two stand side by side in a door's opening with room for the hands.
  w: 0.11,
  d: 0.18,
  h: 0.065,
  wall: 0.008,
  // The ears the robot holds it by, on its two sides.
  ear: { w: 0.025, d: 0.07, h: 0.008 },
  // The food's top under the rim.
  food: 0.012,
};

// The food each meal's tray holds, its colour.
export const TRAY_FOOD: Record<string, string> = {
  sandwich: "#d8b16a",
  club_sandwich: "#cf9f58",
  wrap: "#e1c48a",
  hummus_pita: "#d9be8c",
  greek_salad: "#7fae4f",
  caesar_salad: "#9cc06a",
  poke_bowl: "#e07a5a",
  sushi: "#f1ece0",
  fruit_plate: "#e8a23c",
  cheese_plate: "#f0d57c",
};

const steel = () => mat("#c6ccd1", { rough: 0.3, metal: 0.55 });

function tray(): THREE.Group {
  const o = new THREE.Group();
  o.name = "prop.plaj.tray";
  const T = TRAY;
  put(o, G.box(T.w, T.wall, T.d), steel(), [0, T.wall / 2, 0], { name: "plaj.tray.floor" });
  for (const z of [-1, 1]) put(o, G.box(T.w, T.h, T.wall), steel(), [0, T.h / 2, z * (T.d / 2 - T.wall / 2)], { name: "plaj.tray.wall" });
  for (const x of [-1, 1]) put(o, G.box(T.wall, T.h, T.d - T.wall * 2), steel(), [x * (T.w / 2 - T.wall / 2), T.h / 2, 0], { name: "plaj.tray.wall" });
  for (const x of [-1, 1]) put(o, G.box(T.ear.w, T.ear.h, T.ear.d), steel(), [x * (T.w / 2 + T.ear.w / 2), T.h - T.ear.h / 2, 0], { name: "plaj.tray.ear" });
  return o;
}

// The food in a tray: a level fill under the rim, tinted to the meal (Held.tint) by the layer that draws it.
function trayFood(): THREE.Group {
  const o = new THREE.Group();
  o.name = "prop.plaj.tray.food";
  const T = TRAY;
  const top = T.h - T.food;
  put(o, G.box(T.w - T.wall * 2 - 0.002, top - T.wall, T.d - T.wall * 2 - 0.002), mat("#d8b16a", { rough: 0.7 }), [0, T.wall + (top - T.wall) / 2, 0], { name: HELD_CLOTH });
  return o;
}

// A meal's own vessel with nothing on it yet: the dish crossfades over it as the food is turned out of the tray.
export function plajEmptyKind(id: string): string {
  return `plaj.empty.${id}`;
}

// The house ice cream is a pastime of its own (served at the terrace's counter in a cone), so the house registers no
// dish for it: the beach serves it in its meal look, a bowl with its spoon.
addProps({
  [mealKind(ICE_CREAM, "dish")]: () => buildDish(ICE_CREAM, "dish"),
  [mealKind(ICE_CREAM, "tool")]: () => buildTool(ICE_CREAM),
  "plaj.tray": tray,
  "plaj.tray.food": trayFood,
  ...Object.fromEntries(
    [...BEACH_MEALS, ICE_CREAM].map((m) => [
      plajEmptyKind(m.id),
      () => {
        const o = new THREE.Group();
        o.name = plajEmptyKind(m.id);
        const l = lookOf(m.id);
        vessel(o, l.vessel, l.tone);
        return o;
      },
    ]),
  ),
});
