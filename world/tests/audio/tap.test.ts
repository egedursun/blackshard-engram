import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AudioEngine, levelOf, sinkOf, type AudioHost } from "../../src/audio/engine";
import { RESUME, TAP } from "../../src/audio/rules";
import { FakeContext, FakeNode, MemoryStore } from "./fake";
import { FakeMedia, flush, makeMedia } from "../music/fakes";

class Tap extends FakeNode {
  fftSize = 0;
  sample = 0;
  getFloatTimeDomainData(out: Float32Array) {
    out.fill(this.sample);
  }
}

class TapContext extends FakeContext {
  static routed = new WeakSet<object>();
  taps: Tap[] = [];
  sinkId: unknown = "";
  constructor() {
    super();
    this.state = "running";
  }
  addEventListener() {}
  removeEventListener() {}
  close() {
    this.state = "closed";
    return Promise.resolve();
  }
  createAnalyser() {
    const t = new Tap();
    this.taps.push(t);
    return t;
  }
  createMediaElementSource(media?: object) {
    if (media && TapContext.routed.has(media)) throw new Error("InvalidStateError");
    if (media) TapContext.routed.add(media);
    return super.createMediaElementSource();
  }
}

function rig() {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState, defaultView: win, focus: true, hasFocus: () => doc.focus });
  const host = { AudioContext: TapContext, localStorage: new MemoryStore(), document: doc, addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win) };
  const engine = new AudioEngine(host as unknown as AudioHost);
  engine.watch();
  const ctx = () => FakeContext.made[FakeContext.made.length - 1] as unknown as TapContext;
  engine.context();
  const music = () => {
    const s = engine.source("ambient_music", { flat: true });
    s.setScale(1, 0);
    const media = makeMedia();
    s.attach(media);
    void s.play();
    return { s, media: media as unknown as FakeMedia };
  };
  const bed = () => {
    const s = engine.source("ambience", { flat: true });
    s.input();
    return s;
  };
  const hide = () => {
    doc.visibilityState = "hidden";
    doc.focus = false;
    doc.dispatchEvent(new Event("visibilitychange"));
    win.dispatchEvent(new Event("blur"));
  };
  const show = () => {
    doc.visibilityState = "visible";
    doc.focus = true;
    doc.dispatchEvent(new Event("visibilitychange"));
    win.dispatchEvent(new Event("focus"));
  };
  return { engine, ctx, music, bed, hide, show };
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeMedia.made = [];
});

afterEach(() => vi.useRealTimers());

describe("the output tap", () => {
  it("sits in series just before the destination on both paths and measures RMS and peak", () => {
    const r = rig();
    const ctx = r.ctx();
    expect(ctx.taps).toHaveLength(2);
    for (const t of ctx.taps) expect(t.outs).toContain(ctx.destination);
    expect(ctx.destination).not.toBe(undefined);
    ctx.taps[0].sample = 0.1;
    const report = r.engine.report("check");
    expect(report.fade_rms_db).toBeCloseTo(-20, 5);
    expect(report.fade_peak).toBeCloseTo(0.1, 6);
    expect(report.keep_rms_db).toBe(TAP.silent);
    expect(report.keep_peak).toBe(0);
    expect(levelOf(null)).toEqual({ rms_db: TAP.none, peak: -1 });
  });

  it("names the output sink without its id", () => {
    expect(sinkOf({ sinkId: "" })).toBe("default");
    expect(sinkOf({ sinkId: "abc123" })).toBe("custom");
    expect(sinkOf({ sinkId: { type: "none" } })).toBe("silent");
    expect(sinkOf({})).toBe("unknown");
    expect(sinkOf(null)).toBe("unknown");
  });

  it("reports the loudest chain and the loudest media chain", () => {
    const r = rig();
    r.music();
    r.bed();
    const report = r.engine.report("check");
    expect(report.loudest).toBeCloseTo(0.8, 6);
    expect(report.loudest_media).toBeCloseTo(0.3, 6);
    expect(report.direct).toBe(false);
  });
});

describe("a graph that gives digital silence while sound is expected", () => {
  it("is rebuilt once, and only again after the window has been away and back", async () => {
    const r = rig();
    r.music();
    r.bed();
    const made = FakeContext.made.length;
    vi.advanceTimersByTime(RESUME.checkMs * (TAP.silentChecks - 1));
    expect(FakeContext.made).toHaveLength(made);
    vi.advanceTimersByTime(RESUME.checkMs);
    expect(FakeContext.made).toHaveLength(made + 1);
    vi.advanceTimersByTime(RESUME.checkMs * (TAP.silentChecks - 1));
    expect(FakeContext.made).toHaveLength(made + 1);
    await flush();
  });

  it("plays music straight from its element at the same place once its path stays silent while the effects are heard", async () => {
    const r = rig();
    const { s, media } = r.music();
    media.currentTime = 31;
    media.readyState = 1;
    r.bed();
    r.ctx().taps[0].sample = 0.05;
    vi.advanceTimersByTime(RESUME.checkMs * TAP.silentChecks);
    expect(s.routed()).toBe(false);
    const next = FakeMedia.made.at(-1)!;
    expect(next).not.toBe(media);
    expect(next.currentTime).toBe(31);
    expect(next.paused).toBe(false);
    expect(media.paused).toBe(true);
    expect(next.volume).toBeCloseTo(0.6 * 0.3, 6);
    expect(r.engine.report("check").direct).toBe(true);
    const later = r.music();
    expect(later.s.routed()).toBe(false);
    r.hide();
    expect(later.media.volume).toBeCloseTo(0.6 * 0.3, 6);
    await flush();
  });

  it("leaves music alone while its path carries sound or while the window is away", () => {
    const r = rig();
    const { s } = r.music();
    r.ctx().taps[1].sample = 0.02;
    vi.advanceTimersByTime(RESUME.checkMs * TAP.silentChecks * 2);
    expect(s.routed()).toBe(true);
    r.ctx().taps[1].sample = 0;
    r.hide();
    vi.advanceTimersByTime(RESUME.checkMs * TAP.silentChecks * 2);
    expect(s.routed()).toBe(true);
  });
});
