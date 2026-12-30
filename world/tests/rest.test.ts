import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { Actor } from "../src/anim/actor";
import { move } from "../src/anim/moves";
import { spot } from "../src/anim/spots";
import { heldLayer } from "../src/fx/held";
import { buildLive, emptyFx } from "../src/fx/live";
import { buildBuilding } from "../src/scene/building";
import { ISO } from "../src/scene/camera";
import { FrameLoop, REST } from "../src/scene/loop";
import { Motion, type Moving, type Watched } from "../src/scene/motion";
import { buildWorld } from "../src/world";
import { runFor } from "./anim/harness";

const ROOT = join(__dirname, "..");
const FPS = 60;

function camera(at: { x: number; y: number }, half = 3): THREE.OrthographicCamera {
  const c = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, 200);
  c.position.set(at.x + ISO.x * 40, ISO.y * 40, at.y + ISO.z * 40);
  c.lookAt(at.x, 0, at.y);
  c.updateProjectionMatrix();
  return c;
}

type Clock = { now: number; frames: (() => void)[]; timers: { at: number; f: () => void }[] };

function sim(step: (t: number) => boolean, due: (t: number) => number = () => Infinity) {
  const clock: Clock = { now: 0, frames: [], timers: [] };
  let drawn = 0;
  const loop: FrameLoop = new FrameLoop(
    (f) => clock.frames.push(f),
    () => {
      const t = clock.now / 1000;
      const moved = step(t);
      if (!moved && loop.idling) return loop.next(true, due(t) * 1000 + 16);
      drawn++;
      loop.next(!moved, due(t) * 1000 + 16);
    },
    () => {},
    (f, ms) => {
      const timer = { at: clock.now + ms, f };
      clock.timers.push(timer);
      return timer;
    },
    (t) => (clock.timers = clock.timers.filter((x) => x !== t)),
  );
  const run = (seconds: number) => {
    const end = clock.now + seconds * 1000;
    while (clock.now < end) {
      clock.now += 1000 / FPS;
      const due = clock.timers.filter((x) => x.at <= clock.now);
      clock.timers = clock.timers.filter((x) => x.at > clock.now);
      for (const x of due) x.f();
      const frames = clock.frames.splice(0);
      for (const f of frames) f();
    }
  };
  loop.next();
  return { loop, run, drawn: () => drawn, clock };
}

const AWAY = { x: 30, y: 4 };
const DOCK = spot("robot_bay_1");

function scene(watch: () => { camera: THREE.OrthographicCamera; watched: Watched[]; parts?: Moving[] }) {
  const motion = new Motion();
  return () => {
    const w = watch();
    return motion.step(w.camera, w.watched, w.parts ?? []);
  };
}

describe("the frame loop sleeps while nothing on screen moves", () => {
  it("stops asking for frames after settling, peeks now and then, and wakes on demand", () => {
    let moving = true;
    const s = sim(() => moving);
    s.run(1);
    expect(s.drawn()).toBeGreaterThanOrEqual(FPS - 1);
    moving = false;
    s.run(1);
    const settled = s.drawn();
    expect(s.loop.idling).toBe(true);
    s.run(10);
    expect(s.drawn()).toBe(settled);
    expect(s.clock.timers.length).toBe(1);
    expect(s.clock.timers[0].at - s.clock.now).toBeLessThanOrEqual(REST.peek);
    let peeks = 0;
    const count = s.clock.frames.push.bind(s.clock.frames);
    s.clock.frames.push = (...f) => {
      peeks++;
      return count(...f);
    };
    s.loop.wake();
    expect(peeks).toBe(1);
    s.run(0.2);
    expect(s.drawn()).toBe(settled);
    expect(s.loop.idling).toBe(true);
    moving = true;
    s.loop.wake();
    s.run(0.5);
    expect(s.loop.idling).toBe(false);
    expect(s.drawn()).toBeGreaterThan(settled + 20);
  });

  it("peeks exactly when the next event is due instead of waiting a whole peek", () => {
    const asked: number[] = [];
    const loop = new FrameLoop(
      () => {},
      () => {},
      () => {},
      (_, ms) => asked.push(ms),
      () => {},
    );
    for (let i = 0; i < REST.frames; i++) loop.next(true, 40);
    expect(asked).toEqual([40]);
  });

  it("parks while hidden and draws again once shown, however long it rested", () => {
    const s = sim(() => false);
    s.run(2);
    expect(s.loop.idling).toBe(true);
    s.loop.setShown(false);
    s.run(2);
    expect(s.loop.resting).toBe(true);
    const before = s.drawn();
    s.loop.setShown(true);
    s.run(0.2);
    expect(s.drawn()).toBeGreaterThan(before);
  });
});

