import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BAYS, dockedAt } from "../../src/anim/bays";
import { FEED, residentName } from "../../src/anim/feed";
import { spot } from "../../src/anim/spots";
import { boardLayer, LAMP_COLORS } from "../../src/fx/board";
import { ServerClock } from "../../src/live/clock";
import { followStep } from "../../src/live/follow";
import { sceneOf } from "../../src/live/scene";
import { LiveState, restingDocks } from "../../src/live/state";
import type { ActorView, DockMove, ItemState, Point, RobotState, ServerEnvelope, ServerEvent, Snapshot } from "../../src/protocol";
import { FOLLOW_HEIGHT, groundTarget } from "../../src/scene/camera";
import { buildWorld } from "../../src/world";

const S0 = 1_900_000_000_000;

function rig() {
  let local = S0;
  const clock = new ServerClock(() => local);
  const live = new LiveState(clock);
  const world = buildWorld(null);
  let seq = 0;
  const at = (server: number) => {
    local = server;
    clock.sample(server, server);
  };
  return {
    live,
    world,
    feed(events: ServerEvent[], server: number) {
      at(server);
      live.apply(events.map((event): ServerEnvelope => ({ seq: ++seq, server_time: server, event })));
    },
    frame(server: number) {
      at(server);
      return live.frame(world);
    },
  };
}

function snapshot(actors: ActorView[], over: Partial<Snapshot> = {}): ServerEvent {
  return {
    type: "snapshot",
    world: { world_id: 1, name: "Ev", open: true, reason: null, key_person: false },
    connection: { connection_id: 1, name: "Ev", alive: true, blackshard: "ready", hooks: "linked", warning: null, engram: null },
    jobs: [],
    actors,
    items: [],
    approvals: [],
    docks: restingDocks(),
    needs: null,
    activity: null,
    chat: { answering: null, queued: [] },
    limits: { attachments_max: 3, attachments_total_bytes: 1000 },
    ...over,
  } as ServerEvent;
}

function agentAt(at: Point, over: Partial<ActorView> = {}): ActorView {
  return { actor: FEED.agent, robot: false, job_id: "j", at, walking: null, animation: null, title: null, ...over };
}

const start = (animation: string, item: string | null, at: number): ServerEvent => ({ type: "animation_start", actor: FEED.agent, animation, item, start: at, first_cycle_ms: 3000 });
const stop = (animation: string, at: number, cut = false): ServerEvent => ({ type: "animation_stop", actor: FEED.agent, animation, at, cut });
const hacker = spot("hacker_station_1");

