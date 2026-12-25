import { BRUSH } from "../../src/anim/kits/private/bath";
import { WINE } from "../../src/anim/kits/private/wine";
import { DESK_MOVES } from "../../src/anim/kits/review/desk";
import { COFFEE, DRINK } from "../../src/anim/kits/salon/kitchen";
import { SNACK } from "../../src/anim/kits/salon/fridge";
import { EAT } from "../../src/anim/kits/salon/multistop";
import { FRUIT } from "../../src/anim/kits/salon/seating";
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
];

contactSuite(CASES);
