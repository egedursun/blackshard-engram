import { describe, expect, it } from "vitest";
import { SNAPS, SnapWatch, postSnap } from "../../src/live/snaps";
import type { SnapReport } from "../../src/protocol/SnapReport";
import { rule } from "../rules";

const ctx = { teleport: false, activity: "coffee.latte running", reconnectMs: -1, returnMs: 1200 };

function watch(over: Partial<typeof ctx> = {}) {
  const sent: SnapReport[] = [];
  return { w: new SnapWatch((r) => sent.push(r), () => ({ ...ctx, ...over })), sent };
}

describe("the screen's snap detector", () => {
  it("uses the server's one-frame step and fastest walk", () => {
    expect(SNAPS.step).toBe(rule("ROOT_FRAME_MM") / 1000);
    expect(SNAPS.hz).toBe(rule("FRAME_HZ"));
    expect(SNAPS.fastest).toBeGreaterThanOrEqual(rule("walk_speed_max_mms") / 1000);
  });

  it("stays quiet for a walk at the fastest legal speed, sampled at 60 and at 30 frames a second", () => {
    for (const hz of [60, 30]) {
      const { w, sent } = watch();
      const v = rule("walk_speed_max_mms") / 1000;
      for (let i = 0; i <= hz * 3; i++) w.see("agent", i / hz, { x: (v * i) / hz, y: 0 });
      expect(sent).toEqual([]);
    }
  });

  it("logs a root that jumps back to a table within a frame, with the segments, the activity and the return time", () => {
    const { w, sent } = watch();
    const trail = () => ({ cur: { kind: "play" as const, move: "kafe_eat.omelette", phase: "enter" as const, t0: 12.5 }, prev: { kind: "walk" as const, move: null, phase: "walk" as const, t0: 10 } });
    w.see("agent", 1, { x: 20, y: 10, trail });
    w.see("agent", 1 + 1 / 60, { x: 21.2, y: 10, trail });
    expect(sent).toHaveLength(0);
    w.settle(3);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ actor: "agent", kind: "jump", from_x: 20, to_x: 21.2, move: "kafe_eat.omelette", phase: "enter", segment_ms: 12500, prev_move: "walk", prev_phase: "walk", activity: "coffee.latte running", return_ms: 1200 });
    expect(sent[0].distance_m).toBeCloseTo(1.2, 6);
  });

  it("logs a slide across the room as a jump at 60 frames a second, and as too fast on a 120 Hz display", () => {
    const at60 = watch();
    for (let i = 0; i <= 18; i++) at60.w.see("robot:j1", i / 60, { x: (2.4 * i) / 18, y: 0 });
    at60.w.settle(5);
    expect(at60.sent).toHaveLength(1);
    expect(at60.sent[0].frames).toBe(18);
    expect(at60.sent[0].kind).toBe("jump");
    const at120 = watch();
    for (let i = 0; i <= 36; i++) at120.w.see("robot:j1", i / 120, { x: 0.07 * i, y: 0 });
    at120.w.settle(5);
    expect(at120.sent).toHaveLength(1);
    expect(at120.sent[0].kind).toBe("speed");
  });

  it("ignores teleport mode, fades, stalls and actors seen for the first time, and limits how many it sends", () => {
    const tp = watch({ teleport: true });
    tp.w.see("agent", 0, { x: 0, y: 0 });
    tp.w.see("agent", 1 / 60, { x: 5, y: 0 });
    expect(tp.sent).toEqual([]);
    const { w, sent } = watch();
    w.see("agent", 0, { x: 0, y: 0, opacity: 0.4 });
    w.see("agent", 1 / 60, { x: 5, y: 0, opacity: 0.4 });
    w.see("agent", 2, { x: 9, y: 0 });
    w.see("mop:1", 2, { x: 30, y: 0 });
    expect(sent).toEqual([]);
    for (let i = 0; i < 40; i++) w.see("agent", 2 + (i + 1) / 60, { x: i % 2 ? 9 : 12, y: 0 });
    w.settle(4);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ frames: 40 });
    expect(w.count).toBe(1);
    for (let k = 0; k < 20; k++) {
      const t = 10 + k;
      w.see("agent", t, { x: 0, y: 0 });
      w.see("agent", t + 1 / 60, { x: 3, y: 0 });
    }
    w.settle(40);
    expect(sent).toHaveLength(SNAPS.perMinute);
    expect(w.count).toBe(21);
  });

  it("logs one window-return fast-forward of twelve frames (the owner's 15:19:18) as one episode, not twelve", () => {
    const { w, sent } = watch();
    let x = 0;
    w.see("agent", 0, { x, y: 0 });
    for (let i = 1; i <= 12; i++) w.see("agent", i / 30, { x: (x += 0.3), y: 0 });
    for (let i = 13; i <= 30; i++) w.see("agent", i / 30, { x: (x += 0.05), y: 0 });
    w.settle(5);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ frames: 12, kind: "jump" });
    expect(sent[0].span_ms).toBeGreaterThanOrEqual(390);
  });

  it("posts to the snap route and never throws", async () => {
    const calls: [string, RequestInit][] = [];
    const send = postSnap((async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch);
    send({ actor: "agent" } as SnapReport);
    expect(calls[0][0]).toBe(SNAPS.route);
    expect(JSON.parse(String(calls[0][1].body)).actor).toBe("agent");
    expect(() => postSnap((() => { throw new Error("offline"); }) as unknown as typeof fetch)({ actor: "agent" } as SnapReport)).not.toThrow();
  });
});
