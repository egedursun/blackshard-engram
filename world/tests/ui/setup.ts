import { act } from "react";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeAll } from "vitest";

import { forgetAutoOpened } from "../../src/ui/chat/artifact";
import { setLanguage } from "../../src/ui/chat/blackshard/i18n";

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

const offline = (async () => {
  throw new TypeError("Failed to fetch");
}) as typeof fetch;
scope.fetch = offline;
window.fetch = offline;

export const mounted: { unmount: () => void }[] = [];

beforeAll(async () => {
  await Promise.all([import("../../src/ui/chat/markdown").then((m) => m.markdownReady), import("../../src/ui/chat/trace").then((m) => m.traceReady), import("../../src/ui/chat/viewer"), import("../../src/panel/settings"), import("../../src/panel/activity"), import("../../src/panel/info"), import("../../src/ui/chat/artifacts/artifact-panel"), import("../../src/panel/tasks")]);
});

afterEach(() => {
  for (const m of mounted.splice(0)) act(() => m.unmount());
  setLanguage("en");
  cleanup();
  document.body.replaceChildren();
  document.body.className = "";
  forgetAutoOpened();
});
