import { createContext, useContext, useLayoutEffect, useState, type RefObject } from "react";

export const FloatingLayerContext = createContext<HTMLElement | null>(null);

export function useFloatingContainer(): HTMLElement {
  return useContext(FloatingLayerContext) ?? document.body;
}

const MIN_ROOM = 160;

export function useRoomBelow(anchor: RefObject<HTMLElement | null>, open: boolean, margin = 20): number | undefined {
  const [room, setRoom] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => {
      const rect = anchor.current?.getBoundingClientRect();
      if (rect) setRoom(Math.max(MIN_ROOM, Math.floor(window.innerHeight - rect.bottom - margin)));
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [anchor, open, margin]);
  return open ? room : undefined;
}
