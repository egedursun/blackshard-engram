import { describe, expect, it } from "vitest";

import { Feed, FEED } from "../src/anim/feed";
import { retimed } from "../src/live/state";
import { houseBlockers } from "../src/nav";
import type { ActorMove, Point, ServerEvent, Snapshot } from "../src/protocol";

const EPOCH = 1_000_000;
const STEP = 1 / 60;
const INSET = 0.02;

const pts = (list: [number, number][]): Point[] => list.map(([x, y]) => ({ x, y }));

const CAPSULE_EXIT = pts([[8.5, 30.38], [8.4, 29.0], [5.8, 24.4], [5.8, 18], [8.6, 15.2], [8.6, 14.1], [8.4, 13.9], [5.3, 13.6], [4.8, 13.6], [3.6, 14.0], [3.5, 14.4], [3.5, 14.94]]);
const TO_ARCADE = pts([[3.5, 14.94], [3.5, 14], [4.6, 11.7], [14.9, 11.1], [16.5, 11.8], [17.6, 14], [28.3, 17.4], [30.9, 22.1], [41.7, 23.3], [43.1, 24], [45.5, 32.3], [47.2, 34.2], [47.2, 34.8], [47, 36.3], [45.8, 36.4], [45.38, 35.85]]);

function inside(p: Point): number[] {
  return houseBlockers()
    .map((b, i) => (p.x > b[0] + INSET && p.x < b[2] - INSET && p.y > b[1] + INSET && p.y < b[3] - INSET ? i : -1))
    .filter((i) => i >= 0);
}

function toSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const k = len > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  return Math.hypot(p.x - (a.x + dx * k), p.y - (a.y + dy * k));
}

function offPath(p: Point, path: Point[]): number {
  let d = Infinity;
  for (let i = 0; i + 1 < path.length; i++) d = Math.min(d, toSegment(p, path[i], path[i + 1]));
  return d;
}

function walked(f: Feed, from: number, to: number): Point[] {
  const actor = f.cast.get(FEED.agent)!.actor;
  const out: Point[] = [];
  for (let t = f.sec(from); t <= f.sec(to); t += STEP) {
    const frame = actor.at(t);
    if (frame.phase === "walking") out.push({ x: frame.x, y: frame.y });
  }
  return out;
}

function capsule(): Feed {
  const f = new Feed(EPOCH);
  f.snapshot({ docks: [], actors: [{ actor: FEED.agent, robot: false, job_id: null, at: CAPSULE_EXIT[0], walking: null, animation: null, title: null }] } as unknown as Pick<Snapshot, "docks" | "actors">);
  f.event({ type: "animation_start", actor: FEED.agent, animation: "cryo_out", item: null, start: EPOCH + 2, first_cycle_ms: 6200 });
  f.event({ type: "animation_stop", actor: FEED.agent, animation: "cryo_out", at: EPOCH + 6202, cut: false });
  return f;
}

function told(f: Feed, e: ServerEvent, at: number): void {
  f.event(e.type === "actor_move" || e.type === "animation_start" || e.type === "animation_stop" || e.type === "actor_teleport" ? retimed(e, EPOCH + at) : e);
}

