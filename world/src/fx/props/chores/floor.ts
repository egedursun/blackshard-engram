import * as THREE from "three";
import { broomModel, bucketModel, mopModel, squeegeeModel } from "../../../items/chores";
import { block, mat } from "../../../items/kit";
import { TONES } from "../../../scene/theme";
import type { PropBuild } from "../core";

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

export const DUSTER = { w: 0.16, h: 0.024, d: 0.12 };

export const FLOOR_PROPS: Record<string, PropBuild> = {
  chore_broom: () => {
    const o = g("chore_broom");
    broomModel(o, [0, 0, 0], "prop.broom");
    return o;
  },
  chore_mop: () => {
    const o = g("chore_mop");
    mopModel(o, [0, 0, 0], "prop.mop");
    return o;
  },
  chore_bucket: () => {
    const o = g("chore_bucket");
    bucketModel(o, [0, 0, 0], "prop.bucket");
    return o;
  },
  chore_squeegee: () => {
    const o = g("chore_squeegee");
    squeegeeModel(o, [0, 0, 0], "prop.squeegee");
    return o;
  },
  chore_cloth: () => {
    const o = g("chore_cloth");
    const D = DUSTER;
    const cloth = mat(TONES.chores.cloth, { rough: 0.95 });
    block(o, D.w, D.h * 0.6, D.d, cloth, [0, 0, 0], { name: "prop.cloth", r: 0.008 });
    block(o, D.w * 0.92, D.h * 0.45, D.d * 0.5, cloth, [0.004, D.h * 0.55, -D.d * 0.18], { name: "prop.cloth.fold", r: 0.008 });
    return o;
  },
};

