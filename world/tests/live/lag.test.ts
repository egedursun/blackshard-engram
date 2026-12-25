import { describe, expect, it } from "vitest";
import { FEED } from "../../src/anim/feed";
import { walkRoute, spot } from "../../src/anim/spots";
import { pathOf, WALK } from "../../src/anim/kits/kit";
import { LIVE } from "../../src/live/state";
import { animationOf } from "../../src/live/scene";
import type { ServerEvent } from "../../src/protocol";
import { screenAt, snapshotOf, standingAgent, told } from "./screen";

const S0 = 1_900_000_000_000;
const A = spot("hacker_station_4").stand;
const a = FEED.agent;
const start = (animation: string, s: number, first = 0): ServerEvent => ({ type: "animation_start", actor: a, animation, item: null, start: s, first_cycle_ms: first });
const stop = (animation: string, s: number): ServerEvent => ({ type: "animation_stop", actor: a, animation, at: s, cut: false });

function screen() {
  const s = screenAt(S0 - 1000);
  s.set(S0);
  s.live.apply(told(S0, [snapshotOf([standingAgent(A)])]).batch);
  return s;
}

function moves(s: ReturnType<typeof screen>, from: number, to: number): Map<string, number> {
  const seen = new Map<string, number>();
  for (let t = from; t <= to; t += 20) {
    s.set(t);
    const f = s.frame();
    const m = f ? animationOf(f) : null;
    if (m) seen.set(m, (seen.get(m) ?? 0) + 20);
  }
  return seen;
}

describe("events told late keep their durations, and the lag they need is bounded and caught up", () => {
  it("a shrug whose start and stop arrive in one late batch still plays for its whole length", () => {
    const s = screen();
    s.set(S0 + 1000);
    s.live.apply(told(S0 + 1000, [start("denied", S0 + 100, 800), stop("denied", S0 + 172), start("denied", S0 + 172, 800), stop("denied", S0 + 572), start(FEED.idle, S0 + 572)]).batch);
    const events = (s.live.feed.cast.get(a)!.actor as unknown as { events: { type: string; animation?: string; start?: number; at?: number }[] }).events;
    const starts = events.filter((e) => e.type === "animation_start" && e.animation === "denied").map((e) => e.start!);
    const stops = events.filter((e) => e.type === "animation_stop" && e.animation === "denied").map((e) => e.at!);
    expect(starts).toHaveLength(2);
    expect(stops[1] - starts[1]).toBeCloseTo(0.4, 3);
    expect(starts[1] - starts[0]).toBeCloseTo(0.072, 3);
    expect(moves(s, S0 + 1000, S0 + 2500).get("denied") ?? 0).toBeGreaterThanOrEqual(400);
  });

  it("an idle gap after the late moves takes the lag back to zero", () => {
    const s = screen();
    s.set(S0 + 1000);
    s.live.apply(told(S0 + 1000, [start("denied", S0 + 100, 400), stop("denied", S0 + 500), start(FEED.idle, S0 + 500)]).batch);
    expect(s.live.lags.of(a)).toBe(0);
  });

  it("a walk after the late moves absorbs the lag and still ends when the server says", () => {
    const s = screen();
    s.set(S0 + 1000);
    s.live.apply(told(S0 + 1000, [start("denied", S0 + 100, 400), stop("denied", S0 + 500)]).batch);
    const to = spot("orb_cabinet_1").stand;
    const path = walkRoute(A, to);
    const duration = Math.round((pathOf(path).length / WALK) * 1000);
    s.set(S0 + 1100);
    s.live.apply(told(S0 + 1100, [{ type: "actor_move", actor: a, path, start: S0 + 600, duration_ms: duration, hold_ms: 0, teleport: false }]).batch);
    expect(s.live.lags.of(a)).toBe(0);
    s.set(S0 + 600 + duration + 50);
    const f = s.frame()!;
    expect(Math.hypot(f.x - to.x, f.y - to.y)).toBeLessThan(0.05);
  });

  it("past the cap the screen stops queueing behind the server and blends from where it stands", () => {
    const s = screen();
    s.set(S0 + LIVE.lagCap + 2000);
    s.live.apply(told(S0 + LIVE.lagCap + 2000, [start("denied", S0 + 100, 400)]).batch);
    expect(s.live.lags.of(a)).toBe(0);
  });
});
