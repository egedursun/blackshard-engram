import { afterEach, describe, expect, it, vi } from "vitest";
import type { Dial, SocketState } from "../../src/panel/client";
import type { ScreenMessage, ServerEnvelope, ServerEvent } from "../../src/protocol";
import { Bus, frameOf, type Batch } from "../../src/live/bus";
import { ServerClock } from "../../src/live/clock";
import { LIVE, LiveState } from "../../src/live/state";
import { WINDOW_EVENT, watchPresence, watchVisibility, type Page, type Presence } from "../../src/live/visibility";
import { FEED } from "../../src/anim/feed";
import { snapshotOf, standingAgent } from "./screen";

type Wired = { bus: Bus; sent: ScreenMessage[]; push(seq: number, event: ServerEvent, serverTime?: number): void; state(s: SocketState): void; frames: (() => void)[]; dials: number };

function wired(local: () => number = () => 1_000): Wired {
  const sent: ScreenMessage[] = [];
  let onEnvelope: (e: ServerEnvelope) => void = () => {};
  let onState: (s: SocketState) => void = () => {};
  const frames: (() => void)[] = [];
  const w: Wired = {
    bus: null as unknown as Bus,
    sent,
    frames,
    dials: 0,
    push: (seq, event, serverTime = 5_000) => onEnvelope({ seq, server_time: serverTime, event }),
    state: (s) => onState(s),
  };
  const dial: Dial = (env, state) => {
    w.dials++;
    onEnvelope = env;
    onState = state;
    return { send: (m) => (sent.push(m), true), close: () => {} };
  };
  w.bus = new Bus({ dial, frame: (run) => frames.push(run), clock: new ServerClock(local) });
  return w;
}

const snap = { type: "snapshot" } as ServerEvent;
const move: ServerEvent = { type: "actor_move", actor: "agent", path: [], start: 0, duration_ms: 0, hold_ms: 0, teleport: false };

describe("one shared connection feeds the world and the panel", () => {
  it("opens a single socket for the panel's dial and hands both sides the same batch once per frame", () => {
    const w = wired();
    const panel: ServerEnvelope[] = [];
    const batches: Batch[] = [];
    w.bus.on((b) => batches.push(b));
    const wire = w.bus.dial((e) => panel.push(e), () => {});
    w.bus.open();
    expect(w.dials).toBe(1);
    w.state("open");
    w.push(1, snap);
    w.push(2, move);
    w.push(3, move);
    expect(batches).toHaveLength(0);
    expect(w.frames).toHaveLength(1);
    w.frames.shift()!();
    expect(batches).toHaveLength(1);
    expect(batches[0].map((e) => e.seq)).toEqual([1, 2, 3]);
    expect(panel.map((e) => e.seq)).toEqual([1, 2, 3]);
    wire.send({ type: "send", text: "selam" });
    expect(w.sent.at(-1)).toEqual({ type: "send", text: "selam" });
  });

  it("asks for a new snapshot once on a seq gap and starts counting again from the snapshot", () => {
    const w = wired();
    const wire = w.bus.dial(() => {}, () => {});
    w.state("open");
    w.push(4, snap);
    w.push(5, move);
    w.push(8, move);
    w.push(9, move);
    w.push(12, move);
    wire.send({ type: "snapshot" });
    expect(w.sent.filter((m) => m.type === "snapshot")).toHaveLength(1);
    expect(w.bus.gaps).toBe(2);
    w.push(12, snap);
    w.push(13, move);
    expect(w.sent.filter((m) => m.type === "snapshot")).toHaveLength(1);
    w.push(15, move);
    expect(w.sent.filter((m) => m.type === "snapshot")).toHaveLength(2);
  });

  it("estimates the server clock from every envelope at its arrival, keeping the least delayed one", () => {
    let local = 10_000;
    const w = wired(() => local);
    w.bus.dial(() => {}, () => {});
    w.state("open");
    w.push(1, snap, 610_000);
    local = 10_500;
    w.push(2, move, 610_200);
    expect(w.bus.clock.offset).toBe(600_000);
    local = 11_000;
    expect(w.bus.clock.now()).toBe(611_000);
  });

  it("sends visibility when the socket opens and on every change, ignoring the panel's own guess", () => {
    const w = wired();
    const wire = w.bus.dial(() => {}, () => {});
    w.bus.setVisible(false);
    expect(w.sent).toHaveLength(0);
    w.state("open");
    expect(w.sent).toEqual([{ type: "visibility", visible: false }]);
    wire.send({ type: "visibility", visible: true });
    expect(w.sent).toHaveLength(1);
    w.bus.setVisible(true);
    w.bus.setVisible(true);
    expect(w.sent).toEqual([
      { type: "visibility", visible: false },
      { type: "visibility", visible: true },
    ]);
    w.state("closed");
    w.state("open");
    expect(w.sent.at(-1)).toEqual({ type: "visibility", visible: true });
    expect(w.sent).toHaveLength(3);
  });

  it("closing from the panel drops the socket and the world sees the bus go idle", () => {
    const w = wired();
    const states: string[] = [];
    w.bus.onState((s) => states.push(s));
    const wire = w.bus.dial(() => {}, () => {});
    w.state("open");
    wire.close();
    expect(states).toEqual(["open", "idle"]);
    expect(w.bus.seq).toBe(0);
  });
});