describe("the scene renders nothing per second when idle and nothing visible moves, and every kind of motion wakes it", () => {
  it("draws no frames after settling while the agent and the robots are out of view", () => {
    const world = buildWorld(null);
    world.add("agent", new Actor({ start: { x: 4, y: 26, heading: 0 } }));
    world.add("robot", new Actor({ robot: true, start: { x: DOCK.pose.x, y: DOCK.pose.y, heading: DOCK.poseLook } }));
    const cam = camera(AWAY);
    const step = scene(() => ({ camera: cam, watched: world.watched() }));
    const s = sim((t) => {
      world.update(t);
      return step();
    });
    s.run(1);
    const settled = s.drawn();
    s.run(10);
    expect(s.drawn() - settled).toBe(0);
  });

  it("wakes for an actor walking into view before its body shows", () => {
    const world = buildWorld(null);
    const from = { x: AWAY.x - 10, y: AWAY.y };
    const agent = new Actor({ start: { ...from, heading: 0 } });
    world.add("agent", agent);
    agent.push({ type: "actor_move", start: 5, duration: 8, path: [from, AWAY] });
    const cam = camera(AWAY);
    const step = scene(() => ({ camera: cam, watched: world.watched() }));
    const s = sim((t) => {
      world.update(t);
      return step();
    });
    s.run(4.5);
    const settled = s.drawn();
    expect(s.loop.idling).toBe(true);
    let first: THREE.Vector3 | null = null;
    for (let k = 0; k < 8 * FPS && !first; k++) {
      s.run(1 / FPS);
      if (s.drawn() > settled) {
        const f = world.bodies.get("agent")!.last!;
        first = new THREE.Vector3(f.x, 0.9, f.y);
      }
    }
    expect(first).not.toBeNull();
    cam.updateMatrixWorld();
    const view = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    expect(view.intersectsSphere(new THREE.Sphere(first!, 0.5))).toBe(false);
    s.run(4);
    expect(s.drawn() - settled).toBeGreaterThan(3 * FPS);
  });

  it("knows when the next scheduled move starts, so a resting loop peeks right then", () => {
    const world = buildWorld(null);
    const robot = new Actor({ robot: true, start: { x: DOCK.pose.x, y: DOCK.pose.y, heading: DOCK.poseLook } });
    world.add("robot", robot);
    robot.push({ type: "animation_start", start: 5, animation: "robot_dock_out", item: DOCK.id });
    robot.push({ type: "animation_stop", at: 9, animation: "robot_dock_out" });
    expect(world.due(4.5)).toBeCloseTo(0.5, 9);
    expect(world.due(6)).toBeCloseTo(3, 9);
    expect(world.due(10)).toBe(Infinity);
  });

  it("keeps drawing while an agent in view breathes, and while a robot moves", () => {
    const world = buildWorld(null);
    world.add("agent", new Actor({ start: { x: AWAY.x, y: AWAY.y, heading: 0 } }));
    const robot = new Actor({ robot: true, start: { x: DOCK.pose.x, y: DOCK.pose.y, heading: DOCK.poseLook } });
    world.add("robot", robot);
    robot.push({ type: "animation_start", start: 0.5, animation: "robot_dock_out", item: DOCK.id });
    const look = { agent: camera(AWAY), robot: camera({ x: DOCK.pose.x, y: DOCK.pose.y }) };
    for (const [who, cam] of Object.entries(look)) {
      const step = scene(() => ({ camera: cam, watched: world.watched() }));
      const s = sim((t) => {
        world.update(t);
        return step();
      });
      s.run(3);
      expect(s.drawn(), who).toBeGreaterThan(3 * FPS - 2);
    }
  });

  it("counts a held prop that moves as motion", () => {
    const m = move("coffee");
    const run = runFor(m, "coffee_machine_1", { loops: 1 });
    const held = heldLayer();
    const motion = new Motion();
    const s = spot("coffee_machine_1");
    const cam = camera({ x: s.stand.x, y: s.stand.y });
    const w: Watched = { key: held, root: [held.group], bounds: () => new THREE.Sphere(new THREE.Vector3(s.stand.x, 1, s.stand.y), 1.5) };
    const times = Array.from({ length: Math.ceil(run.end * 10) }, (_, i) => i / 10);
    let moved = 0;
    let shown = 0;
    motion.step(cam, [w], []);
    for (const t of times) {
      held.update(run.actor.at(t));
      if (held.shown().length) shown++;
      if (motion.step(cam, [w], [])) moved++;
    }
    expect(shown).toBeGreaterThan(5);
    expect(moved).toBeGreaterThan(5);
  });

  it("counts an item's time-based fx as motion while it runs, and lets it rest once it stops", () => {
    const pod = spot("cryo_pod_1");
    const live = buildLive(pod.place);
    const cam = camera({ x: pod.stand.x, y: pod.stand.y });
    const motion = new Motion();
    const w: Watched = { key: live, root: [live.root], bounds: () => new THREE.Box3().setFromObject(live.root) };
    const asleep = (time: number) => ({ ...emptyFx(time), move: "cryo_in", phase: "loop" as const, t: 2, k: 0.5, lit: 1 });
    live.update(asleep(0));
    motion.step(cam, [w], []);
    let moved = 0;
    for (let i = 1; i <= 30; i++) {
      live.update(asleep(i / FPS));
      if (motion.step(cam, [w], [])) moved++;
    }
    expect(moved).toBe(30);
    for (let i = 0; i < 3; i++) live.update(asleep(1));
    motion.step(cam, [w], []);
    live.update(asleep(1));
    expect(motion.step(cam, [w], [])).toBe(false);
    expect(motion.step(camera({ x: 40, y: 40 }), [w], [])).toBe(true);
    live.update(asleep(2));
    expect(motion.step(camera({ x: 40, y: 40 }), [w], [])).toBe(false);
  });

  it("counts the house's glows and the moving camera as motion, but not under reduced motion", () => {
    const at = { x: 20, y: 0 };
    for (const reduced of [false, true]) {
      const building = buildBuilding({ reducedMotion: reduced });
      building.group.updateMatrixWorld(true);
      const motion = new Motion();
      const box = new THREE.Box3().setFromObject(building.exterior.group);
      const centre = box.getCenter(new THREE.Vector3());
      const cam = camera({ x: centre.x, y: centre.z }, 40);
      let moved = 0;
      building.update(0, 1 / FPS, []);
      motion.step(cam, [], [building]);
      for (let i = 1; i <= 30; i++) {
        building.update(reduced ? 0 : i / FPS, 1 / FPS, []);
        if (motion.step(cam, [], [building])) moved++;
      }
      expect(moved, `reduced ${reduced}`).toBe(reduced ? 0 : 30);
      cam.position.x += 0.5;
      expect(motion.step(cam, [], [])).toBe(true);
    }
    void at;
  });

  it("watches every layer the screen loads that can move by itself, so none freezes while the loop rests", () => {
    const main = readFileSync(join(ROOT, "src/main.ts"), "utf8");
    const watched: Record<string, string> = { "./scene/building": "building", "./scene/instancer": "items", "./fx/screen": "screen", "./cinema/stage": "cinema", "./items/makine/live": "station", "./station": "outdoor", "./items/spa/water": "spa", "./items/drones/layer": "drones", "./items/mops/layer": "mops" };
    const source = (m: string) => [".ts", ".tsx", "/index.ts"].map((x) => join(ROOT, "src", m.slice(2) + x)).filter((f) => existsSync(f)).map((f) => readFileSync(f, "utf8")).join("\n");
    const modules = [...new Set([...main.matchAll(/(?:from |import\()"(\.\/[^"]+)"/g)].map((m) => m[1]))].filter((m) => m !== "./scene/motion");
    expect(modules.filter((m) => /moving\(seen/.test(source(m))).sort()).toEqual(Object.keys(watched).sort());
    const list = /stillness\.step\(stage\.camera, \[[^\]]*\], \[(.*?)\]\) \|\|/.exec(main)![1];
    for (const name of Object.values(watched)) expect(list, name).toMatch(new RegExp(`\\b${name}\\b`));
    expect(source("./scene/views")).not.toMatch(/moving\(seen/);
    expect(main).toMatch(/views\?\.dueMs\(stage\.camera\)/);
  });

  it("routes every live frame through the motion check and wakes on input, events and settings", () => {
    const main = readFileSync(join(ROOT, "src/main.ts"), "utf8");
    expect(main).toMatch(/const moved = stillness\.step\(stage\.camera, \[\.\.\.world\.watched\(\), \.\.\.boardWatch\], \[building, items, screen, \.\.\.\(outdoor \? \[outdoor\] : \[\]\), \.\.\.\(cinema \? \[cinema\] : \[\]\), \.\.\.\(station \? \[station\] : \[\]\), \.\.\.\(spa \? \[spa\] : \[\]\), \.\.\.\(drones \? \[drones\] : \[\]\), \.\.\.\(mops \? \[mops\] : \[\]\)\]\)/);
    expect(main).toMatch(/const fresh = views\?\.due\(stage\.camera\) \?\? false;\n\s+if \(!moved && !fresh && loop\.idling\) \{\n\s+frameCount\(lead\?\.phase \?\? "idle", frames, false\);\n\s+loop\.next\(true, Math\.min\(world\.due\(live\.time\(\)\) \* 1000 \+ REST_LATE, screen\.dueMs\(time\), views\?\.dueMs\(stage\.camera\) \?\? Infinity, drones\?\.due\(bus\.clock\.now\(\)\) \?\? Infinity, mops\?\.due\(mopsNow\(\)\) \?\? Infinity\)\);\n\s+return;/);
    expect(main).toMatch(/loop\.next\(!moved, Math\.min\(world\.due\(live\.time\(\)\) \* 1000 \+ REST_LATE, screen\.dueMs\(time\), views\?\.dueMs\(stage\.camera\) \?\? Infinity, drones\?\.due\(bus\.clock\.now\(\)\) \?\? Infinity, mops\?\.due\(mopsNow\(\)\) \?\? Infinity\)\)/);
    for (const e of ["pointerdown", "pointermove", "wheel", "dblclick"]) expect(main).toContain(`"${e}"`);
    expect(main).toMatch(/window\.addEventListener\("keydown", wake\)/);
    expect(main).toMatch(/document\.addEventListener\(SCENE_INSET_EVENT, wake\)/);
    expect(main).toMatch(/live\.apply\(batch\);\n\s+loop\.wake\(\);/);
    expect(main).toMatch(/const s = stationIn\(env\);[\s\S]{0,240}if \(\(s \|\| ch\) && station\) \{\n\s+station\.set\(stationView\);\n\s+station\.setChores\(stationChores\);\n\s+loop\.wake\(\);/);
  });
});
