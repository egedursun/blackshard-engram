import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FEED, isRobot } from "../../src/anim/feed";
import { spot } from "../../src/anim/spots";
import { ServerClock } from "../../src/live/clock";
import { LiveState } from "../../src/live/state";
import type { ActorMove, AnimationStart, Point, ServerEnvelope } from "../../src/protocol";
import { buildWorld } from "../../src/world";

const stream = JSON.parse(readFileSync(join(__dirname, "fixtures", "chat-two-tools-robot.json"), "utf8")) as ServerEnvelope[];

function replay(skew: number) {
  let local = 0;
  const clock = new ServerClock(() => local);
  const live = new LiveState(clock);
  const world = buildWorld(null);
  let next = 0;
  return {
    at(server: number) {
      while (next < stream.length && stream[next].server_time <= server) {
        const env = stream[next++];
        local = env.server_time + skew + 25;
        clock.sample(env.server_time, local);
        live.apply([env]);
      }
      local = server + skew + 25;
      return live.frame(world);
    },
  };
}

function distanceToPath(p: Point, path: Point[]): number {
  let best = Infinity;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const k = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(p.x - (a.x + dx * k), p.y - (a.y + dy * k)));
  }
  return best;
}

function progress(p: Point, path: Point[]): number {
  let total = 0;
  let best = { d: Infinity, at: 0 };
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const k = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (len * len || 1)));
    const d = Math.hypot(p.x - (a.x + dx * k), p.y - (a.y + dy * k));
    if (d < best.d) best = { d, at: total + len * k };
    total += len;
  }
  return best.at / (total || 1);
}

const of = <T,>(type: string, who: (actor: string) => boolean) =>
  stream.filter((e) => e.event.type === type && who((e.event as unknown as { actor: string }).actor)).map((e) => e.event as unknown as T);

const walks = of<ActorMove>("actor_move", (a) => a === FEED.agent).filter((w) => w.duration_ms > 1500);
const tools = of<AnimationStart>("animation_start", (a) => a === FEED.agent).filter((a) => a.item !== null && a.first_cycle_ms > 0);
const robot = of<ActorMove>("actor_move", isRobot)[0]?.actor;

describe("a recorded server stream (fake BlackShard: a chat with two tools and a robot) drives the world", () => {
  it("the stream has the walks, the tools and a robot", () => {
    expect(walks.length).toBeGreaterThanOrEqual(3);
    expect(tools.map((t) => t.animation)).toEqual(expect.arrayContaining(["agent_run", "web_search", "SearchIndexTool"]));
    expect(robot).toBeTruthy();
  });

  for (const skew of [0, 10 * 60 * 1000]) {
    it(`the agent stays on each server path and arrives on time, the clock skewed by ${skew / 60000} min`, () => {
      const r = replay(skew);
      for (const w of walks) {
        let before = -1;
        for (const k of [0.25, 0.5, 0.75]) {
          const f = r.at(w.start + w.duration_ms * k).get(FEED.agent)!;
          expect(f.phase).toBe("walking");
          expect(distanceToPath(f, w.path)).toBeLessThan(0.08);
          const done = progress(f, w.path);
          expect(done).toBeGreaterThan(before);
          before = done;
          expect(Math.abs(done - k)).toBeLessThan(0.2);
        }
        const end = w.path[w.path.length - 1];
        const f = r.at(w.start + w.duration_ms + 200).get(FEED.agent)!;
        expect(Math.hypot(f.x - end.x, f.y - end.y)).toBeLessThan(0.35);
      }
    });

    it(`plays every tool at the copy the server chose, the clock skewed by ${skew / 60000} min`, () => {
      const r = replay(skew);
      for (const t of tools) {
        const f = r.at(t.start + Math.min(1500, t.first_cycle_ms / 2)).get(FEED.agent)!;
        expect(f.move).toBe(t.animation);
        const s = spot(t.item!);
        expect(Math.min(Math.hypot(f.x - s.stand.x, f.y - s.stand.y), Math.hypot(f.x - s.pose.x, f.y - s.pose.y))).toBeLessThan(0.6);
      }
    });
  }

  it("the robot leaves its dock, works and comes back to it", () => {
    const r = replay(0);
    const times = stream.map((e) => e.server_time);
    const first = times[0];
    const last = Math.max(...times) + 15_000;
    let start: { x: number; y: number } | null = null;
    let far = 0;
    const moves = new Set<string>();
    let end: { x: number; y: number } | null = null;
    for (let t = first; t <= last; t += 100) {
      const f = r.at(t).get(robot!);
      if (!f) continue;
      start ??= { x: f.x, y: f.y };
      far = Math.max(far, Math.hypot(f.x - start.x, f.y - start.y));
      if (f.move) moves.add(f.move);
      end = { x: f.x, y: f.y };
    }
    expect(far).toBeGreaterThan(3);
    expect([...moves]).toEqual(expect.arrayContaining(["robot_dock_out", "robot_dock_in"]));
    expect(Math.hypot(end!.x - start!.x, end!.y - start!.y)).toBeLessThan(0.25);
  });
});
