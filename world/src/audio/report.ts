import type { AudioReport } from "../protocol/AudioReport";
import type { AudioCause, AudioEngine } from "./engine";
import { REPORT } from "./rules";

export type Send = (report: AudioReport) => void;

export function signature(r: AudioReport): string {
  return [r.state, r.sample_rate, r.shown, r.focused, r.visibility, r.has_focus, r.fade.toFixed(2), r.keep.toFixed(2), r.master, r.media, r.playing, r.resume, r.rebuilds].join("|");
}

export function reportAudio(engine: Pick<AudioEngine, "observe" | "report">, send: Send, now: () => number = Date.now): () => void {
  let last = "";
  let lastAt = Number.NEGATIVE_INFINITY;
  let sent: number[] = [];
  const take = (cause: AudioCause) => {
    const report = engine.report(cause);
    const sig = signature(report);
    const at = now();
    sent = sent.filter((t) => at - t < REPORT.quietMs);
    const changed = sig !== last;
    const due = cause === "gesture" && at - lastAt >= REPORT.quietMs;
    if (!(changed || due) || sent.length >= REPORT.burst) return;
    last = sig;
    lastAt = at;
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
