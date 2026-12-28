import { describe, expect, it } from "vitest";
import { Actor } from "../../src/anim/actor";
import { FEED } from "../../src/anim/feed";
import { pathOf, WALK } from "../../src/anim/kits/kit";
import { spot, walkRoute } from "../../src/anim/spots";
import type { Point, ServerEvent } from "../../src/protocol";
import { actorProblems } from "../anim/snap";
import { rule } from "../rules";
import { snapshotOf, standingAgent, told, watch, type Arrival } from "./screen";

const S0 = 1_900_000_000_000;
const HOLD = 800;
const SHARP: [number, number] = [60, 100];
const SPEEDS = [WALK, 2.5, 3, 3.5, 4];
const REPLANNED = [WALK, 2.5, 3];
const LATE = [0, 400, 1000];
const AWAY = 1500;

type Route = { name: string; from: string; idle: string; to: string };

const ROUTES: Route[] = [
  { name: "bedroom east door, north up the corridor", from: "cryo_pod_1", idle: "orb_cabinet_1", to: "hacker_station_4" },
  { name: "bedroom east door, across the corridor into the bathroom", from: "cryo_pod_1", idle: "orb_cabinet_1", to: "washbasin_1" },
  { name: "bedroom east door, round the music room door", from: "cryo_pod_1", idle: "editing_desk_1", to: "piano_1" },
  { name: "command room side door, across the corridor into the workshop", from: "hacker_station_1", idle: "mail_tube_1", to: "typewriter_1" },
  { name: "robot room top door, into the workshop", from: "robot_station_1", idle: "scan_cabin_1", to: "typewriter_1" },
];

function ms(path: Point[], v: number): number {
  const metres = pathOf(path).length;
  const ramp = rule("WALK_RAMP_MS") / 1000;
  const seconds = metres < v * ramp ? 2 * Math.sqrt((metres * ramp) / v) : metres / v + ramp;
  return Math.max(Math.ceil(seconds * 1000), rule("WALK_MIN_MS"));
}

function turns(path: Point[]): number[] {
  const out: number[] = [];
  for (let i = 1; i + 1 < path.length; i++) {
    const a = Math.atan2(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
    const b = Math.atan2(path[i + 1].x - path[i].x, path[i + 1].y - path[i].y);
    if (Math.hypot(path[i + 1].x - path[i].x, path[i + 1].y - path[i].y) < 0.3) continue;
    out.push((Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))) * 180) / Math.PI);
  }
  return out;
}

function chat(r: Route, v: number, late: number) {
  const A = spot(r.from).stand;
  const idle = walkRoute(A, spot(r.idle).stand);
  const desk = spot(r.to);
  const W0 = S0 + 1000;
  const C = W0 + AWAY;
  const there = new Actor({ start: { x: A.x, y: A.y, heading: 0 } });
  there.push({ type: "actor_move", start: (W0 - S0) / 1000, duration: ms(idle, v) / 1000, path: idle });
  const at = there.frameAt((C - S0) / 1000);
  const path = walkRoute({ x: at.x, y: at.y }, desk.stand);
  const M = C + 5;
  const E = M + HOLD + ms(path, v);
  const a = FEED.agent;
  const start = (animation: string, s: number, item: string | null = null, first = 0): ServerEvent => ({ type: "animation_start", actor: a, animation, item, start: s, first_cycle_ms: first });
  const stream: Arrival[] = [
    told(S0, [snapshotOf([standingAgent(A)])]),
    told(W0, [{ type: "actor_move", actor: a, path: idle, start: W0, duration_ms: ms(idle, v), hold_ms: 0, teleport: false }]),
    told(C + late, [start("think", C, null, 4200), { type: "actor_move", actor: a, path, start: M, duration_ms: HOLD + ms(path, v), hold_ms: HOLD, teleport: false }]),
    told(E, [{ type: "animation_stop", actor: a, animation: "think", at: E, cut: false }]),
  ];
  return { stream, path, end: E + 1500, stand: desk.stand, E };
}

