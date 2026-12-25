import { describe, expect, it } from "vitest";

import type { Actor } from "../../src/anim/actor";
import { PASSED_SPAN, PASSED_STEPS, passedBetween } from "../../src/live/scene";

const actor = (moves: [number, number, string][]) =>
  ({
    at: (t: number) => {
      const hit = moves.find(([from, to]) => t >= from && t < to);
      return { phase: hit ? "working" : "idle", move: hit ? hit[2] : null };
    },
  }) as unknown as Actor;

describe("the probe names the moves played between two drawn frames", () => {
  it("a shrug shorter than the gap between frames is still reported", () => {
    const agent = actor([
      [10.2, 10.6, "denied"],
      [10.6, 12, "talk"],
    ]);
    expect(passedBetween([["agent", agent]], 10, 11)).toEqual({ agent: ["denied", "talk"] });
  });

  it("only actors that played something are listed, and docked residents never are", () => {
    const idle = actor([]);
    expect(passedBetween([["agent", idle], ["dock:robot_bay_2", actor([[1, 2, "walk"]])]], 0, 3)).toEqual({});
  });

  it("a slow frame costs at most a fixed number of looks per actor", () => {
    let looks = 0;
    const agent = { at: () => (looks++, { phase: "idle", move: null }) } as unknown as Actor;
    passedBetween([["agent", agent]], 0, 5);
    expect(looks).toBeLessThanOrEqual(PASSED_STEPS);
  });

  it("a long pause looks back at most its span", () => {
    const agent = actor([[1, 2, "drink"]]);
    expect(passedBetween([["agent", agent]], 0, PASSED_SPAN + 5)).toEqual({});
  });
});
