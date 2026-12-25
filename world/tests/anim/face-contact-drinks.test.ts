import { SIP_WINDOW, SIPS } from "../../src/anim/kits/drinks/moves";
import { WINE } from "../../src/anim/kits/private/wine";
import { beverage, CORNER_WINES, moveOf } from "../../src/items/beverages";
import { contactSuite, within, type Case } from "./contact";

const CASES: Case[] = [
  ...SIPS.map((id): Case => ({ id: moveOf(beverage(id)!), prop: `bev.${id}`, shape: "vessel", anchor: ["mouth"], hand: "R", window: SIP_WINDOW })),
  ...CORNER_WINES.slice(0, 1).map((id): Case => ({ id: `wine.${id}`, prop: `wine_glass.${id}`, shape: "vessel", anchor: ["mouth"], hand: "R", window: within(WINE.loopMarks, 2, WINE.sip) })),
];

contactSuite(CASES);
