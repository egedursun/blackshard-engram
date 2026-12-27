import * as THREE from "three";
import { G, put } from "../../items/kit";
import { ALLEY, ALLEY_TONES } from "../../items/bowling/dims";
import { P } from "../../items/bowling/lane";
import type { PropBuild } from "./core";
import { addProps } from "./index";

export const PROPS: Record<string, PropBuild> = {
  bowling_ball: () => {
    const o = new THREE.Group();
    o.name = "prop.bowling_ball";
    put(o, G.sphere(ALLEY.ball.r), P.ball(ALLEY_TONES.engram), [0, 0, 0], { name: "prop.ball" });
    return o;
  },
};

addProps(PROPS);
