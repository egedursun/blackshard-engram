import type { Bus } from "./bus";
import type { WorldViewModel } from "./view";

export type Shared = { bus: Bus; view: WorldViewModel };

let current: Shared | null = null;

export function share(s: Shared): void {
  current = s;
}

export function shared(): Shared | null {
  return current;
}
