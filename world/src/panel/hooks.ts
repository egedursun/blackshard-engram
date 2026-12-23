import { createContext, useCallback, useContext, useSyncExternalStore } from "react";

import type { PanelController } from "./controller";
import { t, type Key } from "./strings";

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
