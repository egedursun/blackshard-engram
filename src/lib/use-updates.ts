import { useSyncExternalStore } from "react";

import { api, type UpdateStatus } from "@/lib/api";

let status: UpdateStatus | null = null;
let stop: (() => void) | null = null;
const listeners = new Set<() => void>();
let rows = 0;
const rowListeners = new Set<() => void>();

function subscribeRows(listener: () => void) {
  rowListeners.add(listener);
  return () => rowListeners.delete(listener);
}

export function showRow(): () => void {
  rows += 1;
  for (const l of rowListeners) l();
  return () => {
    rows -= 1;
    for (const l of rowListeners) l();
  };
}

export function useRowShown(): boolean {
  return useSyncExternalStore(subscribeRows, () => rows > 0);
}

function set(next: UpdateStatus) {
  status = next;
  for (const l of listeners) l();
}

function start() {
  let alive = true;
  let off: (() => void) | undefined;
  api
    .onUpdatesStatus(set)
    .then((fn) => {
      if (alive) off = fn;
      else fn();
    })
    .catch(() => undefined);
  api.updatesStatus().then(
    (next) => alive && set(next),
    () => undefined,
  );
  stop = () => {
    alive = false;
    off?.();
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!stop) start();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && stop) {
      stop();
      stop = null;
      status = null;
    }
  };
}

export function useUpdates(): UpdateStatus | null {
  return useSyncExternalStore(subscribe, () => status);
}

async function run(action: () => Promise<UpdateStatus>) {
  try {
    set(await action());
  } catch {
    undefined;
  }
}

export const updates = {
  check: () => run(api.updatesCheck),
  install: () => run(api.updatesInstall),
  later: () => run(api.updatesLater),
};

export function percentOf(s: Pick<UpdateStatus, "downloaded" | "total">): number | null {
  if (!s.total || s.total <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((s.downloaded / s.total) * 100)));
}
