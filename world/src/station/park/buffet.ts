import * as THREE from "three";
import type { Venue } from "../layout";
import type { VenueLayer } from "../venues";

// The buffet robot in the park kiosk (to be built).
export function buildBuffet(_v: Venue, _options: { reducedMotion?: boolean } = {}): VenueLayer {
  const group = new THREE.Group();
  group.name = "park.buffet";
  return { group };
}
