import { ATOLYE_DECOR, ATOLYE_ITEMS } from "./command/atolye";
import { KOMUTA_DECOR, KOMUTA_ITEMS } from "./command/komuta";
import { LAB_DECOR, LAB_ITEMS } from "./command/lab";
import type { ModelSpec } from "./spec";

export const ITEMS: Record<string, ModelSpec> = { ...KOMUTA_ITEMS, ...ATOLYE_ITEMS, ...LAB_ITEMS };

export const DECOR: Record<string, ModelSpec> = { ...KOMUTA_DECOR, ...ATOLYE_DECOR, ...LAB_DECOR };
