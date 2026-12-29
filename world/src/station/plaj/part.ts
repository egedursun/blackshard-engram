import type * as THREE from "three";
import type { AudioEngine } from "../../audio/engine";
import type { SoundBank } from "../../sfx/bank";
import type { SkyInput } from "../../scene/daylight";

// One part of the beach's venue layer (the beach scene, the buffet robot), as index.ts puts them together.
export type PlajPart = {
  group: THREE.Group;
  update(time: number, dt: number, actors: { x: number; y: number }[]): void;
  moving(seen: (s: THREE.Sphere) => boolean): boolean;
  listen(audio: AudioEngine, bank: SoundBank): void;
  roots(): { id: string; x: number; y: number }[];
  // The sky as the World clock sets it (daylight, dusk, the time of day), whenever it changes.
  sky?(i: SkyInput): void;
};
