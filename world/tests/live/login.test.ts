import { describe, expect, it } from "vitest";
import type { ActorFrame } from "../../src/anim/actor";
import { worldJoint } from "../../src/anim/frame";
import { FEED } from "../../src/anim/feed";
import { pathOf, WALK } from "../../src/anim/kits/kit";
import { spot, walkRoute } from "../../src/anim/spots";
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
const DT = 1 / 60;
const LIMIT = {
  root: Math.max(0.08, 3 * DT),
  joint: Math.max(0.12, 7 * DT),
  heading: (17 * Math.PI) / 180,
};
const JOINTS = ["hips", "chest", "head", "hand.L", "hand.R"] as const;

type Batch = { at: number; events: ServerEvent[] };

function snapshot(actors: ActorView[]): ServerEvent {
  return {
    type: "snapshot",
    world: { world_id: 1, name: "", open: true, reason: null, key_person: false },
    connection: {
      connection_id: 1,
      name: "",
      alive: true,
      blackshard: "ready",
      hooks: "linked",
      warning: null,
      engram: null,
    },
    jobs: [],
    actors,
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

function replay(batches: Batch[], until: number, dialing = true) {
  let local = S0;
  const clock = new ServerClock(() => local);
  clock.sample(S0, S0);
  const live = new LiveState(clock);
  if (dialing) live.connection("connecting");
  const world = buildWorld(null);
  const frames: { t: number; f: ActorFrame | undefined }[] = [];
  let next = 0;
  for (let t = S0; t <= until; t += DT * 1000) {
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
    frames.push({ t, f: live.frame(world).get(FEED.agent) });
  }
  return frames;
}

function jumps(frames: { t: number; f: ActorFrame | undefined }[]) {
  const out = { root: 0, joint: 0, heading: 0, at: "" };
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1].f;
    const b = frames[i].f;
    if (!a || !b || a.opacity < 0.99 || b.opacity < 0.99) continue;
    const root = Math.hypot(b.x - a.x, b.y - a.y, b.rootY - a.rootY);
    if (root > out.root) {
      out.root = root;
      out.at = `root at ${frames[i].t - S0} ms ${a.phase}/${a.move} -> ${b.phase}/${b.move}`;
    }
    for (const j of JOINTS)
      out.joint = Math.max(
        out.joint,
        worldJoint(a, j).distanceTo(worldJoint(b, j)),
      );
    out.heading = Math.max(
      out.heading,
      Math.abs(
        Math.atan2(
          Math.sin(b.heading - a.heading),
          Math.cos(b.heading - a.heading),
        ),
      ),
    );
  }
  return out;
}

function within(frames: { t: number; f: ActorFrame | undefined }[]) {
  const j = jumps(frames);
  expect(j.root, j.at).toBeLessThan(LIMIT.root);
  expect(j.joint).toBeLessThan(LIMIT.joint);
  expect(j.heading).toBeLessThan(LIMIT.heading);
}

const POD = spot("cryo_pod_1");
const desk = spot("hacker_station_1");

