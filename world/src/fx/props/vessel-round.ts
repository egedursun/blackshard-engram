import type * as THREE from "three";
import { G, put } from "../../items/kit";
import { TONES } from "../../scene/theme";

// The round family's core (fx/props/vessels.ts): a turned vessel's dimensions and its body from its lathe profile
// (base to rim). The library (lazy, with the house's drinks) builds every drinks vessel from
// these and adds its radius at a height and the drink's floor, surface and fill; the core loads with the house because the terrace's sand stove,
// a startup item, builds its cezve (POTS) from it.

export type Straw = { r: number; len: number; x: number; tone: number };

export type VesselDims = {
  rim: number;
  base: number;
  h: number;
  foot: number;
  floor?: number;
  grip: number;
  fill: number;
  glass: boolean;
  tone: string;
  handle?: number;
  straw?: Straw;
  waist?: [number, number][];
};

export type Profile = [number, number][];

// The house's turned pots a drink is brewed in: the terrace's copper cezve (fx/props/terrace.ts cezveBody), wide at
// the base, narrowing to its neck and flaring at the lip, its long handle added by its venue. `fill` is its coffee's
// line under the lip.
export const POTS = {
  cezve: { rim: 0.031, base: 0.034, h: 0.08, foot: 0.004, grip: 0.06, fill: 0.76, glass: false, tone: TONES.terrace.copper, waist: [[0.034, 0], [0.0355, 0.012], [0.0285, 0.055], [0.0272, 0.064], [0.031, 0.08]] },
} satisfies Record<string, VesselDims & { waist: Profile }>;

// The vessel's foot and turned wall in `m`, the wall named `name`, its lathe shared under `key`.
export function bodyOn(o: THREE.Object3D, d: VesselDims, pts: Profile, m: THREE.Material, name: string, key: string): void {
  put(o, G.cyl(d.base, d.base, d.foot, 20), m, [0, d.foot / 2, 0]);
  put(o, G.lathe(`bev.vessel.${key}`, pts, 24), m, [0, 0, 0], { name });
}
