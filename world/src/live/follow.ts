import * as THREE from "three";
import { FOLLOW_EASE, FOLLOW_HEIGHT, groundTarget } from "../scene/camera";

export function followStep(target: THREE.Vector3, lead: { x: number; y: number }, dt: number, snap: boolean): THREE.Vector3 {
  const goal = groundTarget(new THREE.Vector3(lead.x, 0, lead.y), FOLLOW_HEIGHT);
  if (snap) return target.copy(goal);
  return target.lerp(goal, Math.min(1, dt * FOLLOW_EASE));
}
