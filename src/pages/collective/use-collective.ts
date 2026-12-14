import { useCallback, useEffect, useRef, useState } from "react";

import { api, type CollectiveCredits, type CollectivePrices, type CollectiveStatus, type CollectiveSyncProgress } from "@/lib/api";
import { errorText } from "@/lib/use-action";

const GB = 1024 ** 3;

export function reservationMicro(prices: CollectivePrices, bytes: number): number {
  return Math.ceil((bytes / GB) * prices.reservationMicroPerGb);
}

export function daysLeft(prices: CollectivePrices, availableMicro: number, bytes: number): number {
  const daily = ((bytes / GB) * prices.storageMonthMicroPerGb + prices.serverShareMonthMicro) / 30;
  return availableMicro > 0 && daily > 0 ? Math.floor(availableMicro / daily) : 0;
}

export function useCollective() {
  const [status, setStatus] = useState<CollectiveStatus | null>(null);
  const [credits, setCredits] = useState<CollectiveCredits | null>(null);
  const [prices, setPrices] = useState<CollectivePrices | null>(null);
  const [page, setPage] = useState(1);
  const [progress, setProgress] = useState<CollectiveSyncProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  const pageSize = credits?.ledger.pageSize || 50;

  const refresh = useCallback(async () => {
    try {
      const next = await api.collectiveStatus();
      if (!alive.current) return;
      setStatus(next);
      setError(null);
      if (next.creditKey) {
        const loaded = await api.collectiveCredits((page - 1) * pageSize);
        if (alive.current) setCredits(loaded);
      } else setCredits(null);
    } catch (err) {
      if (alive.current) setError(errorText(err));
    }
  }, [page, pageSize]);

  useEffect(() => {
    alive.current = true;
    void refresh();
    return () => {
      alive.current = false;
    };
  }, [refresh]);

  const configured = status?.configured ?? false;
  useEffect(() => {
    if (!configured) return;
    let cancelled = false;
    api.collectivePrices().then(
      (p) => !cancelled && setPrices(p),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [configured]);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    api
      .onCollectiveSync((p) => {
        if (p.phase === "done") {
          setProgress(null);
          void refresh();
        } else setProgress(p);
      })
      .then((fn) => {
        if (cancelled) fn();
        else stop = fn;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [refresh]);

  const pageCount = credits ? Math.max(1, Math.ceil(credits.ledger.total / pageSize)) : 1;

  return { status, credits, prices, progress, error, refresh, page, setPage, pageCount };
}

export type CollectiveState = ReturnType<typeof useCollective>;
