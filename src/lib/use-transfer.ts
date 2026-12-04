import { useCallback, useEffect, useRef, useState } from "react";

import type { UnlistenFn } from "@tauri-apps/api/event";

export interface TransferStats {
  bytesPerSecond: number | null;
  etaMs: number | null;
}

interface Sample {
  bytes: number;
  at: number;
}

const IDLE: TransferStats = { bytesPerSecond: null, etaMs: null };
const WINDOW_MS = 8_000;
const MIN_SPAN_MS = 1_500;
const FLUSH_MS = 250;

function measure(samples: Sample[], total: number): TransferStats {
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (!first || !last || last.at - first.at < MIN_SPAN_MS || last.bytes <= first.bytes) return IDLE;
  const bytesPerSecond = ((last.bytes - first.bytes) * 1000) / (last.at - first.at);
  return { bytesPerSecond, etaMs: total > last.bytes ? ((total - last.bytes) / bytesPerSecond) * 1000 : 0 };
}

export function useTransferProgress<P extends { downloadedBytes: number; totalBytes: number }>() {
  const [progress, setProgress] = useState<P | null>(null);
  const [stats, setStats] = useState<TransferStats>(IDLE);
  const latest = useRef<P | null>(null);
  const samples = useRef<Sample[]>([]);
  const timer = useRef<number | null>(null);

  const flush = useCallback(() => {
    timer.current = null;
    const p = latest.current;
    if (!p) return;
    setProgress(p);
    setStats(measure(samples.current, p.totalBytes));
  }, []);

  const push = useCallback(
    (p: P, measured = true) => {
      const now = performance.now();
      const list = samples.current;
      const last = list[list.length - 1];
      if (!measured || (last && p.downloadedBytes < last.bytes)) list.length = 0;
      if (measured) {
        list.push({ bytes: p.downloadedBytes, at: now });
        while (list.length > 2 && now - list[0].at > WINDOW_MS) list.shift();
      }
      latest.current = p;
      if (timer.current === null) timer.current = window.setTimeout(flush, FLUSH_MS);
    },
    [flush],
  );

  const reset = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    latest.current = null;
    samples.current = [];
    setProgress(null);
    setStats(IDLE);
  }, []);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  return { progress, stats, push, reset };
}

export function subscribe(register: Promise<UnlistenFn>): () => void {
  let unlisten: UnlistenFn | undefined;
  let cancelled = false;
  void register.then((fn) => {
    if (cancelled) fn();
    else unlisten = fn;
  });
  return () => {
    cancelled = true;
    unlisten?.();
  };
}
