import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { FRAME_STATS, FrameStats, frameReport, heapMb, panelsOpen, quantile, reportFrames, type FrameScene } from "../src/scene/frame-stats";
import type { FrameReport } from "../src/protocol/FrameReport";

const scene: FrameScene = { geometries: 400, textures: 200, programs: 90, heapMb: -1, width: 2112, height: 2000, pixelRatio: 2, quality: "high", focused: true, follow: false, warming: false, restores: 0, panels: ["chat", "games", "go"] };

describe("the frame stats keep fixed bins", () => {
  it("counts frame gaps and frame work into the same two arrays however many frames pass", () => {
    const s = new FrameStats(0);
    const gaps = s.gaps;
    const work = s.work;
    for (let i = 0; i < 20_000; i++) s.frame(16.7, 3, 300, 600_000);
    expect(s.gaps).toBe(gaps);
    expect(s.work).toBe(work);
    expect(s.gaps.length).toBe(FRAME_STATS.bins + 1);
    expect(s.frames).toBe(20_000);
    expect(s.paced).toBe(20_000);
    s.frame(5_000, 5_000, 1, 1);
    expect(s.gaps[FRAME_STATS.bins]).toBe(1);
    expect(s.gapMax).toBe(5_000);
  });

  it("reads p50, p95 and p99 from the bins to a quarter of a millisecond and counts frames over 33 ms", () => {
    const s = new FrameStats(0);
    for (let i = 0; i < 90; i++) s.frame(16.7, 2.1, 200, 500_000);
    for (let i = 0; i < 9; i++) s.frame(25, 9, 260, 520_000);
    s.frame(50, 30, 900, 2_000_000);
    const r = frameReport(s, 30_000, scene);
    expect(r.p50_ms).toBe(16.75);
    expect(r.p95_ms).toBe(25.25);
    expect(r.p99_ms).toBe(25.25);
    expect(r.max_ms).toBe(50);
    expect(r.long).toBe(1);
    expect(r.work_p50_ms).toBe(2.25);
    expect(r.work_max_ms).toBe(30);
    expect(r.draws).toBe(900);
    expect(r.draws_max).toBe(900);
    expect(r.triangles_max).toBe(2_000_000);
    expect(r.window_ms).toBe(30_000);
    expect(r.panels).toEqual(["chat", "games", "go"]);
    expect(quantile(new Uint32Array(4), 0, 0.5)).toBe(0);
  });

  it("gives a frame after a rest or a wake no gap, so a resting house never reads as a long frame", () => {
    const s = new FrameStats(0);
    s.frame(null, 4, 100, 1);
    s.frame(250, 4, 100, 1);
    expect(s.frames).toBe(2);
    expect(s.paced).toBe(1);
    expect(s.long).toBe(1);
    const r = frameReport(s, 1_000, scene);
    expect(r.frames).toBe(2);
    expect(r.paced).toBe(1);
  });
});

describe("the frame stats report", () => {
  it("sends one report per window while the window is visible and something was drawn, then starts a new window", () => {
    const sent: FrameReport[] = [];
    let tick: () => void = () => {};
    let every = 0;
    let now = 0;
    let visible = true;
    const s = new FrameStats(0);
    reportFrames(
      s,
      () => scene,
      () => visible,
      (r) => sent.push(r),
      () => now,
      (fn, ms) => {
        tick = fn;
        every = ms;
      },
    );
    expect(every).toBe(FRAME_STATS.everyMs);
    now = 30_000;
    tick();
    expect(sent).toHaveLength(0);
    s.frame(16.7, 3, 1, 1);
    now = 60_000;
    tick();
    expect(sent).toHaveLength(1);
    expect(sent[0].window_ms).toBe(30_000);
    expect(s.frames).toBe(0);
    s.frame(16.7, 3, 1, 1);
    visible = false;
    now = 90_000;
    tick();
    expect(sent).toHaveLength(1);
    expect(s.frames).toBe(0);
    expect(s.since).toBe(90_000);
    s.errors = 3;
    visible = true;
    now = 120_000;
    tick();
    expect(sent).toHaveLength(2);
    expect(sent[1].errors).toBe(3);
    expect(sent[1].frames).toBe(0);
    expect(s.errors).toBe(0);
  });

  it("names the open chat, the games pane and the game in it, and reports no heap where the engine hides it", () => {
    const el = (attrs: Record<string, string>, width: number) => ({ getAttribute: (k: string) => attrs[k] ?? null, getBoundingClientRect: () => ({ width, height: width ? 80 : 0 }) });
    const page = (found: Record<string, ReturnType<typeof el>>) => ({ querySelector: (sel: string) => found[sel] ?? null }) as unknown as Document;
    expect(panelsOpen(page({ "[data-composer]": el({}, 300), "[data-game-pane]": el({ "data-game-kind": "go" }, 500) }))).toEqual(["chat", "games", "go"]);
    expect(panelsOpen(page({ "[data-composer]": el({}, 0), "[data-game-pane]": el({ "data-game-kind": "<odd>" }, 500) }))).toEqual(["games"]);
    expect(panelsOpen(page({}))).toEqual([]);
    expect(heapMb({} as Performance)).toBe(-1);
    expect(heapMb({ memory: { usedJSHeapSize: 64 * 1048576 } } as unknown as Performance)).toBe(64);
  });

  it("is wired into every drawn live frame and posted only from the live screen", () => {
    const main = readFileSync(join(__dirname, "..", "src", "main.ts"), "utf8");
    expect(main).toMatch(/frameStats\.frame\(gap, performance\.now\(\) - nowMs, stage\.renderer\.info\.render\.calls, stage\.renderer\.info\.render\.triangles\)/);
    expect(main).toMatch(/if \(live\)\n\s+reportFrames\(/);
    expect(main).toMatch(/const gap = loop\.steady && frames > 0 \? nowMs - last : null;/);
  });
});
