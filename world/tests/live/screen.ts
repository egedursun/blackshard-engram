import { FEED } from "../../src/anim/feed";
import type { ActorFrame } from "../../src/anim/actor";
import { ServerClock } from "../../src/live/clock";
import { LiveState, restingDocks } from "../../src/live/state";
import type { ActorView, Point, ServerEnvelope, ServerEvent } from "../../src/protocol";
import { SNAP, snapSampler } from "../anim/snap";
import { NOON } from "./calendar";

export type Arrival = { now: number; batch: ServerEnvelope[] };

export function screenAt(epoch: number) {
  let local = epoch;
  const clock = new ServerClock(() => local);
  const live = new LiveState(clock);
  return {
    live,
    set(now: number) {
      local = now;
    },
    frame(name: string = FEED.agent): ActorFrame | null {
      const c = live.feed.cast.get(name);
      return c ? c.actor.at(live.time()) : null;
    },
  };
}

export function watch(arrivals: readonly Arrival[], from: number, to: number, name: string = FEED.agent, every?: (f: ActorFrame, t: number) => void): string[] {
  const list = [...arrivals].sort((a, b) => a.now - b.now);
  const epoch = Math.min(from, list[0]?.now ?? from) - 1000;
  const screen = screenAt(epoch);
  const sampler = snapSampler();
  const dt = 1000 / SNAP.fps;
  let next = 0;
  let feed = screen.live.feed;
  for (let now = from; now <= to; now += dt) {
    while (next < list.length && list[next].now <= now) {
      screen.set(list[next].now);
      screen.live.apply(list[next++].batch);
    }
    screen.set(now);
    if (screen.live.feed !== feed) {
      feed = screen.live.feed;
      sampler.reset();
    }
    const f = screen.frame(name);
    if (!f) continue;
    sampler.push(f, screen.live.time());
    every?.(f, now);
  }
  return sampler.out;
}

export function snapshotOf(actors: ActorView[]): ServerEvent {
  return {
    type: "snapshot",
    world: { world_id: 1, name: "Ev", open: true, reason: null, key_person: true },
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
    calendar: NOON,
    chores: { chores: [] },
  } as ServerEvent;
}

export function standingAgent(at: Point): ActorView {
  return { actor: FEED.agent, robot: false, job_id: null, at, walking: null, animation: null, title: null };
}

export function told(now: number, events: ServerEvent[]): Arrival {
  return { now, batch: events.map((event, i) => ({ seq: i, server_time: now, event })) };
}
