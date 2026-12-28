import type { AudioReport } from "../protocol/AudioReport";
import type { AudioCause, AudioEngine } from "./engine";
import { REPORT, SHELL, TAP } from "./rules";

export type Send = (report: AudioReport) => void;

export function signature(r: AudioReport): string {
  return [r.state, r.sample_rate, r.shown, r.focused, r.visibility, r.has_focus, r.fade.toFixed(2), r.keep.toFixed(2), r.master, r.media, r.playing, r.resume, r.rebuilds, r.fade_rms_db > TAP.heard, r.keep_rms_db > TAP.heard, r.sink, r.direct].join("|");
}

export function reportAudio(engine: Pick<AudioEngine, "observe" | "report">, send: Send, now: () => number = () => performance.now()): () => void {
  let last = "";
  let lastAt = Number.NEGATIVE_INFINITY;
  let levelAt = Number.NEGATIVE_INFINITY;
  let sent: number[] = [];
  const take = (cause: AudioCause) => {
    const at = now();
    const level = cause === "check" && at - levelAt >= REPORT.levelMs;
    const report = engine.report(cause);
    if (level && report.shown) report.cause = "level";
    const sig = signature(report);
    sent = sent.filter((t) => at - t < REPORT.quietMs);
    const changed = sig !== last;
    const due = (cause === "gesture" && at - lastAt >= REPORT.quietMs) || report.cause === "level";
    const must = cause === "rebuild";
    if (!must && (!(changed || due) || sent.length >= REPORT.burst)) return;
    last = sig;
    lastAt = at;
    if (report.cause === "level") levelAt = at;
    sent.push(at);
    send(report);
  };
  const off = engine.observe(take);
  take("check");
  return off;
}

export function postReport(fetcher: typeof fetch = fetch): Send {
  return (report) => {
    try {
      void fetcher(REPORT.route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(report), credentials: "same-origin", keepalive: true }).catch(() => undefined);
    } catch {
      void 0;
    }
  };
}

export function audibleIn(r: AudioReport): boolean {
  return r.shown && r.focused && Math.max(r.fade_peak, r.keep_peak) >= SHELL.audiblePeak;
}

export type ShellInvoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

export function tellShell(engine: Pick<AudioEngine, "observe" | "report">, invoke: ShellInvoke, now: () => number = () => performance.now()): () => void {
  let last: boolean | null = null;
  let at = Number.NEGATIVE_INFINITY;
  return engine.observe((cause: AudioCause) => {
    if (cause !== "check") return;
    const audible = audibleIn(engine.report(cause));
    const t = now();
    if (audible === last && !(audible && t - at >= SHELL.everyMs)) return;
    last = audible;
    at = t;
    try {
      void Promise.resolve(invoke(SHELL.command, { audible })).catch(() => undefined);
    } catch {
      void 0;
    }
  });
}
