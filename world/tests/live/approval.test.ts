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
type Shot = { t: number; f: ActorFrame | undefined };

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

function replay(batches: Batch[], until: number): Shot[] {
  let local = S0;
  const clock = new ServerClock(() => local);
  clock.sample(S0, S0);
  const live = new LiveState(clock);
  const world = buildWorld(null);
  const frames: Shot[] = [];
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

function worst(frames: Shot[]) {
  const out = { root: 0, joint: 0, heading: 0, at: "" };
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1].f;
    const b = frames[i].f;
    if (!a || !b || a.opacity < 0.99 || b.opacity < 0.99) continue;
    out.root = Math.max(
      out.root,
      Math.hypot(b.x - a.x, b.y - a.y, b.rootY - a.rootY),
    );
    for (const j of JOINTS) {
      const d = worldJoint(a, j).distanceTo(worldJoint(b, j));
      if (d > out.joint) {
        out.joint = d;
        out.at = `${j} ${d.toFixed(3)} m at ${Math.round(frames[i].t - S0)} ms ${a.phase}/${a.move} -> ${b.phase}/${b.move}`;
      }
    }
    const h = Math.abs(
      Math.atan2(
        Math.sin(b.heading - a.heading),
        Math.cos(b.heading - a.heading),
      ),
    );
    if (h > out.heading) {
      out.heading = h;
      if (h > LIMIT.heading)
        out.at = `heading ${((h * 180) / Math.PI).toFixed(0)} deg at ${Math.round(frames[i].t - S0)} ms ${a.phase}/${a.move} -> ${b.phase}/${b.move}`;
    }
  }
  return out;
}

function within(frames: Shot[]) {
  const w = worst(frames);
  expect(w.heading, w.at).toBeLessThan(LIMIT.heading);
  expect(w.root, w.at).toBeLessThan(LIMIT.root);
  expect(w.joint, w.at).toBeLessThan(LIMIT.joint);
}

const desk = spot("hacker_station_1");
const orb = spot("orb_cabinet_1");
const start = (
  animation: string,
  at: number,
  item: string | null,
): ServerEvent => ({
  type: "animation_start",
  actor: FEED.agent,
  animation,
  item,
  start: at,
  first_cycle_ms: 0,
});
const stop = (animation: string, at: number, cut: boolean): ServerEvent => ({
  type: "animation_stop",
  actor: FEED.agent,
  animation,
  at,
  cut,
});

function arrival(): { batches: Batch[]; A: number } {
  const path = walkRoute(desk.stand, orb.stand);
  const ms = Math.round((pathOf(path).length / WALK) * 1000);
  const A = S0 + 500 + ms;
  return {
    A,
    batches: [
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
  };
}

describe("the agent turns smoothly at an approval", () => {
  it("arrives, waits for approval and goes on with the tool once it is allowed", () => {
    const { batches, A } = arrival();
    batches.push(
      { at: A, events: [start("SearchIndexTool", A, orb.id)] },
      { at: A + 50, events: [start("approval", A + 50, orb.id)] },
      {
        at: A + 4000,
        events: [
          stop("approval", A + 4000, false),
          start("SearchIndexTool", A + 4000, orb.id),
        ],
      },
    );
    within(replay(batches, A + 9000));
  });

  it("arrives, waits for approval and shrugs when it is denied", () => {
    const { batches, A } = arrival();
    batches.push(
      { at: A, events: [start("SearchIndexTool", A, orb.id)] },
      { at: A + 50, events: [start("approval", A + 50, orb.id)] },
      {
        at: A + 4000,
        events: [
          stop("approval", A + 4000, true),
          start("denied", A + 4000, orb.id),
        ],
      },
      {
        at: A + 4800,
        events: [
          stop("denied", A + 4800, false),
          start("talk", A + 4800, null),
        ],
      },
    );
    within(replay(batches, A + 9000));
  });

  it("an approval asked on arrival, before the tool started", () => {
    const { batches, A } = arrival();
    batches.push(
      { at: A, events: [start("approval", A, orb.id)] },
      {
        at: A + 3000,
        events: [
          stop("approval", A + 3000, false),
          start("SearchIndexTool", A + 3000, orb.id),
        ],
      },
    );
    within(replay(batches, A + 8000));
  });

  it("the live order: the tool, its approval 4 ms later, then the tool stopped and started again when allowed", () => {
    for (const copy of ["orb_cabinet_1", "orb_cabinet_2", "orb_cabinet_3"]) {
      const to = spot(copy);
      const path = walkRoute(spot("cryo_pod_1").stand, to.stand);
      const ms = Math.round((pathOf(path).length / WALK) * 1000);
      const A = S0 + 500 + ms;
      const batches: Batch[] = [
        {
          at: S0,
          events: [
            snapshot([
              {
                actor: FEED.agent,
                robot: false,
                job_id: "j",
                at: spot("cryo_pod_1").stand,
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
        { at: A, events: [start("SearchIndexTool", A, copy)] },
        { at: A + 4, events: [start("approval", A + 4, copy)] },
        {
          at: A + 4611,
          events: [
            stop("SearchIndexTool", A + 4611, false),
            start("SearchIndexTool", A + 4611, copy),
          ],
        },
      ];
      within(replay(batches, A + 9000));
    }
  });

  it("the live order at the desk: the tool, its approval, then denied with the next walk right after", () => {
    const from = spot("orb_cabinet_3");
    const path = walkRoute(from.stand, desk.stand);
    const ms = Math.round((pathOf(path).length / WALK) * 1000);
    const A = S0 + 500 + ms;
    const away = walkRoute(desk.stand, spot("typewriter_1").stand);
    const awayMs = Math.round((pathOf(away).length / WALK) * 1000);
    const batches: Batch[] = [
      {
        at: S0,
        events: [
          snapshot([
            {
              actor: FEED.agent,
              robot: false,
              job_id: "j",
              at: from.stand,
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
      { at: A, events: [start("web_search", A, desk.id)] },
      { at: A + 3, events: [start("approval", A + 3, desk.id)] },
      {
        at: A + 4291,
        events: [
          stop("web_search", A + 4291, false),
          start("denied", A + 4291, desk.id),
        ],
      },
      {
        at: A + 4339,
        events: [
          {
            type: "actor_move",
            actor: FEED.agent,
            path: away,
            start: A + 4297,
            duration_ms: 1800 + awayMs,
            hold_ms: 1800,
            teleport: false,
          },
        ],
      },
    ];
    within(replay(batches, A + 4339 + 1800 + awayMs + 2000));
  });
});
