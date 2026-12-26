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
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { applyPose } from "../../src/character/pose";
import { buildLive } from "../../src/fx/live";
import { spot } from "../../src/anim/spots";
import { move } from "../../src/anim/moves";
import { SCORES, loopSeconds } from "../../src/anim/kits/music/score";
import { obbOf, type OBB } from "../obb";
import { FPS, bodiesFor, itemsFor, runFor } from "./harness";

import { CIGAR } from "../../src/anim/kits/terrace/cigar";
import { CIGARETTE } from "../../src/anim/kits/terrace/cigarette";
import { drinkSip } from "../../src/anim/kits/terrace/drink";
import { iceSip } from "../../src/anim/kits/terrace/icecream";
import { CONTACT, contactSuite, faceOf, full, within, type Case } from "./contact";

const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;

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
  { id: "violin", prop: "violin", shape: "rest", anchor: ["chin"], hand: null, window: [0, loopSeconds(SCORES.violin)] },
  { id: "flute", prop: "flute", shape: "lip", anchor: ["mouth"], hand: null, window: [0, loopSeconds(SCORES.flute)] },
  { id: "cigarette", prop: "cigarette", shape: "stick", anchor: ["mouth"], hand: "R", window: [CIGARETTE.loopMarks[1], CIGARETTE.loopMarks[2]] },
  { id: "cigar", prop: "cigar", shape: "stick", anchor: ["mouth"], hand: "R", window: [CIGAR.loopMarks[1], CIGAR.loopMarks[2]] },
  { id: "cigar", prop: "whisky_glass", shape: "vessel", anchor: ["mouth"], hand: "R", window: within(CIGAR.sipMarks, 3, [0.25, 0.8]) },
  { id: "tea", prop: "tea_glass", shape: "vessel", anchor: ["mouth"], hand: "R", window: full(drinkSip()) },
  { id: "turkish_coffee", prop: "coffee_cup", shape: "vessel", anchor: ["mouth"], hand: "R", window: full(drinkSip()) },
  { id: "ice_cream", prop: "ice_cream_cone", shape: "ball", anchor: ["mouth"], hand: "L", window: full(iceSip()) },
  ...SERVED.map((m): Case => ({ id: mealMove(m), prop: mealKind(m, m.utensil === "hands" ? "piece" : "tool"), shape: m.utensil === "hands" ? "ball" : "stick", anchor: ["mouth"], hand: toolHand(m), window: full(EAT.bite) })),
];

contactSuite(CASES);

const SHOULDER = { contact: CONTACT, sink: 0.02 };

function pointToObb(p: THREE.Vector3, o: OBB): { out: number; depth: number } {
  const d = p.clone().sub(o.center);
  let out = 0;
  let depth = Infinity;
  for (let i = 0; i < 3; i++) {
    const v = d.dot(o.axes[i]);
    const over = Math.abs(v) - o.half[i];
    if (over > 0) out += over * over;
    depth = Math.min(depth, -over);
  }
  return { out: Math.sqrt(out), depth: out > 0 ? 0 : depth };
}

describe("the harp leans on the player's right shoulder", () => {
  it.skipIf(pick && !pick.has("harp"))("harp rests its soundbox top on the rig's right shoulder through the loop without sinking into it", () => {
    const m = move("harp");
    const problems: string[] = [];
    for (const body of bodiesFor(m))
      for (const item of itemsFor(m)) {
        const run = runFor(m, item, { body });
        const rig = faceOf(body).rig;
        const live = buildLive(spot(item!).place);
        let shoulder: THREE.Mesh | null = null;
        rig.root.traverse((o) => {
          if (o.name === "body.shoulder" && o.parent?.name === "upperArm.R") shoulder = o as THREE.Mesh;
        });
        if (!shoulder) throw new Error("no right shoulder");
        const sh = shoulder as THREE.Mesh;
        const n = Math.round(m.loop * FPS);
        let far = 0;
        let sink = 0;
        for (let i = 0; i <= n; i += 3) {
          const af = run.actor.at(m.enter + Math.min((i / FPS), m.loop - 1e-3));
          rig.root.position.set(af.x, af.rootY, af.y);
          rig.root.rotation.y = af.heading;
          applyPose(rig, af.pose);
          rig.root.updateMatrixWorld(true);
          const state = af.items.find((x) => x.id === live.id);
          if (state) live.update(state);
          live.root.updateMatrixWorld(true);
          const boxes: OBB[] = [];
          live.root.traverse((o) => {
            if (o.name === "harp.soundbox" && (o as THREE.Mesh).isMesh) boxes.push(obbOf(o as THREE.Mesh));
          });
          const top = boxes.reduce((a, b) => (b.center.y > a.center.y ? b : a));
          const pos = sh.geometry.getAttribute("position");
          let best = Infinity;
          let deep = 0;
          for (let k = 0; k < pos.count; k++) {
            const p = new THREE.Vector3().fromBufferAttribute(pos, k).applyMatrix4(sh.matrixWorld);
            const r = pointToObb(p, top);
            best = Math.min(best, r.out);
            deep = Math.max(deep, r.depth);
          }
          far = Math.max(far, best);
          sink = Math.max(sink, deep);
        }
        if (far > SHOULDER.contact) problems.push(`${body} ${item}: soundbox top ${far.toFixed(3)} m from the right shoulder`);
        if (sink > SHOULDER.sink) problems.push(`${body} ${item}: shoulder sinks ${sink.toFixed(3)} m into the soundbox`);
      }
    expect(problems).toEqual([]);
  });
});
