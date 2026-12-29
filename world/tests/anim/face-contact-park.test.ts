import { toolHand } from "../../src/anim/kits/salon/meals";
import { EAT } from "../../src/anim/kits/salon/multistop";
import { mealKind, lookOf } from "../../src/fx/props/meals";
import { cupKind } from "../../src/fx/props/park";
import { SERVED } from "../../src/items/meals";
import { THERMOS_BEVERAGES, picnicMove, thermosMove } from "../../src/anim/kits/park/buffet-plan";
import { SIP } from "../../src/anim/kits/park/buffet-thermos";
import { contactSuite, full, type Case } from "./contact";

// The park buffet eats with the house meal styles on the picnic blanket and drinks from the thermos's cup on the
// bench: the same contact rules apply. One picnic per way of eating (utensil and vessel); every thermos drink, its cup
// at the lips while it is still full (the first sip of a cycle) and at the end of the sip, its level a step lower.
const MEALS = [...new Map(SERVED.map((m) => [`${m.utensil}:${lookOf(m.id).vessel}`, m])).values()];

const CASES: Case[] = [
  ...MEALS.map((m): Case => ({ id: picnicMove(m), prop: mealKind(m, m.utensil === "hands" ? "piece" : "tool"), shape: m.utensil === "hands" ? "ball" : "stick", anchor: ["mouth"], hand: toolHand(m), window: full(EAT.bite) })),
  ...THERMOS_BEVERAGES.map((b): Case => ({ id: thermosMove(b), prop: cupKind(b.id, SIP.full), shape: "vessel", anchor: ["mouth"], hand: "L", window: [SIP.up[1], SIP.lips[0] + 0.35] })),
];

contactSuite(CASES);
