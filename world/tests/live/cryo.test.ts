import { describe, expect, it } from "vitest";
import { Actor, type ActorFrame } from "../../src/anim/actor";
import { move } from "../../src/anim/kits";
import { actorProblems } from "../anim/snap";
import * as THREE from "three";
import type { BodyType } from "../../src/character/outfit";
import { FEED } from "../../src/anim/feed";
import { CRYO } from "../../src/anim/kits/private/cryo";
import { spot } from "../../src/anim/spots";
import { CRYO_H, CRYO_R } from "../../src/items/private/bedroom";
import { HANDOFF } from "../../src/anim/kits";
import { ServerClock } from "../../src/live/clock";
import { LiveState, restingDocks } from "../../src/live/state";
import type {
  ActorView,
  ServerEnvelope,
  ServerEvent,
} from "../../src/protocol";
import { buildWorld } from "../../src/world";
import { NOON } from "./calendar";

const S0 = 1_900_000_000_000;
const POD = spot("cryo_pod_1");
const FIRST = Math.round((CRYO.outEnter + CRYO.outLoop) * 1000);
const DONE = FIRST + Math.round(CRYO.outExit * 1000);
const INNER = CRYO_H - 0.16;

function snapshot(agent: ActorView, open: boolean): ServerEvent {
  return {
    type: "snapshot",
    world: { world_id: 1, name: "", open, reason: null, key_person: false },
    connection: { connection_id: 1, name: "", alive: true, blackshard: "ready", hooks: "linked", warning: null, engram: null },
    jobs: [],
    actors: [agent],
    items: [],
    approvals: [],
    docks: restingDocks(),
    needs: null,
    activity: null,
    chat: { answering: null, queued: [] },
    limits: { attachments_max: 1, attachments_total_bytes: 1 },
    calendar: NOON,
    chores: { chores: [] },
  } as ServerEvent;
}

const agent = (animation: string, start: number): ActorView => ({
  actor: FEED.agent,
  robot: false,
  job_id: null,
  at: POD.stand,
  walking: null,
  animation: {
    actor: FEED.agent,
    animation,
    item: null,
    start,
    first_cycle_ms: 0,
  },
  title: null,
});

function signIn(
  stream: (T: number) => { at: number; events: ServerEvent[] }[],
  body: BodyType = "male",
) {
  let local = S0;
  const clock = new ServerClock(() => local);
  clock.sample(S0, S0);
  const live = new LiveState(clock, body);
  const world = buildWorld(null);
  world.setBody(body);
  const T = S0 + 1000;
  const batches = stream(T);
  const frames: { t: number; f: ActorFrame; top: number }[] = [];
  let next = 0;
  for (let t = S0; t <= T + DONE + 3000; t += 1000 / 60) {
    while (next < batches.length && batches[next].at <= t) {
      const b = batches[next++];
      clock.sample(b.at, b.at);
      live.apply(
        b.events.map((event): ServerEnvelope => ({
          seq: 1,
          server_time: b.at,
          event,
        })),
      );
    }
    local = t;
    const f = live.frame(world).get(FEED.agent)!;
    const rig = world.bodies.get(FEED.agent)!.rig.root;
    rig.updateMatrixWorld(true);
    const inside = Math.hypot(f.x - POD.pose.x, f.y - POD.pose.y) < CRYO_R;
    frames.push({
      t: t - T,
      f,
      top:
        inside && f.opacity > 0.05
          ? new THREE.Box3().setFromObject(rig).max.y
          : 0,
    });
  }
  return frames;
}

const opening = (T: number) => [
  {
    at: T,
    events: [
      {
        type: "animation_stop",
        actor: FEED.agent,
        animation: "cryo_in",
        at: T,
        cut: false,
      },
      {
        type: "animation_start",
        actor: FEED.agent,
        animation: "cryo_out",
        item: null,
        start: T,
        first_cycle_ms: FIRST,
      },
      {
        type: "animation_stop",
        actor: FEED.agent,
        animation: "cryo_out",
        at: T + FIRST,
        cut: false,
      },
    ] as ServerEvent[],
  },
];

function check(frames: { t: number; f: ActorFrame; top: number }[], from = 0) {
  const end = frames[frames.length - 1].f;
  expect(end.phase).toBe("done");
  expect(end.move).toBe("cryo_out");
  expect(Math.hypot(end.x - POD.stand.x, end.y - POD.stand.y)).toBeLessThan(
    0.15,
  );
  expect(end.rootY).toBeLessThan(0.02);
  expect(end.opacity).toBeGreaterThan(0.99);
  const at = frames.find((x) => x.t >= DONE + 100)!.f;
  expect(at.phase).toBe("done");
  const loops = frames.filter(
    (x) => x.f.move === "cryo_out" && x.f.phase === "loop",
  );
  expect(loops.length * (1000 / 60)).toBeLessThan(
    (CRYO.outLoop + HANDOFF.cryo_out.at) * 1000 + 100,
  );
  const head = Math.max(...frames.filter((x) => x.t >= from).map((x) => x.top));
  expect(
    head,
    `head top ${head.toFixed(3)} m, dome ${INNER.toFixed(3)} m`,
  ).toBeLessThan(INNER);
  let worst = 0;
  for (let i = 1; i < frames.length; i++) {
    if (
      frames[i].t < from ||
      frames[i].f.opacity < 0.99 ||
      frames[i - 1].f.opacity < 0.99
    )
      continue;
    worst = Math.max(
      worst,
      Math.hypot(
        frames[i].f.x - frames[i - 1].f.x,
        frames[i].f.y - frames[i - 1].f.y,
        frames[i].f.rootY - frames[i - 1].f.rootY,
      ),
    );
  }
  expect(worst).toBeLessThan(0.06);
}

