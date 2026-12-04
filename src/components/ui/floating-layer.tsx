import { createContext, useContext } from "react";

export const FloatingLayerContext = createContext<HTMLElement | null>(null);

export function useFloatingContainer(): HTMLElement {
  return useContext(FloatingLayerContext) ?? document.body;
}
