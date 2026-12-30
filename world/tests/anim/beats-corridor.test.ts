import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { palmWorld } from "../../src/fx/held";
import { angleGap } from "../../src/items/place";
import { CAMERA_HEADING } from "../../src/anim/kits/kit";
import { DOCK, bayState } from "../../src/anim/kits/robots";
import { planetAngle } from "../../src/anim/kits/corridor/standing";
import { BLACK, CHESS, STUDY } from "../../src/anim/kits/corridor/chess";
import { move } from "../../src/anim/kits";
import { spot } from "../../src/anim/spots";
import { glow, holding, loopAt, marked, snap, visible, type Snap } from "./beat";
import { runFor } from "./harness";

function named(s: Snap, name: string): THREE.Object3D | null {
  return s.live?.root.getObjectByName(name) ?? null;
}

function palm(s: Snap, side: "L" | "R"): THREE.Vector3 {
  return palmWorld(s.af, side);
}

function head(s: Snap): THREE.Vector3 {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(s.af.x, s.af.rootY, s.af.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.af.heading), new THREE.Vector3(1, 1, 1));
  return new THREE.Vector3().setFromMatrixPosition(s.af.skeleton.head).applyMatrix4(m);
}

function flat(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

describe("corridor, general and robot beats", () => {
  it("gallery tilts the head at the painting, steps back and looks again", () => {
    const s = spot("gallery_1");
    const tilt = snap("gallery", loopAt("gallery", 1.5 / 6.4));
    expect(Math.abs(tilt.af.pose.joints.head[2] + tilt.af.pose.joints.neck[2] + tilt.af.pose.joints.chest[2])).toBeGreaterThan(0.15);
    const back = snap("gallery", loopAt("gallery", 3.6 / 6.4));
    expect(flat(back.af, s.stand)).toBeGreaterThan(0.24);
    expect(back.af.frame.look?.p[1]).toBeGreaterThan(1.1);
    expect(angleGap(tilt.af.heading, CAMERA_HEADING)).toBeLessThan((100 * Math.PI) / 180);
  });

  it("showcase leans in, wipes the glass with the forearm and looks again", () => {
    const lean = snap("showcase", loopAt("showcase", 1.4 / 6.6));
    expect(lean.af.pose.joints.hips[0] + lean.af.pose.joints.spine[0]).toBeGreaterThan(0.2);
    const wipe = snap("showcase", loopAt("showcase", 3.6 / 6.6));
    expect(visible(named(wipe, "fx.shine"), 0.2)).toBe(true);
    const p = palm(wipe, "R");
    expect(p.y).toBeGreaterThan(1.0);
    expect(p.y).toBeLessThan(1.3);
    const again = snap("showcase", loopAt("showcase", 5.5 / 6.6));
    expect(again.af.pose.joints.hips[0] + again.af.pose.joints.spine[0]).toBeGreaterThan(0.15);
  });

  it("water_wall touches the visible water, parts it in a V with droplets, then shakes the hand", () => {
    const touch = snap("water_wall", loopAt("water_wall", 1.9 / 5.4));
    expect(visible(named(touch, "fx.split"), 0.3)).toBe(true);
    expect(visible(touch.live?.part("face.water"), 0.5)).toBe(true);
    expect(touch.live!.root.getObjectsByProperty("name", "fx.spray").some((o) => visible(o, 0.2))).toBe(true);
    expect(palm(touch, "R").distanceTo(named(touch, "fx.split")!.getWorldPosition(new THREE.Vector3()))).toBeLessThan(0.15);
    const shake = snap("water_wall", loopAt("water_wall", 3.85 / 5.4));
    expect(visible(named(shake, "fx.split"), 0.3)).toBe(false);
    expect(shake.live!.root.getObjectsByProperty("name", "fx.drop").some((o) => visible(o, 0.2))).toBe(true);
    const later = snap("water_wall", loopAt("water_wall", 3.9 / 5.4));
    expect(Math.abs(later.af.pose.joints["hand.R"][2] - shake.af.pose.joints["hand.R"][2])).toBeGreaterThan(0.05);
  });

  it("planet spins by hand, coasts while watched, and stops at a touch on the ring", () => {
    const P = 6.4;
    expect(planetAngle(1.45, 0) - planetAngle(0.95, 0)).toBeGreaterThan(0.5);
    expect(planetAngle(3.4, 0) - planetAngle(2.4, 0)).toBeGreaterThan(1.5);
    expect(planetAngle(4.8, 0) - planetAngle(4.0, 0)).toBeLessThan(0.01);
    const swipe = snap("planet", loopAt("planet", 1.2 / P));
    expect(swipe.af.reach.R ?? 0).toBeLessThan(0.02);
    const touch = snap("planet", loopAt("planet", 3.95 / P));
    const s = spot("planet_model_1");
    const c = s.model(0, 0, 0);
    expect(Math.hypot(palm(touch, "R").x - c[0], palm(touch, "R").z - c[2])).toBeGreaterThan(0.4);
  });

  it("console straightens the flower and switches the lamp off and on", () => {
    const fix = snap("console", loopAt("console", 2.2 / 8));
    const bloom = fix.live!.parts("console.bloom")[0];
    expect(palm(fix, "R").distanceTo(bloom.getWorldPosition(new THREE.Vector3()))).toBeLessThan(0.15);
    const off = glow(snap("console", loopAt("console", 5.4 / 8)).live?.part("glow.bulb"));
    const on = glow(snap("console", loopAt("console", 6.4 / 8)).live?.part("glow.bulb"));
    expect(off).toBeLessThan(on * 0.3);
  });

  it("planter waters end to end with the can in hand and straightens a leaf", () => {
    const a = snap("planter", loopAt("planter", 2.0 / 12));
    const b = snap("planter", loopAt("planter", 7.3 / 12));
    expect(holding(a, "watering_can", "R")).toBe(true);
    expect(flat(a.af, b.af)).toBeGreaterThan(1.0);
    expect(b.live!.root.getObjectsByProperty("name", "fx.drop").some((o) => visible(o, 0.2))).toBe(true);
    const leaf = snap("planter", loopAt("planter", 10.4 / 12));
    expect(leaf.af.reach.L ?? 1).toBeLessThan(0.02);
    expect(palm(leaf, "L").y).toBeLessThan(1.0);
  });

  it("sculpture walks half a circle around it and copies its raised-arm pose", () => {
    const s = spot("sculpture_1");
    const c = s.model(0, 0, 0);
    const ang = (q: Snap) => Math.atan2(q.af.y - c[2], q.af.x - c[0]);
    const one = snap("view_sculpture", loopAt("view_sculpture", 2.2 / 12));
    const two = snap("view_sculpture", loopAt("view_sculpture", 5.2 / 12));
    expect(angleGap(ang(one), ang(two))).toBeGreaterThan(2.0);
    const pose = snap("view_sculpture", loopAt("view_sculpture", 9.2 / 12));
    expect(palm(pose, "L").y).toBeGreaterThan(head(pose).y + 0.2);
    expect(palm(pose, "R").y).toBeLessThan(1.0);
  });

  it("bench sits, crosses a foot over the knee and ties the shoe within view", () => {
    const tie = snap("bench", loopAt("bench", 3.0 / 6));
    expect(tie.af.pose.hips[1]).toBeLessThan(-0.3);
    const foot = tie.af.frame.feet.R!;
    expect(foot.p[1]).toBeGreaterThan(0.4);
    expect(palm(tie, "L").y).toBeGreaterThan(0.45);
    expect(angleGap(tie.af.heading, CAMERA_HEADING)).toBeLessThan((100 * Math.PI) / 180);
  });

  it("window_seat watches space and follows the passing light with a finger", () => {
    const f = snap("window_seat", loopAt("window_seat", 4.0 / 7));
    expect(visible(named(f, "fx.passing"), 0.3)).toBe(true);
    expect(f.af.reach.R ?? 1).toBeLessThan(0.03);
    expect(palm(f, "R").y).toBeGreaterThan(1.0);
    expect(angleGap(f.af.heading, CAMERA_HEADING)).toBeLessThan((100 * Math.PI) / 180);
  });

  it("garden sits facing the trees side, looks at the trees and takes a deep breath", () => {
    const look = snap("garden", loopAt("garden", 1.5 / 8));
    expect(look.af.pose.hips[1]).toBeLessThan(-0.3);
    expect(look.af.frame.look?.p[2]).toBeGreaterThan(17.3);
    const calm = snap("garden", loopAt("garden", 0.2 / 8));
    const breath = snap("garden", loopAt("garden", 6.6 / 8));
    expect(breath.af.pose.joints.chest[0]).toBeLessThan(calm.af.pose.joints.chest[0] - 0.08);
    expect(angleGap(look.af.heading, CAMERA_HEADING)).toBeLessThan((100 * Math.PI) / 180);
  });

  it("chess plays white seated at the camera-facing seat, gets up to study the board from the camera-side corner and plays black from the same seat", () => {
    const m = move("chess");
    const s = spot("chess_table_1");
    const white = snap("chess", CHESS.enterStep + CHESS.beckon + CHESS.sit + CHESS.think + CHESS.move * 0.5);
    expect(holding(white, "chess_white", "R")).toBe(true);
    expect(white.af.pose.hips[1]).toBeLessThan(-0.3);
    expect(angleGap(white.af.heading, CAMERA_HEADING)).toBeLessThan(Math.PI / 3);
    const ponder = snap("chess", m.enter + STUDY + CHESS.turn + CHESS.ponder * 0.5);
    expect(flat(ponder.af, s.alt!.stand)).toBeLessThan(0.15);
    expect(ponder.af.pose.hips[1]).toBeGreaterThan(-0.1);
    expect(palm(ponder, "R").y).toBeGreaterThan(1.05);
    expect(angleGap(ponder.af.heading, CAMERA_HEADING)).toBeLessThan(Math.PI / 6);
    const black = snap("chess", m.enter + BLACK + CHESS.move * 0.5);
    expect(holding(black, "chess_black", "R")).toBe(true);
    expect(black.af.pose.hips[1]).toBeLessThan(-0.3);
    expect(flat(black.af, white.af)).toBeLessThan(0.05);
  });

  it("chess holds the seat for long stretches and stands only for the brief study at the corner", () => {
    const m = move("chess");
    const run = runFor(m, "chess_table_1");
    const n = Math.round(m.loop * 10);
    let sat = 0;
    let up = 0;
    let longest = 0;
    for (let i = 0; i < n; i++) {
      if (run.actor.at(m.enter + i / 10).pose.hips[1] < -0.3) {
        sat++;
        up = 0;
      } else longest = Math.max(longest, ++up);
    }
    expect(sat / n).toBeGreaterThan(0.6);
    expect(longest / 10).toBeLessThan(9);
  });

  it("chess lifts each piece off the board into the hand and sets it down again without a pop", () => {
    const C = CHESS;
    const s = spot("chess_table_1");
    const start = C.enterStep + C.beckon + C.sit + C.think;
    for (const k of [0.3, 0.7]) {
      const f = snap("chess", start + C.move * k);
      const h = f.held.shown().find((x) => x.kind === "chess_white");
      expect(h, `${k}`).toBeTruthy();
      expect(h!.opacity).toBeGreaterThan(0.1);
      expect(h!.opacity).toBeLessThan(0.9);
      const board = f.live!.root.children.filter((o) => o.name === "fx.piece").sort((a, b) => a.getWorldPosition(new THREE.Vector3()).distanceTo(h!.position) - b.getWorldPosition(new THREE.Vector3()).distanceTo(h!.position))[0];
      expect(board.getWorldPosition(new THREE.Vector3()).distanceTo(h!.position)).toBeLessThan(0.1);
      expect(visible(board, 0.05)).toBe(true);
      expect(visible(board, 0.95)).toBe(false);
      expect(palm(f, "R").distanceTo(h!.position)).toBeLessThan(0.09);
      const sq = s.model(0, 0, 0);
      expect(Math.hypot(h!.position.x - sq[0], h!.position.z - sq[2])).toBeLessThan(0.4);
      expect(h!.position.y).toBeGreaterThan(0.6);
    }
  });

  it("idle breathes and shifts the weight to the other foot", () => {
    const a = snap("idle", 0.5);
    const b = snap("idle", move("idle").loop * 0.5);
    expect(Math.abs(a.af.pose.hips[0] - b.af.pose.hips[0]) + Math.abs(a.af.pose.joints.hips[2] - b.af.pose.joints.hips[2])).toBeGreaterThan(0.005);
  });

  it("stretch raises both arms overhead and lowers them out to the sides", () => {
    const up = snap("stretch", loopAt("stretch", 1.6 / 3.2));
    expect(palm(up, "L").y).toBeGreaterThan(head(up).y + 0.25);
    expect(palm(up, "R").y).toBeGreaterThan(head(up).y + 0.25);
    const side = snap("stretch", loopAt("stretch", 2.65 / 3.2));
    expect(Math.abs(palm(side, "L").x - palm(side, "R").x) + Math.abs(palm(side, "L").z - palm(side, "R").z)).toBeGreaterThan(1.0);
  });

  it("think puts the hand to the chin under three dots", () => {
    const f = snap("think", loopAt("think", 0.4));
    expect(marked(f, "think")).toBe(true);
    const h = head(f);
    expect(palm(f, "R").distanceTo(new THREE.Vector3(h.x, h.y - 0.02, h.z))).toBeLessThan(0.2);
  });

  it("talk faces the camera with small hand gestures under a balloon", () => {
    const a = snap("talk", loopAt("talk", 0.18));
    const b = snap("talk", loopAt("talk", 0.43));
    expect(marked(a, "talk")).toBe(true);
    expect(angleGap(a.af.heading, CAMERA_HEADING)).toBeLessThan(0.05);
    expect(palm(a, "L").y - palm(b, "L").y).toBeGreaterThan(0.08);
    expect(palm(a, "L").y).toBeGreaterThan(1.0);
  });

  it("queue taps the foot to a beat and looks at the item under its number", () => {
    const a = snap("queue", loopAt("queue", 0.0625));
    const b = snap("queue", loopAt("queue", 0.1875));
    expect(marked(a, "queue")).toBe(true);
    expect(Math.abs((a.af.frame.feet.R?.toe ?? 0) - (b.af.frame.feet.R?.toe ?? 0))).toBeGreaterThan(0.25);
  });

  it("approval waves at the camera under the lock", () => {
    const a = snap("approval", loopAt("approval", 0.06));
    const b = snap("approval", loopAt("approval", 0.19));
    expect(marked(a, "lock")).toBe(true);
    expect(angleGap(a.af.heading, CAMERA_HEADING)).toBeLessThan(0.05);
    expect(palm(a, "R").y).toBeGreaterThan(head(a).y - 0.05);
    expect(palm(a, "R").distanceTo(palm(b, "R"))).toBeGreaterThan(0.05);
  });

  it("error scratches the head", () => {
    const f = snap("error", loopAt("error", 0.5));
    expect(palm(f, "R").distanceTo(head(f))).toBeLessThan(0.35);
    expect(palm(f, "R").y).toBeGreaterThan(head(f).y + 0.1);
  });

  it("denied shrugs with open palms and steps one step back", () => {
    const m = move("denied");
    const a = snap("denied", m.enter + 0.45);
    expect(Math.abs(palm(a, "L").x - palm(a, "R").x) + Math.abs(palm(a, "L").z - palm(a, "R").z)).toBeGreaterThan(0.7);
    const start = snap("denied", 0.01);
    const end = snap("denied", m.enter + m.loop - 0.01);
    expect(flat(start.af, end.af)).toBeGreaterThan(0.24);
    expect(flat(start.af, end.af)).toBeLessThan(0.32);
  });

  it("robot_dock_out lights the eyes, opens the arms and steps out", () => {
    const D = DOCK.out;
    const a = snap("robot_dock_out", 0.05);
    const b = snap("robot_dock_out", D.loop - 0.05);
    expect(a.af.eyes).toBeLessThan(0.1);
    expect(b.af.eyes).toBeGreaterThan(0.9);
    expect(bayState({ move: "robot_dock_out", phase: "loop", t: D.arms[1], cycle: 0 }).arms).toBeCloseTo(DOCK.open, 3);
    expect(flat(a.af, b.af)).toBeGreaterThan(0.4);
  });

  it("robot_lift_up sends the empty platform down, lights it blue, rises with the robot, wakes, shakes and steps out", () => {
    const D = DOCK.liftUp;
    const st = (t: number) => bayState({ move: "robot_lift_up", phase: "loop", t, cycle: 0 });
    expect(st(D.down[0]).pad).toBeGreaterThan(-0.05);
    expect(snap("robot_lift_up", D.down[0] + 0.05).af.opacity).toBe(0);
    expect(st(D.down[1]).pad).toBeLessThan(-2);
    const blue = snap("robot_lift_up", (D.down[1] + D.rise[0]) / 2);
    expect(blue.af.opacity).toBe(0);
    expect(visible(named(blue, "fx.beam"), 0.05)).toBe(true);
    const rising = snap("robot_lift_up", (D.rise[0] + D.rise[1]) / 2);
    expect(rising.af.opacity).toBe(1);
    expect(rising.af.rootY).toBeLessThan(-0.3);
    expect(rising.af.eyes).toBeLessThan(0.1);
    expect(snap("robot_lift_up", D.eyes[1] + 0.05).af.eyes).toBeGreaterThan(0.9);
    const shakes = [0.1, 0.2, 0.3].map((k) => snap("robot_lift_up", D.shake[0] + k).af.pose.joints.chest[1]);
    expect(Math.max(...shakes) - Math.min(...shakes)).toBeGreaterThan(0.03);
    const out = snap("robot_lift_up", D.loop - 0.05);
    expect(flat(out.af, rising.af)).toBeGreaterThan(0.2);
  });

  it("robot_dock_in backs in, closes the arms, lights the charge lamp and turns the eyes off", () => {
    const D = DOCK.into;
    const end = snap("robot_dock_in", D.loop - 0.02);
    expect(end.af.eyes).toBeLessThan(0.05);
    const b = bayState({ move: "robot_dock_in", phase: "loop", t: D.loop, cycle: 0 });
    expect(b.arms).toBeCloseTo(DOCK.closed, 3);
    expect(b.charge).toBeGreaterThan(0.95);
    expect(glow(named(end, "glow.charge"))).toBeGreaterThan(glow(named(snap("robot_dock_in", 0.05), "glow.charge")) + 0.5);
  });

  it("robot_lift_down opens the arms, bows, sinks and the platform comes back empty", () => {
    const D = DOCK.liftDown;
    expect(bayState({ move: "robot_lift_down", phase: "loop", t: D.arms[1], cycle: 0 }).arms).toBeCloseTo(DOCK.open, 3);
    const bow = snap("robot_lift_down", D.bow[1] + 0.05);
    expect(bow.af.pose.joints.head[0] + bow.af.pose.joints.neck[0]).toBeGreaterThan(0.2);
    expect(snap("robot_lift_down", (D.sink[0] + D.sink[1]) / 2).af.rootY).toBeLessThan(-0.5);
    expect(bayState({ move: "robot_lift_down", phase: "loop", t: D.loop, cycle: 0 }).pad).toBeCloseTo(0, 3);
  });
});
