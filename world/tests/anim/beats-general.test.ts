import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { ActorFrame } from "../../src/anim/actor";
import { palmWorld } from "../../src/fx/held";
import { angleGap } from "../../src/items/place";
import { CAMERA_HEADING } from "../../src/anim/kits/kit";
import { SOLE, windowSide } from "../../src/anim/kits/general";
import { BLOCK, facePoint } from "../../src/character/rig";
import { IN_PLACE_SPOT } from "../../src/anim/scripts";
import { move } from "../../src/anim/kits";
import { copiesOf } from "../../src/anim/spots";
import { ANKLE } from "../../src/anim/ik";
import type { JointName } from "../../src/character/rig";
import { runFor } from "./harness";
import { loopAt, snap } from "./beat";

function place(af: ActorFrame): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(af.x, af.rootY, af.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), af.heading), new THREE.Vector3(1, 1, 1));
}

function joint(af: ActorFrame, name: JointName, local: [number, number, number] = [0, 0, 0]): THREE.Vector3 {
  return new THREE.Vector3(...local).applyMatrix4(af.skeleton[name]).applyMatrix4(place(af));
}

function sole(af: ActorFrame, side: "L" | "R", z: number): THREE.Vector3 {
  return joint(af, `foot.${side}`, [0, -SOLE.y, z]);
}

function slide(a: THREE.Vector3, b: THREE.Vector3): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function yaw(af: ActorFrame, names: JointName[]): number {
  return names.reduce((a, n) => a + af.pose.joints[n][1], 0);
}

