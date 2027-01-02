import { useCallback, useEffect, useRef, useState } from "react";

import { api, type CollectiveBalance, type CollectiveCredits, type CollectivePrices, type CollectiveStatus, type CollectiveSyncProgress } from "@/lib/api";
import { errorText } from "@/lib/use-action";
import { RULES } from "@/lib/rules.generated";
import { useCheckoutOnOpen } from "./use-server";

const GB = 1024 ** 3;
const PPM = 1_000_000;

export function paidMicro(balance: CollectiveBalance): number {
  return balance.balanceMicro - Math.max(balance.giftMicro, 0) - Math.max(balance.giftReservedMicro ?? 0, 0);
}

export function reservationMicro(prices: CollectivePrices, bytes: number): number {
  return Math.ceil((bytes / GB) * prices.reservationMicroPerGb);
}

export function indexDisk(prices: CollectivePrices, indexBytes: number): number {
  return indexBytes * ((prices.indexDiskPpm || PPM) / PPM);
}

export function dailyMicro(prices: CollectivePrices, paying: { copies: number; bytes: number; indexBytes?: number }, joining: number | null): number {
  const copies = paying.copies + (joining !== null ? 1 : 0);
  const bytes = paying.bytes + (joining ?? 0);
  const index = indexDisk(prices, paying.indexBytes ?? 0);
  return ((bytes / GB) * prices.storageMonthMicroPerGb + (index / GB) * prices.indexMonthMicroPerGb + copies * prices.serverShareMonthMicro) / RULES.daysPerBillingMonth;
}

export function daysLeft(prices: CollectivePrices, balance: CollectiveBalance): number | null {
  const daily = dailyMicro(prices, balance, null);
  if (daily <= 0) return null;
  return balance.availableMicro > 0 ? Math.floor(balance.availableMicro / daily) : 0;
}

export function useCollective() {
  const [status, setStatus] = useState<CollectiveStatus | null>(null);
  const [credits, setCredits] = useState<CollectiveCredits | null>(null);
  const [prices, setPrices] = useState<CollectivePrices | null>(null);
  const [page, setPage] = useState(1);
  const [loadedPage, setLoadedPage] = useState(1);
  const ledgerKey = useRef<string | null>(null);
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
      if (next.creditKey !== ledgerKey.current) {
        ledgerKey.current = next.creditKey;
        if (page !== 1) {
          setPage(1);
          return;
        }
      }
      if (next.creditKey) {
        const loaded = await api.collectiveCredits((page - 1) * pageSize);
        if (!alive.current) return;
        if (loaded && page > 1 && loaded.ledger.items.length === 0 && loaded.ledger.total > 0) {
          setPage(Math.max(1, Math.ceil(loaded.ledger.total / pageSize)));
          return;
        }
        setCredits(loaded);
        setLoadedPage(page);
        if (loaded === null) setStatus(await api.collectiveStatus());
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

  useEffect(() => {
    if (!error) return;
    const timer = window.setInterval(() => void refresh(), 10_000);
    return () => window.clearInterval(timer);
  }, [error, refresh]);

  const configured = status?.configured ?? false;
  const checkout = useCheckoutOnOpen(configured);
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

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    api
      .onCollectiveThreads(() => {
        api.collectiveStatus().then(
          (next) => alive.current && setStatus(next),
          () => undefined,
        );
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
  }, []);

  const pageCount = credits ? Math.max(1, Math.ceil(credits.ledger.total / pageSize)) : 1;

  return { status, credits, prices, checkout, internal: checkout === "internal", progress, error, refresh, page: Math.min(page, pageCount), setPage, pageCount, paging: page !== loadedPage, ledgerPage: loadedPage };
}

export type CollectiveState = ReturnType<typeof useCollective>;
