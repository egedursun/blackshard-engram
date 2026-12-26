import * as THREE from "three";
import { GEAR_TONES, gamePad } from "../../items/gameroom-gear";
import type { PropBuild } from "./core";

export const PROPS: Record<string, PropBuild> = {
  game_pad: () => {
    const o = new THREE.Group();
    o.name = "prop.game_pad";
    o.add(gamePad(GEAR_TONES.padB));
    return o;
  },
};
