import { useCallback, useEffect, useRef, useState } from "react";

import type { UnlistenFn } from "@tauri-apps/api/event";

import { api, toBackendError } from "@/lib/api";
import { subscribe, useTransferProgress, type TransferStats } from "@/lib/use-transfer";

export type DownloadKind = "speech" | "voice" | "face" | "vision" | "body" | "dna" | "image" | "music" | "perception";

export interface InstallTask<P> {
  active: boolean;
  progress: P | null;
  stats: TransferStats;
  stageStartedAt: number | null;
  stopping: "pause" | "cancel" | null;
  error: string | null;
  start: () => void;
  pause: () => void;
  cancel: () => void;
  dismissError: () => void;
}

interface Options<S, P> {
  kind: DownloadKind;
  status: S | null;
  onStatus: (status: S) => void;
  running: (status: S) => boolean;
  fetchStatus: () => Promise<S>;
  run: () => Promise<S>;
  listen: (handler: (p: P) => void) => Promise<UnlistenFn>;
  stageOf?: (p: P) => string;
  measured?: (p: P) => boolean;
}

const ADOPT_POLL_MS = 2_000;

export function useInstallTask<S, P extends { downloadedBytes: number; totalBytes: number }>(options: Options<S, P>): InstallTask<P> {
  const { kind, status } = options;
  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stopping, setStopping] = useState<"pause" | "cancel" | null>(null);
  const [stage, setStage] = useState<{ name: string; at: number } | null>(null);
  const { progress, stats, push, reset } = useTransferProgress<P>();
  const running = useRef(false);
  const opts = useRef(options);
  opts.current = options;

  const refresh = useCallback(() => {
    void opts.current
      .fetchStatus()
      .then((next) => opts.current.onStatus(next))
      .catch((err) => setError(toBackendError(err).message));
  }, []);

  const isRunning = status !== null && options.running(status);
  useEffect(() => {
    if (isRunning) setActive(true);
  }, [isRunning]);

  useEffect(
    () =>
      subscribe(
        opts.current.listen((p) => {
          const name = opts.current.stageOf?.(p) ?? "download";
          if (name === "done") return;
          push(p, opts.current.measured?.(p) ?? true);
          setStage((s) => (s?.name === name ? s : { name, at: Date.now() }));
          setActive(true);
        }),
      ),
    [push],
  );

  useEffect(() => {
    if (!active || running.current) return;
    const id = window.setInterval(() => {
      void opts.current
        .fetchStatus()
        .then((next) => {
          if (opts.current.running(next) || running.current) return;
          opts.current.onStatus(next);
          setActive(false);
          setStopping(null);
        })
        .catch(() => undefined);
    }, ADOPT_POLL_MS);
    return () => window.clearInterval(id);
  }, [active]);

  const start = useCallback(() => {
    if (running.current) return;
    running.current = true;
    setActive(true);
    setError(null);
    setStopping(null);
    setStage(null);
    reset();
    opts.current
      .run()
      .then((next) => opts.current.onStatus(next))
      .catch((err) => {
        const e = toBackendError(err);
        if (e.code !== "cancelled") setError(e.message);
        refresh();
      })
      .finally(() => {
        running.current = false;
        setActive(false);
        setStopping(null);
      });
  }, [reset, refresh]);

  const pause = useCallback(() => {
    setStopping("pause");
    api.downloadStop(kind, false).catch((err) => {
      setStopping(null);
      setError(toBackendError(err).message);
    });
  }, [kind]);

  const cancel = useCallback(() => {
    if (running.current || active) {
      setStopping("cancel");
      api.downloadStop(kind, true).catch((err) => {
        setStopping(null);
        setError(toBackendError(err).message);
      });
      return;
    }
    reset();
    setError(null);
    api
      .downloadStop(kind, true)
      .then(refresh)
      .catch((err) => setError(toBackendError(err).message));
  }, [kind, active, reset, refresh]);

  const dismissError = useCallback(() => setError(null), []);

  return { active, progress, stats, stageStartedAt: stage?.at ?? null, stopping, error, start, pause, cancel, dismissError };
}
