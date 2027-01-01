import { describe, expect, it } from "vitest";
import { Actor } from "../../src/anim/actor";
import { solve } from "../../src/anim/frame";
import { standing } from "../../src/anim/kits/kit";
import { HITCH, HITCH_KINDS, HitchWatch, Motion, postHitch, type HitchSeen, type Trail } from "../../src/live/hitch";
import { SNAPS } from "../../src/live/snaps";
import type { HitchReport } from "../../src/protocol/HitchReport";
import { rule } from "../rules";

const ctx = { teleport: false, activity: "coffee.latte running", reconnectMs: -1, returnMs: 1200 };

function watch(over: Partial<typeof ctx> = {}) {
  const sent: HitchReport[] = [];
  return { w: new HitchWatch((r) => sent.push(r), () => ({ ...ctx, ...over })), sent };
}

// Every finding of one actor sampled at `hz` from `path(t)` over `seconds`.
function kinds(path: (t: number) => HitchSeen, seconds: number, hz = 60, trail?: (t: number) => Trail): string[] {
  const m = new Motion();
  const out = new Set<string>();
  for (let i = 0; i <= seconds * hz; i++) for (const f of m.push(i / hz, path(i / hz), trail?.(i / hz))) out.add(`${f.kind} ${f.part}`);
  return [...out].sort();
}

const posed = (x: number, y: number, heading: number, t: number, bend = 0) => {
  const f = standing(x, y, heading, t);
  f.body.joints["forearm.R"] = [f.body.joints["forearm.R"][0] - bend, 0, 0];
  const s = solve(f, null);
  return { x, y, heading, rootY: s.rootY, skeleton: s.skeleton, planted: true };
};

