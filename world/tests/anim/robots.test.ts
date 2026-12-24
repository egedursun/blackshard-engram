import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { worldJoint } from "../../src/anim/frame";
import { move } from "../../src/anim/kits";
import { BAYS, DOCK, bayState, dockedAt } from "../../src/anim/kits/robots";
import { SCENE, sceneScript } from "../../src/anim/scenes";
import { PLATE_TOP, spot } from "../../src/anim/spots";
import { CAPSULE, flightAt } from "../../src/fx/capsule";
import { runFor } from "./harness";

const near = (a: { x: number; y: number }, b: { x: number; y: number }, d = 0.05) => Math.hypot(a.x - b.x, a.y - b.y) < d;

describe("robot dock, elevator and capsule sequences", () => {
  it("leaves the dock: eyes light, holder arms open, one step out to the bay point", () => {
    for (const bay of BAYS) {
      const m = move("robot_dock_out");
      const run = runFor(m, bay, { stop: m.loop });
      const s = spot(bay);
      const first = run.actor.at(0.01);
      const last = run.actor.at(m.loop - 0.01);
      expect(near(first, dockedAt(s)), bay).toBe(true);
      expect(first.eyes).toBeLessThan(0.05);
      expect(near(last, s.pose), bay).toBe(true);
      expect(last.eyes).toBeGreaterThan(0.95);
      expect(bayState({ move: m.id, phase: "loop", t: 0, cycle: 0 }).arms).toBeCloseTo(DOCK.closed, 5);
      expect(bayState({ move: m.id, phase: "loop", t: m.loop, cycle: 0 }).arms).toBeCloseTo(DOCK.open, 5);
    }
  });

  it("returns to the dock: turns its back, settles, arms close, charge light on, eyes off", () => {
    const m = move("robot_dock_in");
    const bay = BAYS[6];
    const s = spot(bay);
    const run = runFor(m, bay, { stop: m.loop });
    const start = run.actor.at(0.01);
    const end = run.actor.at(m.loop - 0.01);
    expect(Math.abs(Math.cos(start.heading - (s.poseLook + Math.PI)))).toBeGreaterThan(0.99);
    expect(near(end, dockedAt(s))).toBe(true);
    expect(Math.cos(end.heading - s.poseLook)).toBeGreaterThan(0.99);
    expect(end.eyes).toBeLessThan(0.05);
    const after = bayState({ move: m.id, phase: "loop", t: m.loop, cycle: 0 });
    expect(after.arms).toBeCloseTo(DOCK.closed, 5);
    expect(after.charge).toBeGreaterThan(0.95);
  });

  it("rises on the elevator platform with blue light, then wakes and steps out", () => {
    const m = move("robot_lift_up");
    const run = runFor(m, BAYS[2], { stop: m.loop });
    const early = run.actor.at(0.3);
    expect(early.opacity).toBe(0);
    const D = DOCK.liftUp;
    for (let t = D.rise[0]; t <= D.rise[1]; t += 0.1) {
      const a = run.actor.at(t);
      const b = bayState({ move: m.id, phase: "loop", t, cycle: 0 });
      expect(a.rootY - PLATE_TOP).toBeCloseTo(b.pad, 5);
      if (a.rootY < -0.1) expect(b.shaft).toBeGreaterThan(0.99);
    }
    expect(bayState({ move: m.id, phase: "loop", t: D.down[1], cycle: 0 }).pad).toBeLessThan(-0.5);
    const end = run.actor.at(m.loop - 0.01);
    expect(end.rootY).toBeCloseTo(PLATE_TOP, 5);
    expect(end.eyes).toBeGreaterThan(0.95);
  });

  it("goes down to storage with arms open and head bowed, and the platform comes back empty", () => {
    const m = move("robot_lift_down");
    const run = runFor(m, BAYS[4], { stop: m.loop });
    const D = DOCK.liftDown;
    const low = run.actor.at(D.sink[1] + 0.01);
    expect(low.rootY).toBeLessThan(-2);
    expect(low.opacity).toBe(0);
    const bowed = run.actor.at(D.bow[1]);
    expect(bowed.pose.joints.head[0] + bowed.pose.joints.neck[0]).toBeGreaterThan(0.2);
    expect(bayState({ move: m.id, phase: "loop", t: D.arms[1], cycle: 0 }).arms).toBeCloseTo(DOCK.open, 5);
    expect(bayState({ move: m.id, phase: "loop", t: m.loop, cycle: 0 }).pad).toBeCloseTo(0, 5);
  });

  it("flies a blue capsule from the agent to the robot and a green one back, opening over the head", () => {
    const sc = sceneScript("capsules", 1);
    const frames = (t: number) => new Map(sc.cast.map((c) => [c.name, c.actor.at(t)]));
    for (const f of sc.flights) {
      const sender = f.from;
      const receiver = f.to;
      const s0 = flightAt(f, frames(f.start + 1e-4), f.start + 1e-4);
      const hand = worldJoint(frames(f.start + 1e-4).get(sender)!, "hand.R", [0, -0.07, 0.02]);
      expect(s0.p.distanceTo(hand)).toBeLessThan(0.05);
      const at = f.start + f.duration + 0.01;
      const s1 = flightAt(f, frames(at), at);
      const head = worldJoint(frames(at).get(receiver)!, "head", [0, 0.2, 0]).add(new THREE.Vector3(0, CAPSULE.hover, 0));
      expect(s1.arrived).toBe(true);
      expect(s1.p.distanceTo(head)).toBeLessThan(0.05);
      const mid = flightAt(f, frames(f.start + f.duration / 2), f.start + f.duration / 2);
      expect(mid.p.y).toBeGreaterThan(Math.max(hand.y, head.y));
      expect(flightAt(f, frames(at + CAPSULE.open + 0.1), at + CAPSULE.open + 0.1).visible).toBe(false);
    }
    expect(sc.flights.map((f) => f.color)).toEqual(["blue", "green"]);
  });

  it("flies every capsule on a calm arc and lands it over the receiver's head, through the station tube when there is one", () => {
    const sc = sceneScript("capsules", 1);
    const frames = (t: number) => new Map(sc.cast.map((c) => [c.name, c.actor.at(t)]));
    for (const base of sc.flights) {
      expect(base.duration).toBeGreaterThanOrEqual(CAPSULE.flight);
      expect(base.duration).toBeLessThanOrEqual(CAPSULE.maxFlight);
      for (const tube of [null, [base.color === "blue" ? 21 : 23, 1.25, 15] as [number, number, number]]) {
        const f = { ...base, tube };
        const at = f.start + f.duration + 0.01;
        const head = worldJoint(frames(at).get(f.to)!, "head", [0, 0.2, 0]).add(new THREE.Vector3(0, CAPSULE.hover, 0));
        expect(flightAt(f, frames(at), at).p.distanceTo(head)).toBeLessThan(0.05);
        if (tube && f.color === "blue") expect(flightAt(f, frames(f.start + 1e-4), f.start + 1e-4).p.distanceTo(new THREE.Vector3(...tube))).toBeLessThan(0.05);
        if (tube && f.color === "green") {
          let best = Infinity;
          for (let t = f.start; t < f.start + f.duration; t += 0.01) best = Math.min(best, flightAt(f, frames(t), t).p.distanceTo(new THREE.Vector3(...tube)));
          expect(best).toBeLessThan(0.05);
        }
      }
    }
  });

  it("runs the agent_run station sequence: lever, then robots leave their bays for the wide door", () => {
    const sc = sceneScript("agent_run", 1);
    const agent = sc.cast.find((c) => c.name === "agent")!.actor;
    const m = move("agent_run");
    const lever = m.enter + m.beats!.find((b) => b.id === "lever")!.at;
    expect(agent.at(lever).move).toBe("agent_run");
    const robots = sc.cast.filter((c) => c.name.startsWith("robot"));
    expect(robots).toHaveLength(SCENE.robots);
    robots.forEach((r, k) => {
      const before = r.actor.at(lever - 0.05);
      expect(before.eyes).toBe(0);
      expect(near(before, dockedAt(spot(BAYS[k])))).toBe(true);
      const end = r.actor.at(sc.length - 0.01);
      expect(near(end, SCENE.door, 0.1)).toBe(true);
      expect(end.eyes).toBeGreaterThan(0.95);
    });
  });
});
