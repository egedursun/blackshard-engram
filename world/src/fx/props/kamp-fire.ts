import * as THREE from "three";
import { G, mat, put } from "../../items/kit";
import { HELD_CLOTH } from "../held";
import { bag, brewInside, cezve, forkGrip, forkRod, forkTip, kindling, marshmallow, match, matchbox, spoon } from "../../station/kamp/fire-stock";
import { KAMP_TONES as T } from "../../station/kamp/theme";
import type { PropBuild } from "./core";
import { addProps } from "./index";
import { LIQUID_GLOW, LIQUID_ROUGH } from "./kamp";

// The fire pastimes' and the coffee's props in the hand, built with the camp's fire stock (station/kamp/fire-stock.ts):
// what the hand takes is the very piece that lay in the chest or stood on the stove table.

export const MARSH_STEPS = 4;

export function marshKind(toast: number): string {
  return `kamp.marsh.t${Math.round(Math.max(0, Math.min(1, toast)) * MARSH_STEPS)}`;
}

function named(name: string, g: THREE.Group): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  out.add(g);
  return out;
}

const PROPS: Record<string, PropBuild> = {
  "kamp.matchbox": () => named("kamp.matchbox", matchbox()),
  "kamp.match": () => named("kamp.match", match("plain")),
  "kamp.match.lit": () => named("kamp.match.lit", match("lit")),
  "kamp.match.spent": () => named("kamp.match.spent", match("spent")),
  "kamp.kindling": () => named("kamp.kindling", kindling()),
  "kamp.kindling.burning": () => named("kamp.kindling.burning", kindling(1)),
  "kamp.fork.grip": () => named("kamp.fork.grip", forkGrip()),
  "kamp.fork.rod": () => named("kamp.fork.rod", forkRod()),
  "kamp.fork.tip": () => named("kamp.fork.tip", forkTip()),
  "kamp.bag": () => named("kamp.bag", bag()),
  "kamp.cezve": () => named("kamp.cezve", cezve()),
  "kamp.spoon": () => named("kamp.spoon", spoon()),
  // The spoon with a heaped spoonful of grounds in its bowl.
  "kamp.spoon.full": () => {
    const g = spoon();
    put(g, G.bev(0.024, 0.012, 0.02, 0.004), mat(T.coffee, { rough: 0.9 }), [0, 0.13 + 0.022 * 0.5 + 0.012, 0.006], { name: "kamp.spoon.grounds" });
    return named("kamp.spoon.full", g);
  },
  // The brew in the cezve: its inside, one metre tall (Held.stretch sets the depth), tinted water to coffee to foam.
  // Satin rather than glossy: a dark, glossy top only mirrored the sky, so the coffee read as clear, bluish water.
  "kamp.brew": () => {
    const o = new THREE.Group();
    o.name = "prop.kamp.brew";
    const w = brewInside();
    put(o, G.box(w, 1, w), mat("#ffffff", { rough: LIQUID_ROUGH }), [0, 0.5, 0], { name: HELD_CLOTH }).userData.selfLit = LIQUID_GLOW;
    return o;
  },
};
for (let n = 0; n <= MARSH_STEPS; n++) PROPS[marshKind(n / MARSH_STEPS)] = () => named(marshKind(n / MARSH_STEPS), marshmallow(n / MARSH_STEPS));

addProps(PROPS);
