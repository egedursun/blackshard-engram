import { act, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { named, rig, settle, snapshot } from "./rig";

class Width {
  static px = 380;
  constructor(private readonly seen: ResizeObserverCallback) {}
  observe(): void {
    this.seen([{ contentRect: { width: Width.px }, borderBoxSize: [{ inlineSize: Width.px }] } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
  }
  unobserve(): void {}
  disconnect(): void {}
}

const real = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollWidth");

describe("the world header at the desktop minimum", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    if (real) Object.defineProperty(HTMLElement.prototype, "scrollWidth", real);
  });

  it("folds settings and activity too when the brand would otherwise be cut, and keeps them reachable", async () => {
    vi.stubGlobal("ResizeObserver", Width);
    Object.defineProperty(HTMLElement.prototype, "scrollWidth", {
      configurable: true,
      get(this: HTMLElement) {
        return this.hasAttribute("data-world-title") ? 200 : 0;
      },
    });
    const r = await rig();
    r.push(snapshot(named("Deniz")));
    await settle();
    const head = r.$("[data-panel-header]")!;
    expect(head.getAttribute("data-fold")).toBe("2");
    expect(head.querySelector('[data-action="activity"]')).toBeNull();
    expect(head.querySelector('[data-action="settings"]')).toBeNull();
    expect(head.querySelector("[data-world-title]")!.textContent).toBe("Engram World · Deniz");
    const more = head.querySelector<HTMLButtonElement>('[data-action="more"]')!;
    act(() => {
      fireEvent.pointerDown(more, { button: 0, pointerType: "mouse" });
    });
    await settle();
    const menu = document.querySelector("[data-header-more]") as HTMLElement;
    expect([...menu.querySelectorAll('[role="menuitem"]')].map((x) => x.getAttribute("data-action"))).toEqual(["games", "activity", "settings", "shortcuts", "info", "switch-key", "sign-out"]);
    act(() => fireEvent.click(menu.querySelector('[data-action="activity"]')!));
    expect(r.c.ui.activityOpen).toBe(true);
    expect(head.querySelector('[data-action="games"]')).toBeNull();
  });

  it("keeps every button while the brand fits beside them", async () => {
    Width.px = 560;
    vi.stubGlobal("ResizeObserver", Width);
    Object.defineProperty(HTMLElement.prototype, "scrollWidth", {
      configurable: true,
      get(this: HTMLElement) {
        return this.hasAttribute("data-world-title") ? 170 : 0;
      },
    });
    const r = await rig();
    r.push(snapshot(named("Deniz")));
    await settle();
    const head = r.$("[data-panel-header]")!;
    expect(head.getAttribute("data-fold")).toBe("0");
    expect(head.querySelector('[data-action="shortcuts"]')).not.toBeNull();
    expect(head.querySelector('[data-action="activity"]')).not.toBeNull();
    expect(head.querySelector('[data-action="settings"]')).not.toBeNull();
    expect(head.querySelector('[data-action="games"]')).not.toBeNull();
    Width.px = 380;
  });
});
