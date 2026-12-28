import { describe, expect, it } from "vitest";
import { SEGMENT_BLEND } from "../../src/anim/actor";
import { Feed, FEED, residentName } from "../../src/anim/feed";
import { BAYS, dockedAt } from "../../src/anim/bays";
import { move } from "../../src/anim/kits";
import { pathOf, WALK } from "../../src/anim/kits/kit";
import { spot } from "../../src/anim/spots";
import { rule } from "../rules";
import type { DockMove, RobotState, ServerEvent, Snapshot } from "../../src/protocol";

const EPOCH = 1_000_000;
const LIFT = 3000;
const EXIT = 2000;
const FPS = 30;
const STEP_MAX = 0.12;

const near = (a: { x: number; y: number }, b: { x: number; y: number }, d = 0.06) => Math.hypot(a.x - b.x, a.y - b.y) < d;

function dock(id: string, index: number, occupied: boolean, moves: DockMove[] = [], robots: string[] = []): RobotState {
  return { dock: id, index, light: robots.length ? "on_duty" : "docked", occupied, robots, moves };
}

function snapshot(occupied: (id: string) => boolean): Snapshot {
  const st = spot("robot_station_1");
  return {
    docks: BAYS.map((id, i) => dock(id, i, occupied(id))),
    actors: [{ actor: FEED.agent, robot: false, job_id: null, at: st.stand, walking: null, animation: null, title: null }],
  } as unknown as Snapshot;
}

function leave(f: Feed, bay: string, robot: string, at: number, fetched: boolean): void {
  const s = spot(bay);
  const lift = fetched ? LIFT : 0;
  const start = EPOCH + at;
  const stride = strideMs(pathOf([s.pose, s.lookAt]).length, WALK);
  const exit = fetched ? stride : EXIT;
  const moves: DockMove[] = [];
  if (fetched) moves.push({ kind: "fetch", actor: robot, start, duration_ms: lift, title: null });
  moves.push({ kind: "exit", actor: robot, start: start + lift, duration_ms: exit, title: null });
  const events: ServerEvent[] = [
    { type: "actor_move", actor: robot, path: [s.pose, s.lookAt], start: start + lift, duration_ms: exit, hold_ms: exit - stride, teleport: false },
    { type: "animation_start", actor: robot, animation: "think", item: null, start: start + lift + exit, first_cycle_ms: 0 },
    { type: "robot_state", ...dock(bay, BAYS.indexOf(bay), false, moves, [robot]) },
  ];
  for (const e of events) f.event(e);
}

function comeHome(f: Feed, bay: string, robot: string, from: { x: number; y: number }, at: number, swap: boolean): number {
  const s = spot(bay);
  const path = [from, s.lookAt, s.pose];
  const walk = Math.round((pathOf(path).length / WALK) * 1000);
  const start = EPOCH + at;
  const arrive = start + walk;
  const settle = arrive + (swap ? LIFT : 0);
  const moves: DockMove[] = [];
  if (swap) moves.push({ kind: "store", actor: null, start: arrive, duration_ms: LIFT, title: null });
  moves.push({ kind: "settle", actor: robot, start: settle, duration_ms: 0, title: null });
  f.event({ type: "animation_stop", actor: robot, animation: "think", at: start, cut: false });
  f.event({ type: "actor_move", actor: robot, path, start, duration_ms: walk, hold_ms: 0, teleport: false });
  f.event({ type: "robot_state", ...dock(bay, BAYS.indexOf(bay), true, moves, [robot]) });
  return f.sec(settle);
}

function steps(f: Feed, name: string, t0: number, t1: number): number {
  const c = f.cast.get(name)!;
  let worst = 0;
  let prev = c.actor.frameAt(t0);
  for (let t = t0 + 1 / FPS; t <= t1; t += 1 / FPS) {
    const cur = c.actor.frameAt(t);
    const d = Math.hypot(cur.x - prev.x, cur.y - prev.y, (cur.rootY ?? 0) - (prev.rootY ?? 0));
    worst = Math.max(worst, d);
    prev = cur;
  }
  return worst;
}

function strideMs(metres: number, v: number): number {
  const ramp = rule("WALK_RAMP_MS") / 1000;
  const seconds = metres < v * ramp ? 2 * Math.sqrt((metres * ramp) / v) : metres / v + ramp;
  return Math.max(Math.ceil(seconds * 1000), rule("WALK_MIN_MS"));
}

