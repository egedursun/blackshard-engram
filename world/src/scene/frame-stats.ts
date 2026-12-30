import type { FrameReport } from "../protocol/FrameReport";

export const FRAME_STATS = { everyMs: 30_000, binMs: 0.25, bins: 800, longMs: 33, route: "/api/frame-stats" };

export const GAME_KINDS = ["chess", "dama", "tavla", "go", "darts", "pool", "bowling", "archery"] as const;

function bin(ms: number): number {
  return Math.min(FRAME_STATS.bins, Math.max(0, Math.floor(ms / FRAME_STATS.binMs)));
}

export function quantile(hist: Uint32Array, count: number, q: number): number {
  if (count <= 0) return 0;
  const rank = Math.min(count, Math.max(1, Math.ceil(q * count)));
  let seen = 0;
  for (let i = 0; i < hist.length; i++) {
    seen += hist[i];
    if (seen >= rank) return (i + 1) * FRAME_STATS.binMs;
  }
  return hist.length * FRAME_STATS.binMs;
}

export class FrameStats {
  readonly gaps = new Uint32Array(FRAME_STATS.bins + 1);
  readonly work = new Uint32Array(FRAME_STATS.bins + 1);
  frames = 0;
  paced = 0;
  long = 0;
  gapMax = 0;
  workMax = 0;
  draws = 0;
  drawsMax = 0;
  triangles = 0;
  trianglesMax = 0;
  errors = 0;
  since: number;

  constructor(now: number) {
    this.since = now;
  }

  frame(gapMs: number | null, workMs: number, draws: number, triangles: number): void {
    this.frames++;
    this.work[bin(workMs)]++;
    if (workMs > this.workMax) this.workMax = workMs;
    this.draws = draws;
    this.triangles = triangles;
    if (draws > this.drawsMax) this.drawsMax = draws;
    if (triangles > this.trianglesMax) this.trianglesMax = triangles;
    if (gapMs === null) return;
    this.paced++;
    this.gaps[bin(gapMs)]++;
    if (gapMs > this.gapMax) this.gapMax = gapMs;
    if (gapMs > FRAME_STATS.longMs) this.long++;
  }

  reset(now: number): void {
    this.gaps.fill(0);
    this.work.fill(0);
    this.frames = 0;
    this.paced = 0;
    this.long = 0;
    this.gapMax = 0;
    this.workMax = 0;
    this.drawsMax = 0;
    this.trianglesMax = 0;
    this.errors = 0;
    this.since = now;
  }
}

export type FrameScene = {
  geometries: number;
  textures: number;
  programs: number;
  heapMb: number;
  width: number;
  height: number;
  pixelRatio: number;
  quality: string;
  focused: boolean;
  follow: boolean;
  warming: boolean;
  restores: number;
  panels: string[];
};

const ms = (v: number) => Math.round(v * 100) / 100;

export function frameReport(s: FrameStats, now: number, scene: FrameScene): FrameReport {
  return {
    window_ms: Math.round(now - s.since),
    frames: s.frames,
    paced: s.paced,
    p50_ms: quantile(s.gaps, s.paced, 0.5),
    p95_ms: quantile(s.gaps, s.paced, 0.95),
    p99_ms: quantile(s.gaps, s.paced, 0.99),
    max_ms: ms(s.gapMax),
    long: s.long,
    work_p50_ms: quantile(s.work, s.frames, 0.5),
    work_p95_ms: quantile(s.work, s.frames, 0.95),
    work_p99_ms: quantile(s.work, s.frames, 0.99),
    work_max_ms: ms(s.workMax),
    draws: s.draws,
    draws_max: s.drawsMax,
    triangles: s.triangles,
    triangles_max: s.trianglesMax,
    geometries: scene.geometries,
    textures: scene.textures,
    programs: scene.programs,
    heap_mb: scene.heapMb,
    width: scene.width,
    height: scene.height,
    pixel_ratio: scene.pixelRatio,
    quality: scene.quality,
    focused: scene.focused,
    follow: scene.follow,
    warming: scene.warming,
    restores: scene.restores,
    errors: s.errors,
    panels: scene.panels,
  };
}

function shown(el: Element | null): boolean {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

export function panelsOpen(doc: Pick<Document, "querySelector">): string[] {
  const out: string[] = [];
  if (shown(doc.querySelector("[data-composer]"))) out.push("chat");
  const pane = doc.querySelector("[data-game-pane]");
  if (pane) {
    out.push("games");
    const kind = pane.getAttribute("data-game-kind");
    if (kind && (GAME_KINDS as readonly string[]).includes(kind)) out.push(kind);
  }
  return out;
}

export function heapMb(perf: Performance): number {
  const used = (perf as Performance & { memory?: { usedJSHeapSize?: number } }).memory?.usedJSHeapSize;
  return typeof used === "number" && Number.isFinite(used) ? Math.round(used / 1048576) : -1;
}

export type Send = (report: FrameReport) => void;

/// Posts a report to a screen diagnostics route and forgets it: a failed post is never the screen's problem.
export function poster<T>(route: string, fetcher: typeof fetch = fetch): (report: T) => void {
  return (report) => {
    try {
      void fetcher(route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(report), credentials: "same-origin", keepalive: true }).catch(() => undefined);
    } catch {
      void 0;
    }
  };
}

export function postFrames(fetcher: typeof fetch = fetch): Send {
  return poster<FrameReport>(FRAME_STATS.route, fetcher);
}

export function reportFrames(
  stats: FrameStats,
  scene: () => FrameScene,
  visible: () => boolean,
  send: Send,
  now: () => number = () => performance.now(),
  every: (fn: () => void, ms: number) => unknown = (fn, ms) => setInterval(fn, ms),
): void {
  every(() => {
    const t = now();
    if (visible() && (stats.frames > 0 || stats.errors > 0)) send(frameReport(stats, t, scene()));
    stats.reset(t);
  }, FRAME_STATS.everyMs);
}
