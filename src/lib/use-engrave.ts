import { useCallback, useEffect, useRef, useState } from "react";

import { api, toBackendError, type EngraveStatus, type StyleProgress } from "@/lib/api";

const RUNNING_POLL = 4_000;
const IDLE_POLL = 30_000;

export function engravePercent(status: EngraveStatus): number {
  return status.total > 0 ? Math.round((status.done / status.total) * 100) : 0;
}

export function stylePercent(style: StyleProgress): number {
  return style.total > 0 ? Math.floor((style.labelled / style.total) * 100) : 0;
}

export function styleStage(status: EngraveStatus): StyleProgress | null {
  const style = status.style;
  if (!style || status.total <= 0 || status.done < status.total) return null;
  return style.labelled + style.skipped < style.total ? style : null;
}

export function useEngrave({ onError }: { onError?: (message: string) => void } = {}) {
  const [status, setStatus] = useState<EngraveStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const failures = useRef(0);
  const loaded = useRef(false);
  const errorRef = useRef(onError);
  errorRef.current = onError;
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const next = await api.engraveStatus();
      failures.current = 0;
      loaded.current = true;
      if (alive.current) {
        setStatus(next);
        setLoadError(null);
      }
    } catch (err) {
      failures.current += 1;
      if (alive.current && (!loaded.current || failures.current > 1)) setLoadError(toBackendError(err).message);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void refresh();
    let unlisten: (() => void) | null = null;
    api
      .onEngraveStatus((next) => alive.current && setStatus(next))
      .then((u) => {
        if (alive.current) unlisten = u;
        else u();
      })
      .catch(() => undefined);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      alive.current = false;
      unlisten?.();
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);

  const phase = status?.phase;
  useEffect(() => {
    if (!phase) return;
    const timer = window.setInterval(() => void refresh(), phase === "running" ? RUNNING_POLL : IDLE_POLL);
    return () => window.clearInterval(timer);
  }, [phase, refresh]);

  const act = useCallback(async (action: () => Promise<EngraveStatus>) => {
    setBusy(true);
    try {
      const next = await action();
      if (alive.current) setStatus(next);
      return true;
    } catch (err) {
      errorRef.current?.(toBackendError(err).message);
      void refresh();
      return false;
    } finally {
      if (alive.current) setBusy(false);
    }
  }, [refresh]);

  const start = useCallback(() => act(api.engraveStart), [act]);
  const resume = useCallback(() => act(api.engraveResume), [act]);
  const cancel = useCallback(() => act(api.engraveCancel), [act]);

  return { status, busy, start, resume, cancel, refresh, loadError };
}
