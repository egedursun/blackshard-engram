import { createContext } from "react";

export const CollectiveTick = createContext<(chat: string) => number>(() => 0);

export const CollectiveEpoch = createContext(0);
