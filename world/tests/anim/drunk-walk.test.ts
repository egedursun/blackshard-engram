import { describe, expect, it } from "vitest";
import { Actor, MIN_WALK } from "../../src/anim/actor";
import { GAIT_IK, trapezoidSpeed } from "../../src/anim/gait";
import { pathOf } from "../../src/anim/kits/kit";
import { actorProblems } from "./snap";
import { rule } from "../rules";

const DRUNK = { levels: [0, 1, 2, 3], probe: 0.05, upTo: 12, step: 0.1, samples: 200, lengths: [0.5, 1, 2, 4, 8], bodies: ["male", "female"] as const };

function strideSeconds(metres: number, speed: number): number {
  if (metres <= 1e-6) return 0;
  const ramp = rule("WALK_RAMP_MS") / 1000;
  const seconds = metres < speed * ramp ? 2 * Math.sqrt((metres * ramp) / speed) : metres / speed + ramp;
  return Math.max(Math.ceil(seconds * 1000 - 1e-6), rule("WALK_MIN_MS")) / 1000;
}

function slowedMms(mms: number, level: number): number {
  return Math.floor((mms * (1000 - Math.min(level, rule("DRUNK_TOP")) * rule("DRUNK_SLOW_STEP_PERMILLE"))) / 1000);
}

describe("a drunk walk is timed by the server's shared stride at the slowed speed and the client plays it at that speed", () => {
  it("slows the walk five, ten and fifteen percent and no more past the top level", () => {
    expect(DRUNK.levels.map((l) => slowedMms(2000, l))).toEqual([2000, 1900, 1800, 1700]);
    expect(slowedMms(2000, rule("DRUNK_TOP") + 1)).toBe(1700);
    expect(rule("DRUNK_STEP_MS")).toBe(15 * 60 * 1000);
  });
  it("peaks at or under the slowed speed on every walk of 0.05 to 12 m at every setting and level, and reaches it below the top speed", () => {
    const failed: string[] = [];
    for (let mms = rule("walk_speed_min_mms"); mms <= rule("walk_speed_max_mms"); mms += DRUNK.step * 1000)
      for (const level of DRUNK.levels) {
        const speed = slowedMms(mms, level) / 1000;
        for (let n = 1; n * DRUNK.probe <= DRUNK.upTo + 1e-9; n++) {
          const metres = n * DRUNK.probe;
          const seconds = Math.max(strideSeconds(metres, speed), MIN_WALK);
          const profile = trapezoidSpeed(seconds, metres);
          let top = 0;
          for (let k = 0; k <= DRUNK.samples; k++) top = Math.max(top, profile.at((metres * k) / DRUNK.samples));
          if (top > speed + 1e-9) failed.push(`${metres.toFixed(2)} m at ${mms} mm/s level ${level} peaks at ${top.toFixed(4)}`);
          if (speed < GAIT_IK.topSpeed && metres >= speed * GAIT_IK.ramp && top < speed * (1 - 3e-3)) failed.push(`${metres.toFixed(2)} m at ${mms} mm/s level ${level} only peaks at ${top.toFixed(4)}`);
        }
      }
    expect(failed).toEqual([]);
  });
  it("takes longer at every level on every walk long enough to reach the speed, so the slowdown never drifts back", () => {
    const mms = rule("walk_speed_mms");
    for (const metres of DRUNK.lengths) {
      const times = DRUNK.levels.map((l) => strideSeconds(metres, slowedMms(mms, l) / 1000));
      for (let i = 1; i < times.length; i++) expect(times[i]).toBeGreaterThan(times[i - 1]);
      const long = metres >= (mms / 1000) * GAIT_IK.ramp;
      if (long) expect(Math.abs(times[3] - (metres / (slowedMms(mms, 3) / 1000) + GAIT_IK.ramp))).toBeLessThanOrEqual(1e-3);
    }
  });
  for (const body of DRUNK.bodies)
    for (const level of DRUNK.levels.slice(1))
      for (const metres of DRUNK.lengths)
        it(`the ${body} body walks ${metres} m at level ${level} with no snaps or sliding feet, walking on or stopped into a pose`, () => {
          const path = [{ x: 22, y: 16 }, { x: 22, y: 16 + metres }];
          const seconds = strideSeconds(pathOf(path).length, slowedMms(rule("walk_speed_mms"), level) / 1000);
          const actor = new Actor({ body, start: { x: 22, y: 16, heading: 0 } });
          actor.push({ type: "actor_move", start: 0.3, duration: seconds, path });
          expect(actorProblems(actor, 0.3 + seconds + 1)).toEqual([]);
          const halted = new Actor({ body, start: { x: 22, y: 16, heading: 0 } });
          halted.push({ type: "actor_move", start: 0.3, duration: seconds, path });
          const at = 0.3 + seconds * 0.6;
          halted.push({ type: "animation_start", start: at, animation: "stopped", item: null });
          expect(actorProblems(halted, at + 2, at - 0.3)).toEqual([]);
        });
});
