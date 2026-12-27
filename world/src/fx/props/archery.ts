import * as THREE from "three";
import { G, mat, put } from "../../items/kit";
import { RANGE_TONES } from "../../items/archery/dims";
import { houseBow } from "../../items/archery/models";
import { arrow } from "../../panel/games/aim/props/arrow";
import { BOW_STATES } from "../../panel/games/aim/props/bow";
import { BOW } from "../../panel/games/aim/props/sizes";
import { PROP_TONES } from "../../scene/theme";
import type { PropBuild } from "./core";
import { addProps } from "./index";

export const ARCHERY_PROPS = { string: BOW.string / 2, states: BOW_STATES.length };

function recurve(k: number): PropBuild {
  return () => {
    const o = new THREE.Group();
    o.name = `prop.recurve.${k}`;
    o.add(houseBow(BOW_STATES[k], false, `prop.recurve.${k}.body`).group);
    return o;
  };
}

export const PROPS: Record<string, PropBuild> = {
  ...Object.fromEntries(BOW_STATES.map((_, k) => [`recurve.${k}`, recurve(k)])),
  "bow.string": () => {
    const o = new THREE.Group();
    o.name = "prop.bow.string";
    put(o, G.cyl(ARCHERY_PROPS.string, ARCHERY_PROPS.string, 1, 6), mat(PROP_TONES.string, { rough: 0.6 }), [0, 0, 0], { name: "prop.string", shadow: false });
    return o;
  },
  "arrow.engram": () => {
    const o = new THREE.Group();
    o.name = "prop.arrow.engram";
    o.add(arrow(RANGE_TONES.engram, "prop.arrow"));
    return o;
  },
};

addProps(PROPS);
