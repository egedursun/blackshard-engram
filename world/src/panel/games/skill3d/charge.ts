import { useEffect, useRef } from "react";

export type ChargeHandlers = {
  canStart(): boolean;
  onStart(now: number): void;
  onRelease(now: number, held: number): void;
  onCancel(): void;
};

export type Charge = {
  start(now?: number): boolean;
  release(now?: number): void;
  cancel(): void;
  active(): boolean;
  held(now: number): number;
  keyDown(e: { key: string; repeat: boolean; preventDefault(): void }): boolean;
  keyUp(e: { key: string; preventDefault(): void }): boolean;
  pointerDown(e: { button: number }): boolean;
};

export const CHARGE_KEY = " ";

export function createCharge(get: () => ChargeHandlers): Charge {
  let on = false;
  let at = 0;
  const c: Charge = {
    start(now = performance.now()) {
      if (on || !get().canStart()) return false;
      on = true;
      at = now;
      get().onStart(now);
      return true;
    },
    release(now = performance.now()) {
      if (!on) return;
      on = false;
      get().onRelease(now, (now - at) / 1000);
    },
    cancel() {
      if (!on) return;
      on = false;
      get().onCancel();
    },
    active: () => on,
    held: (now) => (on ? (now - at) / 1000 : 0),
    keyDown(e) {
      if (e.key === CHARGE_KEY) {
        e.preventDefault();
        if (!e.repeat) c.start();
        return true;
      }
      if (e.key === "Escape" && on) {
        c.cancel();
        return true;
      }
      return false;
    },
    keyUp(e) {
      if (e.key !== CHARGE_KEY) return false;
      e.preventDefault();
      c.release();
      return true;
    },
    pointerDown(e) {
      if (e.button === 2) {
        c.cancel();
        return true;
      }
      return e.button === 0 && c.start();
    },
  };
  return c;
}

export function useCharge(handlers: ChargeHandlers): Charge {
  const latest = useRef(handlers);
  latest.current = handlers;
  const charge = useRef<Charge | null>(null);
  charge.current ??= createCharge(() => latest.current);
  useEffect(() => {
    const off = () => charge.current?.cancel();
    window.addEventListener("blur", off);
    return () => window.removeEventListener("blur", off);
  }, []);
  return charge.current;
}