describe("a robot steps out of its dock at the walking speed setting, as the engram walks", () => {
  for (const v of [rule("walk_speed_min_mms") / 1000, 2, 3.3, rule("walk_speed_max_mms") / 1000])
    it(`at ${v} m/s the step onto the middle path takes the server's stride, and the robot is there when the server says`, () => {
      const f = new Feed(EPOCH);
      f.snapshot(snapshot(() => true));
      const bay = BAYS[2];
      const s = spot(bay);
      const out = move(FEED.moves.out);
      const anim = Math.round((out.loop + out.exit) * 1000);
      const stride = strideMs(pathOf([s.pose, s.lookAt]).length, v);
      const start = EPOCH + 1000;
      f.event({ type: "actor_move", actor: "robot:v", path: [s.pose, s.lookAt], start, duration_ms: anim + stride, hold_ms: anim, teleport: false });
      f.event({ type: "robot_state", ...dock(bay, BAYS.indexOf(bay), false, [{ kind: "exit", actor: "robot:v", start, duration_ms: anim + stride, title: null }], ["robot:v"]) });
      const c = f.cast.get("robot:v")!;
      const ready = 1 + out.loop + out.exit;
      expect(near(c.actor.frameAt(ready + (stride / 1000) * 0.4), s.lookAt), "still on its way").toBe(false);
      expect(near(c.actor.frameAt(ready + stride / 1000 + 0.05), s.lookAt)).toBe(true);
      expect(f.lag.get("robot:v")).toBeCloseTo(Math.max(0, ready + stride / 1000 - (1 + (anim + stride) / 1000)), 5);
    });
});