describe("visibility comes from the page and the desktop window", () => {
  function fakeDoc() {
    const win = new EventTarget() as EventTarget & Window;
    const doc = new EventTarget() as EventTarget & { visibilityState: DocumentVisibilityState; defaultView: Window };
    doc.visibilityState = "visible";
    doc.defaultView = win;
    return { doc: doc as unknown as Document, win, set: (v: DocumentVisibilityState) => ((doc.visibilityState = v), doc.dispatchEvent(new Event("visibilitychange"))) };
  }

  it("reports hidden for a hidden tab and for a hidden or minimized desktop window", () => {
    const f = fakeDoc();
    const seen: boolean[] = [];
    const stop = watchVisibility(f.doc, (v) => seen.push(v));
    f.set("hidden");
    f.set("visible");
    f.win.dispatchEvent(new CustomEvent(WINDOW_EVENT, { detail: { visible: false } }));
    f.set("visible");
    f.win.dispatchEvent(new CustomEvent(WINDOW_EVENT, { detail: { visible: true } }));
    stop();
    f.set("hidden");
    expect(seen).toEqual([true, false, true, false, false, true]);
  });

  it("a window brought back to the front counts as watched as soon as it has focus, before any click, even while the page still reads hidden", () => {
    const win = new EventTarget();
    let focused = false;
    const doc = Object.assign(new EventTarget(), { visibilityState: "hidden" as DocumentVisibilityState, defaultView: win, hasFocus: () => focused });
    const seen: boolean[] = [];
    const stop = watchVisibility(doc as unknown as Document, (v) => seen.push(v));
    expect(seen).toEqual([false]);
    focused = true;
    win.dispatchEvent(new Event("focus"));
    expect(seen.at(-1)).toBe(true);
    focused = false;
    win.dispatchEvent(new Event("blur"));
    expect(seen.at(-1)).toBe(false);
    focused = true;
    win.dispatchEvent(new CustomEvent(WINDOW_EVENT, { detail: { visible: true } }));
    expect(seen.at(-1)).toBe(true);
    win.dispatchEvent(new CustomEvent(WINDOW_EVENT, { detail: { visible: false } }));
    expect(seen.at(-1)).toBe(false);
    stop();
  });

  it("after a screen lock the page can keep reading hidden; a click or the shell's focused tell counts as watched, a plain visible tell does not", () => {
    const win = new EventTarget();
    let focused = true;
    const doc = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState, defaultView: win, hasFocus: () => focused });
    const seen: boolean[] = [];
    const stop = watchVisibility(doc as unknown as Document, (v) => seen.push(v));
    doc.visibilityState = "hidden";
    doc.dispatchEvent(new Event("visibilitychange"));
    focused = false;
    win.dispatchEvent(new Event("blur"));
    expect(seen.at(-1)).toBe(false);
    win.dispatchEvent(new CustomEvent(WINDOW_EVENT, { detail: { visible: true } }));
    expect(seen.at(-1)).toBe(false);
    win.dispatchEvent(new Event("pointerdown"));
    expect(seen.at(-1)).toBe(true);
    win.dispatchEvent(new CustomEvent(WINDOW_EVENT, { detail: { visible: true, focused: false } }));
    expect(seen.at(-1)).toBe(false);
    win.dispatchEvent(new CustomEvent(WINDOW_EVENT, { detail: { visible: true, focused: true } }));
    expect(seen.at(-1)).toBe(true);
    stop();
  });

  it("the bus turns those into visibility messages to the server", () => {
    const w = wired();
    w.bus.dial(() => {}, () => {});
    w.state("open");
    const f = fakeDoc();
    watchVisibility(f.doc, (v) => w.bus.setVisible(v));
    f.win.dispatchEvent(new CustomEvent(WINDOW_EVENT, { detail: { visible: false } }));
    f.set("hidden");
    f.win.dispatchEvent(new CustomEvent(WINDOW_EVENT, { detail: { visible: true } }));
    f.set("visible");
    expect(w.sent).toEqual([
      { type: "visibility", visible: true },
      { type: "visibility", visible: false },
      { type: "visibility", visible: true },
    ]);
  });
});

