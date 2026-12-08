import { useCallback, useEffect, useRef, useState } from "react";

import { api } from "@/lib/api";

export type PanelView = { mode: "artifact"; id: string; from: "chat" | "library" } | { mode: "made"; id: string } | { mode: "library" } | { mode: "live"; blockId: string } | null;

export interface ArtifactPanel {
  view: PanelView;
  dirty: boolean;
  pending: boolean;
  setDirty: (dirty: boolean) => void;
  guard: (action: () => void) => void;
  confirmDiscard: () => void;
  cancelDiscard: () => void;
  open: (id: string, from?: "chat" | "library") => void;
  openMade: (id: string) => void;
  library: () => void;
  close: () => void;
}

export function useArtifactPanel({ activeId, running, draftBlock }: { activeId: string | null; running: boolean; draftBlock: string | null }): ArtifactPanel {
  const [view, setView] = useState<PanelView>(null);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<(() => void) | null>(null);
  const state = useRef({ view, dirty, activeId, running, dismissed: false });
  state.current = { ...state.current, view, dirty, activeId, running };

  useEffect(() => {
    if (!running) state.current.dismissed = false;
  }, [running]);

  useEffect(() => {
    const now = state.current;
    if (draftBlock) {
      if (now.dirty || now.dismissed || (now.view?.mode === "live" && now.view.blockId === draftBlock)) return;
      setView({ mode: "live", blockId: draftBlock });
    } else if (now.view?.mode === "live") {
      setView(null);
    }
  }, [draftBlock]);

  const guard = useCallback((action: () => void) => {
    if (state.current.dirty) setPending(() => action);
    else action();
  }, []);

  const open = useCallback((id: string, from: "chat" | "library" = "chat") => guard(() => setView({ mode: "artifact", id, from })), [guard]);
  const openMade = useCallback((id: string) => guard(() => setView({ mode: "made", id })), [guard]);
  const library = useCallback(() => guard(() => setView({ mode: "library" })), [guard]);
  const close = useCallback(
    () =>
      guard(() => {
        if (state.current.running) state.current.dismissed = true;
        setView(null);
      }),
    [guard],
  );

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    api
      .onArtifactChanged((change) => {
        const now = state.current;
        if (change.version === 0) {
          if (now.view?.mode === "artifact" && now.view.id === change.id) setView(now.view.from === "library" ? { mode: "library" } : null);
          return;
        }
        if (!now.running || now.dirty || now.dismissed || !change.sessionId || change.sessionId !== now.activeId) return;
        if (now.view?.mode === "artifact" && now.view.id === change.id) return;
        setView({ mode: "artifact", id: change.id, from: "chat" });
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const confirmDiscard = useCallback(() => {
    const action = pending;
    setPending(null);
    setDirty(false);
    state.current.dirty = false;
    action?.();
  }, [pending]);

  const cancelDiscard = useCallback(() => setPending(null), []);

  return { view, dirty, pending: pending !== null, setDirty, guard, confirmDiscard, cancelDiscard, open, openMade, library, close };
}
