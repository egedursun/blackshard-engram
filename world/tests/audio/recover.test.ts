import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AudioEngine, type AudioHost } from "../../src/audio/engine";
import { roomOf } from "../../src/audio/rooms";
import { FOCUS, RESUME } from "../../src/audio/rules";
import { PRESENCE, WINDOW_EVENT } from "../../src/live/visibility";
import { SoundPlayer } from "../../src/panel/sound";
import { AmbientDirector } from "../../src/music/director";
import { MusicPlayer, playerSpot } from "../../src/music/player";
import { playerTracks } from "../../src/music/catalogue";
import type { ActivityView } from "../../src/protocol";
import { FakeContext, MemoryStore, type FakeGain } from "./fake";
import { FakeClock, FakeMedia, flush, makeMedia } from "../music/fakes";

type State = FakeContext["state"];

class WebKitContext extends FakeContext {
  static refuseUsed = false;
  static stuck = false;
  static startAs: State = "running";
  static routed = new WeakSet<object>();
  closed = false;
  private changes = new Set<() => void>();
  constructor() {
    super();
    this.state = WebKitContext.startAs;
  }
  addEventListener(_: string, fn: () => void) {
    this.changes.add(fn);
  }
  removeEventListener(_: string, fn: () => void) {
    this.changes.delete(fn);
  }
  become(state: State, quiet = false) {
    this.state = state;
    if (!quiet) this.changes.forEach((fn) => fn());
  }
  resume() {
    this.resumed += 1;
    if (!WebKitContext.stuck) this.state = "running";
    return Promise.resolve();
  }
  close() {
    this.closed = true;
    this.state = "closed";
    return Promise.resolve();
  }
  createMediaElementSource(media?: object) {
    if (media && WebKitContext.refuseUsed && WebKitContext.routed.has(media)) throw new Error("InvalidStateError");
    if (media) WebKitContext.routed.add(media);
    return super.createMediaElementSource();
  }
}

function page(now?: () => number) {
  const win = new EventTarget();
  const devices = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState, defaultView: win, focus: true, hasFocus: () => doc.focus });
  const host = {
    AudioContext: WebKitContext,
    localStorage: new MemoryStore(),
    document: doc,
    navigator: { mediaDevices: devices },
    addEventListener: win.addEventListener.bind(win),
    removeEventListener: win.removeEventListener.bind(win),
  };
  const engine = new AudioEngine(host as unknown as AudioHost, now);
  engine.useRooms(roomOf);
  const stop = engine.watch();
  engine.context();
  const ctx = () => FakeContext.made[FakeContext.made.length - 1] as unknown as WebKitContext;
  const fire = (type: string) => win.dispatchEvent(new Event(type));
  const tell = (detail: { visible: boolean; focused?: boolean }) => win.dispatchEvent(new CustomEvent(WINDOW_EVENT, { detail }));
  const visibility = (v: DocumentVisibilityState) => {
    doc.visibilityState = v;
    doc.dispatchEvent(new Event("visibilitychange"));
  };
  const lock = () => {
    visibility("hidden");
    doc.focus = false;
    fire("blur");
  };
  const fade = () => (ctx().gains[0] as FakeGain).gain;
  const keep = () => (ctx().gains[2 + 9] as FakeGain).gain;
  return { engine, doc, devices, ctx, fire, tell, visibility, lock, fade, keep, stop };
}

function song(id: number): ActivityView {
  return { activity_id: id, activity: "listen_music", variant: playerTracks("jazz")[0].id, leisure: true, animation: "listen_music", status: "running", item: "music_player_1", stops: [], forced: false, engine: false, source: "chat", started_at: 0, ends_at: null, gained: null, at: 0 };
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeMedia.made = [];
  WebKitContext.refuseUsed = false;
  WebKitContext.stuck = false;
  WebKitContext.startAs = "running";
});

afterEach(() => vi.useRealTimers());

