import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { BLURRED, FrameLoop, YIELD } from "../src/scene/loop";
import { WINDOW_EVENT, watchFocus, watchVisibility } from "../src/live/visibility";

function rig() {
  const asked: (() => void)[] = [];
  let ticks = 0;
  let woke = 0;
  const loop: FrameLoop = new FrameLoop(
    (f) => asked.push(f),
    () => {
      ticks++;
      loop.next();
    },
    () => woke++,
  );
  const run = (n: number) => {
    for (let i = 0; i < n && asked.length; i++) asked.shift()!();
  };
  return { loop, asked, run, ticks: () => ticks, woke: () => woke };
}

function page() {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState, defaultView: win });
  const setHidden = (hidden: boolean) => {
    doc.visibilityState = hidden ? "hidden" : "visible";
    doc.dispatchEvent(new Event("visibilitychange"));
  };
  const setWindow = (visible: boolean) => win.dispatchEvent(new CustomEvent(WINDOW_EVENT, { detail: { visible } }));
  return { doc: doc as unknown as Document, setHidden, setWindow };
}

describe("the scene does no frame work while it cannot be seen", () => {
  it("keeps one frame in flight while shown and asks for none while hidden or minimized", () => {
    const r = rig();
    const p = page();
    watchVisibility(p.doc, (v) => r.loop.setShown(v));
    r.loop.next();
    r.run(60);
    expect(r.ticks()).toBe(60);
    expect(r.asked).toHaveLength(1);

    p.setWindow(false);
    r.run(600);
    expect(r.ticks()).toBe(61);
    expect(r.asked).toHaveLength(0);
    expect(r.loop.resting).toBe(true);

    p.setWindow(true);
    expect(r.woke()).toBe(1);
    expect(r.asked).toHaveLength(1);
    r.run(10);
    expect(r.ticks()).toBe(71);

    p.setHidden(true);
    r.run(600);
    expect(r.asked).toHaveLength(0);
    expect(r.ticks()).toBe(72);
    p.setHidden(false);
    expect(r.asked).toHaveLength(1);
    expect(r.woke()).toBe(2);
  });

  it("never runs two frame chains when the window flaps between shown and hidden", () => {
    const r = rig();
    r.loop.next();
    for (let i = 0; i < 20; i++) {
      r.loop.setShown(false);
      r.loop.setShown(true);
    }
    expect(r.asked).toHaveLength(1);
    r.loop.setShown(false);
    r.run(1);
    r.loop.setShown(true);
    r.loop.setShown(true);
    expect(r.asked).toHaveLength(1);
  });

  it("starts resting when the page opens hidden and draws once it is shown", () => {
    const r = rig();
    const p = page();
    p.setHidden(true);
    watchVisibility(p.doc, (v) => r.loop.setShown(v));
    r.loop.next();
    expect(r.asked).toHaveLength(0);
    p.setHidden(false);
    r.run(3);
    expect(r.ticks()).toBe(3);
  });

  it("drives every frame of the screen through the loop and wires it to the window signal", () => {
    const main = readFileSync(join(__dirname, "../src/main.ts"), "utf8");
    expect(main).not.toMatch(/requestAnimationFrame\(render\)/);
    expect(main).toMatch(/watchVisibility\(document, \(v\) => loop\.setShown\(v\)\)/);
    expect(main.match(/loop\.next\(\)/g)?.length).toBeGreaterThanOrEqual(3);
  });
});

describe("the house yields the frame to a 3D game pane", () => {
  it("drops to a slow timed frame while the pane is open, holds while its canvas animates and comes back at full rate when it closes", () => {
    const asked: (() => void)[] = [];
    const waits: { f: () => void; ms: number }[] = [];
    let ticks = 0;
    const loop: FrameLoop = new FrameLoop(
      (f) => asked.push(f),
      () => {
        ticks++;
        loop.next();
      },
      () => {},
      (f, ms) => {
        waits.push({ f, ms });
        return waits.length;
      },
      () => {},
    );
    const run = (n: number) => {
      for (let i = 0; i < n && asked.length; i++) asked.shift()!();
    };
    loop.next();
    run(5);
    expect(ticks).toBe(5);
    loop.setYield("cap");
    run(5);
    expect(ticks).toBe(6);
    expect(asked).toHaveLength(0);
    expect(waits.at(-1)?.ms).toBeGreaterThanOrEqual(YIELD.capMs);
    loop.wake();
    expect(asked).toHaveLength(0);
    loop.setYield("hold");
    waits.at(-1)!.f();
    run(5);
    expect(ticks).toBe(7);
    expect(asked).toHaveLength(0);
    expect(loop.resting).toBe(true);
    loop.setYield("cap");
    expect(asked).toHaveLength(1);
    loop.setYield("none");
    run(3);
    expect(ticks).toBe(10);
    run(10);
    expect(ticks).toBe(20);
    expect(loop.yielding).toBe("none");
  });

  it("is told by the game canvas when it opens, animates and closes", () => {
    const main = readFileSync(join(__dirname, "..", "src", "main.ts"), "utf8");
    expect(main).toContain("GAME_CANVAS_EVENT");
    const host = readFileSync(join(__dirname, "..", "src", "panel", "games", "skill3d", "host.ts"), "utf8");
    expect(host).toContain("GAME_CANVAS_EVENT");
  });
});

describe("the house slows down while its window is in the background", () => {
  it("draws on a timer of about two frames while blurred and goes back to every frame once focused", () => {
    const asked: (() => void)[] = [];
    const waits: { f: () => void; ms: number }[] = [];
    let ticks = 0;
    const loop: FrameLoop = new FrameLoop(
      (f) => asked.push(f),
      () => {
        ticks++;
        loop.next();
      },
      () => {},
      (f, ms) => {
        waits.push({ f, ms });
        return waits.length;
      },
      () => {},
    );
    const run = (n: number) => {
      for (let i = 0; i < n && asked.length; i++) asked.shift()!();
    };
    loop.next();
    run(3);
    expect(ticks).toBe(3);
    expect(waits).toHaveLength(0);
    loop.setFocused(false);
    expect(loop.blurred).toBe(true);
    run(3);
    expect(ticks).toBe(4);
    expect(asked).toHaveLength(0);
    expect(waits.map((w) => w.ms)).toEqual([BLURRED.frameMs]);
    waits.shift()!.f();
    run(1);
    expect(ticks).toBe(5);
    expect(waits).toHaveLength(1);
    loop.setFocused(true);
    waits.shift()!.f();
    run(10);
    expect(ticks).toBe(15);
    expect(waits).toHaveLength(0);
    expect(asked).toHaveLength(1);
  });

  it("follows the window's focus from the start and on blur and focus", () => {
    const win = new EventTarget();
    const doc = { defaultView: win, hasFocus: () => false } as unknown as Document;
    const seen: boolean[] = [];
    const stop = watchFocus(doc, (f) => seen.push(f));
    win.dispatchEvent(new Event("focus"));
    win.dispatchEvent(new Event("blur"));
    stop();
    win.dispatchEvent(new Event("focus"));
    expect(seen).toEqual([false, true, false]);
    const main = readFileSync(join(__dirname, "..", "src", "main.ts"), "utf8");
    expect(main).toMatch(/watchFocus\(document, \(f\) => loop\.setFocused\(f\)\)/);
  });
});
