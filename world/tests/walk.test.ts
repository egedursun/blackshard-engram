import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { floorClamp } from "../src/anim/frame";
import { GAIT, STRIDE, walkPose } from "../src/character/pose";

const HEEL_MIN = 0.12;
const HEEL_MAX = 0.22;
const ARM_MAX = 0.3;

function heel(distance: number, side: "L" | "R"): number {
  const p = walkPose(distance, 1);
  const sk = floorClamp(p);
  return new THREE.Vector3(0, -0.061, -0.06).applyMatrix4(sk[`foot.${side}`]).y;
}

describe("calm walk", () => {
  it("lifts the back heel about 15 to 20 cm, never to the knee", () => {
    for (const side of ["L", "R"] as const) {
      let top = 0;
      for (let d = 0; d < STRIDE; d += STRIDE / 120) top = Math.max(top, heel(d, side));
      expect(top, side).toBeGreaterThan(HEEL_MIN);
      expect(top, side).toBeLessThan(HEEL_MAX);
    }
  });

  it("swings the arms gently and counter-rotates hips and shoulders", () => {
    expect(GAIT.arm).toBeLessThanOrEqual(ARM_MAX);
    const p = walkPose(STRIDE / 4, 1);
    expect(Math.sign(p.joints.hips[1])).toBe(-Math.sign(p.joints.chest[1]));
  });
});
