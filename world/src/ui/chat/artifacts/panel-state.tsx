import { createContext, useCallback, useContext, useMemo, useState } from "react";

import type { Artifact } from "../artifact";

export type PanelView = { mode: "artifact"; artifact: Artifact; editable: boolean } | { mode: "made"; id: string } | { mode: "library" } | null;

export interface ArtifactPanel {
  view: PanelView;
  open: (artifact: Artifact, editable: boolean) => void;
  openMade: (id: string) => void;
  library: () => void;
  close: () => void;
}

export const ArtifactPanelContext = createContext<ArtifactPanel | null>(null);

export function useArtifactPanel(): ArtifactPanel | null {
  return useContext(ArtifactPanelContext);
}

export function useArtifactPanelState(): ArtifactPanel {
  const [view, setView] = useState<PanelView>(null);
  const open = useCallback((artifact: Artifact, editable: boolean) => setView({ mode: "artifact", artifact, editable }), []);
  const openMade = useCallback((id: string) => setView({ mode: "made", id }), []);
  const library = useCallback(() => setView({ mode: "library" }), []);
  const close = useCallback(() => setView(null), []);
  return useMemo(() => ({ view, open, openMade, library, close }), [view, open, openMade, library, close]);
}
