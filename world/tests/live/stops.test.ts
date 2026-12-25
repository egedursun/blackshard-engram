import { describe, expect, it } from "vitest";
import type { ActorFrame } from "../../src/anim/actor";
import { FEED } from "../../src/anim/feed";
import { move } from "../../src/anim/kits";
import { CRYO } from "../../src/anim/kits/private/cryo";
import { pathOf, WALK } from "../../src/anim/kits/kit";
import { spot, walkRoute } from "../../src/anim/spots";
import type { Point, ServerEvent } from "../../src/protocol";
import { snapshotOf, standingAgent, told, watch, type Arrival } from "./screen";

const S0 = 1_900_000_000_000;
const T = S0 + 1000;
const A = FEED.agent;
const POD = spot("cryo_pod_1");
const DESK = spot("hacker_station_4");
const FIRST = Math.round((CRYO.outEnter + CRYO.outLoop) * 1000);
const ms = (path: Point[]) => Math.round((pathOf(path).length / WALK) * 1000);

export const WAKE = { cuts: [600, 1500, 2300, 3200, 4500], late: [0, 160], told: 160, hold: 1000, think: 800, idle: { x: 8.3, y: 26.45 }, into: [1000, 1460] };

function waking(cut: number): Arrival[] {
  return [
    told(S0, [snapshotOf([{ ...standingAgent(POD.stand), animation: { actor: A, animation: "cryo_in", item: null, start: S0 - 3_600_000, first_cycle_ms: 0 } }])]),
    told(T, [
      { type: "animation_stop", actor: A, animation: "cryo_in", at: T, cut: false },
      { type: "animation_start", actor: A, animation: "cryo_out", item: null, start: T, first_cycle_ms: FIRST },
      { type: "animation_stop", actor: A, animation: "cryo_out", at: T + FIRST, cut: false },
    ]),
    told(T + cut, [{ type: "animation_stop", actor: A, animation: "cryo_out", at: T + cut, cut: true }]),
  ];
}

function turn(at: number, from: Point, late: number): Arrival {
  const path = walkRoute(from, DESK.stand);
  const events: ServerEvent[] = [
    { type: "animation_start", actor: A, animation: "think", item: null, start: at, first_cycle_ms: 4200 },
    { type: "actor_move", actor: A, path, start: at, duration_ms: WAKE.think + ms(path), hold_ms: WAKE.think, teleport: false },
  ];
  return told(at + late, events);
}

function thinkTravel(seen: ActorFrame[]): number {
  const on = seen.filter((f) => f.move === "think" && f.phase !== "done");
  return on.length ? Math.max(...on.map((f) => Math.hypot(f.x - on[0].x, f.y - on[0].y))) : 0;
}

describe("a turn right after waking, while cryo_out is cut or the first idle walk has begun", () => {
  for (const cut of WAKE.cuts)
    for (const late of WAKE.late) {
      it(`think and the desk walk told ${late} ms late with cryo_out cut ${cut} ms in: no snaps and think stays in place`, () => {
        const seen: ActorFrame[] = [];
        const stream = [...waking(cut), turn(T + cut, POD.stand, late)];
        expect(watch(stream, S0 + 20, T + cut + 25_000, A, (f) => seen.push(f))).toEqual([]);
        expect(thinkTravel(seen)).toBeLessThan(0.02);
      });
      for (const into of late === WAKE.told ? WAKE.into : [])
        it(`think told ${late} ms late ${into} ms into the first idle walk after cryo_out was cut ${cut} ms in: no snaps and think stays in place`, () => {
          const seen: ActorFrame[] = [];
          const idle = walkRoute(POD.stand, WAKE.idle);
          const walk: ServerEvent = { type: "actor_move", actor: A, path: idle, start: T + cut, duration_ms: WAKE.hold + ms(idle), hold_ms: WAKE.hold, teleport: false };
          const at = T + cut + WAKE.hold + into;
          const probe = watch([...waking(cut), told(T + cut, [walk])], S0 + 20, at, A, (f) => seen.push(f));
          expect(probe).toEqual([]);
          const here = seen[seen.length - 1];
          seen.length = 0;
          const stream = [...waking(cut), told(T + cut, [walk]), turn(at, { x: here.x, y: here.y }, late)];
          expect(watch(stream, S0 + 20, at + 25_000, A, (f) => seen.push(f))).toEqual([]);
          expect(thinkTravel(seen)).toBeLessThan(0.02);
        });
    }
});

export const CHESS_STOP = { item: "chess_table_1", corner: { x: 0.5, y: 22.2 }, to: { x: 4.8, y: 23.4 }, at: [0.25, 0.5, 0.75, 0.9], gaps: [2400, 2765, 4150] };

describe("chess stopped normally inside its enter, then the server's next walk from the corner it recorded", () => {
  const m = move("chess");
  const s = spot(CHESS_STOP.item);
  for (const k of CHESS_STOP.at)
    for (const gap of CHESS_STOP.gaps)
      it(`stopped at ${k} of the enter, walking ${gap} ms later: no snaps, pops or sliding feet`, () => {
        const stop = T + Math.round(m.enter * k * 1000);
        const route = walkRoute(CHESS_STOP.corner, CHESS_STOP.to);
        const stream: Arrival[] = [
          told(S0, [snapshotOf([standingAgent(s.stand)])]),
          told(T, [{ type: "animation_start", actor: A, animation: "chess", item: s.id, start: T, first_cycle_ms: 4500 }]),
          told(stop, [
            { type: "animation_stop", actor: A, animation: "chess", at: stop, cut: false },
            { type: "animation_start", actor: A, animation: "idle", item: null, start: stop, first_cycle_ms: 4800 },
          ]),
          told(stop + gap, [{ type: "actor_move", actor: A, path: route, start: stop + gap, duration_ms: ms(route), hold_ms: 0, teleport: false }]),
        ];
        expect(watch(stream, S0 + 20, stop + gap + ms(route) + 4000)).toEqual([]);
      });
});
