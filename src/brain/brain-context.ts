import { createContext } from "react";

import type { RegionKey } from "./catalog";
import type { BrainFill } from "./fill";

export interface BrainContextValue {
  fill: BrainFill;
  loaded: boolean;
  lastExport: number | null;
  open: boolean;
  focus: RegionKey | null;
  openBrain: (focus?: RegionKey | null) => void;
  closeBrain: () => void;
  setFocus: (focus: RegionKey | null) => void;
  goTo: (region: RegionKey) => void;
}

export const BrainContext = createContext<BrainContextValue | null>(null);
