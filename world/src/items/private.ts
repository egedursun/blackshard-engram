import * as bath from "./private/bath";
import * as bedroom from "./private/bedroom";
import * as gym from "./private/gym";
import * as vanity from "./private/vanity";
import type { ModelSpec } from "./spec";

export const ITEMS: Record<string, ModelSpec> = { ...bedroom.ITEMS, ...bath.ITEMS, ...gym.ITEMS, ...vanity.ITEMS };

export const DECOR: Record<string, ModelSpec> = { ...bedroom.DECOR, ...bath.DECOR, ...gym.DECOR, ...vanity.DECOR };
