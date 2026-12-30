import type { StartupReport } from "./protocol/StartupReport";
import { poster } from "./scene/frame-stats";
import { launch, type Launch, type Mark, type Span } from "./launch";

// The page's startup timeline, told once to the server as one `startup` log line (server/src/startup.rs), so every real
// launch in the owner's log shows where its time went. Marks are milliseconds since the page's navigation began
// (performance.timeOrigin); the server adds its own process-side phases.
//
// Interactive is the first moment, once the first frame is drawn, the house's late rooms and the station are in the
// scene and the panel has signed in (or shown its sign-in form), from which the main thread stays answerable: a timer
// due every `tickMs` runs within `quietMs` of its time `quietTicks` times in a row.
export const STARTUP = { route: "/api/startup", tickMs: 50, quietMs: 50, quietTicks: 10, warmWaitMs: 120_000, giveUpMs: 300_000 } as const;

export const MARKS: readonly Mark[] = ["script", "scene", "first_frame", "panel", "key", "signed_in", "login", "late", "station", "moves", "interactive", "prime", "warm"];
export const SPANS: readonly Span[] = ["stage", "building", "items", "first_draw", "late_build", "station_build", "station_wait", "station_draw"];

type Now = () => number;
type Wait = (f: () => void, ms: number) => unknown;

export type StartupOptions = {
  now?: Now;
  wait?: Wait;
  origin?: number;
  resources?: () => readonly { name: string; responseEnd: number }[];
  document?: () => number | undefined;
};

// Watches the main thread for one page's launch (its marks in `launch`) and sends the report once.
export class Startup {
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

  constructor(
    readonly launch: Launch,
    private readonly opts: StartupOptions = {},
  ) {
    this.now = opts.now ?? launch.now;
    this.wait = opts.wait ?? ((f, ms) => setTimeout(f, ms));
    launch.finish = () => this.finish();
  }

  get marks(): Partial<Record<Mark, number>> {
    return this.launch.marks;
  }

  get spans(): Partial<Record<Span, number>> {
    return this.launch.spans;
  }

  // The scene, the house's late rooms, the station and the panel are all there.
  ready(): boolean {
    const m = this.marks;
    const panel = !this.launch.panel || m.signed_in !== undefined || m.login !== undefined;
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
    const panel = this.launch.panel ? Math.min(m.signed_in ?? Infinity, m.login ?? Infinity) : 0;
    return Math.max(m.first_frame ?? 0, m.late ?? 0, m.station ?? 0, panel);
  }

  finish(): void {
    if (this.sent || !this.send) return;
    this.sent = true;
    this.send(this.report());
  }

  report(): StartupReport {
    const scripts = (this.opts.resources?.() ?? []).filter((r) => /\.js(\?|$)/.test(r.name));
    const script = this.marks.script ?? Infinity;
    const bundle = scripts.filter((r) => r.responseEnd <= script).reduce((a, r) => Math.max(a, r.responseEnd), -1);
    const i = this.launch.info;
    const out: Record<string, number> = { origin_ms: Math.round(this.opts.origin ?? performance.timeOrigin), html_ms: round(this.opts.document?.()), bundle_ms: Math.round(bundle) };
    for (const k of MARKS) out[`${k}_ms`] = round(this.marks[k]);
    for (const k of SPANS) out[`${k}_ms`] = round(this.spans[k]);
    return { ...out, longest_ms: Math.round(this.longest), blocked_ms: Math.round(this.blocked), programs: i?.programs?.length ?? -1, geometries: i?.memory.geometries ?? -1, draws: i?.render.calls ?? -1 } as StartupReport;
  }
}

function round(v: number | undefined): number {
  return v === undefined || !Number.isFinite(v) ? -1 : Math.round(v);
}

export function postStartup(fetcher: typeof fetch = fetch): (r: StartupReport) => void {
  return poster<StartupReport>(STARTUP.route, fetcher);
}

function pageResources(): readonly { name: string; responseEnd: number }[] {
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

// Starts watching this page's launch and posts its report to the server once.
export function watchStartup(l: Launch = launch()): Startup {
  const s = new Startup(l, { resources: pageResources, document: documentEnd });
  s.watch(postStartup());
  return s;
}
