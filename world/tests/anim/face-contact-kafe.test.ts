import { SIP_K, kafeDrinkMove, kafeMealMove } from "../../src/anim/kits/kafe/guest";
import { toolHand } from "../../src/anim/kits/salon/meals";
import { EAT } from "../../src/anim/kits/salon/multistop";
import { mealKind } from "../../src/fx/props/meals";
import { installKafe } from "../kafe/fixture";
import { DRINKS, MEALS } from "../kafe/orders";
import { contactSuite, full, type Case } from "./contact";

installKafe();

// The café eats with the house meal styles and drinks with the house vessel grips: the same contact rules apply.
const CASES: Case[] = [
  ...MEALS.map((m): Case => ({ id: kafeMealMove(m), prop: mealKind(m, m.utensil === "hands" ? "piece" : "tool"), shape: m.utensil === "hands" ? "ball" : "stick", anchor: ["mouth"], hand: toolHand(m), window: full(EAT.bite) })),
  ...DRINKS.map((b): Case => ({ id: kafeDrinkMove(b), prop: `bev.${b.id}`, shape: "vessel", anchor: ["mouth"], hand: "R", window: SIP_K.lips })),
];

contactSuite(CASES);
