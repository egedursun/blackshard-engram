import * as THREE from "three";
import type { Venue } from "../layout";
import type { VenueLayer } from "../venues";

// The park's floors and the pond's water (to be built).
export function buildParkScene(_v: Venue, _options: { reducedMotion?: boolean } = {}): VenueLayer {
  const group = new THREE.Group();
  group.name = "park.scene";
  return { group };
}
