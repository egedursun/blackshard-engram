import { useEffect, useRef, useState } from "react";

import { api, type EngramProgress } from "@/lib/api";
import { t } from "@/i18n";

export interface EngramTransfer {
  phase: EngramProgress["phase"] | null;
  percent: number | null;
  done: number;
  total: number;
  etaMs: number | null;
}

const IDLE: EngramTransfer = { phase: null, percent: null, done: 0, total: 0, etaMs: null };

export function useEngramProgress(op: EngramProgress["op"], active: boolean): EngramTransfer {
  const [state, setState] = useState<EngramTransfer>(IDLE);
  const started = useRef<{ at: number; done: number; phase: EngramProgress["phase"] } | null>(null);

  useEffect(() => {
    if (!active) {
      setState(IDLE);
      started.current = null;
      return;
    }
    let alive = true;
    const off = api.onEngramProgress((p) => {
      if (!alive || p.op !== op) return;
      const now = performance.now();
      if ((p.phase === "write" || p.phase === "read") && started.current?.phase !== p.phase) started.current = { at: now, done: p.done, phase: p.phase };
      let etaMs: number | null = null;
      const s = started.current;
      if (s && p.total > 0 && p.done > s.done && now - s.at > 1500) {
        const rate = (p.done - s.done) / (now - s.at);
        etaMs = Math.max(0, (p.total - p.done) / rate);
      }
      setState({ phase: p.phase, percent: p.total > 0 ? Math.min(100, (p.done / p.total) * 100) : null, done: p.done, total: p.total, etaMs });
    });
    return () => {
      alive = false;
      void off.then((f) => f()).catch(() => undefined);
    };
  }, [op, active]);

  return state;
}

export function etaText(ms: number | null): string | null {
  if (ms === null) return null;
  const s = Math.round(ms / 1000);
  if (s < 5) return t.engram.eta.fewSeconds;
  if (s < 60) return t.engram.eta.seconds(s);
  const m = Math.round(s / 60);
  if (m < 60) return t.engram.eta.minutes(m);
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r > 0 ? t.engram.eta.hoursMinutes(h, r) : t.engram.eta.hours(h);
}

export function suggestedEngramName(name: string): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return t.engram.fileName(name, { y: String(d.getFullYear()), m: pad(d.getMonth() + 1), d: pad(d.getDate()), h: pad(d.getHours()), min: pad(d.getMinutes()), s: pad(d.getSeconds()) });
}
