import { dance, practice, robotWatch } from "./dance/moves";
import type { Kit } from "./types";

export const KITS: Kit[] = [
  { kind: "dance_mark", moves: [dance] },
  { kind: "ballet_barre", moves: [practice] },
  { kind: "studio_bench", moves: [robotWatch] },
];
