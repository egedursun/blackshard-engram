import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Actor } from "../src/anim/actor";
import { solve, type Solved } from "../src/anim/frame";
import { move } from "../src/anim/kits";
import { WALK, pathOf, walkAlong } from "../src/anim/kits/kit";
import { buildCtx } from "../src/anim/actor";
import { cutSeconds } from "../src/anim/play";

const FPS = 60;
const SKATE = 0.002;
const CONTACT = 0.004;
const POINTS = [-0.06, 0.045, 0.15];
const KNEE_PASSING = (16 * Math.PI) / 180;

function contactPoints(s: Solved): THREE.Vector3[] {
  const root = new THREE.Matrix4().compose(new THREE.Vector3(s.x, s.rootY, s.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.heading), new THREE.Vector3(1, 1, 1));
  return (["L", "R"] as const).flatMap((side) => POINTS.map((z) => new THREE.Vector3(0, -0.061, z).applyMatrix4(s.skeleton[`foot.${side}`]).applyMatrix4(root)));
}

function worstSkate(frames: Solved[]): { d: number; at: number } {
  let worst = { d: 0, at: -1 };
  for (let i = 1; i < frames.length; i++) {
    const a = contactPoints(frames[i - 1]);
    const b = contactPoints(frames[i]);
    a.forEach((p, j) => {
      if (p.y > CONTACT || b[j].y > CONTACT) return;
      const d = Math.hypot(b[j].x - p.x, b[j].z - p.z);
      if (d > worst.d) worst = { d, at: i / FPS };
    });
  }
  return worst;
}

function actorWalk(points: { x: number; y: number }[], heading: number): Solved[] {
  const path = pathOf(points);
  const duration = path.length / WALK;
  const actor = new Actor({ start: { x: points[0].x, y: points[0].y, heading } });
  actor.push({ type: "actor_move", start: 0.5, duration, path: points });
  const out: Solved[] = [];
  for (let k = 0; k <= Math.ceil((duration + 1.5) * FPS); k++) out.push(actor.at(k / FPS));
  return out;
}

describe("walk contact", () => {
  it("keeps planted heels and toes still at full speed on a straight line", () => {
    const path = pathOf([{ x: 0, y: 0 }, { x: 0, y: 12 }]);
    const frames: Solved[] = [];
    for (let k = 0; k < 330; k++) frames.push(solve(walkAlong(path, Math.min((k / FPS) * WALK, path.length), k / FPS)));
    expect(worstSkate(frames).d).toBeLessThan(SKATE);
  });

  it("keeps the feet planted through start, stop and corners of a real walk", () => {
    for (const [pts, h] of [
      [[{ x: 0, y: 0 }, { x: 0, y: 4 }], 0],
      [[{ x: 0, y: 0 }, { x: 0, y: 2 }, { x: 2, y: 2.4 }, { x: 2.2, y: 5 }], Math.PI],
      [[{ x: 0, y: 0 }, { x: 0.6, y: 0.2 }], Math.PI / 2],
      [[{ x: 0, y: 0 }, { x: -3, y: 0 }], Math.PI / 4],
    ] as const) {
      const w = worstSkate(actorWalk(pts as unknown as { x: number; y: number }[], h));
      expect(w.d, `${JSON.stringify(pts)} at ${w.at.toFixed(2)}`).toBeLessThan(SKATE);
    }
  });

  it("keeps the feet planted while the walk animation circles and when it stops", () => {
    const m = move("walk");
    const ctx = buildCtx(m, null, { x: 0, y: 0, heading: 0 }, null, false);
    void ctx;
    for (const cut of [false, true]) {
      const actor = new Actor({ start: { x: 0, y: 0, heading: 0 } });
      actor.push({ type: "animation_start", start: 0, animation: "walk", item: null });
      const stop = m.enter + m.loop * 3.4;
      actor.push({ type: "animation_stop", at: stop, animation: "walk", cut });
      const end = stop + (cut ? cutSeconds(m) : m.exit) + 0.6;
      const frames: Solved[] = [];
      for (let k = 0; k <= Math.ceil(end * FPS); k++) frames.push(actor.at(k / FPS));
      const w = worstSkate(frames);
      expect(w.d, `cut=${cut} at ${w.at.toFixed(2)}`).toBeLessThan(SKATE);
    }
  });

  it("passes over a nearly straight stance leg instead of crouching", () => {
    const path = pathOf([{ x: 0, y: 0 }, { x: 0, y: 12 }]);
    let worst = 0;
    for (let k = 120; k < 300; k++) {
      const s = solve(walkAlong(path, (k / FPS) * WALK, k / FPS));
      for (const side of ["L", "R"] as const) {
        const ankle = new THREE.Vector3().setFromMatrixPosition(s.skeleton[`foot.${side}`]);
        const hip = new THREE.Vector3().setFromMatrixPosition(s.skeleton[`thigh.${side}`]);
        if (ankle.y > 0.07 || Math.abs(ankle.z - hip.z) > 0.08) continue;
        worst = Math.max(worst, s.pose.joints[`shin.${side}`][0]);
      }
    }
    expect(worst).toBeLessThan(KNEE_PASSING);
  });

  it("steps the feet together instead of sliding them when a walk is interrupted by a pose", () => {
    for (const at of [1.1, 1.27, 1.43]) {
      const actor = new Actor({ start: { x: 0, y: 0, heading: 0 } });
      actor.push({ type: "actor_move", start: 0.5, duration: 3, path: [{ x: 0, y: 0 }, { x: 0, y: 6 }] });
      actor.push({ type: "animation_start", start: at, animation: "stopped", item: null });
      const frames: Solved[] = [];
      for (let k = Math.round((at - 0.2) * FPS); k <= Math.round((at + 1.2) * FPS); k++) frames.push(actor.at(k / FPS));
      const w = worstSkate(frames);
      expect(w.d, `interrupted at ${at}: ${w.at.toFixed(2)}`).toBeLessThan(SKATE);
    }
  });

  it("takes steps more often when the walk is faster", () => {
    const lifts = (seconds: number) => {
      const actor = new Actor({ start: { x: 0, y: 0, heading: 0 } });
      actor.push({ type: "actor_move", start: 0, duration: seconds, path: [{ x: 0, y: 0 }, { x: 0, y: 6 }] });
      let n = 0;
      let up = false;
      for (let k = 0; k <= Math.ceil(seconds * FPS); k++) {
        const s = actor.at(k / FPS);
        const y = new THREE.Vector3().setFromMatrixPosition(s.skeleton["foot.L"]).y;
        if (y > 0.1 && !up) n++;
        up = y > 0.1;
      }
      return n / seconds;
    };
    const slow = lifts(6);
    const fast = lifts(2.6);
    expect(fast).toBeGreaterThan(slow * 1.2);
    expect(fast * 2.6).toBeLessThan(slow * 6);
  });

  it("ends a walk on both feet side by side so the next pose does not slide them", () => {
    const frames = actorWalk([{ x: 0, y: 0 }, { x: 0, y: 3.3 }], 0);
    const last = frames[frames.length - 1];
    const pts = contactPoints(last);
    for (const p of pts) expect(p.y).toBeLessThan(CONTACT);
  });
});
