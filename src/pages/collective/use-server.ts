import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

import { api, type CollectiveCheckout, type CollectiveServer } from "@/lib/api";

type Snapshot = { server: CollectiveServer | null; checkout: CollectiveCheckout | null };

let snapshot: Snapshot = { server: null, checkout: null };
let serverLoad: Promise<void> | null = null;
let checkoutLoad: Promise<void> | null = null;
const listeners = new Set<() => void>();

function publish(next: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...next };
  for (const listener of listeners) listener();
}

const read = () => snapshot;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function loadServer(force = false) {
  if (!serverLoad || force) {
    serverLoad = api.collectiveServerGet().then(
      (server) => publish({ server }),
      () => {
        serverLoad = null;
      },
    );
  }
  return serverLoad;
}

function loadCheckout(force = false) {
  if (!checkoutLoad || force) {
    checkoutLoad = api.collectivePackages().then(
      (packages) => publish({ checkout: packages.checkout }),
      () => {
        checkoutLoad = null;
      },
    );
  }
  return checkoutLoad;
}

export function serverChanged(server: CollectiveServer) {
  checkoutLoad = null;
  publish({ server, checkout: null });
}

export function hostOf(url: string | null | undefined): string {
  if (!url) return "";
  try {
    return new URL(url).host;
  } catch {
    return url.replace(/^[a-z]+:\/\//i, "").replace(/\/.*$/, "");
  }
}

export function useCollectiveServer() {
  const state = useSyncExternalStore(subscribe, read, read);
  useEffect(() => {
    void loadServer();
  }, []);
  const refresh = useCallback(() => loadServer(true), []);
  return { server: state.server, refresh };
}

export function useCheckout(enabled = true): CollectiveCheckout | null {
  const state = useSyncExternalStore(subscribe, read, read);
  useEffect(() => {
    if (enabled) void loadCheckout();
  }, [enabled, state.server?.url]);
  return enabled ? state.checkout : null;
}

export function useCheckoutOnOpen(enabled: boolean): CollectiveCheckout | null {
  const state = useSyncExternalStore(subscribe, read, read);
  const fresh = useRef(false);
  useEffect(() => {
    if (!enabled) return;
    void loadCheckout(!fresh.current);
    fresh.current = true;
  }, [enabled, state.server?.url]);
  return enabled ? state.checkout : null;
}
