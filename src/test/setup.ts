import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

import { installIpc, resetIpc } from "./ipc";

class NoopObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): [] {
    return [];
  }
}

if (typeof window !== "undefined") {
  if (!window.matchMedia) {
    window.matchMedia = (query: string) =>
      ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList;
  }
  const scope = globalThis as Record<string, unknown>;
  scope.ResizeObserver ??= NoopObserver;
  scope.IntersectionObserver ??= NoopObserver;
  window.HTMLElement.prototype.scrollIntoView ??= function scrollIntoView() {};
  window.scrollTo = () => undefined;
  installIpc();
}

afterEach(() => {
  cleanup();
  resetIpc();
});
