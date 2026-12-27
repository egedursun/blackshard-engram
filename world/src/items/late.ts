import type { ModelSpec } from "./spec";

export type LateGroup = { ITEMS: Record<string, ModelSpec>; DECOR: Record<string, ModelSpec> };

export const LATE_ROOMS: Record<string, () => Promise<LateGroup>> = {
  sinema: () => import("./cinema"),
  muzik: () => import("./music"),
  hobi: () => import("./hobby/index"),
  okculuk: () => import("./archery"),
  bowling: () => import("./bowling"),
};

export function isLateRoom(room: string): boolean {
  return room in LATE_ROOMS;
}