describe("signing in and reloading never throw the agent or the camera across the house", () => {
  it("a first snapshot without the agent keeps it asleep in the pod, and cryo_out then plays in place", () => {
    const T = S0 + 500;
    const frames = replay(
      [
        { at: S0 + 100, events: [snapshot([])] },
        {
          at: T,
          events: [
            {
              type: "animation_start",
              actor: FEED.agent,
              animation: "cryo_out",
              item: null,
              start: T,
              first_cycle_ms: 6200,
            },
            {
              type: "animation_stop",
              actor: FEED.agent,
              animation: "cryo_out",
              at: T + 6200,
              cut: false,
            },
          ],
        },
      ],
      T + 10_000,
    );
    const shown = frames.filter((x) => x.f);
    expect(
      Math.hypot(shown[0].f!.x - POD.pose.x, shown[0].f!.y - POD.pose.y),
    ).toBeLessThan(0.5);
    within(frames.filter((x) => x.t >= S0 + 100));
    const end = frames[frames.length - 1].f!;
    expect(end.phase).toBe("done");
    expect(Math.hypot(end.x - POD.stand.x, end.y - POD.stand.y)).toBeLessThan(
      0.2,
    );
  });

  it("while signed in but before the first snapshot the agent is not drawn, then it appears where the server has it", () => {
    const frames = replay(
      [
        {
          at: S0 + 700,
          events: [
            snapshot([
              {
                actor: FEED.agent,
                robot: false,
                job_id: "j",
                at: desk.stand,
                walking: null,
                animation: null,
                title: null,
              },
            ]),
          ],
        },
      ],
      S0 + 1500,
    );
    expect(frames.filter((x) => x.t < S0 + 700).every((x) => !x.f)).toBe(true);
    const first = frames.find((x) => x.f)!.f!;
    expect(
      Math.hypot(first.x - desk.stand.x, first.y - desk.stand.y),
    ).toBeLessThan(0.05);
  });

  it("a walk told two seconds late with a back-dated start carries on from where the agent stands", () => {
    const path = walkRoute(desk.stand, spot("orb_cabinet_1").stand);
    const ms = Math.round((pathOf(path).length / WALK) * 1000);
    const frames = replay(
      [
        {
          at: S0,
          events: [
            snapshot([
              {
                actor: FEED.agent,
                robot: false,
                job_id: "j",
                at: desk.stand,
                walking: null,
                animation: null,
                title: null,
              },
            ]),
          ],
        },
        {
          at: S0 + 3106,
          events: [
            {
              type: "actor_move",
              actor: FEED.agent,
              path,
              start: S0 + 868,
              duration_ms: ms,
              hold_ms: 0,
              teleport: false,
            },
          ],
        },
      ],
      S0 + 3106 + ms + 1000,
    );
    within(frames);
    const end = frames[frames.length - 1].f!;
    expect(
      Math.hypot(
        end.x - path[path.length - 1].x,
        end.y - path[path.length - 1].y,
      ),
    ).toBeLessThan(0.1);
  });

  it("an on-time walk stays within the per-frame limits", () => {
    const path = walkRoute(desk.stand, spot("orb_cabinet_1").stand);
    const ms = Math.round((pathOf(path).length / WALK) * 1000);
    const frames = replay(
      [
        {
          at: S0,
          events: [
            snapshot([
              {
                actor: FEED.agent,
                robot: false,
                job_id: "j",
                at: desk.stand,
                walking: null,
                animation: null,
                title: null,
              },
            ]),
          ],
        },
        {
          at: S0 + 500,
          events: [
            {
              type: "actor_move",
              actor: FEED.agent,
              path,
              start: S0 + 500,
              duration_ms: ms,
              hold_ms: 0,
              teleport: false,
            },
          ],
        },
      ],
      S0 + 500 + ms + 1000,
    );
    within(frames);
  });

  it("a walk with a hold keeps the agent in place until the hold is over, then walks the whole path", () => {
    const path = walkRoute(desk.stand, spot("orb_cabinet_1").stand);
    const ms = Math.round((pathOf(path).length / WALK) * 1000);
    const frames = replay(
      [
        {
          at: S0,
          events: [
            snapshot([
              {
                actor: FEED.agent,
                robot: false,
                job_id: "j",
                at: desk.stand,
                walking: null,
                animation: null,
                title: null,
              },
            ]),
          ],
        },
        {
          at: S0 + 500,
          events: [
            {
              type: "actor_move",
              actor: FEED.agent,
              path,
              start: S0 + 500,
              duration_ms: 1500 + ms,
              hold_ms: 1500,
              teleport: false,
            },
          ],
        },
      ],
      S0 + 2000 + ms + 1000,
    );
    const held = frames.filter((x) => x.t > S0 + 520 && x.t < S0 + 1990);
    expect(
      held.every(
        (x) => Math.hypot(x.f!.x - desk.stand.x, x.f!.y - desk.stand.y) < 0.02,
      ),
    ).toBe(true);
    const moving = frames.find((x) => x.t > S0 + 2000 + ms / 2)!.f!;
    expect(moving.phase).toBe("walking");
    within(frames);
  });

  it("a denied shrug followed at once by talk is still shown", () => {
    const T = S0 + 1000;
    const frames = replay(
      [
        {
          at: S0,
          events: [
            snapshot([
              {
                actor: FEED.agent,
                robot: false,
                job_id: "j",
                at: desk.stand,
                walking: null,
                animation: null,
                title: null,
              },
            ]),
          ],
        },
        {
          at: T,
          events: [
            {
              type: "animation_start",
              actor: FEED.agent,
              animation: "denied",
              item: null,
              start: T,
              first_cycle_ms: 0,
            },
            {
              type: "animation_start",
              actor: FEED.agent,
              animation: "talk",
              item: null,
              start: T + 5,
              first_cycle_ms: 0,
            },
          ],
        },
      ],
      T + 3000,
    );
    expect(frames.some((x) => x.f?.move === "denied")).toBe(true);
    within(frames);
  });

  it("a think that lasts three milliseconds before talk is not flashed", () => {
    const T = S0 + 1000;
    const frames = replay(
      [
        {
          at: S0,
          events: [
            snapshot([
              {
                actor: FEED.agent,
                robot: false,
                job_id: "j",
                at: desk.stand,
                walking: null,
                animation: null,
                title: null,
              },
            ]),
          ],
        },
        {
          at: T,
          events: [
            {
              type: "animation_start",
              actor: FEED.agent,
              animation: "think",
              item: null,
              start: T,
              first_cycle_ms: 0,
            },
            {
              type: "animation_stop",
              actor: FEED.agent,
              animation: "think",
              at: T + 3,
              cut: false,
            },
            {
              type: "animation_start",
              actor: FEED.agent,
              animation: "talk",
              item: null,
              start: T + 3,
              first_cycle_ms: 0,
            },
          ],
        },
      ],
      T + 3000,
    );
    expect(frames.some((x) => x.f?.move === "think")).toBe(false);
    expect(frames[frames.length - 1].f!.move).toBe("talk");
    within(frames);
  });
});
