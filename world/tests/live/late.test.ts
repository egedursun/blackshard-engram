import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Actor, type ActorFrame } from "../../src/anim/actor";
import { FEED } from "../../src/anim/feed";
import { pathOf, WALK } from "../../src/anim/kits/kit";
import { spot, walkRoute } from "../../src/anim/spots";
import type { Point, ServerEvent } from "../../src/protocol";
import { snapshotOf, standingAgent, told, watch, type Arrival } from "./screen";

const S0 = 1_900_000_000_000;
const A: Point = spot("cryo_pod_1").stand;
const B: Point = spot("orb_cabinet_1").stand;
const desk = spot("hacker_station_4");
const HOLD = 800;
const TOOL = 6200;

const ms = (path: Point[], v = WALK) => Math.round((pathOf(path).length / v) * 1000);
const near = (f: ActorFrame, p: Point, d: number) => Math.hypot(f.x - p.x, f.y - p.y) < d;

function chat(think: number, follow: number, v = WALK) {
  const idle = walkRoute(A, B);
  const W0 = S0 + 1000;
  const C = W0 + 1500;
  const there = new Actor({ start: { x: A.x, y: A.y, heading: 0 } });
  there.push({ type: "actor_move", start: (W0 - S0) / 1000, duration: ms(idle, v) / 1000, path: idle });
  const at = there.frameAt((C - S0) / 1000);
  const path = walkRoute({ x: at.x, y: at.y }, desk.stand);
  const M = C + 5;
  const E = M + HOLD + ms(path, v);
  const a = FEED.agent;
  const start = (animation: string, s: number, item: string | null = null, first = 0): ServerEvent => ({ type: "animation_start", actor: a, animation, item, start: s, first_cycle_ms: first });
  const stop = (animation: string, s: number): ServerEvent => ({ type: "animation_stop", actor: a, animation, at: s, cut: false });
  const move: ServerEvent = { type: "actor_move", actor: a, path, start: M, duration_ms: HOLD + ms(path, v), hold_ms: HOLD, teleport: false };
  const stream: Arrival[] = [
    told(S0, [snapshotOf([standingAgent(A)])]),
    told(W0, [{ type: "actor_move", actor: a, path: idle, start: W0, duration_ms: ms(idle, v), hold_ms: 0, teleport: false }]),
    ...(think === follow ? [told(C + think, [start("think", C, null, 4200), move])] : [told(C + think, [start("think", C, null, 4200)]), told(M + follow, [move])]),
    told(E, [stop("think", E), start("web_search", E, desk.id, TOOL)]),
    told(E + 2, [stop("web_search", E + TOOL), start("idle", E + TOOL)]),
  ];
  return { stream, C, M, E, end: E + TOOL + 2500, told: Math.max(C + think, M + follow) };
}

const CASES: [number, number][] = [
  [0, 120],
  [0, 400],
  [0, 1000],
  [120, 120],
  [210, 205],
  [400, 400],
  [1000, 1000],
];

export const FASTER = [2.5];

describe("a chat told late during an idle walk blends from the pose on screen", () => {
  for (const v of [WALK, ...FASTER])
  for (const [think, follow] of CASES)
    it(`${v === WALK ? "" : `at ${v} m/s, `}think told ${think} ms and its walk ${follow} ms late: no snaps, the hold, then the desk on time`, () => {
      const c = chat(think, follow, v);
      const seen: { at: number; f: ActorFrame }[] = [];
      const problems = watch(c.stream, S0 + 500, c.end, FEED.agent, (f, at) => seen.push({ at, f }));
      expect(problems).toEqual([]);
      const still = seen.filter((x) => x.at > c.told + 400 && x.at < c.M + HOLD - 20);
      for (const x of still) expect(near(x.f, still[0].f, 0.03), `moved during the hold at ${x.at - c.M} ms`).toBe(true);
      const arrived = seen.find((x) => x.at >= c.E - 20)!;
      expect(Math.hypot(arrived.f.x - desk.stand.x, arrived.f.y - desk.stand.y), `${arrived.f.phase}/${arrived.f.move} at ${arrived.f.x.toFixed(2)},${arrived.f.y.toFixed(2)}`).toBeLessThan(0.35);
      expect(seen.find((x) => x.at >= c.E + 1500)!.f.move).toBe("web_search");
    });
});