describe("sharp turns at the corridor doors of the house plan", () => {
  for (const r of ROUTES)
    it(`${r.name}: the route turns ${SHARP[0]}° to ${SHARP[1]}° at least once`, () => {
      const route = walkRoute(spot(r.from).stand, spot(r.to).stand);
      expect(turns(route).some((d) => d >= SHARP[0] && d <= SHARP[1]), JSON.stringify(turns(route).map(Math.round))).toBe(true);
    });

  for (const r of ROUTES)
    for (const v of SPEEDS)
      it(`${r.name} at ${v} m/s, walked as timed: no limb or root jumps`, () => {
        const route = walkRoute(spot(r.from).stand, spot(r.to).stand);
        const actor = new Actor({ start: { ...route[0], heading: Math.atan2(route[1].x - route[0].x, route[1].y - route[0].y) } });
        const seconds = ms(route, v) / 1000;
        actor.push({ type: "actor_move", start: 0.3, duration: seconds, path: route });
        const found = actorProblems(actor, 0.3 + seconds + 1);
        expect(found, found.join(" | ")).toEqual([]);
      });

  for (const r of ROUTES)
    for (const v of REPLANNED)
      for (const late of LATE)
        it(`${r.name} at ${v} m/s, re-planned from an idle walk and told ${late} ms late: no limb jumps, on the stand on time`, () => {
          const c = chat(r, v, late);
          const seen: { at: number; x: number; y: number }[] = [];
          const found = watch(c.stream, S0 + 500, c.end, FEED.agent, (f, at) => seen.push({ at, x: f.x, y: f.y }));
          expect(found, found.join(" | ")).toEqual([]);
          const arrived = seen.find((x) => x.at >= c.E)!;
          expect(Math.hypot(arrived.x - c.stand.x, arrived.y - c.stand.y)).toBeLessThan(0.35);
        });
});

function along(path: Point[], d: number): { at: Point; rest: Point[] } {
  let left = d;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i];
    const b = path[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (left <= len && len > 0) {
      const at = { x: a.x + ((b.x - a.x) * left) / len, y: a.y + ((b.y - a.y) * left) / len };
      return { at, rest: [at, ...path.slice(left >= len - 1e-6 ? i + 2 : i + 1)] };
    }
    left -= len;
  }
  const end = path[path.length - 1];
  return { at: end, rest: [end] };
}

const PACED: [number, number][] = [
  [WALK, 3.5],
  [WALK, 0.5],
  [3, 1.2],
  [1, 3],
  [0.5, 2.5],
  [3, 4],
];
const INTO = [0.3, 0.55, 0.8];
const TOLD = [0, 120, 400];

function paced(r: Route, from: number, to: number, into: number, late: number, robot = false) {
  const route = walkRoute(spot(r.from).stand, spot(r.to).stand);
  const W0 = S0 + 1000;
  const first = ms(route, from);
  const R = W0 + Math.round(first * into);
  const { rest } = along(route, (pathOf(route).length * (R - W0)) / first);
  const second = ms(rest, to);
  const a = robot ? `${FEED.robotPrefix}r1` : FEED.agent;
  const stream: Arrival[] = [
    told(S0, [snapshotOf([{ ...standingAgent(route[0]), actor: a, robot }])]),
    told(W0, [{ type: "actor_move", actor: a, path: route, start: W0, duration_ms: first, hold_ms: 0, teleport: false }]),
    told(R + late, [{ type: "actor_move", actor: a, path: rest, start: R, duration_ms: second, hold_ms: 0, teleport: false }]),
  ];
  return { stream, actor: a, stand: route[route.length - 1], E: R + second };
}

describe("a walk the server retimed mid-stride after the walk speed changed", () => {
  for (const r of ROUTES)
    for (const [from, to] of PACED)
      for (const into of INTO)
        for (const late of TOLD)
          it(`${r.name}: ${from} to ${to} m/s ${Math.round(into * 100)}% in, told ${late} ms late: no limb or root jumps, on the stand on time`, () => {
            const c = paced(r, from, to, into, late);
            const seen: { at: number; x: number; y: number }[] = [];
            const found = watch(c.stream, S0 + 500, c.E + 1500, c.actor, (f, at) => seen.push({ at, x: f.x, y: f.y }));
            expect(found, found.join(" | ")).toEqual([]);
            const arrived = seen.find((x) => x.at >= c.E)!;
            expect(Math.hypot(arrived.x - c.stand.x, arrived.y - c.stand.y)).toBeLessThan(0.35);
          });

  for (const [from, to] of PACED)
    it(`a robot through the robot room door at ${from} then ${to} m/s: no limb or root jumps, on the stand on time`, () => {
      const c = paced(ROUTES[4], from, to, 0.55, 0, true);
      const seen: { at: number; x: number; y: number }[] = [];
      const found = watch(c.stream, S0 + 500, c.E + 1500, c.actor, (f, at) => seen.push({ at, x: f.x, y: f.y }));
      expect(found, found.join(" | ")).toEqual([]);
      const arrived = seen.find((x) => x.at >= c.E)!;
      expect(Math.hypot(arrived.x - c.stand.x, arrived.y - c.stand.y)).toBeLessThan(0.35);
    });
});