describe("sound comes back as soon as the window is in front", () => {
  it("a window that returns without any focus event is heard again on the next presence check", () => {
    const p = page();
    p.doc.focus = false;
    p.fire("blur");
    expect(p.engine.audible()).toBe(false);
    expect(p.fade().last()).toEqual({ kind: "ramp", value: FOCUS.floor, at: p.ctx().currentTime + FOCUS.out });
    p.doc.focus = true;
    vi.advanceTimersByTime(PRESENCE.pollMs);
    expect(p.engine.audible()).toBe(true);
    expect(p.fade().last()).toEqual({ kind: "ramp", value: 1, at: p.ctx().currentTime + FOCUS.in });
    expect(vi.getTimerCount()).toBe(1);
  });

  it("after a screen lock the page can keep reading hidden and unfocused; one click brings the sound back", () => {
    const p = page();
    p.lock();
    p.ctx().become("interrupted", true);
    expect(p.engine.audible()).toBe(false);
    vi.advanceTimersByTime(PRESENCE.pollMs * 4);
    expect(p.engine.audible()).toBe(false);
    const before = p.ctx().resumed;
    p.fire("pointerdown");
    expect(p.engine.audible()).toBe(true);
    expect(p.fade().last()?.value).toBe(1);
    expect(p.ctx().resumed).toBeGreaterThan(before);
    expect(p.ctx().state).toBe("running");
  });

  it("a key press counts the same as a click", () => {
    const p = page();
    p.lock();
    p.fire("keydown");
    expect(p.engine.audible()).toBe(true);
  });

  it("the desktop shell telling a visible, focused window brings the sound back with no click while the page still reads hidden", () => {
    const p = page();
    p.lock();
    p.tell({ visible: true });
    expect(p.engine.audible()).toBe(false);
    p.tell({ visible: true, focused: true });
    expect(p.engine.audible()).toBe(true);
    p.tell({ visible: true, focused: false });
    expect(p.engine.audible()).toBe(false);
    p.tell({ visible: false });
    p.fire("pointerdown");
    expect(p.engine.audible()).toBe(true);
  });

  it("still mutes the sound effects while hidden or in the back, keeping music only when its background switch is on", () => {
    const p = page();
    p.lock();
    expect(p.fade().last()?.value).toBe(FOCUS.floor);
    expect(p.keep().last()?.value).toBe(1);
    p.engine.setMusicPrefs({ background: false });
    expect(p.keep().last()?.value).toBe(FOCUS.floor);
    p.visibility("visible");
    p.doc.focus = true;
    p.fire("focus");
    expect(p.fade().last()?.value).toBe(1);
    expect(p.keep().last()?.value).toBe(1);
    p.doc.focus = false;
    p.fire("blur");
    expect(p.fade().last()?.value).toBe(FOCUS.floor);
    expect(p.keep().last()?.value).toBe(FOCUS.floor);
  });
});

describe("the fade while away keeps a −80 dB floor so WebKit never sees a silent page", () => {
  it("is inaudible while hidden or in the back, for the effects and for music with its background switch off, and back to full on return", () => {
    expect(FOCUS.floor).toBeGreaterThan(0);
    expect(FOCUS.floor).toBeLessThanOrEqual(0.0001);
    expect(20 * Math.log10(FOCUS.floor)).toBeLessThanOrEqual(-80);
    const p = page();
    p.engine.setMusicPrefs({ background: false });
    p.lock();
    for (const g of [p.fade(), p.keep()]) {
      const last = g.last()!;
      expect(last.kind).toBe("ramp");
      expect(last.value).toBe(FOCUS.floor);
      expect(last.value * p.engine.mix().master).toBeLessThanOrEqual(0.0001);
    }
    const made = FakeContext.made.length;
    p.visibility("visible");
    p.doc.focus = true;
    p.fire("focus");
    expect(p.fade().last()).toEqual({ kind: "ramp", value: 1, at: p.ctx().currentTime + FOCUS.in });
    expect(p.keep().last()).toEqual({ kind: "ramp", value: 1, at: p.ctx().currentTime + FOCUS.in });
    expect(FakeContext.made).toHaveLength(made);
  });

  it("a context made while away starts at the floor, not at zero", () => {
    const p = page();
    p.engine.setMusicPrefs({ background: false });
    p.lock();
    const away = new AudioEngine({ AudioContext: WebKitContext, localStorage: new MemoryStore(), document: p.doc, addEventListener: () => undefined, removeEventListener: () => undefined } as unknown as AudioHost);
    away.setShown(false);
    away.setMusicPrefs({ background: false });
    away.context();
    const ctx = FakeContext.made[FakeContext.made.length - 1];
    expect((ctx.gains[0] as FakeGain).gain.value).toBe(FOCUS.floor);
    expect((ctx.gains[2 + 9] as FakeGain).gain.value).toBe(FOCUS.floor);
  });
});

describe("an interrupted audio context", () => {
  it("is resumed on its own state change and again on focus, visibility, a new output device or a gesture", () => {
    const p = page();
    const ctx = p.ctx();
    ctx.become("interrupted");
    expect(ctx.resumed).toBe(1);
    expect(ctx.state).toBe("running");
    for (const kick of [() => p.fire("focus"), () => p.visibility("visible"), () => p.devices.dispatchEvent(new Event("devicechange")), () => p.fire("pointerdown")]) {
      ctx.become("interrupted", true);
      const before = ctx.resumed;
      kick();
      expect(ctx.resumed).toBe(before + 1);
      expect(ctx.state).toBe("running");
    }
  });

  it("keeps retrying while in front and stops retrying once it runs", () => {
    const p = page();
    const ctx = p.ctx();
    WebKitContext.stuck = true;
    ctx.become("interrupted");
    vi.advanceTimersByTime(RESUME.retryMs * 3);
    expect(ctx.resumed).toBe(4);
    WebKitContext.stuck = false;
    ctx.become("running");
    const after = ctx.resumed;
    vi.advanceTimersByTime(RESUME.retryMs * 3);
    expect(ctx.resumed).toBe(after);
    expect(vi.getTimerCount()).toBe(1);
  });

  it("gets a fresh chance after the window was away instead of being rebuilt the moment it returns", () => {
    const p = page();
    const made = FakeContext.made.length;
    WebKitContext.stuck = true;
    p.ctx().become("interrupted");
    vi.advanceTimersByTime(RESUME.retryMs);
    p.lock();
    p.engine.setMusicPrefs({ background: false });
    vi.advanceTimersByTime(RESUME.rebuildMs * 4);
    p.visibility("visible");
    p.doc.focus = true;
    p.fire("focus");
    expect(FakeContext.made).toHaveLength(made);
    vi.advanceTimersByTime(RESUME.rebuildMs + RESUME.retryMs);
    expect(FakeContext.made).toHaveLength(made + 1);
  });

  it("is never rebuilt before it first ran, so a context held for a first gesture is left alone", () => {
    WebKitContext.stuck = true;
    WebKitContext.startAs = "suspended";
    const p = page();
    const made = FakeContext.made.length;
    p.fire("focus");
    p.fire("pointerdown");
    vi.advanceTimersByTime(RESUME.rebuildMs * 3);
    expect(FakeContext.made).toHaveLength(made);
    expect(vi.getTimerCount()).toBe(1);
  });
});