describe("the live screen plays what the server sends", () => {
  it("plays every general move from the server: think, talk, approval with its lock, error, the denied shrug stepping back, stopped and the in-place phone", () => {
    const r = rig();
    r.feed([snapshot([agentAt(hacker.stand)])], S0);
    let t = S0 + 1000;
    for (const id of ["think", "talk", "approval", "error", "denied", "stopped", "reach_out"]) {
      r.feed([start(id, null, t)], t);
      const f = r.frame(t + 1500).get(FEED.agent)!;
      expect(f.move).toBe(id);
      if (id === "approval") expect(f.marks.some((m) => m.kind === "lock")).toBe(true);
      if (id === "think") expect(f.marks.some((m) => m.kind === "think")).toBe(true);
      if (id === "talk") expect(f.marks.some((m) => m.kind === "talk")).toBe(true);
      if (id === "denied") expect(Math.hypot(f.x - hacker.stand.x, f.y - hacker.stand.y)).toBeGreaterThan(0.05);
      r.feed([stop(id, t + 2000)], t + 2000);
      t += 4000;
    }
  });

  it("the same tool again on the same copy keeps one animation running, another tool on that copy plays without a walk", () => {
    const r = rig();
    r.feed([snapshot([agentAt(hacker.stand)])], S0);
    r.feed([start("web_search", hacker.id, S0 + 100)], S0 + 100);
    const before = r.frame(S0 + 6000).get(FEED.agent)!;
    r.feed([stop("web_search", S0 + 6000), start("web_search", hacker.id, S0 + 6000)], S0 + 6000);
    const again = r.frame(S0 + 6100).get(FEED.agent)!;
    expect(again.move).toBe("web_search");
    expect(again.phase).toBe("loop");
    expect(Math.hypot(again.x - before.x, again.y - before.y)).toBeLessThan(0.05);
    r.feed([stop("web_search", S0 + 9000), start("web_fetch", hacker.id, S0 + 9000)], S0 + 9000);
    let walked = false;
    for (let t = S0 + 9000; t < S0 + 12_000; t += 100) walked ||= r.frame(t).get(FEED.agent)!.phase === "walking";
    const other = r.frame(S0 + 12_000).get(FEED.agent)!;
    expect(walked).toBe(false);
    expect(other.move).toBe("web_fetch");
  });

  it("a queued character shows its place in the item's queue", () => {
    const r = rig();
    const items: ItemState[] = [{ kind: "hacker_station", copies: [], queue: ["robot:a", FEED.agent] }];
    r.feed([snapshot([agentAt(hacker.stand)], { items }), start("queue", null, S0 + 10)], S0 + 10);
    const f = r.frame(S0 + 1500).get(FEED.agent)!;
    expect(f.marks.find((m) => m.kind === "queue")?.n).toBe(2);
  });

  it("a robot's green capsule flies to the agent and the blue one leaves from the station tube", () => {
    const r = rig();
    const station = spot("robot_station_1");
    r.feed([snapshot([agentAt(station.stand), { actor: "robot:j1", robot: true, job_id: "j1", at: { x: 22, y: 5.7 }, walking: null, animation: null, title: "Fener" }])], S0);
    r.feed(
      [
        { type: "capsule", color: "blue", from: FEED.agent, to: "robot:j1", start: S0 + 100, tube: true },
        { type: "capsule", color: "green", from: "robot:j1", to: FEED.agent, start: S0 + 200, tube: false },
      ],
      S0 + 200,
    );
    const frames = r.frame(S0 + 400);
    expect(r.world.flights.map((f) => `${f.color}:${f.from}>${f.to}:${f.tube ? "tube" : "air"}`)).toEqual(["blue:agent>robot:j1:tube", "green:robot:j1>agent:air"]);
    expect(sceneOf(r.live, frames, r.live.time()).capsules).toEqual([
      { color: "blue", from: FEED.agent, to: "robot:j1" },
      { color: "green", from: "robot:j1", to: FEED.agent },
    ]);
  });

  it("under the probe a capsule that flew between two drawn frames is still in the later frame's scene", () => {
    const r = rig();
    const station = spot("robot_station_1");
    r.feed([snapshot([agentAt(station.stand), { actor: "robot:j1", robot: true, job_id: "j1", at: { x: 22, y: 5.7 }, walking: null, animation: null, title: "Fener" }])], S0);
    r.feed([{ type: "capsule", color: "green", from: "robot:j1", to: FEED.agent, start: S0 + 200, tube: false }], S0 + 200);
    const frames = r.frame(S0 + 400);
    const flight = r.world.flights[0];
    const after = flight.start + flight.duration + 5;
    expect(sceneOf(r.live, frames, after).capsules).toEqual([]);
    expect(sceneOf(r.live, frames, after, {}, flight.start - 1).capsules).toEqual([{ color: "green", from: "robot:j1", to: FEED.agent }]);
  });

  it("the agent's timeline lists a shrug that started and ended between two looks", () => {
    const r = rig();
    r.feed([snapshot([agentAt(hacker.stand)])], S0);
    // Told as it happens, between two drawn frames (a shrug told only after it ended is a moment the screen never showed,
    // and the catch-up rule does not replay it).
    r.feed([{ ...(start("denied", null, S0 + 1000) as Extract<ServerEvent, { type: "animation_start" }>), first_cycle_ms: 300 }], S0 + 1000);
    r.feed([stop("denied", S0 + 1300), start("talk", null, S0 + 1300)], S0 + 1300);
    r.frame(S0 + 5000);
    const actor = r.world.bodies.get(FEED.agent)!.actor;
    const t = (ms: number) => r.live.time() - (S0 + 5000 - ms) / 1000;
    expect(actor.playedBetween(t(S0 + 500), t(S0 + 5000)).map((p) => p.move)).toEqual(expect.arrayContaining(["denied", "talk"]));
  });

  it("the status board lamps follow each dock's light from robot_state", () => {
    const r = rig();
    r.feed([snapshot([agentAt(hacker.stand)])], S0);
    const dock = (i: number, light: RobotState["light"], moves: DockMove[] = []): ServerEvent => ({ type: "robot_state", dock: BAYS[i], index: i, light, occupied: light === "docked", robots: [], moves });
    r.feed([dock(2, "on_duty"), dock(5, "stopped")], S0 + 10);
    const lights = r.live.lights();
    expect(lights[2]).toBe("on_duty");
    expect(lights[5]).toBe("stopped");
    expect(lights[0]).toBe("docked");
    const board = boardLayer();
    board.update(lights);
    expect(board.shown).toEqual(lights);
    const lamp = board.group.getObjectByName("fx.board.lamp2") as THREE.Mesh;
    expect(lamp.visible).toBe(true);
    expect((lamp.material as THREE.MeshStandardMaterial).color.getHexString()).toBe(new THREE.Color(LAMP_COLORS.on_duty).getHexString());
  });

  it("the camera follows the live agent", () => {
    const target = new THREE.Vector3();
    const lead = { x: 12, y: 7 };
    followStep(target, lead, 0, true);
    const goal = groundTarget(new THREE.Vector3(lead.x, 0, lead.y), FOLLOW_HEIGHT);
    expect(target.distanceTo(goal)).toBeLessThan(1e-9);
    const moved = { x: 15, y: 7 };
    const far = groundTarget(new THREE.Vector3(moved.x, 0, moved.y), FOLLOW_HEIGHT);
    let gap = target.distanceTo(far);
    for (let i = 0; i < 30; i++) {
      followStep(target, moved, 1 / 30, false);
      const next = target.distanceTo(far);
      expect(next).toBeLessThan(gap);
      gap = next;
    }
    expect(gap).toBeLessThan(0.02);
  });

  it("every live character's position reaches the scene for doors and see-through items", () => {
    const r = rig();
    r.feed([snapshot([agentAt(hacker.stand), { actor: "robot:j1", robot: true, job_id: "j1", at: { x: 22, y: 5.7 }, walking: null, animation: null, title: null }])], S0);
    const frames = r.frame(S0 + 10);
    expect(Math.hypot(frames.get(FEED.agent)!.x - hacker.stand.x, frames.get(FEED.agent)!.y - hacker.stand.y)).toBeLessThan(0.05);
    expect(Math.hypot(frames.get("robot:j1")!.x - 22, frames.get("robot:j1")!.y - 5.7)).toBeLessThan(0.05);
    expect(frames.size).toBe(2 + BAYS.length);
  });

  it("twenty five robots at once: ten leave their docks and fifteen rise from below, none pops into the scene", () => {
    const r = rig();
    r.feed([snapshot([agentAt(hacker.stand)])], S0);
    const LIFT = 5000;
    const events: ServerEvent[] = [];
    for (let n = 0; n < 25; n++) {
      const i = n % 10;
      const s = spot(BAYS[i]);
      const round = Math.floor(n / 10);
      const at = S0 + 100 + round * 9000;
      const fetched = round > 0;
      const moves: DockMove[] = [];
      if (fetched) moves.push({ kind: "fetch", actor: `robot:${n}`, start: at, duration_ms: LIFT, title: null });
      moves.push({ kind: "exit", actor: `robot:${n}`, start: at + (fetched ? LIFT : 0), duration_ms: 3000, title: null });
      events.push({ type: "actor_move", actor: `robot:${n}`, path: [s.pose, s.lookAt], start: at + (fetched ? LIFT : 0), duration_ms: 3000, hold_ms: 0, teleport: false });
      events.push({ type: "robot_state", dock: BAYS[i], index: i, light: "on_duty", occupied: false, robots: [`robot:${n}`], moves });
    }
    r.feed(events, S0 + 100);
    const first = new Map<string, { x: number; y: number; rootY: number; opacity: number }>();
    for (let t = S0; t < S0 + 40_000; t += 50) {
      for (const [name, f] of r.frame(t)) if (name.startsWith("robot:") && !first.has(name)) first.set(name, f);
    }
    expect(first.size).toBe(25);
    for (const [name, f] of first) {
      const n = Number(name.split(":")[1]);
      const s = spot(BAYS[n % 10]);
      if (n < 10) expect(Math.hypot(f.x - dockedAt(s).x, f.y - dockedAt(s).y)).toBeLessThan(0.1);
      else expect(f.rootY).toBeLessThan(-1);
    }
    expect(r.world.bodies.has(residentName(BAYS[0]))).toBe(false);
  });

  it("a message while sitting or reading: the cut exit ends within a second, the book fades and the walk to the first tool starts", () => {
    const r = rig();
    const shelf = spot("bookshelf_1");
    r.feed([snapshot([agentAt(shelf.stand, { animation: { actor: FEED.agent, animation: "read", item: shelf.id, start: S0 - 60_000, first_cycle_ms: 0 } })])], S0);
    expect(r.frame(S0 + 10).get(FEED.agent)!.held.length).toBeGreaterThan(0);
    const T = S0 + 1000;
    const here = r.frame(T).get(FEED.agent)!;
    r.feed([stop("read", T, true), start("think", null, T)], T);
    r.feed([{ type: "actor_move", actor: FEED.agent, path: [{ x: here.x, y: here.y }, hacker.stand], start: T + 1000, duration_ms: 9000, hold_ms: 0, teleport: false }], T + 1000);
    const f = r.frame(T + 1000).get(FEED.agent)!;
    expect(f.held.every((h) => h.opacity < 0.05)).toBe(true);
    expect(r.frame(T + 1000 + 900).get(FEED.agent)!.phase).toBe("walking");
  });

  it("under ?probe the scene reports actors, item lit, lock and queue, docks with their robots and the closed world", () => {
    const r = rig();
    const items: ItemState[] = [{ kind: "orb_cabinet", copies: [{ item_id: "orb_cabinet_1", owner: FEED.agent, lit: true, lock: true, active: true }], queue: ["robot:q"] }];
    r.feed([snapshot([agentAt(hacker.stand, { walking: { actor: FEED.agent, path: [hacker.stand, spot("orb_cabinet_1").stand], start: S0, duration_ms: 8000, hold_ms: 0, teleport: false } })], { items })], S0);
    let scene = sceneOf(r.live, r.frame(S0 + 3000), r.live.time());
    expect(scene.actors.agent.animation).toBe("walk");
    expect(Object.keys(scene.actors)).toEqual([FEED.agent]);
    expect(scene.items.orb_cabinet_1).toEqual({ lit: true, lock: true, queue: 1 });
    expect(scene.docks[BAYS[0]]).toEqual({ robots: [], light: "docked" });
    expect(scene.closed).toBe(false);
    r.feed([{ type: "world_state", world_id: 1, name: "Ev", open: false, reason: null, key_person: false }], S0 + 4000);
    scene = sceneOf(r.live, r.frame(S0 + 4000), r.live.time());
    expect(scene.closed).toBe(true);
  });
});
