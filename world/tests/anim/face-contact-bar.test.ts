import "./bar-fixture";
import { BAR_SIPS, SIP_WINDOW } from "../../src/anim/kits/bar/moves";
import { contactSuite, type Case } from "./contact";

const CASES: Case[] = BAR_SIPS.map((d) => ({ id: `bar.${d}`, prop: `bar.drink.${d}`, shape: "vessel", anchor: ["mouth"], hand: "R", window: SIP_WINDOW }));

contactSuite(CASES);
