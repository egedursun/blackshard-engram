import { describe, expect, it } from "vitest";
import { evaluate, timeline } from "../src/anim/sequence";
import { applyPose, poseFor } from "../src/character/pose";
import { JOINTS, PARENT, buildRig } from "../src/character/rig";

describe("character rig", () => {
  it("builds the joint hierarchy in code", () => {
    const rig = buildRig();
    for (const name of JOINTS) {
      const parent = PARENT[name];
      expect(rig.joints[name].parent).toBe(parent ? rig.joints[parent] : rig.root);
    }
    expect(rig.joints["forearm.L"].parent).toBe(rig.joints["upperArm.L"]);
    expect(rig.joints["shin.R"].parent).toBe(rig.joints["thigh.R"]);
    expect(rig.joints.head.parent).toBe(rig.joints.neck);
  });

  it("produces finite poses for every phase", () => {
    const rig = buildRig();
    const tl = timeline({ reducedMotion: false });
    for (let t = 0; t < tl.sitEnd + 8; t += 0.1) {
      applyPose(rig, poseFor(evaluate(t, { reducedMotion: false })));
      for (const name of JOINTS) {
        const r = rig.joints[name].rotation;
        expect(Number.isFinite(r.x) && Number.isFinite(r.y) && Number.isFinite(r.z)).toBe(true);
      }
    }
  });

  it("lowers the hips when seated and bends the knees", () => {
    const rig = buildRig();
    const tl = timeline({ reducedMotion: false });
    applyPose(rig, poseFor(evaluate(0, { reducedMotion: false })));
    const standing = rig.joints.hips.position.y;
    applyPose(rig, poseFor(evaluate(tl.sitEnd + 2, { reducedMotion: false })));
    expect(rig.joints.hips.position.y).toBeLessThan(standing - 0.3);
    expect(rig.joints["shin.L"].rotation.x).toBeGreaterThan(1.2);
  });

  it("breathes while idle", () => {
    const a = poseFor(evaluate(0.2, { reducedMotion: false }));
    const b = poseFor(evaluate(1.2, { reducedMotion: false }));
    expect(a.joints.chest[0]).not.toBeCloseTo(b.joints.chest[0], 4);
  });
});
