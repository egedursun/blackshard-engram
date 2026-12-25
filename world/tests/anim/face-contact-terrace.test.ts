import "./terrace-fixture";
import { CIGAR } from "../../src/anim/kits/terrace/cigar";
import { CIGARETTE } from "../../src/anim/kits/terrace/cigarette";
import { drinkSip } from "../../src/anim/kits/terrace/drink";
import { iceSip } from "../../src/anim/kits/terrace/icecream";
import { contactSuite, full, within, type Case } from "./contact";

const CASES: Case[] = [
  { id: "cigarette", prop: "cigarette", shape: "stick", anchor: ["mouth"], hand: "R", window: [CIGARETTE.loopMarks[1], CIGARETTE.loopMarks[2]] },
  { id: "cigar", prop: "cigar", shape: "stick", anchor: ["mouth"], hand: "R", window: [CIGAR.loopMarks[1], CIGAR.loopMarks[2]] },
  { id: "cigar", prop: "whisky_glass", shape: "vessel", anchor: ["mouth"], hand: "R", window: within(CIGAR.sipMarks, 3, [0.25, 0.8]) },
  { id: "tea", prop: "tea_glass", shape: "vessel", anchor: ["mouth"], hand: "R", window: full(drinkSip()) },
  { id: "turkish_coffee", prop: "coffee_cup", shape: "vessel", anchor: ["mouth"], hand: "R", window: full(drinkSip()) },
  { id: "ice_cream", prop: "ice_cream_cone", shape: "ball", anchor: ["mouth"], hand: "L", window: full(iceSip()) },
];

contactSuite(CASES);
