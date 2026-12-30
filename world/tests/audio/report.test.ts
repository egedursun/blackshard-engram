import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AudioEngine, type AudioCause, type AudioHost } from "../../src/audio/engine";
import { postReport, reportAudio } from "../../src/audio/report";
import { REPORT, RESUME } from "../../src/audio/rules";
import type { AudioReport } from "../../src/protocol/AudioReport";
import { MusicPlayer, playerSpot } from "../../src/music/player";
import { playerTracks } from "../../src/music/catalogue";
import type { ActivityView } from "../../src/protocol";
import { FakeContext, MemoryStore } from "./fake";
import { FakeClock, FakeMedia, flush, makeMedia } from "../music/fakes";

class Ctx extends FakeContext {
  static refuse: string | null = null;
  static start: FakeContext["state"] = "running";
  sampleRate = 48_000;
  baseLatency = 0.005;
  outputLatency = 0.02;
  private changes = new Set<() => void>();
  constructor() {
    super();
    this.state = Ctx.start;
  }
  addEventListener(_: string, fn: () => void) {
    this.changes.add(fn);
  }
  removeEventListener(_: string, fn: () => void) {
    this.changes.delete(fn);
  }
  become(state: FakeContext["state"]) {
    this.state = state;
    this.changes.forEach((fn) => fn());
  }
  resume() {
    this.resumed += 1;
    if (Ctx.refuse) return Promise.reject(Object.assign(new Error("refused"), { name: Ctx.refuse }));
    this.state = "running";
    return Promise.resolve();
  }
  close() {
    this.state = "closed";
    return Promise.resolve();
  }
}

function page() {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState, defaultView: win, focus: true, hasFocus: () => doc.focus });
  const host = { AudioContext: Ctx, localStorage: new MemoryStore(), document: doc, addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win) };
  const engine = new AudioEngine(host as unknown as AudioHost);
  engine.watch();
  engine.context();
  const ctx = () => FakeContext.made[FakeContext.made.length - 1] as Ctx;
  const fire = (type: string) => win.dispatchEvent(new Event(type));
  return { engine, doc, ctx, fire };
}

function song(): ActivityView {
  return { activity_id: 4, activity: "listen_music", variant: playerTracks("jazz")[0].id, leisure: true, animation: "listen_music", status: "running", item: "music_player_1", stops: [], forced: false, engine: false, source: "chat", started_at: 0, ends_at: null, gained: null, at: 0 };
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeMedia.made = [];
  Ctx.refuse = null;
  Ctx.start = "running";
});

afterEach(() => vi.useRealTimers());

describe("the audio state report", () => {
  it("carries the context, the window, the fades, the media and the last resume result", async () => {
    const p = page();
    const player = new MusicPlayer(p.engine, makeMedia, playerSpot(), new FakeClock());
    player.activity(song());
    await flush();
    Ctx.refuse = "NotAllowedError";
    p.doc.focus = false;
    p.doc.visibilityState = "hidden";
    p.fire("blur");
    p.ctx().become("interrupted");
    await flush();
    const r = p.engine.report("check");
    expect(r).toMatchObject({ cause: "check", state: "interrupted", sample_rate: 48_000, base_latency_ms: 5, output_latency_ms: 20, current_ms: 10_000, shown: false, focused: false, visibility: "hidden", has_focus: false, keep: 1, master: 0.6, media: 1, playing: 1, resume: "NotAllowedError", rebuilds: 0 });
    expect(r.fade).toBe(1);
    expect(r.sources).toBeGreaterThanOrEqual(1);
  });

  it("is sent at once on every change, at most once a second for repeated clicks, never for an unchanged check, and never more than a burst a second", () => {
    let now = 0;
    let state = "running";
    let fns: ((c: AudioCause) => void)[] = [];
    const engine = {
      observe: (fn: (c: AudioCause) => void) => {
        fns.push(fn);
        return () => (fns = []);
      },
      report: (cause: AudioCause) => ({ cause, state, fade: 1, keep: 1 }) as unknown as AudioReport,
    };
    const sent: string[] = [];
    const stop = reportAudio(engine, (r) => sent.push(`${r.cause}:${r.state}`), () => now);
    const fire = (c: AudioCause) => fns.forEach((fn) => fn(c));
    expect(sent).toEqual(["check:running"]);
    fire("check");
    fire("gesture");
    expect(sent).toHaveLength(1);
    now = REPORT.quietMs;
    fire("gesture");
    fire("gesture");
    expect(sent).toEqual(["check:running", "gesture:running"]);
    state = "interrupted";
    fire("state");
    expect(sent.at(-1)).toBe("state:interrupted");
    for (let i = 0; i < REPORT.burst * 2; i++) {
      state = i % 2 ? "running" : "suspended";
      fire("state");
    }
    expect(sent.filter((s) => s.startsWith("state")).length).toBeLessThanOrEqual(REPORT.burst);
    stop();
    fire("gesture");
    expect(fns).toHaveLength(0);
  });

  it("posts to the server's audio route and never throws when the server is away", async () => {
    const calls: [string, RequestInit][] = [];
    const ok = postReport(((url: string, init: RequestInit) => {
      calls.push([url, init]);
      return Promise.reject(new TypeError("offline"));
    }) as unknown as typeof fetch);
    ok({ cause: "start" } as AudioReport);
    await flush();
    expect(calls[0][0]).toBe(REPORT.route);
    expect(calls[0][1].method).toBe("POST");
    expect(JSON.parse(String(calls[0][1].body))).toEqual({ cause: "start" });
    const broken = postReport((() => {
      throw new Error("no fetch");
    }) as unknown as typeof fetch);
    expect(() => broken({ cause: "start" } as AudioReport)).not.toThrow();
  });

  it("the live screen reports from the start", () => {
    const main = readFileSync(join(__dirname, "..", "..", "src", "main.ts"), "utf8");
    expect(main).toMatch(/if \(live\) reportAudio\(audio, postReport\(\)\);/);
  });
});

describe("a context that says running but has stopped rendering", () => {
  it("is rebuilt once its clock has stood still for the rebuild time while the window is in front", () => {
    const p = page();
    const ctx = p.ctx();
    const made = FakeContext.made.length;
    vi.advanceTimersByTime(RESUME.checkMs);
    ctx.currentTime += 1;
    vi.advanceTimersByTime(RESUME.checkMs);
    vi.advanceTimersByTime(RESUME.rebuildMs - RESUME.checkMs);
    expect(FakeContext.made).toHaveLength(made);
    vi.advanceTimersByTime(RESUME.checkMs);
    expect(FakeContext.made).toHaveLength(made + 1);
    expect(p.engine.report("check").rebuilds).toBe(1);
  });

  it("is left alone while hidden, or when its clock never moved at all", () => {
    const p = page();
    const made = FakeContext.made.length;
    vi.advanceTimersByTime(RESUME.rebuildMs * 3);
    expect(FakeContext.made).toHaveLength(made);
    p.ctx().currentTime += 1;
    vi.advanceTimersByTime(RESUME.checkMs);
    p.doc.focus = false;
    p.doc.visibilityState = "hidden";
    p.doc.dispatchEvent(new Event("visibilitychange"));
    p.fire("blur");
    p.engine.setMusicPrefs({ background: false });
    vi.advanceTimersByTime(RESUME.rebuildMs * 3);
    expect(FakeContext.made).toHaveLength(made);
  });
});
