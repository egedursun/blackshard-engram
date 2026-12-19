import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

import { installIpc, resetIpc } from "./ipc";

configure({ asyncUtilTimeout: 5000 });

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
  window.Element.prototype.scrollTo ??= function scrollTo() {};
  window.Element.prototype.scrollBy ??= function scrollBy() {};
  const read = <T,>(blob: Blob, how: "readAsArrayBuffer" | "readAsText") =>
    new Promise<T>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as T);
      reader.onerror = () => reject(reader.error);
      reader[how](blob);
    });
  Blob.prototype.arrayBuffer ??= function arrayBuffer(this: Blob) {
    return read<ArrayBuffer>(this, "readAsArrayBuffer");
  };
  Blob.prototype.text ??= function text(this: Blob) {
    return read<string>(this, "readAsText");
  };
  installIpc();
}

afterEach(() => {
  cleanup();
  document.body.removeAttribute("style");
  document.body.removeAttribute("data-scroll-locked");
  resetIpc();
});
