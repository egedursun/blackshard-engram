import { TONES } from "../../scene/theme";
import { COUNTER_H } from "../salon";

export const MUTFAK_TONES = TONES.mutfak;

export const MUTFAK_ROOM = "mutfak";

export const TOP = COUNTER_H;

export const COUNTER = { top: 0.05, board: { x: -0.25, z: 0.3, w: 0.42, d: 0.28, h: 0.025 }, bowl: { x: 0.2, z: 0.24 }, pass: { x: 0.45, z: 0.26 }, block: { x: -0.82, z: -0.22 } };

export const STOVE = { glass: 0.01, burners: [[-0.2, 0.16, 0.11], [0.2, 0.16, 0.09], [-0.2, -0.14, 0.09], [0.2, -0.14, 0.11]] as [number, number, number][], use: { x: -0.2, z: 0.16 }, knob: { y: 0.82, r: 0.022, gap: 0.09 } };

export const FRYER = { x: 0.12, w: 0.42, d: 0.42, h: 0.2, well: { w: 0.3, d: 0.24, z: 0.02 }, oil: 0.15, panel: 0.06, hook: { y: 0.34, z: -0.12 } };

export const OVEN = { plinth: 0.1, low: 0.82, door: { y: 0.98, h: 0.52, t: 0.04 }, cavity: { y: 1.02, h: 0.44 }, rack: 1.12, hinge: 0.98, top: 2.15, panel: { y: 1.62, h: 0.14 } };

export const PANTRY_SHELF = { h: 2.0, shelves: [0.35, 0.8, 1.25, 1.7], t: 0.03 };

export const STUDIO_TABLE = { plate: 0.02 };
