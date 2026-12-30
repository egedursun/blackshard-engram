import type * as THREE from "three";
import type { AudioEngine } from "../../audio/engine";
import type { SoundBank } from "../../sfx/bank";
import type { Box } from "../../house";
import type { Venue } from "../layout";
import type { DrawnRoot } from "../../live/hitch";
import type { SkyInput } from "../../scene/daylight";
import type { VenueDoors } from "./doors";

// A venue's own scene, drawn inside its footprint over the station's floor, kerb, gate and lights.
// update: every drawn frame, with every visible actor's floor position (time is 0 under reduced motion).
// moving: whether something of the venue moves where the camera sees it, so frames keep coming.
// listen: once, when the sound bank is ready (also when the station loads after the sound started).
// setNight: the house's night level (0 day .. 1 night), when the venue draws its own night light.
// sky: the World clock's sky (daylight, dusk, time of day) when the station loads and whenever it changes.
// roots: the venue's own robots' floor positions after the last update, by a stable id, for the screen's snap log.
// doors, leaves: the venue's sliding doors, for the door gates.
export type VenueLayer = {
  group: THREE.Group;
  update?(time: number, dt: number, actors: { x: number; y: number }[]): void;
  moving?(seen: (s: THREE.Sphere) => boolean): boolean;
  listen?(audio: AudioEngine, bank: SoundBank): void;
  setNight?(amount: number): void;
  roots?(): DrawnRoot[];
  sky?(i: SkyInput): void;
  // The venue's sliding doors (station/venues/doors.ts): each door and how far open it is, and every leaf's box.
  doors?(): { name: string; center: { x: number; y: number }; box: Box; open: number }[];
  leaves?(): { door: string; box: Box }[];
  // The doors' leaves, which the station draws together with every other venue's (station/venues/doors.ts).
  sliding?: VenueDoors;
  // Asks for a frame when something the venue draws changed between frames (a texture that finished loading), so a
  // screen that draws only on demand (a still, an idle loop) shows it.
  redraw?(ask: () => void): void;
};

export const VENUE_SCENES: Record<string, (venue: Venue) => VenueLayer> = {};
