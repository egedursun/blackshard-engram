import type * as THREE from "three";
import type { AudioEngine } from "../../audio/engine";
import type { SoundBank } from "../../sfx/bank";
import type { Venue } from "../layout";
import type { SkyInput } from "../../scene/daylight";

// A venue's own scene, drawn inside its footprint over the station's floor, kerb, gate and lights.
// update: every drawn frame, with every visible actor's floor position (time is 0 under reduced motion).
// moving: whether something of the venue moves where the camera sees it, so frames keep coming.
// listen: once, when the sound bank is ready (also when the station loads after the sound started).
// sky: the World clock's sky (daylight, dusk, time of day) when the station loads and whenever it changes.
// roots: the venue's own robots' floor positions after the last update, by a stable id, for the screen's snap log.
export type VenueLayer = {
  group: THREE.Group;
  update?(time: number, dt: number, actors: { x: number; y: number }[]): void;
  moving?(seen: (s: THREE.Sphere) => boolean): boolean;
  listen?(audio: AudioEngine, bank: SoundBank): void;
  roots?(): { id: string; x: number; y: number }[];
  sky?(i: SkyInput): void;
};

export const VENUE_SCENES: Record<string, (venue: Venue) => VenueLayer> = {};
