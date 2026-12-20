import { useSyncExternalStore } from "react";

const QUERY = "(max-width: 767px)";

function subscribe(onChange: () => void): () => void {
  const list = window.matchMedia(QUERY);
  list.addEventListener("change", onChange);
  return () => list.removeEventListener("change", onChange);
}

function snapshot(): boolean {
  return window.matchMedia(QUERY).matches;
}

export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}

const SHORT = "(min-width: 768px) and (max-height: 819px)";

function subscribeShort(onChange: () => void): () => void {
  const list = window.matchMedia(SHORT);
  list.addEventListener("change", onChange);
  return () => list.removeEventListener("change", onChange);
}

export function useIsShortWindow(): boolean {
  return useSyncExternalStore(subscribeShort, () => window.matchMedia(SHORT).matches, () => false);
}
