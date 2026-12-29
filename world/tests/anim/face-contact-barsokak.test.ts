import { BAR_SIPS, SIP_WINDOW } from "../../src/anim/kits/bar/moves";
import { STREET_BAR } from "../../src/anim/kits/barsokak/plan";
import { installKafeSokak } from "../restoran/fixture";
import { contactSuite, type Case } from "./contact";

installKafeSokak();

// At the bar's counter and its high tables the glass meets the lips the house bar's way, for every kind of glass.
const CASES: Case[] = [STREET_BAR.counter, STREET_BAR.high].flatMap((p) => BAR_SIPS.map((d): Case => ({ id: `${p}${d}`, prop: `bar.drink.${d}`, shape: "vessel", anchor: ["mouth"], hand: "R", window: SIP_WINDOW })));

contactSuite(CASES);
