import { SIP_K, restoranDrinkMove, restoranMealMove } from "../../src/anim/kits/kafe/guest";
import { toolHand } from "../../src/anim/kits/salon/meals";
import { EAT } from "../../src/anim/kits/salon/multistop";
import { mealKind } from "../../src/fx/props/meals";
import { installKafeSokak } from "../restoran/fixture";
import { DRINKS, MEALS } from "../restoran/orders";
import { contactSuite, full, type Case } from "./contact";

installKafeSokak();

// The restaurant eats with the house meal styles and drinks with the house vessel grips, as the café does.
const CASES: Case[] = [
  ...MEALS.map((m): Case => ({ id: restoranMealMove(m), prop: mealKind(m, m.utensil === "hands" ? "piece" : "tool"), shape: m.utensil === "hands" ? "ball" : "stick", anchor: ["mouth"], hand: toolHand(m), window: full(EAT.bite) })),
  ...DRINKS.map((b): Case => ({ id: restoranDrinkMove(b), prop: `bev.${b.id}`, shape: "vessel", anchor: ["mouth"], hand: "R", window: SIP_K.lips })),
];

contactSuite(CASES);
