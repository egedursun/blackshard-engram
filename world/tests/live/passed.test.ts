import { describe, expect, it } from "vitest";

import type { Actor } from "../../src/anim/actor";
import { PASSED_SPAN, PASSED_STEPS, passedBetween } from "../../src/live/scene";

const actor = (moves: [number, number, string][]) =>
  ({
    at: (t: number) => {
      const hit = moves.find(([from, to]) => t >= from && t < to);
      return { x: t, y: 0, phase: hit ? "working" : "idle", move: hit ? hit[2] : null };
    },
    playedBetween: (from: number, to: number) => moves.filter(([a, b]) => b > from && a < to).map(([a, b, move]) => ({ move, t: (Math.max(a, from) + Math.min(b, to)) / 2 })),
  }) as unknown as Actor;

describe("the probe names the moves played between two drawn frames", () => {
  it("a shrug shorter than the gap between frames is still reported", () => {
    const agent = actor([
      [10.2, 10.6, "denied"],
      [10.6, 12, "talk"],
    ]);
    const seen = passedBetween([["agent", agent]], 10, 11).agent.map((p) => p.animation);
    expect(seen).toContain("denied");
    expect(seen).toContain("talk");
    expect(seen.indexOf("denied")).toBeLessThan(seen.indexOf("talk"));
  });

  it("each look keeps where the actor stood, and docked residents are never listed", () => {
    const looked = passedBetween([["agent", actor([])], ["dock:robot_bay_2", actor([[1, 2, "walk"]])]], 0, 3);
    expect(Object.keys(looked)).toEqual(["agent"]);
    expect(looked.agent.every((p, i, all) => p.animation === null && (i === 0 || p.x > all[i - 1].x))).toBe(true);
  });

  it("a slow frame costs at most a fixed number of looks per actor", () => {
    let looks = 0;
    const agent = { at: () => (looks++, { phase: "idle", move: null }), playedBetween: () => [] } as unknown as Actor;
    passedBetween([["agent", agent]], 0, 5);
    expect(looks).toBeLessThanOrEqual(PASSED_STEPS);
  });

  it("a long pause looks back at most its span", () => {
    const agent = actor([[1, 2, "drink"]]);
    expect(passedBetween([["agent", agent]], 0, PASSED_SPAN + 5).agent.every((p) => p.x > 5)).toBe(true);
  });

  it("a move shorter than one look step is still reported, where the actor was during it", () => {
    const agent = actor([
      [2.1, 2.35, "denied"],
      [2.35, 4, "talk"],
    ]);
    const seen = passedBetween([["agent", agent]], 0, 5).agent;
    const shrug = seen.find((p) => p.animation === "denied");
    expect(shrug?.x).toBeCloseTo(2.225, 3);
    expect(seen.some((p) => p.animation === "talk")).toBe(true);
  });
});
