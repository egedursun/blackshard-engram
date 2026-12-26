import { ITEMS as CORRIDOR } from "./corridor";
import type { ModelSpec } from "./spec";

export const CORRIDOR_DECOR: Record<string, string> = {
  "koridor banki": "bench",
  "koridor konsolu": "console",
  "koridor saksiligi": "planter",
  "koridor vitrini": "showcase",
  "koridor tablosu": "gallery",
};

export const ITEMS: Record<string, ModelSpec> = {};

export const DECOR: Record<string, ModelSpec> = Object.fromEntries(Object.entries(CORRIDOR_DECOR).map(([name, kind]) => [name, { ...CORRIDOR[kind], front: "wall" }]));
