import { ARCHERY_FX } from "./archery/fx";
import { archeryMove } from "./archery/moves";
import type { Kit } from "./types";
import "../../fx/props/archery";

export const KITS: Kit[] = [
  { kind: "bow_rack", moves: [archeryMove], fx: ARCHERY_FX.rack },
  { kind: "archery_target", moves: [], fx: ARCHERY_FX.target },
];
