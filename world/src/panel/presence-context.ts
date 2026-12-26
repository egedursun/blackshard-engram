import { createContext, useContext, useSyncExternalStore } from "react";

import { EMPTY, PresenceStore, type Presence } from "../presence/store";

export const PresenceContext = createContext<PresenceStore | null>(null);

export function usePresence(): Presence {
  const store = useContext(PresenceContext);
  return useSyncExternalStore(store?.subscribe ?? (() => () => {}), store?.get ?? (() => EMPTY));
}
