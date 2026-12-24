import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FEED } from "../../src/anim/feed";
import { ServerClock } from "../../src/live/clock";
import { LiveState } from "../../src/live/state";
import type { ActorMove, ServerEnvelope } from "../../src/protocol";
import { buildWorld } from "../../src/world";

const stream = JSON.parse(readFileSync(join(__dirname, "fixtures", "idle-life.json"), "utf8")) as ServerEnvelope[];

const IDLE = { step: 50, slow: 0.3, turn: 1000 };

type Sample = { t: number; x: number; y: number; phase: string };

function samples(): Sample[] {
  let local = 0;
  const clock = new ServerClock(() => local);
  const live = new LiveState(clock);
  const world = buildWorld(null);
  const out: Sample[] = [];
  let next = 0;
  const from = stream[0].server_time;
  const to = stream[stream.length - 1].server_time;
  for (let t = from; t <= to; t += IDLE.step) {
    while (next < stream.length && stream[next].server_time <= t) {
      const env = stream[next++];
      local = env.server_time + 25;
      clock.sample(env.server_time, local);
      live.apply([env]);
    }
    local = t + 25;
    const f = live.frame(world).get(FEED.agent);
    if (f) out.push({ t, x: f.x, y: f.y, phase: f.phase });
  }
  return out;
}

function runs(all: Sample[], slow: (a: Sample, b: Sample) => boolean): { at: number; ms: number }[] {
  const found: { at: number; ms: number }[] = [];
  let start: number | null = null;
  for (let i = 1; i < all.length; i++) {
    if (slow(all[i - 1], all[i])) start ??= all[i - 1].t;
    else if (start !== null) {
      found.push({ at: start, ms: all[i - 1].t - start });
      start = null;
    }
  }
  return found;
}

const speed = (a: Sample, b: Sample) => Math.hypot(b.x - a.x, b.y - a.y) / ((b.t - a.t) / 1000);

describe("a recorded idle stream (twelve minutes of idle life at production pace) walks and stands honestly", () => {
  const all = samples();
  const walks = stream.filter((e) => e.event.type === "actor_move" && (e.event as ActorMove).actor === FEED.agent).map((e) => e.event as ActorMove);

  it("the stream has idle walks", () => {
    expect(walks.length).toBeGreaterThanOrEqual(20);
  });

  it("while the agent is walking its root keeps moving, slower than a walk only for turns under a second", () => {
    const stalls = runs(all, (a, b) => a.phase === "walking" && b.phase === "walking" && speed(a, b) < IDLE.slow);
    expect(stalls.filter((s) => s.ms >= IDLE.turn)).toEqual([]);
  });
});
