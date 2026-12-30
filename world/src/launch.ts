// The page's startup marks: milliseconds since its navigation began (performance.timeOrigin). This small recorder is
// all the startup bundle carries; the main-thread watch and the report (startup.ts) load after the first frame.
export type Mark = "script" | "scene" | "first_frame" | "panel" | "key" | "signed_in" | "login" | "late" | "station" | "moves" | "interactive" | "prime" | "warm";
export type Span = "stage" | "building" | "items" | "first_draw" | "late_build" | "station_build" | "station_wait" | "station_draw";

export class Launch {
  readonly marks: Partial<Record<Mark, number>> = {};
  readonly spans: Partial<Record<Span, number>> = {};
  // Whether this page waits for the panel to sign in before it counts as interactive.
  panel = true;
  // The renderer's counters, read when the report is made.
  info?: { programs?: unknown[] | null; memory: { geometries: number }; render: { calls: number } };
  // Sends the report now (set by the watch once it runs).
  finish?: () => void;

  constructor(readonly now: () => number = () => performance.now()) {}

  mark(name: Mark): void {
    this.marks[name] ??= this.now();
  }

  // Runs `fn` and keeps how long its first run took.
  span<T>(name: Span, fn: () => T): T {
    if (this.spans[name] !== undefined) return fn();
    const t = this.now();
    try {
      return fn();
    } finally {
      this.spans[name] = this.now() - t;
    }
  }
}

let shared: Launch | null = null;

// The one startup recorder of this page, shared by the scene (main.ts) and the panel (panel/controller.ts).
export function launch(): Launch {
  return (shared ??= new Launch());
}