const REPLANS: { gap: number; late: number; to: Point }[] = [1100, 1200, 1300].flatMap((gap) =>
  [spot("orb_cabinet_2").stand, spot("hacker_station_1").stand, spot("sofa_1").stand].flatMap((to) => [0, 60, 400].map((late) => ({ gap, late, to }))),
);

describe("an idle walk re-planned by the server 1.1 to 1.3 s in, told on time or late", () => {
  for (const r of REPLANS)
    it(`re-planned ${r.gap} ms in toward ${r.to.x},${r.to.y}, told ${r.late} ms late: no snaps, pops or sliding feet, on time at the end`, () => {
      const idle = walkRoute(A, B);
      const W0 = S0 + 1000;
      const R = W0 + r.gap;
      const there = new Actor({ start: { x: A.x, y: A.y, heading: 0 } });
      there.push({ type: "actor_move", start: (W0 - S0) / 1000, duration: ms(idle) / 1000, path: idle });
      const at = there.frameAt((R - S0) / 1000);
      const path = walkRoute({ x: at.x, y: at.y }, r.to);
      const facing = Math.atan2(idle[idle.length - 1].x - idle[idle.length - 2].x, idle[idle.length - 1].y - idle[idle.length - 2].y);
      const turn = Math.abs(Math.atan2(Math.sin(Math.atan2(path[1].x - path[0].x, path[1].y - path[0].y) - facing), Math.cos(Math.atan2(path[1].x - path[0].x, path[1].y - path[0].y) - facing)));
      const extra = turn > (90 * Math.PI) / 180 ? 600 : 0;
      const a = FEED.agent;
      const stream: Arrival[] = [
        told(S0, [snapshotOf([standingAgent(A)])]),
        told(W0, [{ type: "actor_move", actor: a, path: idle, start: W0, duration_ms: ms(idle), hold_ms: 0, teleport: false }]),
        told(R + r.late, [{ type: "actor_move", actor: a, path, start: R, duration_ms: ms(path) + extra, hold_ms: 0, teleport: false }]),
      ];
      const E = R + ms(path) + extra;
      const seen: { at: number; f: ActorFrame }[] = [];
      expect(watch(stream, S0 + 500, E + 1500, FEED.agent, (f, t) => seen.push({ at: t, f }))).toEqual([]);
      const end = seen.find((x) => x.at >= E + 200)!.f;
      expect(Math.hypot(end.x - r.to.x, end.y - r.to.y)).toBeLessThan(0.1);
    });
});

const SPED: { gap: number; late: number; v: number }[] = [1100, 1300].flatMap((gap) => [0.8, 3].flatMap((v) => [0, 60, 400].map((late) => ({ gap, late, v }))));

