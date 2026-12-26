import * as THREE from "three";
import { RIG_SHADOW } from "./rules";

export function castRigShadows(root: THREE.Object3D): void {
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = !RIG_SHADOW.skip.test(o.name);
  });
}
