import { contactKind, contactWindow, shapeOf } from "../../src/anim/kits/salon/snacks";
import { SNACKS, moveId } from "../../src/items/snacks";
import { contactSuite, type Case } from "./contact";

const CASES: Case[] = SNACKS.map((s) => ({
  id: moveId(s),
  prop: contactKind(s),
  shape: shapeOf(contactKind(s)).stick ? "stick" : "ball",
  anchor: ["mouth"],
  hand: "R",
  window: contactWindow(s),
}));

contactSuite(CASES);
