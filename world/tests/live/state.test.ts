import { describe, expect, it } from "vitest";
import { FEED, residentName } from "../../src/anim/feed";
import { BAYS } from "../../src/anim/bays";
import { pathOf } from "../../src/anim/kits/kit";
import { spot } from "../../src/anim/spots";
import { ServerClock } from "../../src/live/clock";
import { liveMode } from "../../src/live/mode";
import { LIVE, LiveState, restingDocks } from "../../src/live/state";
import type { ActorView, ItemState, Point, ServerEnvelope, ServerEvent, Snapshot } from "../../src/protocol";
import { buildWorld } from "../../src/world";

const S0 = 1_800_000_000_000;
const SKEW = 10 * 60 * 1000;

type Rig = { live: LiveState; world: ReturnType<typeof buildWorld>; at(server: number): void; feed(events: ServerEvent[], at: number): void };

function rig(skew = 0): Rig {
  let local = S0 + skew;
  const clock = new ServerClock(() => local);
  const live = new LiveState(clock);
  const world = buildWorld(null);
  let seq = 0;
  return {
    live,
    world,
    at(server) {
      local = server + skew + 37;
      clock.sample(server, server + skew + 37);
    },
    feed(events, at) {
      this.at(at);
      const batch: ServerEnvelope[] = events.map((event) => ({ seq: ++seq, server_time: at, event }));
      live.apply(batch);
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

const hacker = spot("hacker_station_1");
const A: Point = { x: hacker.stand.x - 4, y: hacker.stand.y + 3 };
const B: Point = hacker.stand;

function agent(over: Partial<ActorView> = {}): ActorView {
  return { actor: FEED.agent, robot: false, job_id: "j1", at: A, walking: null, animation: null, title: null, ...over };
}

function along(path: Point[], k: number): Point {
  const p = pathOf(path);
  let left = p.length * k;
  for (let i = 1; i < path.length; i++) {
    const seg = Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
    if (left <= seg) return { x: path[i - 1].x + ((path[i].x - path[i - 1].x) * left) / seg, y: path[i - 1].y + ((path[i].y - path[i - 1].y) * left) / seg };
    left -= seg;
  }
  return path[path.length - 1];
}

function pos(r: Rig, server: number, name: string = FEED.agent) {
  r.at(server);
  const f = r.live.frame(r.world).get(name);
  if (!f) throw new Error(`no ${name}`);
  return f;
}

const near = (a: { x: number; y: number }, b: { x: number; y: number }, d: number) => Math.hypot(a.x - b.x, a.y - b.y) < d;

describe("the server stream drives the world", () => {
  it("with no demo params the scene is live: no scripted character, the agent sleeps in the cryo capsule until a world arrives", () => {
    expect(liveMode("")).toBe(true);
    expect(liveMode("?quality=low&panel=1")).toBe(true);
    for (const q of ["?anim=web_search", "?scene=dock_out", "?view=desk", "?t=3", "?actor=1,2"]) expect(liveMode(q)).toBe(false);
    const r = rig();
    const frames = r.live.frame(r.world);
    expect([...frames.keys()].sort()).toEqual([FEED.agent, ...BAYS.map(residentName)].sort());
    const a = frames.get(FEED.agent)!;
    expect(a.move).toBe(LIVE.cryo);
    expect(near(a, spot("cryo_pod_1").pose, 1.2)).toBe(true);
    expect(r.live.serving).toBe(false);
  });

  it("walks along the server's path by its start and duration and plays the tool at the copy the server picked", () => {
    const r = rig();
    r.feed([snapshot([agent()])], S0);
    r.feed(
      [
        { type: "actor_move", actor: FEED.agent, path: [A, B], start: S0 + 1000, duration_ms: 4000, hold_ms: 0, teleport: false },
        { type: "animation_start", actor: FEED.agent, animation: "web_search", item: hacker.id, start: S0 + 5000, first_cycle_ms: 3000 },
      ],
      S0 + 1000,
    );
    expect(near(pos(r, S0 + 900), A, 0.05)).toBe(true);
    const mid = pos(r, S0 + 3000);
    expect(mid.phase).toBe("walking");
    expect(near(mid, along([A, B], 0.5), 0.05)).toBe(true);
    const there = pos(r, S0 + 5000 + 3000);
    expect(there.move).toBe("web_search");
    expect(near(there, hacker.pose, 0.3)).toBe(true);
    r.feed([{ type: "animation_stop", actor: FEED.agent, animation: "web_search", at: S0 + 8000, cut: false }], S0 + 8000);
    expect(pos(r, S0 + 20_000).phase).toBe("done");
  });

  it("a snapshot mid-walk puts the agent at the right place on the whole path, not on a path from where it was sent", () => {
    const r = rig();
    const walking = { actor: FEED.agent, path: [A, B], start: S0, duration_ms: 4000, hold_ms: 0, teleport: false };
    r.feed([snapshot([agent({ at: along([A, B], 0.5), walking })])], S0 + 2000);
    expect(near(pos(r, S0 + 2000), along([A, B], 0.5), 0.05)).toBe(true);
    expect(near(pos(r, S0 + 4500), B, 0.05)).toBe(true);
  });

  it("a snapshot mid-animation shows the animation at its phase, items lit, locked and queued from item_state", () => {
    const r = rig();
    const orb = spot("orb_cabinet_1");
    const items: ItemState[] = [
      { kind: "hacker_station", copies: [{ item_id: hacker.id, owner: FEED.agent, lit: true, lock: false, active: true }], queue: [] },
      { kind: "orb_cabinet", copies: [{ item_id: orb.id, owner: "robot:j9", lit: true, lock: true, active: true }], queue: ["robot:j7", FEED.agent] },
    ];
    const animation = { actor: FEED.agent, animation: "web_search", item: hacker.id, start: S0 - 30_000, first_cycle_ms: 3000 };
    r.feed([snapshot([agent({ at: hacker.stand, animation })], { items })], S0);
    const f = pos(r, S0 + 100);
    expect(f.move).toBe("web_search");
    expect(f.phase).toBe("loop");
    expect(near(f, hacker.pose, 0.3)).toBe(true);
    const cues = r.live.cues();
    expect(cues.items.get(orb.id)).toEqual({ lit: true, lock: true });
    expect(cues.queue.get(FEED.agent)).toBe(2);
    expect(r.world.lives.has(orb.id)).toBe(true);
  });

  it("item states that came and went within one batch all reach the probe's trail, which drains on read and stays bounded", () => {
    const r = rig();
    const orb = spot("orb_cabinet_1");
    r.feed([snapshot([agent({ at: orb.stand })])], S0);
    r.live.takeTrail();
    const state = (lit: boolean, lock: boolean): ServerEvent => ({ type: "item_state", kind: "orb_cabinet", copies: [{ item_id: orb.id, owner: FEED.agent, lit, lock, active: true }], queue: [] });
    r.feed([state(true, true), state(true, false), state(false, false)], S0 + 100);
    expect(r.live.cues().items.has(orb.id)).toBe(false);
    expect(r.live.takeTrail()).toEqual([
      { id: orb.id, lit: true, lock: true },
      { id: orb.id, lit: true, lock: false },
      { id: orb.id, lit: false, lock: false },
    ]);
    expect(r.live.takeTrail()).toEqual([]);
    r.feed(Array.from({ length: LIVE.trail + 10 }, (_, i) => state(i % 2 === 0, false)), S0 + 200);
    expect(r.live.takeTrail()).toHaveLength(LIVE.trail);
  });

  it("a clock ten minutes ahead still shows the agent where the server has it", () => {
    const plain = rig();
    const skewed = rig(SKEW);
    const events: ServerEvent[] = [{ type: "actor_move", actor: FEED.agent, path: [A, B], start: S0 + 1000, duration_ms: 4000, hold_ms: 0, teleport: false }];
    for (const r of [plain, skewed]) {
      r.feed([snapshot([agent()])], S0);
      r.feed(events, S0 + 1000);
    }
    for (const t of [S0 + 1500, S0 + 2500, S0 + 4200]) {
      const a = pos(plain, t);
      const b = pos(skewed, t);
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-6);
    }
    expect(skewed.live.clock.offset).toBeCloseTo(-SKEW - 37, 6);
  });

  it("a server life cut plays the fast exit and resolves an activity's copy when the server sends none", () => {
    const r = rig();
    const bed = spot("bed_1");
    r.feed([snapshot([agent({ at: bed.stand, animation: { actor: FEED.agent, animation: "sleep", item: null, start: S0 - 60_000, first_cycle_ms: 0 } })])], S0);
    expect(pos(r, S0 + 10).move).toBe("sleep");
    r.feed([{ type: "animation_stop", actor: FEED.agent, animation: "sleep", at: S0 + 1000, cut: true }], S0 + 1000);
    expect(pos(r, S0 + 1000 + 1050).phase).toBe("done");
  });

  it("a robot leaves its dock with its job title and the title follows it", () => {
    const r = rig();
    r.feed([snapshot([agent()])], S0);
    const bay = BAYS[0];
    const s = spot(bay);
    r.feed(
      [
        { type: "actor_move", actor: "robot:j1", path: [s.pose, s.lookAt], start: S0 + 100, duration_ms: 3000, hold_ms: 0, teleport: false },
        { type: "robot_state", dock: bay, index: 0, light: "on_duty", occupied: false, robots: ["robot:j1"], moves: [{ kind: "exit", actor: "robot:j1", start: S0 + 100, duration_ms: 3000, title: "Fener araştırması" }] },
      ],
      S0 + 100,
    );
    pos(r, S0 + 200, "robot:j1");
    expect(r.live.cues().titles.get("robot:j1")).toBe("Fener araştırması");
    expect(r.world.bodies.get("robot:j1")?.title.text).toBe("Fener araştırması");
    expect(r.world.bodies.has(residentName(bay))).toBe(false);
  });

  it("losing the bus empties the world back to the cryo capsule", () => {
    const r = rig();
    r.feed([snapshot([agent({ at: B })])], S0);
    expect(near(pos(r, S0 + 10), B, 0.05)).toBe(true);
    r.live.connection("idle");
    expect(pos(r, S0 + 20).move).toBe(LIVE.cryo);
  });

  it("BlackShard back while the agent walks into cryo: the walk halts where it is and the pod is never entered", () => {
    const r = rig();
    const pod = spot("cryo_pod_1");
    r.feed([snapshot([agent({ at: B })])], S0);
    r.feed(
      [
        { type: "actor_move", actor: FEED.agent, path: [B, pod.stand], start: S0 + 100, duration_ms: 8000, hold_ms: 0, teleport: false },
        { type: "animation_start", actor: FEED.agent, animation: LIVE.cryo, item: null, start: S0 + 8100, first_cycle_ms: 8400 },
      ],
      S0 + 100,
    );
    const mid = pos(r, S0 + 4000);
    r.feed(
      [
        { type: "animation_stop", actor: FEED.agent, animation: LIVE.cryo, at: S0 + 4000, cut: false },
        { type: "actor_teleport", actor: FEED.agent, from: { x: mid.x, y: mid.y }, at: { x: mid.x, y: mid.y }, start: S0 + 4000, duration_ms: 0, hold_ms: 0 },
        { type: "animation_start", actor: FEED.agent, animation: "think", item: null, start: S0 + 4000, first_cycle_ms: 0 },
      ],
      S0 + 4000,
    );
    const later = pos(r, S0 + 12_000);
    expect(later.move).toBe("think");
    expect(near(later, mid, 0.1)).toBe(true);
    expect(pos(r, S0 + 4100).opacity).toBeGreaterThan(0.99);
  });

    it("a closed world without a body animation keeps the agent in the capsule", () => {
    const r = rig();
    r.feed([snapshot([agent({ at: B })], { world: { world_id: 1, name: "Ev", open: false, reason: null, key_person: false } })], S0);
    expect(pos(r, S0 + 10).move).toBe(LIVE.cryo);
  });
});