function flat(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

const inside = (p: { x: number; y: number }, b: number[]) => p.x > b[0] && p.x < b[2] && p.y > b[1] && p.y < b[3];

function sitsAndStands(id: string): string[] {
  const m = move(id);
  const off: string[] = [];
  for (const s of copiesOf(m.item!)) {
    const run = runFor(m, s.id, { loops: 1 });
    if (flat(run.actor.at(0), s.stand) >= 0.01) off.push(`${s.id} starts ${flat(run.actor.at(0), s.stand).toFixed(2)} m from stand`);
    const sat = run.actor.at(m.enter + m.loop * 0.5);
    if (sat.pose.hips[1] > -0.3) off.push(`${s.id} is not seated in the loop (hips ${sat.pose.hips[1].toFixed(2)})`);
    if (flat(run.actor.at(run.end), s.stand) >= 0.1) off.push(`${s.id} ends ${flat(run.actor.at(run.end), s.stand).toFixed(2)} m from stand`);
    for (let t = 0; t <= run.end + 1; t += 1 / 30) if (inside(run.actor.at(t), s.box) && (t < 1e-6 || t > run.stop! + m.exit + 1e-6)) off.push(`${s.id} inside its box at ${t.toFixed(2)}`);
    const cut = runFor(m, s.id, { stop: m.enter + m.loop * 0.5, cut: true });
    if (flat(cut.actor.at(cut.end), s.stand) >= 0.1) off.push(`${s.id} cut ends ${flat(cut.actor.at(cut.end), s.stand).toFixed(2)} m from stand`);
  }
  return off;
}

describe("natural idle moves between tools (owner decision 2026-12-24) and the general foot fixes", () => {
  it("yawn lifts the shoulders, covers the mouth with a hand, closes the eyes and lets go slowly", () => {
    const rest = snap("yawn", loopAt("yawn", 0.02));
    const peak = snap("yawn", loopAt("yawn", 1.7 / 4.2));
    const after = snap("yawn", loopAt("yawn", 3.95 / 4.2));
    const lips = joint(peak.af, "head", facePoint(BLOCK, "mouth"));
    expect(palmWorld(peak.af, "R").distanceTo(lips)).toBeLessThan(0.12);
    expect(peak.af.lids).toBeGreaterThan(0.9);
    expect(joint(peak.af, "forearm.L").y - joint(rest.af, "forearm.L").y).toBeGreaterThan(0.02);
    expect(peak.af.pose.joints.spine[0] + peak.af.pose.joints.chest[0]).toBeLessThan(rest.af.pose.joints.spine[0] + rest.af.pose.joints.chest[0] - 0.06);
    expect(peak.af.pose.joints.neck[0] + peak.af.pose.joints.head[0]).toBeLessThan(-0.1);
    const half = snap("yawn", loopAt("yawn", 3.0 / 4.2));
    expect(palmWorld(half.af, "R").y).toBeLessThan(palmWorld(peak.af, "R").y - 0.15);
    expect(palmWorld(half.af, "R").y).toBeGreaterThan(palmWorld(after.af, "R").y + 0.05);
    expect(after.af.lids).toBeLessThan(0.05);
    expect(palmWorld(after.af, "R").distanceTo(palmWorld(rest.af, "R"))).toBeLessThan(0.03);
    expect(angleGap(peak.af.heading, CAMERA_HEADING)).toBeLessThan(0.05);
  });

  it("look_around leads with the eyes and head, the torso follows toward the nearest window and the feet stay planted", () => {
    const side = windowSide(IN_PLACE_SPOT);
    const early = snap("look_around", loopAt("look_around", 1.0 / 8.4));
    expect(Math.abs(yaw(early.af, ["neck", "head"]))).toBeGreaterThan(Math.abs(yaw(early.af, ["hips", "spine", "chest"])) * 1.5);
    const held = snap("look_around", loopAt("look_around", 2.6 / 8.4));
    expect(Math.sign(yaw(held.af, ["hips", "spine", "chest"]))).toBe(side);
    expect(Math.abs(yaw(held.af, ["hips", "spine", "chest"]))).toBeGreaterThan(0.3);
    expect(Math.abs(yaw(held.af, ["neck", "head"]))).toBeLessThan((65 * Math.PI) / 180);
    const other = snap("look_around", loopAt("look_around", 5.3 / 8.4));
    expect(Math.sign(yaw(other.af, ["hips", "spine", "chest"]))).toBe(-side);
    for (const s of ["L", "R"] as const) {
      expect(slide(sole(held.af, s, 0), sole(early.af, s, 0))).toBeLessThan(0.002);
      expect(slide(sole(other.af, s, 0), sole(early.af, s, 0))).toBeLessThan(0.002);
    }
    expect(angleGap(held.af.heading, CAMERA_HEADING)).toBeLessThan(0.05);
  });

  it("hands_in_pockets rests the weight on one leg, the free heel up, both hands at the hip pockets", () => {
    const s = snap("hands_in_pockets", loopAt("hands_in_pockets", 0.4));
    const hips = joint(s.af, "hips");
    for (const side of ["L", "R"] as const) {
      const p = palmWorld(s.af, side);
      expect(p.y).toBeGreaterThan(0.82);
      expect(p.y).toBeLessThan(0.98);
      expect(Math.hypot(p.x - hips.x, p.z - hips.z)).toBeLessThan(0.22);
    }
    expect(s.af.pose.hips[0]).toBeGreaterThan(0.02);
    expect(s.af.frame.feet.R!.p[1]).toBeGreaterThan(ANKLE + 0.01);
    expect(Math.abs(s.af.frame.feet.L!.p[1] - ANKLE)).toBeLessThan(0.002);
    const later = snap("hands_in_pockets", loopAt("hands_in_pockets", 0.8));
    for (const side of ["L", "R"] as const) expect(slide(joint(later.af, `foot.${side}`), joint(s.af, `foot.${side}`))).toBeLessThan(0.002);
    expect(angleGap(s.af.heading, CAMERA_HEADING)).toBeLessThan(0.05);
  });

  it("sit_brief.bench sits down from the pose point on every bench, rests a few seconds and stands back at the stand point", () => {
    expect(sitsAndStands("sit_brief.bench")).toEqual([]);
  });

  it("sit_brief.sofa sits down from the pose point on the sofa, rests a few seconds and stands back at the stand point", () => {
    expect(sitsAndStands("sit_brief.sofa")).toEqual([]);
  });

  it("sit_brief.window_seat swivels the window seat out, sits from the pose point, rests a few seconds and stands back at the stand point", () => {
    expect(sitsAndStands("sit_brief.window_seat")).toEqual([]);
  });

  it("the brief sits turn the chest and the face toward the camera while resting", () => {
    for (const id of ["sit_brief.bench", "sit_brief.sofa", "sit_brief.window_seat"]) {
      const m = move(id);
      const item = copiesOf(m.item!)[0].id;
      const rest = snap(id, loopAt(id, 0.01), { item });
      const glance = snap(id, loopAt(id, 2.5 / 4.2), { item });
      const face = (af: ActorFrame) => {
        const a = joint(af, "head");
        const b = joint(af, "head", [0, 0, 1]);
        return Math.atan2(b.x - a.x, b.z - a.z);
      };
      expect(angleGap(face(glance.af), CAMERA_HEADING), id).toBeLessThan(angleGap(face(rest.af), CAMERA_HEADING) - 0.5);
    }
  });

  it("stretch rises on the toes and queue taps on a planted heel without sliding the soles", () => {
    const st = move("stretch");
    const a = snap("stretch", st.enter + 0.75);
    const b = snap("stretch", st.enter + 1.15);
    expect(b.af.frame.feet.L!.toe).toBeGreaterThan(0.25);
    for (const s of ["L", "R"] as const) expect(slide(sole(a.af, s, SOLE.toe), sole(b.af, s, SOLE.toe))).toBeLessThan(0.002);
    const q = move("queue");
    const down = snap("queue", q.enter + 0.6);
    const up = snap("queue", q.enter + 0.15);
    expect(up.af.frame.feet.R!.toe).toBeLessThan(-0.3);
    expect(slide(sole(up.af, "R", SOLE.heel), sole(down.af, "R", SOLE.heel))).toBeLessThan(0.002);
    expect(sole(down.af, "R", SOLE.heel).y).toBeLessThan(0.004);
    expect(sole(up.af, "R", SOLE.toe).y - sole(down.af, "R", SOLE.toe).y).toBeGreaterThan(0.05);
  });
});
