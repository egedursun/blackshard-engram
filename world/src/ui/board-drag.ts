import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { BOARD } from "./board-rules";

export type Drag = { from: number; x: number; y: number; over: number | null };
export type Snap = { from: number; x: number; y: number; back: boolean };

type Press = { from: number; x: number; y: number; id: number; moved: boolean };

export function useBoardDrag({
  enabled,
  canStart,
  hit,
  onDrop,
}: {
  enabled: boolean;
  canStart: (key: number) => boolean;
  hit: (x: number, y: number) => number | null;
  onDrop: (from: number, to: number | null) => boolean;
}) {
  const press = useRef<Press | null>(null);
  const swallow = useRef(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [snap, setSnap] = useState<Snap | null>(null);

  useEffect(() => {
    if (!snap) return;
    if (!snap.back) {
      const raf = requestAnimationFrame(() => setSnap((s) => (s ? { ...s, back: true } : s)));
      return () => cancelAnimationFrame(raf);
    }
    const t = setTimeout(() => setSnap(null), BOARD.snapMs);
    return () => clearTimeout(t);
  }, [snap]);

  useEffect(() => {
    if (!enabled) {
      press.current = null;
      setDrag(null);
    }
  }, [enabled]);

  const down = useCallback(
    (key: number) => (e: ReactPointerEvent<HTMLElement>) => {
      if (!enabled || e.button !== 0 || !canStart(key)) return;
      press.current = { from: key, x: e.clientX, y: e.clientY, id: e.pointerId, moved: false };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    [enabled, canStart],
  );

  const move = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const p = press.current;
      if (!p || p.id !== e.pointerId) return;
      if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) < BOARD.dragStartPx) return;
      p.moved = true;
      setDrag({ from: p.from, x: e.clientX, y: e.clientY, over: hit(e.clientX, e.clientY) });
    },
    [hit],
  );

  const up = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const p = press.current;
      press.current = null;
      if (!p || p.id !== e.pointerId) return;
      e.currentTarget.releasePointerCapture?.(e.pointerId);
      if (!p.moved) return;
      swallow.current = true;
      setDrag(null);
      const to = hit(e.clientX, e.clientY);
      const taken = to !== null && to !== p.from && onDrop(p.from, to);
      if (!taken) setSnap({ from: p.from, x: e.clientX, y: e.clientY, back: false });
    },
    [hit, onDrop],
  );

  const cancel = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const p = press.current;
    press.current = null;
    if (!p?.moved) return;
    setDrag(null);
    setSnap({ from: p.from, x: e.clientX, y: e.clientY, back: false });
  }, []);

  const clicked = useCallback(() => {
    if (!swallow.current) return true;
    swallow.current = false;
    return false;
  }, []);

  const bind = useCallback(
    (key: number) => ({ onPointerDown: down(key), onPointerMove: move, onPointerUp: up, onPointerCancel: cancel }),
    [down, move, up, cancel],
  );

  return { drag, snap, bind, clicked };
}

export function reducedMotion(win: Window | null | undefined): boolean {
  return !!win?.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}
