import { SIP } from "../../src/anim/kits/plaj/buffet-guest";
import { BEACH_ORDERS, plajMove } from "../../src/anim/kits/plaj/buffet-plan";
import { contactKind, contactWindow, shapeOf } from "../../src/anim/kits/salon/snacks";
import { EAT } from "../../src/anim/kits/salon/multistop";
import { fillKind } from "../../src/fx/props/beverages";
import { mealKind } from "../../src/fx/props/meals";
import { contactSuite, full, type Case } from "./contact";

// The beach buffet's orders, eaten on a lounger's side: the house meal's utensil or the piece eaten by hand to the
// mouth through its bite (the right hand: on the lap a knife-and-fork meal is eaten with the fork alone), the drink's
// vessel to the lips through its sip (full in the loop's first cycle), the snack the house way.
const CASES: Case[] = BEACH_ORDERS.map((o): Case => {
  if (o.kind === "drink") return { id: plajMove(o), prop: fillKind(o.drink.id, 1), shape: "vessel", anchor: ["mouth"], hand: "R", window: [SIP.marks[1] + 0.05, SIP.marks[2] - 0.05] };
  if (o.kind === "snack") return { id: plajMove(o), prop: contactKind(o.snack), shape: shapeOf(contactKind(o.snack)).stick ? "stick" : "ball", anchor: ["mouth"], hand: "R", window: contactWindow(o.snack) };
  const hands = o.meal.utensil === "hands";
  return { id: plajMove(o), prop: mealKind(o.meal, hands ? "piece" : "tool"), shape: hands ? "ball" : "stick", anchor: ["mouth"], hand: "R", window: full(EAT.bite) };
});

contactSuite(CASES);
