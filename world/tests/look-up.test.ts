import { describe, expect, test } from "vitest";

import { lookUpPose } from "../src/character/pose";

const UPWARD = ["spine", "chest", "neck", "head"] as const;
const MAX_TILT = (35 * Math.PI) / 180;
const MIN_TILT = (10 * Math.PI) / 180;
const MAX_TURN = (20 * Math.PI) / 180;

describe("looking up while thinking", () => {
  test("the head tilts up like a person's, never as if the neck were broken", () => {
    for (let t = 0; t <= 1.3; t += 0.05) {
      const p = lookUpPose(t);
      const tilt = -UPWARD.reduce((sum, n) => sum + p.joints[n][0], 0);
      const turn = Math.abs(p.joints.neck[1] + p.joints.head[1]);
      expect(tilt).toBeGreaterThan(MIN_TILT);
      expect(tilt).toBeLessThan(MAX_TILT);
      expect(turn).toBeLessThan(MAX_TURN);
    }
  });
});

describe("looking up on the blocky head", () => {
  test("keeps the whole upward tilt near 20° and lets the eyes look up", async () => {
    const { gazeOf } = await import("../src/character/pose");
    for (let t = 0; t <= 1.3; t += 0.05) {
      const p = lookUpPose(t);
      const tilt = -UPWARD.reduce((sum, n) => sum + p.joints[n][0], 0);
      expect(tilt).toBeLessThan((22 * Math.PI) / 180);
      expect(gazeOf(p)[1]).toBeGreaterThan(0.8);
    }
  });
});
