import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { FOLLOW_HEIGHT, FOLLOW_WIDTH, groundTarget, project } from "../src/scene/camera";
import { insetTarget, listenInset, makeInset, stepInset } from "../src/scene/inset";
import { SCENE_INSET_EVENT } from "../src/ui/scene-inset";

const CANVAS = 950;
const DOCK = 472;

function agentPx(agent: THREE.Vector3, cameraTarget: THREE.Vector3, width = FOLLOW_WIDTH): number {
  const [ax] = project(agent);
  const [cx] = project(cameraTarget);
  return CANVAS / 2 + ((ax - cx) * CANVAS) / width;
}

describe("the camera beside the artifact dock", () => {
  const agent = new THREE.Vector3(7.4, 0, 29.6);
  const follow = groundTarget(agent, FOLLOW_HEIGHT);

  it("frames the agent in the middle of the part of the world the dock leaves visible", () => {
    const px = agentPx(agent, insetTarget(follow, FOLLOW_WIDTH, CANVAS, DOCK));
    expect(px).toBeGreaterThan(0);
    expect(px).toBeLessThan(CANVAS - DOCK);
    expect(px).toBeCloseTo((CANVAS - DOCK) / 2, 6);
    expect(agentPx(agent, insetTarget(follow, FOLLOW_WIDTH, CANVAS, 0))).toBeCloseTo(CANVAS / 2, 6);
  });

  it("glides there and back with the follow easing and jumps only when motion is reduced", () => {
    const inset = makeInset();
    const doc = new EventTarget() as unknown as Document;
    const stop = listenInset(doc, inset);
    doc.dispatchEvent(Object.assign(new Event(SCENE_INSET_EVENT), { detail: { right: DOCK } }));
    expect(inset.goal).toBe(DOCK);
    const first = stepInset(inset, 1 / 60, false);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(DOCK);
    for (let i = 0; i < 240; i++) stepInset(inset, 1 / 60, false);
    expect(inset.now).toBe(DOCK);
    expect(agentPx(agent, insetTarget(follow, FOLLOW_WIDTH, CANVAS, inset.now))).toBeCloseTo((CANVAS - DOCK) / 2, 6);
    doc.dispatchEvent(Object.assign(new Event(SCENE_INSET_EVENT), { detail: { right: 0 } }));
    const back = stepInset(inset, 1 / 60, false);
    expect(back).toBeGreaterThan(0);
    expect(back).toBeLessThan(DOCK);
    const mid = agentPx(agent, insetTarget(follow, FOLLOW_WIDTH, CANVAS, back));
    expect(mid).toBeGreaterThan((CANVAS - DOCK) / 2);
    expect(mid).toBeLessThan(CANVAS / 2);
    for (let i = 0; i < 240; i++) stepInset(inset, 1 / 60, false);
    expect(agentPx(agent, insetTarget(follow, FOLLOW_WIDTH, CANVAS, inset.now))).toBeCloseTo(CANVAS / 2, 6);
    inset.goal = DOCK;
    expect(stepInset(inset, 1 / 60, true)).toBe(DOCK);
    stop();
  });
});
