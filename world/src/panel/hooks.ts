import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from "react";

import type { PanelController } from "./controller";
import { t, type Key } from "./strings";

const TICK_MS = 1_000;

export const ControllerContext = createContext<PanelController | null>(null);

export function useController(): PanelController {
  const c = useContext(ControllerContext);
  if (!c) throw new Error("panel controller missing");
  return c;
}

export function usePanel<T>(select: (c: PanelController) => T): T {
  const c = useController();
  return useSyncExternalStore(c.subscribe, () => select(c));
}

export function useTr(): (key: Key, vars?: Record<string, string | number>) => string {
  const lang = usePanel((c) => c.ui.lang);
  return useCallback((key: Key, vars?: Record<string, string | number>) => t(lang, key, vars), [lang]);
}

export function useNow(active: boolean): number {
  const c = useController();
  const [now, setNow] = useState(() => c.now());
  useEffect(() => {
    setNow(c.now());
    if (!active) return;
    const id = setInterval(() => setNow(c.now()), TICK_MS);
    return () => clearInterval(id);
  }, [c, active]);
  return now;
}
