import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AUDIO_DEVICE_EVENT, AudioEngine, type AudioHost } from "../../src/audio/engine";
import { reportAudio } from "../../src/audio/report";
import { RESUME } from "../../src/audio/rules";
import type { AudioReport } from "../../src/protocol/AudioReport";
import { FakeContext, FakeNode, MemoryStore } from "./fake";
import { FakeMedia, makeMedia } from "../music/fakes";

class Tap extends FakeNode {
  fftSize = 0;
  sample = 0;
  getFloatTimeDomainData(out: Float32Array) {
    out.fill(this.sample);
  }
}

class RouteContext extends FakeContext {
  sinkId: unknown = "";
  sampleRate = 48_000;
  baseLatency = 0.005;
  outputLatency = 0.02;
  taps: Tap[] = [];
  closed = false;
  constructor() {
    super();
    this.state = "running";
  }
  addEventListener() {}
  removeEventListener() {}
  close() {
    this.closed = true;
    this.state = "closed";
    return Promise.resolve();
  }
  createAnalyser() {
    const t = new Tap();
    this.taps.push(t);
    return t;
  }
}

function rig() {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState, defaultView: win, focus: true, hasFocus: () => doc.focus });
  const host = { AudioContext: RouteContext, localStorage: new MemoryStore(), document: doc, addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win) };
  const engine = new AudioEngine(host as unknown as AudioHost);
  engine.watch();
  engine.context();
  const sent: AudioReport[] = [];
  reportAudio(engine, (r) => sent.push(r));
  const ctx = () => FakeContext.made[FakeContext.made.length - 1] as unknown as RouteContext;
  const shell = (reason: string) => win.dispatchEvent(new CustomEvent(AUDIO_DEVICE_EVENT, { detail: { devices: 2, default: 5, reason } }));
  const away = (hidden: boolean) => {
    doc.focus = false;
    if (hidden) {
      doc.visibilityState = "hidden";
      doc.dispatchEvent(new Event("visibilitychange"));
    }
    win.dispatchEvent(new Event("blur"));
  };
  const back = () => {
    doc.visibilityState = "visible";
    doc.focus = true;
    doc.dispatchEvent(new Event("visibilitychange"));
    win.dispatchEvent(new Event("focus"));
  };
  const rebuilt = () => sent.filter((r) => r.cause === "rebuild").map((r) => r.reason);
  return { engine, ctx, shell, away, back, rebuilt, sent };
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeMedia.made = [];
});

afterEach(() => vi.useRealTimers());

describe("the sound rebuilds itself on every route change it can see", () => {
  it("on the desktop's wake, unlock and device events, naming the reason, a wake or unlock winning over device noise around it", () => {
    for (const reason of ["wake", "unlock", "shell", "device"]) {
      const r = rig();
      const first = r.ctx();
      r.shell(reason);
      vi.advanceTimersByTime(RESUME.deviceMs);
      expect(first.closed).toBe(true);
      expect(r.rebuilt()).toEqual([reason]);
      expect(r.engine.report("check").reason).toBe(reason);
    }
    const r = rig();
    r.shell("device");
    r.shell("wake");
    r.shell("device");
    vi.advanceTimersByTime(RESUME.deviceMs);
    expect(r.rebuilt()).toEqual(["wake"]);
    const odd = rig();
    odd.shell("<odd>");
    vi.advanceTimersByTime(RESUME.deviceMs);
    expect(odd.rebuilt()).toEqual(["device"]);
  });

  it("when the window comes back to the front after more than the away time, hidden or only in the back, and not after a short glance away", () => {
    const r = rig();
    r.away(true);
    vi.advanceTimersByTime(RESUME.awayMs - 1_000);
    r.back();
    expect(r.rebuilt()).toEqual([]);
    r.away(false);
    vi.advanceTimersByTime(RESUME.awayMs);
    r.back();
    expect(r.rebuilt()).toEqual(["return"]);
    r.away(true);
    vi.advanceTimersByTime(RESUME.awayMs * 3);
    r.back();
    expect(r.rebuilt()).toEqual(["return", "return"]);
    const media = makeMedia() as unknown as FakeMedia;
    const s = r.engine.source("ambient_music", { flat: true });
    s.attach(media as unknown as HTMLMediaElement);
    void s.play();
    r.away(true);
    vi.advanceTimersByTime(RESUME.awayMs);
    r.back();
    expect(r.rebuilt()).toHaveLength(3);
    expect(s.attached()).toBe(true);
  });

  it("when the context's route moves after it was heard: the output latency, the base latency, the sample rate or the sink", () => {
    const moves: ((c: RouteContext) => void)[] = [
      (c) => (c.outputLatency += RESUME.latencyJump * 2),
      (c) => (c.baseLatency += RESUME.latencyJump * 2),
      (c) => (c.sampleRate = 44_100),
      (c) => (c.sinkId = { type: "none" }),
    ];
    for (const move of moves) {
      const r = rig();
      const c = r.ctx();
      c.taps[0].sample = 0.05;
      vi.advanceTimersByTime(RESUME.checkMs * 2);
      expect(r.rebuilt()).toEqual([]);
      move(c);
      vi.advanceTimersByTime(RESUME.checkMs);
      expect(r.rebuilt()).toEqual(["route"]);
      expect(c.closed).toBe(true);
    }
  });

  it("not for latency jitter, nor for a route that moved before any sound was heard", () => {
    const r = rig();
    const c = r.ctx();
    c.taps[0].sample = 0.05;
    vi.advanceTimersByTime(RESUME.checkMs * 2);
    c.outputLatency += RESUME.latencyJump / 4;
    vi.advanceTimersByTime(RESUME.checkMs * 3);
    expect(r.rebuilt()).toEqual([]);
    const quiet = rig();
    vi.advanceTimersByTime(RESUME.checkMs * 2);
    quiet.ctx().outputLatency += RESUME.latencyJump * 5;
    vi.advanceTimersByTime(RESUME.checkMs * 3);
    expect(quiet.rebuilt()).toEqual([]);
  });
});