describe("a context that cannot resume is rebuilt", () => {
  it("times the stall on the clock it is given, so a wall clock that stands still or jumps never decides a rebuild", () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    let ms = 0;
    const pass = (total: number) => {
      for (let k = 0; k < total; k += 50) {
        ms += 50;
        vi.advanceTimersByTime(50);
      }
    };
    const p = page(() => ms);
    const made = FakeContext.made.length;
    WebKitContext.stuck = true;
    p.ctx().become("interrupted");
    pass(RESUME.rebuildMs - RESUME.retryMs);
    expect(FakeContext.made).toHaveLength(made);
    pass(RESUME.retryMs * 3);
    expect(FakeContext.made).toHaveLength(made + 1);
  });

  function playing() {
    const p = page();
    const clock = new FakeClock();
    const player = new MusicPlayer(p.engine, makeMedia, playerSpot(), clock);
    player.activity(song(3));
    const media = FakeMedia.made[0];
    media.readyState = 1;
    media.currentTime = 42;
    return { ...p, player, media };
  }

  function stall(p: ReturnType<typeof page>) {
    WebKitContext.stuck = true;
    const old = p.ctx();
    old.become("interrupted");
    vi.advanceTimersByTime(RESUME.rebuildMs + RESUME.retryMs);
    WebKitContext.stuck = false;
    return old;
  }

  it("re-routes the music into the new context and it plays on from where it was", () => {
    const p = playing();
    const old = stall(p);
    const now = p.ctx();
    expect(now).not.toBe(old);
    expect(old.closed).toBe(true);
    expect(now.state).toBe("running");
    expect(p.media.paused).toBe(false);
    expect(p.media.currentTime).toBe(42);
    expect(p.player.view().playing).toBe(playerTracks("jazz")[0].id);
    expect(p.engine.playing("music")).toBe(true);
  });

  it("moves the music to a fresh element at the same position when the old element cannot join the new context", () => {
    WebKitContext.refuseUsed = true;
    const p = playing();
    stall(p);
    expect(FakeMedia.made).toHaveLength(2);
    const next = FakeMedia.made[1];
    expect(p.media.paused).toBe(true);
    expect(next.src).toBe(p.media.src);
    expect(next.currentTime).toBe(42);
    expect(next.paused).toBe(false);
    expect(next.listening("ended")).toBe(1);
    expect(p.media.listening("ended")).toBe(0);
    next.finish();
    expect(p.player.view().playing).toBeNull();
    expect(next.src).toBe("");
  });

  it("restarts an ambient track the browser paused on its own once the window is back", async () => {
    const p = page();
    const clock = new FakeClock();
    const director = new AmbientDirector(p.engine, makeMedia, { part: "morning", season: "winter" }, clock, () => 0.3);
    director.start();
    clock.advance(60_000);
    const media = FakeMedia.made[0];
    await flush();
    expect(media.paused).toBe(false);
    p.lock();
    media.pause();
    p.visibility("visible");
    p.doc.focus = true;
    p.fire("focus");
    expect(media.paused).toBe(false);
    director.dispose();
  });
});

describe("the panel's own sounds", () => {
  it("resume a context WebKit interrupted, not only a suspended one", () => {
    const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
    const node = () => ({ connect: (n: unknown) => n, start() {}, stop() {}, type: "", frequency: param(), gain: param() });
    const made: { state: string; resumed: number }[] = [];
    class Panel {
      state = "interrupted";
      resumed = 0;
      currentTime = 0;
      destination = {};
      constructor() {
        made.push(this);
      }
      createOscillator = node;
      createGain = node;
      resume() {
        this.resumed += 1;
        return Promise.resolve();
      }
    }
    const player = new SoundPlayer({ AudioContext: Panel as unknown as new () => AudioContext });
    expect(player.play("received")).toBe(true);
    expect(made[0].resumed).toBe(1);
  });
});
