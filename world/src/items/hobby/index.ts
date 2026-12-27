import type { ModelSpec } from "../spec";
import { DISPLAY_DECOR } from "./displays";
import { STATIONS } from "./stations";

export const ITEMS: Record<string, ModelSpec> = STATIONS;
export const DECOR: Record<string, ModelSpec> = DISPLAY_DECOR;