describe("the screen's hitch detector", () => {
  it("shares the snap log's frame rate, episodes and rate limit, and names the kinds the server logs", () => {
    expect(HITCH.hz).toBe(rule("FRAME_HZ"));
    expect([HITCH.episode, HITCH.perMinute, HITCH.stall]).toEqual([SNAPS.episode, SNAPS.perMinute, SNAPS.stall]);
    expect(HITCH_KINDS).toEqual(["start", "stop", "speed", "corner", "spin", "pop", "slide", "freeze", "blend"]);
  });

  it("stays quiet for real walks: eased starts and stops, rounded corners and turns back, on the human and the robot rig", () => {
    for (const robot of [false, true]) {
      const a = new Actor({ robot, start: { x: 22, y: 16, heading: Math.PI / 2 } });
      a.push({ type: "actor_move", start: 0.3, duration: 3.2, path: [{ x: 22, y: 16 }, { x: 22, y: 18 }, { x: 24, y: 18.4 }, { x: 24.2, y: 20.5 }] });
      const seen = (t: number) => {
        const f = a.at(t);
        return { x: f.x, y: f.y, heading: f.heading, rootY: f.rootY, skeleton: f.skeleton, planted: f.phase === "walking" };
      };
      expect(kinds(seen, 4.5)).toEqual([]);
    }
  });

  it("flags a walk that starts and stops at full speed, a speed spike, a polyline corner and an instant turn", () => {
    expect(kinds((t) => ({ x: t < 1 ? 0 : (t - 1) * 2, y: 0 }), 2)).toEqual(["start root"]);
    expect(kinds((t) => ({ x: Math.min(t, 1) * 2, y: 0 }), 2)).toEqual(["stop root"]);
    expect(kinds((t) => ({ x: t * 2 + (Math.abs(t - 1) < 0.01 ? 0.03 : 0), y: 0 }), 2)).toEqual(["speed root"]);
    expect(kinds((t) => (t < 1 ? { x: t * 2, y: 0 } : { x: 2, y: (t - 1) * 2 }), 2)).toEqual(["corner root"]);
    expect(kinds((t) => ({ x: 0, y: 0, heading: t < 1 ? 0 : Math.min(Math.PI, (t - 1) * 12) }), 2)).toEqual(["spin heading"]);
  });

  it("flags a slow body (a mop at 0.3 m/s) that starts or stops at full speed, which a speed limit alone misses", () => {
    expect(kinds((t) => ({ x: Math.max(0, t - 1) * 0.3, y: 0 }), 2)).toEqual(["start root"]);
    expect(kinds((t) => ({ x: Math.min(t, 1) * 0.3, y: 0 }), 2)).toEqual(["stop root"]);
    const ramp = (t: number) => (t < 1 ? 0 : t < 1.5 ? 0.3 * (t - 1) * (t - 1) : 0.075 + 0.3 * (t - 1.5));
    expect(kinds((t) => ({ x: ramp(t), y: 0 }), 3)).toEqual([]);
  });

  it("names the same bone for a pop on every system when two bones pop alike", () => {
    // Both forearms popping by the same bend is one value twice; which bone is named came down to the last bit of the
    // maths (World CI's x86 runner named forearm.R where arm64 named forearm.L, and the hitch ratchet saw a new group).
    const both = (t: number, r: number) => {
      const f = standing(20, 10, 0, 0);
      const bend = t < 1 ? 0 : 0.8;
      f.body.joints["forearm.L"] = [f.body.joints["forearm.L"][0] - bend, 0, 0];
      f.body.joints["forearm.R"] = [f.body.joints["forearm.R"][0] - bend * r, 0, 0];
      const s = solve(f, null);
      return { x: 20, y: 10, heading: 0, rootY: s.rootY, skeleton: s.skeleton, planted: true };
    };
    for (const r of [1, 1 + 1e-11, 1 - 1e-11]) expect(kinds((t) => both(t, r), 2), `right ${r}`).toEqual(["pop forearm.L"]);
    expect(kinds((t) => both(t, 1.5), 2), "a clearly bigger pop is named").toEqual(["pop forearm.R"]);
  });

  it("flags a pose that pops in one frame and a planted sole that slides, and not a bone that moves smoothly", () => {
    expect(kinds((t) => posed(20, 10, 0, 0, t < 1 ? 0 : 0.8), 2)).toEqual(["pop forearm.R"]);
    expect(kinds((t) => posed(20, 10, 0, 0, Math.min(0.8, Math.max(0, t - 1) * 0.8)), 3)).toEqual([]);
    expect(kinds((t) => posed(20 + Math.max(0, t - 1) * 0.6, 10, 0, 0), 2).filter((k) => k.startsWith("slide"))).toEqual(["slide foot.L"]);
  });

  it("calls a pop or a frozen frame where a play hands over to a walk a missing blend", () => {
    const trail = (): Trail => ({ cur: { kind: "walk", move: null, phase: "walk", t0: 1 }, prev: { kind: "play", move: "think", phase: "cut", t0: 0 } });
    expect(kinds((t) => posed(20, 10, 0, 0, t < 1.1 ? 0 : 0.8), 2, 60, trail)).toEqual(["blend forearm.R", "freeze walk"]);
    expect(kinds((t) => ({ ...posed(20 + (t < 1.1 ? t : 1.1) * 0.5, 10, 0, 0), planted: false }), 1.2, 60, trail).filter((k) => k.startsWith("freeze"))).toEqual(["freeze walk"]);
  });

  it("logs one episode per actor with the worst breach, every kind it had and the segments, and limits how many it sends", () => {
    const { w, sent } = watch();
    const trail = () => ({ cur: { kind: "walk" as const, move: null, phase: "walk" as const, t0: 12.5 }, prev: { kind: "play" as const, move: "kafe_eat.omelette", phase: "exit" as const, t0: 10 } });
    for (let i = 0; i <= 120; i++) {
      const t = i / 60;
      w.see("venue:kafe_robot_west", t, { x: t < 1 ? t * 2 : 2, y: t < 1 ? 0 : (t - 1) * 2, trail });
    }
    w.settle(5);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ actor: "venue:kafe_robot_west", kind: "corner", part: "root", move: "walk", phase: "walk", prev_move: "kafe_eat.omelette", prev_phase: "exit", segment_ms: 12500, activity: ctx.activity, return_ms: 1200 });
    expect(sent[0].value).toBeGreaterThan(sent[0].limit);
    const many = watch();
    for (let k = 0; k < 20; k++) for (let i = 0; i <= 10; i++) many.w.see("mop:0", 10 + k * 2 + i / 60, { x: i < 5 ? 0 : (i - 5) * 0.05, y: 0 });
    many.w.settle(100);
    expect(many.sent).toHaveLength(HITCH.perMinute);
    expect(many.w.count).toBe(20);
  });

  it("ignores teleport mode, fades and stalls", () => {
    const tp = watch({ teleport: true });
    for (let i = 0; i <= 60; i++) tp.w.see("agent", i / 60, { x: i < 30 ? 0 : (i - 30) / 30, y: 0 });
    tp.w.settle(5);
    expect(tp.sent).toEqual([]);
    expect(kinds((t) => ({ x: t < 1 ? 0 : (t - 1) * 2, y: 0, opacity: t < 1.2 ? 0.5 : 1 }), 2)).toEqual([]);
    const { w, sent } = watch();
    w.see("agent", 0, { x: 0, y: 0 });
    w.see("agent", 1 / 60, { x: 0, y: 0 });
    w.see("agent", 2, { x: 0.05, y: 0 });
    w.see("agent", 2 + 1 / 60, { x: 0.1, y: 0 });
    w.settle(5);
    expect(sent).toEqual([]);
  });

  it("posts to the hitch route and never throws", () => {
    const calls: [string, RequestInit][] = [];
    const send = postHitch((async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch);
    send({ actor: "agent" } as HitchReport);
    expect(calls[0][0]).toBe(HITCH.route);
    expect(JSON.parse(String(calls[0][1].body)).actor).toBe("agent");
    expect(() => postHitch((() => { throw new Error("offline"); }) as unknown as typeof fetch)({ actor: "agent" } as HitchReport)).not.toThrow();
  });
});
