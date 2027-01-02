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

// Single items whose model loads late in a room that loads at startup (the terrace's beer pong table, the game room's
// Go table).
export const LATE_ITEMS: Record<string, () => Promise<LateGroup>> = {
  beer_pong_table: () => import("./pong/index"),
  go_table: () => import("./go"),
};

export function isLateItem(kind: string): boolean {
  return kind in LATE_ITEMS;
}

// Corridor decor whose model loads late (items/hallway.ts): the hall stands, bookcases and record cases, étagères of
// keepsakes, trophies and models, and bench niches.
export const LATE_DECOR: Record<string, () => Promise<LateGroup>> = Object.fromEntries(["askiligi", "kitapligi", "plakligi", "etajeri", "kupaligi", "maketligi", "nisi"].map((k) => [`koridor ${k}`, () => import("./hallway")]));
