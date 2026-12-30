import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { STARTUP_BUDGET, startupLines, startupProblems } from "../scripts/startup.mjs";
import { Launch } from "../src/launch";
import { STARTUP, Startup } from "../src/startup";
import type { StartupReport } from "../src/protocol/StartupReport";

function clock() {
  let t = 0;
  const due: { at: number; f: () => void }[] = [];
  return {
    now: () => t,
    wait: (f: () => void, ms: number) => void due.push({ at: t + ms, f }),
    // Runs the next timer, `late` ms after it was due (a main thread busy that long).
    run(late = 0) {
      due.sort((a, b) => a.at - b.at);
      const next = due.shift();
      if (!next) return false;
      t = Math.max(t, next.at) + late;
      next.f();
      return true;
    },
    set: (v: number) => (t = v),
  };
}

describe("the startup timeline", () => {
  it("is interactive only once the scene, the late rooms, the station and the sign-in are in and the main thread stays quiet", () => {
    const c = clock();
    const sent: StartupReport[] = [];
    const s = new Startup(new Launch(c.now), { wait: c.wait, origin: 1000 });
    const l = s.launch;
    l.mark("script");
    s.watch((r) => sent.push(r));
    c.run();
    l.mark("first_frame");
    l.mark("late");
    // The station's build holds the main thread for 2 s.
    c.run(2000);
    l.mark("station");
    for (let i = 0; i < STARTUP.quietTicks + 2; i++) c.run();
    expect(s.marks.interactive).toBeUndefined();
    l.mark("signed_in");
    const signed = s.marks.signed_in!;
    for (let i = 0; i < STARTUP.quietTicks; i++) c.run();
    expect(s.marks.interactive).toBeGreaterThanOrEqual(signed);
    expect(s.longest).toBe(2000);
    expect(s.blocked).toBe(2000);
    expect(sent).toEqual([]);
    l.mark("warm");
    c.run();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ origin_ms: 1000, longest_ms: 2000, login_ms: -1 });
    expect(sent[0].interactive_ms).toBe(Math.round(s.marks.interactive!));
    expect(c.run()).toBe(false);
  });

  it("sends without the warm-up once it waited long enough, and keeps only the first time of a mark", () => {
    const c = clock();
    const sent: StartupReport[] = [];
    const l = new Launch(c.now);
    l.panel = false;
    const s = new Startup(l, { wait: c.wait });
    s.watch((r) => sent.push(r));
    l.mark("first_frame");
    const first = s.marks.first_frame;
    c.set(500);
    l.mark("first_frame");
    expect(s.marks.first_frame).toBe(first);
    l.mark("late");
    l.mark("station");
    while (!sent.length && c.run());
    expect(sent[0].warm_ms).toBe(-1);
    expect(sent[0].interactive_ms).toBeGreaterThanOrEqual(0);
    expect(c.now() - (s.marks.interactive ?? 0)).toBeGreaterThanOrEqual(STARTUP.warmWaitMs);
  });

  it("keeps the first run of a span", () => {
    const c = clock();
    const l = new Launch(c.now);
    expect(l.span("first_draw", () => (c.set(40), 7))).toBe(7);
    l.span("first_draw", () => c.set(400));
    expect(l.spans.first_draw).toBe(40);
  });

  it("reports exactly the fields of the server's StartupReport, every mark and span included", () => {
    const ts = readFileSync(join(__dirname, "..", "src", "protocol", "StartupReport.ts"), "utf8");
    const fields = [...ts.matchAll(/(\w+): number/g)].map((m) => m[1]).sort();
    const c = clock();
    const r = new Startup(new Launch(c.now), { wait: c.wait, origin: 1 }).report();
    expect(Object.keys(r).sort()).toEqual(fields);
  });
});

describe("the startup budget", () => {
  const line = { event: "startup", page_ms: 300, first_frame_ms: 1100, signed_in_ms: 2000, interactive_ms: 2500, longest_ms: 400 };

  it("passes a launch inside it and names every phase over it, read from the page's start", () => {
    expect(startupProblems(line)).toEqual([]);
    const slow = { ...line, first_frame_ms: 300 + STARTUP_BUDGET.firstFrameMs + 1, interactive_ms: 300 + STARTUP_BUDGET.interactiveMs + 1, longest_ms: STARTUP_BUDGET.longestMs + 1 };
    expect(startupProblems(slow)).toHaveLength(3);
    expect(startupProblems({ ...line, first_frame_ms: -1, interactive_ms: -1 })).toEqual(expect.arrayContaining(["no frame was drawn", "never interactive"]));
  });

  it("reads the startup lines of a log and skips every other line", () => {
    const text = [JSON.stringify({ at: 1, event: "frame_stats", fps: 60 }), "not json", JSON.stringify({ at: 2, ...line })].join("\n");
    expect(startupLines(text)).toEqual([{ at: 2, ...line }]);
  });

  it("matches the fields the server writes", () => {
    const rust = readFileSync(join(__dirname, "..", "server", "src", "startup.rs"), "utf8");
    for (const k of ["page_ms", "first_frame_ms", "signed_in_ms", "interactive_ms", "longest_ms"]) expect(rust, k).toContain(`("${k}"`);
  });
});