describe("an idle walk retimed by the server after the walk speed changed, told on time or late", () => {
  for (const r of SPED)
    it(`retimed ${r.gap} ms in to ${r.v} m/s, told ${r.late} ms late: no snaps, pops or sliding feet, at the end on time`, () => {
      const idle = walkRoute(A, desk.stand);
      const W0 = S0 + 1000;
      const R = W0 + r.gap;
      const metres = pathOf(idle).length;
      let left = (metres * r.gap) / ms(idle);
      let rest: Point[] = [idle[idle.length - 1]];
      for (let i = 0; i + 1 < idle.length; i++) {
        const d = Math.hypot(idle[i + 1].x - idle[i].x, idle[i + 1].y - idle[i].y);
        if (left <= d) {
          rest = [{ x: idle[i].x + ((idle[i + 1].x - idle[i].x) * left) / d, y: idle[i].y + ((idle[i + 1].y - idle[i].y) * left) / d }, ...idle.slice(i + 1)];
          break;
        }
        left -= d;
      }
      const duration = Math.ceil((pathOf(rest).length / r.v + 0.5) * 1000);
      const a = FEED.agent;
      const stream: Arrival[] = [
        told(S0, [snapshotOf([standingAgent(A)])]),
        told(W0, [{ type: "actor_move", actor: a, path: idle, start: W0, duration_ms: ms(idle), hold_ms: 0, teleport: false }]),
        told(R + r.late, [{ type: "actor_move", actor: a, path: rest, start: R, duration_ms: duration, hold_ms: 0, teleport: false }]),
      ];
      const E = R + duration;
      const seen: { at: number; f: ActorFrame }[] = [];
      expect(watch(stream, S0 + 500, E + 1500, FEED.agent, (f, t) => seen.push({ at: t, f }))).toEqual([]);
      const end = seen.find((x) => x.at >= E + 200)!.f;
      expect(Math.hypot(end.x - desk.stand.x, end.y - desk.stand.y)).toBeLessThan(0.1);
    });
});

describe("a chat walk retimed while the engram still finishes its think, before it steps off", () => {
  for (const [into, v] of [[300, 3], [600, 0.8]] as const)
    for (const late of [0, 120])
      it(`retimed ${into} ms into the hold to ${v} m/s, told ${late} ms late: no snaps, the rest of the hold, then the desk on time`, () => {
        const c = chat(0, 0);
        const move = c.stream[2].batch.map((b) => b.event).find((e) => e.type === "actor_move")!;
        if (move.type !== "actor_move") throw new Error("a walk");
        const R = c.M + into;
        const duration = HOLD - into + Math.ceil((pathOf(move.path).length / v + 0.5) * 1000);
        const E = R + duration;
        const a = FEED.agent;
        const stream: Arrival[] = [
          ...c.stream.slice(0, 3),
          told(R + late, [{ type: "actor_move", actor: a, path: move.path, start: R, duration_ms: duration, hold_ms: HOLD - into, teleport: false }]),
          told(E, [{ type: "animation_stop", actor: a, animation: "think", at: E, cut: false }]),
        ];
        const seen: { at: number; f: ActorFrame }[] = [];
        expect(watch(stream, S0 + 500, E + 1500, FEED.agent, (f, t) => seen.push({ at: t, f }))).toEqual([]);
        const still = seen.filter((x) => x.at > R + late + 400 && x.at < c.M + HOLD - 20);
        for (const x of still) expect(near(x.f, still[0].f, 0.03), `moved during the hold at ${x.at - c.M} ms`).toBe(true);
        const end = seen.find((x) => x.at >= E + 200)!.f;
        expect(Math.hypot(end.x - desk.stand.x, end.y - desk.stand.y)).toBeLessThan(0.1);
      });
});

const RECORDED = [
  ["screen-chat-mid-walk.json", "a chat during an idle walk, its think and walk told 210 ms late"],
  ["screen-wake-and-room.json", "a chat while stepping out of the pod told 149 ms late, then two room tools at one table"],
  ["screen-stop-before-walk.json", "a chat whose walk was told 1.5 s late, stopped by the person before the walk began"],
] as const;

describe("streams recorded on a live screen at production pace, replayed at their arrival times", () => {
  for (const [file, name] of RECORDED)
    it(`${name}: no snaps, pops or sliding feet`, () => {
      const stream = JSON.parse(readFileSync(join(__dirname, "fixtures", file), "utf8")) as Arrival[];
      const times = stream.flatMap((a) => a.batch.map((e) => e.server_time));
      expect(watch(stream, stream[0].now + 20, Math.max(...times) + 12_000)).toEqual([]);
    });
});
