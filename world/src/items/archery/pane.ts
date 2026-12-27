import * as THREE from "three";
import { BOW } from "../../panel/games/aim/props/sizes";

export { ARROW, BOW } from "../../panel/games/aim/props/sizes";
export { bowRoutine, ease, hashOf, stepAt, type Routine } from "../../panel/games/aim/routine";
export { PROP_TONES } from "../../scene/theme";

export const BOW_STATES = [0, 1 / 3, 2 / 3, 1];

export function nockAt(draw: number): THREE.Vector3 {
  const full = BOW.draw - 0.044;
  return new THREE.Vector3(0, BOW.rest.y + 0.006, BOW.brace + (full - BOW.brace) * draw);
}