describe("typing in the chat counts as watching, and its walks play at their own pace", () => {
  function typing(page: DocumentVisibilityState) {
    const win = new EventTarget();
    const doc = Object.assign(new EventTarget(), { visibilityState: page, defaultView: win, hasFocus: () => true });
    return { doc: doc as unknown as Page, win };
  }

  for (const page of ["visible", "hidden"] as const)
    it(`a chat box holding the cursor is watched and focused while the page reads ${page}, through keys and the shell's window tells`, () => {
      const { doc, win } = typing(page);
      const seen: Presence[] = [];
      const stop = watchPresence(doc, (p) => seen.push(p), win);
      const watched = { shown: true, focused: true };
      expect(seen.at(-1)).toEqual(watched);
      for (const e of [new Event("keydown"), new CustomEvent(WINDOW_EVENT, { detail: { visible: true, focused: false } }), new Event("keydown"), new CustomEvent(WINDOW_EVENT, { detail: { visible: true } })]) {
        win.dispatchEvent(e);
        expect(seen.at(-1), e.type).toEqual(watched);
      }
      stop();
    });

  it("the server hears the screen as visible the whole time the engram is typed to", () => {
    const w = wired();
    w.bus.dial(() => {}, () => {});
    w.state("open");
    const { doc, win } = typing("visible");
    const stop = watchPresence(doc, (p) => w.bus.setVisible(p.shown), win);
    for (let n = 0; n < 5; n++) win.dispatchEvent(new Event("keydown"));
    win.dispatchEvent(new CustomEvent(WINDOW_EVENT, { detail: { visible: true, focused: false } }));
    expect(w.sent).toEqual([{ type: "visibility", visible: true }]);
    stop();
  });

  it("a walk told on time while typing plays its full server duration, never squeezed", () => {
    let local = 2_000_000;
    const clock = new ServerClock(() => local);
    const live = new LiveState(clock);
    const at = { x: 3.5, y: 14.94 };
    const path = [at, { x: 3.5, y: 14 }, { x: 4.6, y: 11.7 }];
    let seq = 0;
    const tell = (event: ServerEvent, server: number) => {
      local = server + 20;
      clock.sample(server, local);
      live.apply([{ seq: ++seq, server_time: server, event }]);
    };
    tell(snapshotOf([standingAgent(at)]), 1_000_000);
    const start = 1_002_000;
    tell({ type: "actor_move", actor: FEED.agent, path, start, duration_ms: 4_000, hold_ms: 0, teleport: false }, start);
    const moved = live.feed.cast.get(FEED.agent)!.actor.list().filter((e) => e.type === "actor_move");
    expect(moved.at(-1)).toMatchObject({ type: "actor_move", duration: 4, start: live.feed.sec(start) });
  });
});

describe("a batch reaches the world on the next frame, or soon when frames stall", () => {
  afterEach(() => vi.useRealTimers());

  function page(opts: { hidden?: boolean; frames: "never" | "manual" }) {
    const pending = new Map<number, FrameRequestCallback>();
    let id = 0;
    const win = {
      requestAnimationFrame: (cb: FrameRequestCallback) => {
        id++;
        if (opts.frames === "manual") pending.set(id, cb);
        return id;
      },
      cancelAnimationFrame: (n: number) => pending.delete(n),
    };
    const doc = { hidden: !!opts.hidden, defaultView: win } as unknown as Document;
    const frame = () => {
      const due = [...pending.values()];
      pending.clear();
      for (const cb of due) cb(0);
    };
    return { doc, frame, pending };
  }

  function busOn(doc: Document) {
    let onEnvelope: (e: ServerEnvelope) => void = () => {};
    const batches: Batch[] = [];
    const bus = new Bus({ dial: (env) => ((onEnvelope = env), { send: () => true, close: () => {} }), frame: frameOf(doc), clock: new ServerClock(() => 1_000) });
    bus.on((b) => batches.push(b));
    bus.open();
    return { batches, push: (seq: number) => onEnvelope({ seq, server_time: 5_000, event: move }) };
  }

  it("delivers within the flush bound when the page never paints a frame", () => {
    vi.useFakeTimers();
    const w = busOn(page({ frames: "never" }).doc);
    w.push(1);
    w.push(2);
    vi.advanceTimersByTime(LIVE.flush - 1);
    expect(w.batches).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(w.batches.map((b) => b.map((e) => e.seq))).toEqual([[1, 2]]);
  });

  it("still hands over exactly one batch per frame when frames run, and the bound never flushes twice", () => {
    vi.useFakeTimers();
    const p = page({ frames: "manual" });
    const w = busOn(p.doc);
    w.push(1);
    w.push(2);
    expect(w.batches).toHaveLength(0);
    p.frame();
    expect(w.batches.map((b) => b.map((e) => e.seq))).toEqual([[1, 2]]);
    vi.advanceTimersByTime(LIVE.flush * 4);
    expect(w.batches).toHaveLength(1);
    expect(p.pending.size).toBe(0);
    w.push(3);
    p.frame();
    vi.advanceTimersByTime(LIVE.flush * 4);
    expect(w.batches.map((b) => b.map((e) => e.seq))).toEqual([[1, 2], [3]]);
  });

  it("keeps a hidden tab's state current although the hidden page paints nothing", () => {
    vi.useFakeTimers();
    const w = busOn(page({ hidden: true, frames: "never" }).doc);
    w.push(1);
    vi.advanceTimersByTime(0);
    expect(w.batches.map((b) => b.map((e) => e.seq))).toEqual([[1]]);
    w.push(2);
    vi.advanceTimersByTime(0);
    expect(w.batches.map((b) => b.map((e) => e.seq))).toEqual([[1], [2]]);
  });
});
