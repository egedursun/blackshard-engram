import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

class NoopObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): [] {
    return [];
  }
}

const scope = globalThis as Record<string, unknown>;
scope.IS_REACT_ACT_ENVIRONMENT = true;
scope.ResizeObserver ??= NoopObserver;
scope.IntersectionObserver ??= NoopObserver;
window.HTMLElement.prototype.scrollIntoView ??= function scrollIntoView() {};
window.Element.prototype.scrollTo ??= function scrollTo() {};

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  document.body.className = "";
});