describe("signing in wakes the agent: cryo_out plays once and it ends outside the pod", () => {
  it("the female body fits under the dome too", () => {
    const frames = signIn(
      (T) => [
        { at: S0, events: [snapshot(agent("cryo_in", S0 - 3_600_000), true)] },
        ...opening(T),
      ],
      "female",
    );
    check(frames);
  });

  it("from the sleeping pod, the server's opening events play cryo_out through to the stand point", () => {
    const frames = signIn((T) => [
      { at: S0, events: [snapshot(agent("cryo_in", S0 - 3_600_000), false)] },
      {
        at: T,
        events: [
          {
            type: "world_state",
            world_id: 1,
            name: "",
            open: true,
            reason: null,
            key_person: false,
          },
        ],
      },
      ...opening(T),
    ]);
    check(frames);
    const inside = frames.find((x) => x.t > 0 && x.t < 1000)!.f;
    expect(inside.move).toBe("cryo_out");
    expect(inside.phase).toBe("enter");
  });

  it("a snapshot that already carries cryo_out plays it from its start, not from the loop", () => {
    const frames = signIn((T) => [
      {
        at: T + 200,
        events: [
          snapshot(agent("cryo_out", T), true),
          {
            type: "animation_stop",
            actor: FEED.agent,
            animation: "cryo_out",
            at: T + FIRST,
            cut: false,
          },
        ],
      },
    ]);
    check(frames, 1000);
  });

  it("a snapshot taken after the server already told cryo_out to end still lets the agent step out", () => {
    const frames = signIn((T) => [
      {
        at: T + 200,
        events: [
          snapshot(
            {
              ...agent("cryo_out", T),
              animation: {
                actor: FEED.agent,
                animation: "cryo_out",
                item: null,
                start: T,
                first_cycle_ms: FIRST,
              },
            },
            true,
          ),
        ],
      },
    ]);
    check(frames, 1000);
  });

  it("a job right after waking cuts cryo_out short and the agent still steps out to the stand point", () => {
    const frames = signIn((T) => [
      { at: S0, events: [snapshot(agent("cryo_in", S0 - 3_600_000), true)] },
      ...opening(T),
      {
        at: T + 1500,
        events: [
          {
            type: "animation_stop",
            actor: FEED.agent,
            animation: "cryo_out",
            at: T + 1500,
            cut: true,
          },
          {
            type: "animation_start",
            actor: FEED.agent,
            animation: "think",
            item: null,
            start: T + 1500,
            first_cycle_ms: 0,
          },
        ],
      },
    ]);
    const end = frames[frames.length - 1].f;
    expect(end.move).toBe("think");
    expect(Math.hypot(end.x - POD.pose.x, end.y - POD.pose.y)).toBeGreaterThan(
      CRYO_R + 0.1,
    );
    expect(end.rootY).toBeLessThan(0.02);
  });
});

const CAPTURED = [
  { stop: 49.89700024414063, start: 49.89710034179687, end: 52.98340014648438 },
  { stop: 49.85139990234375, start: 49.85139990234375, end: 52.935 },
  { stop: 48.83660009765625, start: 48.83660009765625, end: 51.9267001953125 },
];

describe("the server's wake handoff, at the timings captured on a live screen", () => {
  for (const c of CAPTURED)
    it(`cryo_in stopped ${((c.start - c.stop) * 1000).toFixed(1)} ms before cryo_out starts steps out of the pod, not back into cryo_in's exit`, () => {
      const a = new Actor({ body: "female", start: { x: POD.stand.x, y: POD.stand.y, heading: 0 } });
      a.push({ type: "animation_start", start: 11.4334, animation: "cryo_in", item: POD.id, seats: null });
      a.push({ type: "animation_stop", at: c.stop, animation: "cryo_in", cut: false });
      a.push({ type: "animation_start", start: c.start, animation: "cryo_out", item: POD.id, seats: null });
      a.push({ type: "animation_stop", at: c.end, animation: "cryo_out", cut: false });
      const seen = Array.from({ length: 120 }, (_, i) => a.at(c.start + i / 60));
      expect(seen.filter((f) => f.move === "cryo_in" && f.phase === "exit")).toEqual([]);
      expect(seen[seen.length - 1].move).toBe("cryo_out");
      expect(actorProblems(a, c.end + move("cryo_out").exit + 1, c.stop - 1)).toEqual([]);
    });
});
