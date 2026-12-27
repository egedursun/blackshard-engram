import * as THREE from "three";
import { G, mat, put } from "../../items/kit";
import { RANGE, RANGE_TONES } from "../../items/archery/dims";
import { houseBow } from "../../items/archery/models";
import { houseArrow } from "../../items/archery/bow-model";
import { BOW, BOW_STATES } from "../../items/archery/pane";
import { PROP_TONES } from "../../scene/theme";
import type { PropBuild } from "./core";
import { addProps } from "./index";

export const ARCHERY_PROPS = { string: BOW.string / 2, states: BOW_STATES.length };

function recurve(): THREE.Group {
  const o = new THREE.Group();
  o.name = "prop.recurve";
  BOW_STATES.forEach((d, k) => {
    const state = houseBow(d, false, `prop.recurve.${k}`).group;
    state.visible = k === 0;
    o.add(state);
  });
  o.userData.states = true;
  return o;
}

function bowString(limb: string): THREE.Group {
  const o = new THREE.Group();
  o.name = `prop.bow.string.${limb}`;
  put(o, G.cyl(ARCHERY_PROPS.string, ARCHERY_PROPS.string, 1, 6), mat(PROP_TONES.string, { rough: 0.6 }), [0, 0, 0], { name: "prop.string", shadow: false });
  return o;
}

export const PROPS: Record<string, PropBuild> = {
  recurve,
  "bow.string.upper": () => bowString("upper"),
  "bow.string.lower": () => bowString("lower"),
  "arrow.engram": () => {
    const o = new THREE.Group();
    o.name = "prop.arrow.engram";
    o.add(houseArrow(RANGE_TONES.engram, "prop.arrow"));
    return o;
  },
  "arrow.flying": () => {
    const o = new THREE.Group();
    o.name = "prop.arrow.flying";
    const a = houseArrow(RANGE_TONES.engram, "prop.arrow.flying");
    a.scale.set(RANGE.arrow.girth, RANGE.arrow.girth, 1);
    o.add(a);
    return o;
  },
};

addProps(PROPS);
