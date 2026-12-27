import type { PropBuild } from "./core";
import { addProps } from "./index";
import { CRAFT_PROPS } from "./hobby/craft";
import { BENCH_PROPS } from "./hobby/bench";
import { FLOOR_PROPS } from "./hobby/floor";

export const PROPS: Record<string, PropBuild> = { ...CRAFT_PROPS, ...BENCH_PROPS, ...FLOOR_PROPS };

addProps(PROPS);
