import * as THREE from "three";
import type { Venue } from "../layout";
import type { PlajPart } from "./part";

// STUB (scene owner replaces): the beach's own scene.
export function buildPlaj(v: Venue, options: { reducedMotion?: boolean } = {}): PlajPart {
  void v;
  void options;
  const group = new THREE.Group();
  group.name = "plaj";
  return { group, update: () => {}, moving: () => false, listen: () => {}, roots: () => [] };
}
