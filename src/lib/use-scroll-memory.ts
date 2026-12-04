import { useLayoutEffect, useRef } from "react";

import { prefs } from "@/lib/utils";

const RESTORE_WINDOW_MS = 1500;
const SAVE_DELAY_MS = 150;

export function useScrollMemory<T extends HTMLElement>(key: string) {
  const ref = useRef<T | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const saved = Number(prefs.get(key));
    const target = Number.isFinite(saved) && saved > 0 ? saved : 0;
    const startedAt = performance.now();
    let frame = 0;
    let timer = 0;
    let userScrolled = false;

    const restore = () => {
      if (userScrolled || target === 0) return;
      el.scrollTop = target;
      const reached = Math.abs(el.scrollTop - target) < 2;
      if (!reached && performance.now() - startedAt < RESTORE_WINDOW_MS) {
        frame = requestAnimationFrame(restore);
      }
    };
    restore();

    const save = () => prefs.set(key, String(Math.round(el.scrollTop)));
    const onScroll = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(save, SAVE_DELAY_MS);
    };
    const onUserIntent = () => {
      userScrolled = true;
    };

    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("wheel", onUserIntent, { passive: true });
    el.addEventListener("touchstart", onUserIntent, { passive: true });
    el.addEventListener("keydown", onUserIntent);
    window.addEventListener("pagehide", save);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("wheel", onUserIntent);
      el.removeEventListener("touchstart", onUserIntent);
      el.removeEventListener("keydown", onUserIntent);
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [key]);

  return ref;
}
