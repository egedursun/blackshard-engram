import { biteKind } from "../../src/fx/props/kamp-meals";
import { GRILL_MEALS } from "../../src/anim/kits/kamp/grill";
import { AT_MOUTH } from "../../src/anim/kits/kamp/meal";
import { installKamp } from "../kamp/fixture";
import { contactSuite, type Case } from "./contact";

installKamp();

// The camp meals eat with a camp fork (the plate on the lap, no table to cut on, the pieces bite-sized): the bite on
// the fork's tines at the mouth through the loop's bite (anim/kits/kamp/meal.ts AT_MOUTH).
const CASES: Case[] = [
  ...GRILL_MEALS.map((m): Case => ({ id: `kamp_grill.${m}`, prop: biteKind(m), shape: "stick", anchor: ["mouth"], hand: "R", window: AT_MOUTH })),
  { id: "kamp_fish", prop: biteKind("trout"), shape: "stick", anchor: ["mouth"], hand: "R", window: AT_MOUTH },
];

contactSuite(CASES);
