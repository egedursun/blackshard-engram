import { cupKind } from "../../src/anim/kits/terrace/pong";
import { PONG_PLAY, cachedScript, demoPlan } from "../../src/anim/kits/terrace/pong-plan";
import { contactSuite, type Case } from "./contact";

// Beer pong's drink (anim/kits/terrace/pong.ts): the demo's first cycle has the engram drink the cup the owner sank; the
// party cup's near rim is on the lips from the moment it reaches them through the first half of the chug.
const D = PONG_PLAY.drink;
const drink = cachedScript(demoPlan(0, 0), PONG_PLAY.enter).segs.find((s) => s.kind === "drink")!;
const t0 = drink.t0 - PONG_PLAY.enter;

const CASES: Case[] = [{ id: "pong_game", prop: cupKind(1, 0), shape: "vessel", anchor: ["mouth"], hand: "R", window: [t0 + D[4] - 0.05, t0 + D[4] + 0.45] }];

contactSuite(CASES);
