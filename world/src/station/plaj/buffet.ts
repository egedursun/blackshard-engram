import * as THREE from "three";
import type { Venue } from "../layout";
import type { PlajPart } from "./part";

// STUB (buffet owner replaces): the beach buffet's robot behind its counter.
export function buildPlajBuffet(v: Venue, options: { reducedMotion?: boolean } = {}): PlajPart {
  void v;
  void options;
  const group = new THREE.Group();
  group.name = "plaj.buffet";
  return { group, update: () => {}, moving: () => false, listen: () => {}, roots: () => [] };
}
