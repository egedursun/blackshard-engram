import { BRUSH } from "../../src/anim/kits/private/bath";
import { WINE } from "../../src/anim/kits/private/wine";
import { DESK_MOVES } from "../../src/anim/kits/review/desk";
import { COFFEE, DRINK } from "../../src/anim/kits/salon/kitchen";
import { SNACK } from "../../src/anim/kits/salon/fridge";
import { EAT } from "../../src/anim/kits/salon/multistop";
import { SERVED, mealMove } from "../../src/items/meals";
import { mealKind } from "../../src/fx/props/meals";
import { toolHand } from "../../src/anim/kits/salon/meals";
import { FRUIT } from "../../src/anim/kits/salon/seating";
import { CIGAR } from "../../src/anim/kits/terrace/cigar";
import { CIGARETTE } from "../../src/anim/kits/terrace/cigarette";
import { drinkSip } from "../../src/anim/kits/terrace/drink";
import { iceSip } from "../../src/anim/kits/terrace/icecream";
import { contactSuite, full, within, type Case } from "./contact";

const CASES: Case[] = [
  { id: "brush", prop: "toothbrush", shape: "stick", anchor: ["mouth"], hand: "R", window: [BRUSH.loopMarks[0], BRUSH.loopMarks[1]] },
  { id: "drink", prop: "tall_glass", shape: "vessel", anchor: ["mouth"], hand: "R", window: full(DRINK.sip) },
  { id: "coffee", prop: "espresso", shape: "vessel", anchor: ["mouth"], hand: "R", window: full(COFFEE.sip) },
  { id: "wine", prop: "wine_glass", shape: "vessel", anchor: ["mouth"], hand: "R", window: within(WINE.loopMarks, 2, WINE.sip) },
  { id: "snack", prop: "snack_bar", shape: "stick", anchor: ["mouth"], hand: "R", window: full(SNACK.bite) },
  { id: "fruit", prop: "fruit", shape: "ball", anchor: ["mouth"], hand: "R", window: full(FRUIT.bite) },
  { id: "eat", prop: "fork", shape: "stick", anchor: ["mouth"], hand: "R", window: full(EAT.bite) },
  { id: "listen_audio", prop: "headphones", shape: "pad", anchor: ["ear.L", "ear.R"], hand: null, window: [0, DESK_MOVES.listen.loop] },
  { id: "search_audio", prop: "headphones", shape: "pad", anchor: ["ear.R"], hand: null, window: [0, DESK_MOVES.scrub.loop] },
  { id: "cigarette", prop: "cigarette", shape: "stick", anchor: ["mouth"], hand: "R", window: [CIGARETTE.loopMarks[1], CIGARETTE.loopMarks[2]] },
  { id: "cigar", prop: "cigar", shape: "stick", anchor: ["mouth"], hand: "R", window: [CIGAR.loopMarks[1], CIGAR.loopMarks[2]] },
  { id: "cigar", prop: "whisky_glass", shape: "vessel", anchor: ["mouth"], hand: "R", window: within(CIGAR.sipMarks, 3, [0.25, 0.8]) },
  { id: "tea", prop: "tea_glass", shape: "vessel", anchor: ["mouth"], hand: "R", window: full(drinkSip()) },
  { id: "turkish_coffee", prop: "coffee_cup", shape: "vessel", anchor: ["mouth"], hand: "R", window: full(drinkSip()) },
  { id: "ice_cream", prop: "ice_cream_cone", shape: "ball", anchor: ["mouth"], hand: "L", window: full(iceSip()) },
  ...SERVED.map((m): Case => ({ id: mealMove(m), prop: mealKind(m, m.utensil === "hands" ? "piece" : "tool"), shape: m.utensil === "hands" ? "ball" : "stick", anchor: ["mouth"], hand: toolHand(m), window: full(EAT.bite) })),
];

contactSuite(CASES);
