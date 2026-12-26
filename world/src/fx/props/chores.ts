import type { PropBuild } from "./core";
import { addProps } from "./index";
import { FLOOR_PROPS } from "./chores/floor";
import { KITCHEN_PROPS } from "./chores/kitchen";
import { LINEN_PROPS } from "./chores/linen";

export const PROPS: Record<string, PropBuild> = { ...FLOOR_PROPS, ...KITCHEN_PROPS, ...LINEN_PROPS };

addProps(PROPS);
