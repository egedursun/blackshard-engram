import type { ModelSpec } from "../spec";
import { BENCH_STATIONS } from "./bench";
import { CRAFT_STATIONS } from "./craft";
import { FLOOR_STATIONS } from "./floor";
import { WHEEL_STATIONS } from "./wheel";

export { H } from "./parts";
export { CRAFT } from "./craft";
export { WHEEL } from "./wheel";
export { BENCH, EASEL, PUZZLE, TRAIN } from "./bench";
export { PEDESTAL } from "./floor";

export const STATIONS: Record<string, ModelSpec> = { ...CRAFT_STATIONS, ...WHEEL_STATIONS, ...BENCH_STATIONS, ...FLOOR_STATIONS };
