import * as THREE from "three";
import { G, mat, put } from "../../../items/kit";
import { HELD_CLOTH } from "../../held";
import type { PropBuild } from "../core";

export const JUGGLE_BALL = { r: 0.04, colours: ["#c8453c", "#e9c548", "#4672b8"] };

export const FLOOR_PROPS: Record<string, PropBuild> = {
  juggle_ball: () => {
    const o = new THREE.Group();
    o.name = "prop.juggle_ball";
    put(o, G.sphere(JUGGLE_BALL.r), mat(JUGGLE_BALL.colours[0], { rough: 0.55 }), [0, 0, 0], { name: HELD_CLOTH });
    return o;
  },
};