describe("a walk the server told late never takes the agent through walls or furniture", () => {
  it("the first command after start, while the capsule exit walk arrived 22 s late, keeps every walking frame out of every box", () => {
    const f = capsule();
    told(f, { type: "animation_stop", actor: FEED.agent, animation: "cryo_out", at: EPOCH + 1576, cut: true }, 23_596);
    told(f, { type: "actor_move", actor: FEED.agent, path: CAPSULE_EXIT, start: EPOCH + 1576, duration_ms: 13_621, hold_ms: 1000, teleport: false }, 23_596);
    told(f, { type: "animation_start", actor: FEED.agent, animation: "think", item: null, start: EPOCH + 23_596, first_cycle_ms: 4200 }, 23_596);
    told(f, { type: "actor_move", actor: FEED.agent, path: TO_ARCADE, start: EPOCH + 23_596, duration_ms: 32_740, hold_ms: 800, teleport: false }, 28_067);
    const track = walked(f, EPOCH + 23_596, EPOCH + 70_000);
    expect(track.length).toBeGreaterThan(600);
    const hits = track.filter((p) => inside(p).length);
    expect(hits, `walked through ${JSON.stringify(hits.slice(0, 3))}`).toEqual([]);
    const end = track[track.length - 1];
    expect(Math.hypot(end.x - 45.38, end.y - 35.85)).toBeLessThan(0.1);
  });

  it("a walk that starts far from where the screen has the agent is bridged around the walls, not drawn straight", () => {
    const f = capsule();
    const path = pts([[3.5, 14.94], [3.5, 14.1], [4.6, 11.7]]);
    told(f, { type: "actor_move", actor: FEED.agent, path, start: EPOCH + 20_000, duration_ms: 4000, hold_ms: 0, teleport: false }, 20_000);
    const track = walked(f, EPOCH + 20_000, EPOCH + 40_000);
    expect(track.filter((p) => inside(p).length)).toEqual([]);
    const end = track[track.length - 1];
    expect(Math.hypot(end.x - 4.6, end.y - 11.7)).toBeLessThan(0.1);
  });

  it("a screen that joins mid-walk follows the server's waypoints from where the agent is", () => {
    const f = new Feed(EPOCH);
    const walking: ActorMove = { actor: FEED.agent, path: TO_ARCADE, start: EPOCH - 12_000, duration_ms: 32_740, hold_ms: 800, teleport: false };
    f.snapshot({ docks: [], actors: [{ actor: FEED.agent, robot: false, job_id: null, at: TO_ARCADE[TO_ARCADE.length - 1], walking, animation: null, title: null }] } as unknown as Pick<Snapshot, "docks" | "actors">);
    const track = walked(f, EPOCH, EPOCH + 25_000);
    expect(track.length).toBeGreaterThan(600);
    expect(Math.max(...track.map((p) => offPath(p, TO_ARCADE)))).toBeLessThan(0.35);
    expect(track.filter((p) => inside(p).length)).toEqual([]);
  });

  it("a walk the server retimed mid-stride after the walk speed changed keeps out of every box and ends on time, also for a screen that joins after", () => {
    const start = EPOCH + 1000;
    const first: ActorMove = { actor: FEED.agent, path: TO_ARCADE, start, duration_ms: 32_740, hold_ms: 800, teleport: false };
    for (const [into, v] of [[0.3, 3.5], [0.55, 0.8], [0.8, 3]] as const) {
      const at = start + 800 + Math.round((32_740 - 800) * into);
      const rest = remaining(TO_ARCADE, into);
      const metres = rest.slice(1).reduce((d, p, i) => d + Math.hypot(p.x - rest[i].x, p.y - rest[i].y), 0);
      const second: ActorMove = { actor: FEED.agent, path: rest, start: at, duration_ms: Math.ceil((metres / v + 0.5) * 1000), hold_ms: 0, teleport: false };
      const end = at + second.duration_ms;
      const f = new Feed(EPOCH);
      f.snapshot({ docks: [], actors: [{ actor: FEED.agent, robot: false, job_id: null, at: TO_ARCADE[0], walking: null, animation: null, title: null }] } as unknown as Pick<Snapshot, "docks" | "actors">);
      f.event({ type: "actor_move", ...first });
      f.event({ type: "actor_move", ...second });
      const track = walked(f, start, end + 1000);
      expect(track.filter((p) => inside(p).length), `${into} at ${v} m/s`).toEqual([]);
      const last = f.cast.get(FEED.agent)!.actor.at(f.sec(end + 200));
      expect(Math.hypot(last.x - 45.38, last.y - 35.85), `${into} at ${v} m/s`).toBeLessThan(0.1);
      const late = new Feed(EPOCH);
      late.snapshot({ docks: [], actors: [{ actor: FEED.agent, robot: false, job_id: null, at: TO_ARCADE[TO_ARCADE.length - 1], walking: second, animation: null, title: null }] } as unknown as Pick<Snapshot, "docks" | "actors">);
      const joined = walked(late, at + 500, end + 1000);
      expect(Math.max(...joined.map((p) => offPath(p, rest)))).toBeLessThan(0.35);
      expect(joined.filter((p) => inside(p).length)).toEqual([]);
    }
  });
});

function remaining(path: Point[], k: number): Point[] {
  const lengths = path.slice(1).map((p, i) => Math.hypot(p.x - path[i].x, p.y - path[i].y));
  let left = lengths.reduce((a, b) => a + b, 0) * k;
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i]) {
      const a = path[i];
      const b = path[i + 1];
      return [{ x: a.x + ((b.x - a.x) * left) / lengths[i], y: a.y + ((b.y - a.y) * left) / lengths[i] }, ...path.slice(i + 1)];
    }
    left -= lengths[i];
  }
  return [path[path.length - 1]];
}
