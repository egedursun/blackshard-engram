import type * as THREE from "three";
import type { AudioEngine } from "../../audio/engine";
import type { SoundBank } from "../../sfx/bank";

// One part of the beach's venue layer (the beach scene, the buffet robot), as index.ts puts them together.
export type PlajPart = {
  group: THREE.Group;
  update(time: number, dt: number, actors: { x: number; y: number }[]): void;
  moving(seen: (s: THREE.Sphere) => boolean): boolean;
  listen(audio: AudioEngine, bank: SoundBank): void;
  roots(): { id: string; x: number; y: number }[];
};
