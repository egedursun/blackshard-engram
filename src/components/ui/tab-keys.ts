import type { KeyboardEvent } from "react";

const STEP: Record<string, number | "first" | "last"> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: "first", End: "last" };

export function tabKeyTarget(key: string, at: number, enabled: boolean[]): number | null {
  const step = STEP[key];
  const n = enabled.length;
  if (step === undefined || n === 0) return null;
  if (step === "first") return enabled.findIndex(Boolean) >= 0 ? enabled.findIndex(Boolean) : null;
  if (step === "last") {
    for (let i = n - 1; i >= 0; i--) if (enabled[i]) return i;
    return null;
  }
  for (let k = 1; k <= n; k++) {
    const i = (((at + step * k) % n) + n) % n;
    if (enabled[i]) return i;
  }
  return null;
}

export function onTabKeys(e: KeyboardEvent<HTMLElement>, at: number, enabled: boolean[], select: (index: number) => void) {
  const next = tabKeyTarget(e.key, at, enabled);
  if (next === null) return;
  e.preventDefault();
  select(next);
  e.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")[next]?.focus();
}