describe("server robot events drive the dock, lift and capsule moves", () => {
  it("a robot leaving its occupied dock is the docked robot itself: dock_out, then the walk to the middle path", () => {
    const f = new Feed(EPOCH);
    f.snapshot(snapshot(() => true));
    const bay = BAYS[2];
    const resident = f.cast.get(residentName(bay))!.actor;
    leave(f, bay, "robot:j1", 1000, false);
    const c = f.cast.get("robot:j1")!;
    expect(c.actor).toBe(resident);
    expect(f.cast.has(residentName(bay))).toBe(false);
    const s = spot(bay);
    const out = move(FEED.moves.out);
    expect(near(c.actor.frameAt(1.01), dockedAt(s))).toBe(true);
    const a = c.actor.at(1 + out.loop * 0.5);
    expect(a.move).toBe(FEED.moves.out);
    expect(near(c.actor.frameAt(1 + out.loop - 0.01), s.pose)).toBe(true);
    const walk = strideMs(pathOf([s.pose, s.lookAt]).length, WALK) / 1000;
    const arrive = 1 + out.loop + out.exit + walk;
    expect(near(c.actor.frameAt(arrive + 0.05), s.lookAt)).toBe(true);
    expect(f.lag.get("robot:j1")).toBeCloseTo(arrive - 3, 5);
    expect(c.actor.at(3 + f.lag.get("robot:j1")! + 0.5).move).toBe("think");
    expect(steps(f, "robot:j1", 0.5, arrive + 1)).toBeLessThan(STEP_MAX);
  });

  it("an empty dock fetches a robot from below: lift_up from under the floor, then the walk out", () => {
    const f = new Feed(EPOCH);
    const bay = BAYS[0];
    f.snapshot(snapshot((id) => id !== bay));
    leave(f, bay, "robot:j2", 500, true);
    const c = f.cast.get("robot:j2")!;
    const up = move(FEED.moves.up);
    expect(f.visible(0.5 + SEGMENT_BLEND - 0.01).some((v) => v.name === "robot:j2")).toBe(false);
    expect(f.visible(c.since).some((v) => v.name === "robot:j2")).toBe(true);
    expect(c.actor.frameAt(c.since).rootY ?? 0).toBeLessThan(-1);
    expect(Math.abs(c.actor.frameAt(0.5 + up.loop).rootY ?? 0)).toBeLessThan(0.05);
    const s = spot(bay);
    const done = 0.5 + up.loop + up.exit;
    const walk = strideMs(pathOf([s.pose, s.lookAt]).length, WALK) / 1000;
    expect(near(c.actor.frameAt(done + walk + 0.3), s.lookAt)).toBe(true);
    expect(steps(f, "robot:j2", c.since, done + walk + 1)).toBeLessThan(STEP_MAX);
  });

  it("coming home docks with dock_in; a swap lowers the robot that was waiting in the dock first", () => {
    const f = new Feed(EPOCH);
    f.snapshot(snapshot(() => true));
    const bay = BAYS[4];
    leave(f, bay, "robot:j3", 0, false);
    f.event({ type: "robot_state", ...dock(bay, 4, false, [{ kind: "settle", actor: "robot:other", start: EPOCH + 4000, duration_ms: 0, title: null }]) });
    expect(f.cast.has(residentName(bay))).toBe(true);
    const lag = f.lag.get("robot:j3")!;
    const s = spot(bay);
    const settle = comeHome(f, bay, "robot:j3", s.lookAt, 8000, true);
    const old = f.cast.get(residentName(bay))!;
    const down = move(FEED.moves.down);
    const arrive = settle - LIFT / 1000;
    expect(old.actor.at(arrive + 0.5).move).toBe(FEED.moves.down);
    expect(old.until).toBeCloseTo(arrive + down.loop + down.exit, 5);
    expect(f.visible(old.until! + 0.01).some((v) => v === old)).toBe(false);
    const c = f.cast.get("robot:j3")!;
    const into = move(FEED.moves.into);
    expect(c.actor.at(settle + lag + 0.3).move).toBe(FEED.moves.into);
    const end = c.actor.frameAt(settle + lag + into.loop + 0.5);
    expect(near(end, dockedAt(s))).toBe(true);
    expect(c.actor.at(settle + lag + into.loop + 0.5).eyes).toBeLessThan(0.05);
    expect(steps(f, "robot:j3", arrive + lag - 0.2, settle + lag + into.loop + 1)).toBeLessThan(STEP_MAX);
    leave(f, bay, "robot:j4", 20000, false);
    expect(f.cast.get("robot:j4")!.actor).toBe(c.actor);
  });

  it("events that arrive before the dock state are held until it names the robot", () => {
    const f = new Feed(EPOCH);
    f.snapshot(snapshot(() => true));
    const bay = BAYS[1];
    const s = spot(bay);
    f.event({ type: "actor_move", actor: "robot:j5", path: [s.pose, s.lookAt], start: EPOCH, duration_ms: EXIT, hold_ms: 0, teleport: false });
    expect(f.cast.has("robot:j5")).toBe(false);
    f.event({ type: "robot_state", ...dock(bay, 1, false, [{ kind: "exit", actor: "robot:j5", start: EPOCH, duration_ms: EXIT, title: null }], ["robot:j5"]) });
    expect(f.cast.has("robot:j5")).toBe(true);
    expect(f.lag.get("robot:j5")).toBeGreaterThan(0);
  });

  it("capsules become flights between the agent and the robot, through the station tube when the agent is there", () => {
    const f = new Feed(EPOCH);
    f.snapshot(snapshot(() => true));
    leave(f, BAYS[3], "robot:j6", 0, false);
    f.event({ type: "capsule", color: "blue", from: FEED.agent, to: "robot:j6", start: EPOCH + 6000, tube: true });
    f.event({ type: "capsule", color: "green", from: "robot:j6", to: FEED.agent, start: EPOCH + 9000, tube: false });
    f.event({ type: "capsule", color: "green", from: "robot:gone", to: FEED.agent, start: EPOCH + 9000, tube: false });
    expect(f.flights).toHaveLength(2);
    const [blue, green] = f.flights;
    expect(blue.color).toBe("blue");
    expect(blue.start).toBeCloseTo(6, 5);
    expect(blue.tube).not.toBeNull();
    expect(green.tube).toBeNull();
    expect(green.start).toBeCloseTo(9, 5);
    expect(green.duration).toBeGreaterThan(0);
  });

  it("dock lights follow robot_state", () => {
    const f = new Feed(EPOCH);
    f.snapshot(snapshot(() => true));
    f.event({ type: "robot_state", ...dock(BAYS[5], 5, true), light: "stopped" });
    expect(f.lights.get(BAYS[5])).toBe("stopped");
    expect(f.lights.get(BAYS[0])).toBe("docked");
  });
});

describe("a reconnecting screen sees each robot once", () => {
  it("a robot walking home is the one that settles, never a second robot already standing in the dock", () => {
    const f = new Feed(EPOCH);
    const bay = BAYS[3];
    const s = spot(bay);
    const robot = "robot:home";
    const start = EPOCH + 1000;
    const path = [spot("robot_station_1").stand, s.lookAt, s.pose];
    const walk = Math.round((pathOf(path).length / WALK) * 1000);
    const settle = start + walk;
    const snap = snapshot(() => true);
    snap.docks[3] = dock(bay, 3, false, [{ kind: "settle", actor: robot, start: settle, duration_ms: 0, title: null }], [robot]);
    snap.actors.push({ actor: robot, robot: true, job_id: "j", at: path[0], walking: { actor: robot, path, start, duration_ms: walk, hold_ms: 0, teleport: false }, animation: null, title: null } as never);
    f.snapshot(snap);
    const t = f.sec(settle) + 1;
    expect(f.residentOf(bay)).toBe(robot);
    expect(f.visible(t).filter((c) => near(c.actor.frameAt(t), s.pose, 0.3)).length).toBe(1);
  });
});

