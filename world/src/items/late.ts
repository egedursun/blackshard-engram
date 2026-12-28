import type { ModelSpec } from "./spec";

export type LateGroup = { ITEMS: Record<string, ModelSpec>; DECOR: Record<string, ModelSpec> };

export const LATE_ROOMS: Record<string, () => Promise<LateGroup>> = {
  sinema: () => import("./cinema"),
  muzik: () => import("./music"),
  hobi: () => import("./hobby/index"),
  bowling: () => import("./bowling"),
  okculuk: () => import("./archery"),
  sera: () => import("./greenhouse"),
  makine: () => import("./makine/index"),
  dans: () => import("./dans/index"),
  karaoke: () => import("./karaoke/index"),
  spa: () => import("./spa/index"),
  mutfak: () => import("./mutfak/index"),
};

export function isLateRoom(room: string): boolean {
  return room in LATE_ROOMS;
}
