import type { ModelSpec } from "../spec";
import { pongTable } from "./models";

// The terrace's beer pong table, a late item (items/late.ts LATE_ITEMS): its model loads after the screen starts, so
// the startup bundle stays within its budget; it is placed exactly as the terrace's startup items are.
export const ITEMS: Record<string, ModelSpec> = {
  beer_pong_table: { build: pongTable },
};

export const DECOR: Record<string, ModelSpec> = {};
