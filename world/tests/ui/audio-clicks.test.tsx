import { act } from "@testing-library/react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import { AudioEngine, type AudioHost } from "../../src/audio/engine";
import { FakeContext, MemoryStore } from "../audio/fake";

class Interrupted extends FakeContext {
  constructor() {
    super();
    this.state = "interrupted";
  }
}

const restore: (() => void)[] = [];

afterEach(() => {
  while (restore.length) restore.pop()!();
  document.body.innerHTML = "";
});

function stale() {
  const hasFocus = document.hasFocus;
  const visibility = Object.getOwnPropertyDescriptor(document, "visibilityState");
  document.hasFocus = () => false;
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
  restore.push(() => {
    document.hasFocus = hasFocus;
    if (visibility) Object.defineProperty(document, "visibilityState", visibility);
    else delete (document as { visibilityState?: string }).visibilityState;
  });
}

describe("a click anywhere in the real page reaches the sound", () => {
  it("even on the scene canvas and inside a React pane that stop the event, with the page still reading hidden and unfocused", () => {
    stale();
    const host = { AudioContext: Interrupted, localStorage: new MemoryStore(), document, addEventListener: window.addEventListener.bind(window), removeEventListener: window.removeEventListener.bind(window) };
    const engine = new AudioEngine(host as unknown as AudioHost);
    const stop = engine.watch();
    restore.push(stop);
    const ctx = engine.context() as unknown as FakeContext;
    window.dispatchEvent(new Event("blur"));
    expect(engine.audible()).toBe(false);
    const canvas = document.createElement("canvas");
    canvas.addEventListener("pointerdown", (e) => e.stopPropagation());
    document.body.append(canvas);
    const pane = document.createElement("div");
    document.body.append(pane);
    const root = createRoot(pane);
    act(() => root.render(<button onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>pane</button>));
    restore.push(() => act(() => root.unmount()));

    canvas.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(engine.audible()).toBe(true);
    expect(ctx.resumed).toBeGreaterThanOrEqual(1);

    window.dispatchEvent(new Event("blur"));
    expect(engine.audible()).toBe(false);
    const before = ctx.resumed;
    ctx.state = "interrupted";
    pane.querySelector("button")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(engine.audible()).toBe(true);
    expect(ctx.resumed).toBeGreaterThan(before);

    window.dispatchEvent(new Event("blur"));
    pane.querySelector("button")!.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "a" }));
    expect(engine.audible()).toBe(true);
  });
});
