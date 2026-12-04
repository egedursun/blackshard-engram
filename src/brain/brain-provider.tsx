import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { api, type BrainStats, type ChatMessage } from "@/lib/api";

import type { RegionKey } from "./catalog";
import { computeFill, type BrainFill } from "./fill";
import { clearOrbSources, setOrbSource, useBrainActivity } from "./live";

interface BrainContextValue {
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

const BrainContext = createContext<BrainContextValue | null>(null);

function speaking(m: ChatMessage): boolean {
  if (m.content.text?.trim()) return true;
  return (m.content.blocks ?? []).some((b) => b.type === "text" && b.text.trim().length > 0);
}

export function BrainProvider({ children, onGoTo }: { children: ReactNode; onGoTo: (region: RegionKey) => void }) {
  const [stats, setStats] = useState<BrainStats | null>(null);
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState<RegionKey | null>(null);
  const activity = useBrainActivity();
  const goRef = useRef(onGoTo);
  goRef.current = onGoTo;

  useEffect(() => {
    let alive = true;
    let timer: number | null = null;
    let inflight = false;
    let again = false;
    const load = () => {
      if (inflight) {
        again = true;
        return;
      }
      inflight = true;
      api
        .brainStats()
        .then((s) => alive && setStats(s))
        .catch(() => undefined)
        .finally(() => {
          inflight = false;
          if (again && alive) {
            again = false;
            load();
          }
        });
    };
    load();
    const schedule = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(load, 120);
    };
    const offChanged = api.onBrainChanged(schedule);
    const offExperience = api.onExperienceChanged(schedule);
    return () => {
      alive = false;
      if (timer !== null) window.clearTimeout(timer);
      void offChanged.then((f) => f());
      void offExperience.then((f) => f());
    };
  }, []);

  useEffect(() => {
    const off = api.onChatMessage((m) => {
      if (m.role !== "assistant") return;
      setOrbSource(`turn:${m.sessionId}`, m.status === "streaming" ? (speaking(m) ? 2 : 1) : 0);
    });
    return () => {
      void off.then((f) => f());
      clearOrbSources("turn:");
    };
  }, []);

  const fill = useMemo(() => computeFill(stats, activity), [stats, activity]);

  const openBrain = useCallback((next?: RegionKey | null) => {
    setFocus(next ?? null);
    setOpen(true);
  }, []);
  const closeBrain = useCallback(() => setOpen(false), []);
  const goTo = useCallback((region: RegionKey) => {
    setOpen(false);
    goRef.current(region);
  }, []);

  const value = useMemo<BrainContextValue>(() => ({ fill, loaded: stats !== null, lastExport: stats?.lastExport ?? null, open, focus, openBrain, closeBrain, setFocus, goTo }), [fill, stats, open, focus, openBrain, closeBrain, goTo]);

  return <BrainContext.Provider value={value}>{children}</BrainContext.Provider>;
}

export function useBrain(): BrainContextValue {
  const value = useContext(BrainContext);
  if (!value) throw new Error("useBrain must be used within BrainProvider");
  return value;
}
