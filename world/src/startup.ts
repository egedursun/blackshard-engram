import type { StartupReport } from "./protocol/StartupReport";

// The page's startup timeline, told once to the server as one `startup` log line (diagnostics.rs), so every real
// launch in the owner's log shows where its time went. Marks are milliseconds since the page's navigation began
// (performance.timeOrigin); the server adds its own process-side phases (startup.rs).
//
// Interactive is the first moment, once the first frame is drawn, the house's late rooms and the station are in the
// scene and the panel has signed in (or shown its sign-in form), from which the main thread stays answerable: a timer
// due every `tickMs` runs within `quietMs` of its time `quietTicks` times in a row.
export const STARTUP = { route: "/api/startup", tickMs: 50, quietMs: 50, quietTicks: 10, warmWaitMs: 60_000, giveUpMs: 300_000 } as const;

export const MARKS = ["script", "scene", "first_frame", "panel", "key", "signed_in", "login", "late", "station", "moves", "interactive", "warm"] as const;
export type Mark = (typeof MARKS)[number];

export const SPANS = ["stage", "building", "items", "first_draw", "late_build", "station_build"] as const;
export type Span = (typeof SPANS)[number];

type Now = () => number;
type Wait = (f: () => void, ms: number) => unknown;

export type StartupOptions = {
  panel: boolean;
  now?: Now;
  wait?: Wait;
  origin?: number;
  resources?: () => readonly { name: string; initiatorType: string; responseEnd: number }[];
  document?: () => number;
};

export class Startup {
  readonly marks: Partial<Record<Mark, number>> = {};
  readonly spans: Partial<Record<Span, number>> = {};
  longest = 0;
  blocked = 0;
  private quiet = 0;
  private quietFrom = 0;
  private due = 0;
  private sent = false;
  private send: ((r: StartupReport) => void) | null = null;
  private watching = false;
  private interactiveAt = 0;
  private readonly now: Now;
  private readonly wait: Wait;
  private readonly opts: StartupOptions;
  // Whether this page waits for the panel to sign in before it counts as interactive.
  panel: boolean;
  extra: () => { programs: number; geometries: number; draws: number } = () => ({ programs: 0, geometries: 0, draws: 0 });

  constructor(opts: StartupOptions) {
    this.opts = opts;
    this.panel = opts.panel;
    this.now = opts.now ?? (() => performance.now());
    this.wait = opts.wait ?? ((f, ms) => setTimeout(f, ms));
  }

  mark(name: Mark): void {
    if (this.marks[name] === undefined) this.marks[name] = this.now();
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

  // The scene, the house's late rooms, the station and the panel are all there.
  ready(): boolean {
    const m = this.marks;
    const panel = !this.panel || m.signed_in !== undefined || m.login !== undefined;
    return m.first_frame !== undefined && m.late !== undefined && m.station !== undefined && panel;
  }

  // Watches the main thread from the first mark on; sends the report once interactive and warmed (or given up).
  watch(send: (r: StartupReport) => void): void {
    this.send = send;
    if (this.watching) return;
    this.watching = true;
    this.due = this.now() + STARTUP.tickMs;
    this.wait(() => this.tick(), STARTUP.tickMs);
  }

  tick(): void {
    const at = this.now();
    const late = Math.max(0, at - this.due);
    if (this.marks.interactive === undefined) {
      this.longest = Math.max(this.longest, late);
      if (late > STARTUP.quietMs) this.blocked += late;
      if (late <= STARTUP.quietMs && this.ready()) {
        if (this.quiet === 0) this.quietFrom = at - STARTUP.tickMs;
        this.quiet++;
        if (this.quiet >= STARTUP.quietTicks) {
          this.marks.interactive = Math.max(this.quietFrom, this.latestReady());
          this.interactiveAt = at;
        }
      } else this.quiet = 0;
    }
    const done = this.marks.interactive !== undefined && (this.marks.warm !== undefined || at - this.interactiveAt >= STARTUP.warmWaitMs);
    if (done || at >= STARTUP.giveUpMs) return this.finish();
    this.due = at + STARTUP.tickMs;
    this.wait(() => this.tick(), STARTUP.tickMs);
  }

  private latestReady(): number {
    const m = this.marks;
    const panel = this.panel ? Math.min(m.signed_in ?? Infinity, m.login ?? Infinity) : 0;
    return Math.max(m.first_frame ?? 0, m.late ?? 0, m.station ?? 0, panel);
  }

  finish(): void {
    if (this.sent || !this.send) return;
    this.sent = true;
    this.send(this.report());
  }

  report(): StartupReport {
    const m = (k: Mark) => round(this.marks[k]);
    const s = (k: Span) => round(this.spans[k]);
    const scripts = (this.opts.resources?.() ?? []).filter((r) => r.initiatorType === "script" || r.initiatorType === "link" || r.initiatorType === "other").filter((r) => /\.js(\?|$)/.test(r.name));
    const script = this.marks.script ?? Infinity;
    const bundle = scripts.filter((r) => r.responseEnd <= script).reduce((a, r) => Math.max(a, r.responseEnd), -1);
    const x = this.extra();
    return {
      origin_ms: Math.round(this.opts.origin ?? performance.timeOrigin),
      html_ms: round(this.opts.document?.()),
      bundle_ms: Math.round(bundle),
      script_ms: m("script"),
      scene_ms: m("scene"),
      first_frame_ms: m("first_frame"),
      panel_ms: m("panel"),
      key_ms: m("key"),
      signed_in_ms: m("signed_in"),
      login_ms: m("login"),
      late_ms: m("late"),
      station_ms: m("station"),
      moves_ms: m("moves"),
      interactive_ms: m("interactive"),
      warm_ms: m("warm"),
      stage_ms: s("stage"),
      building_ms: s("building"),
      items_ms: s("items"),
      first_draw_ms: s("first_draw"),
      late_build_ms: s("late_build"),
      station_build_ms: s("station_build"),
      longest_ms: Math.round(this.longest),
      blocked_ms: Math.round(this.blocked),
      programs: x.programs,
      geometries: x.geometries,
      draws: x.draws,
    };
  }
}

function round(v: number | undefined): number {
  return v === undefined || !Number.isFinite(v) ? -1 : Math.round(v);
}

export function postStartup(fetcher: typeof fetch = fetch): (r: StartupReport) => void {
  return (report) => {
    try {
      void fetcher(STARTUP.route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(report), credentials: "same-origin", keepalive: true }).catch(() => undefined);
    } catch {
      void 0;
    }
  };
}

function pageResources(): readonly { name: string; initiatorType: string; responseEnd: number }[] {
  try {
    return performance.getEntriesByType("resource") as PerformanceResourceTiming[];
  } catch {
    return [];
  }
}

function documentEnd(): number | undefined {
  try {
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    return nav?.responseEnd;
  } catch {
    return undefined;
  }
}

let shared: Startup | null = null;

// The one startup clock of this page, shared by the scene (main.ts) and the panel (panel/controller.ts).
export function startup(): Startup {
  shared ??= new Startup({ panel: true, resources: pageResources, document: documentEnd });
  return shared;
}

