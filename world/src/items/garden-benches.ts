import { ITEMS as CORRIDOR } from "./corridor";
import type { ModelSpec } from "./spec";

export const GARDEN_BENCH_DECOR: Record<string, "north" | "south" | "east" | "west"> = {
  "bahce banki kuzey": "north",
  "bahce banki guney": "south",
  "bahce banki dogu": "east",
  "bahce banki bati": "west",
};

export const ITEMS: Record<string, ModelSpec> = {};

export const DECOR: Record<string, ModelSpec> = Object.fromEntries(Object.entries(GARDEN_BENCH_DECOR).map(([name, front]) => [name, { ...CORRIDOR.garden_bench, front }]));
