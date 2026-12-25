import { describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ move: 0, playAt: 0 }));

vi.mock("../src/anim/play", async (load) => {
  const real = await load<typeof import("../src/anim/play")>();
  return {
    ...real,
    playAt: (...a: Parameters<typeof real.playAt>) => {
      calls.playAt++;
      return real.playAt(...a);
    },
  };
});

vi.mock("../src/anim/moves", async (load) => {
  const real = await load<typeof import("../src/anim/moves")>();
  return {
    ...real,
    move: (id: string) => {
      calls.move++;
      return real.move(id);
    },
  };
});

import { Actor, FOLD, type ActorEvent } from "../src/anim/actor";
import { spot } from "../src/anim/spots";

const ROUND = 40;
const DESK = spot("hacker_station_2").stand;
const CUP = spot("coffee_machine_1").stand;

function round(r: number): ActorEvent[] {
  const t = r * ROUND;
  return [
    { type: "actor_move", start: t, duration: 3, path: [CUP, DESK] },
    { type: "animation_start", start: t + 3, animation: "web_search", item: "hacker_station_2" },
    { type: "animation_stop", at: t + 13, animation: "web_search" },
    { type: "animation_start", start: t + 15, animation: "think", item: null },
    { type: "animation_stop", at: t + 18, animation: "think" },
    { type: "actor_move", start: t + 19, duration: 3, path: [DESK, CUP] },
    { type: "animation_start", start: t + 22, animation: "coffee", item: "coffee_machine_1" },
    { type: "animation_stop", at: t + 32, animation: "coffee" },
  ];
}

function chatted(rounds: number): Actor {
  const a = new Actor({ start: { x: CUP.x, y: CUP.y, heading: 0 } });
  for (let r = 0; r < rounds; r++) for (const e of round(r)) a.push(e);
  return a;
}

function fresh(events: readonly ActorEvent[]): Actor {
  const a = new Actor({ start: { x: CUP.x, y: CUP.y, heading: 0 } });
  for (const e of events) a.push(e);
  return a;
}

function perFrame(rounds: number): { move: number; playAt: number } {
  const a = chatted(rounds);
  const end = rounds * ROUND + 5;
  a.at(end);
  calls.move = 0;
  calls.playAt = 0;
  for (let k = 1; k <= 10; k++) a.at(end + k / 60);
  return { move: calls.move / 10, playAt: calls.playAt / 10 };
}

describe("an actor folds its finished history behind a checkpoint", () => {
  it("does the same work per frame after 150 and after 600 chats", () => {
    const short = perFrame(150);
    const long = perFrame(600);
    expect(short.move).toBeGreaterThan(0);
    expect(long).toEqual(short);
    expect(short.move).toBeLessThan(round(0).length * 3);
  });

  it("folds most of a long session and keeps the recent events open", () => {
    const a = chatted(200);
    a.at(200 * ROUND + 5);
    expect(a.folded()).toBeGreaterThan(a.list().length - round(0).length * 3);
    expect(a.folded()).toBeLessThan(a.list().length);
  });

  it("plays every frame exactly as an actor that never folded, frame by frame through a live session", () => {
    const rounds = 6;
    const live = new Actor({ start: { x: CUP.x, y: CUP.y, heading: 0 } });
    const all = Array.from({ length: rounds }, (_, r) => round(r)).flat();
    const diffs: string[] = [];
    let pushed = 0;
    for (let t = 0; t < rounds * ROUND + 10; t += 0.25) {
      while (pushed < rounds && pushed * ROUND - 1 <= t) for (const e of round(pushed++)) live.push(e);
      const f = live.at(t);
      if (Math.round(t * 4) % 13 !== 0) continue;
      const want = fresh(all.slice(0, pushed * round(0).length)).at(t);
      try {
        expect(f).toEqual(want);
      } catch {
        diffs.push(`t ${t}`);
      }
    }
    expect(live.folded()).toBeGreaterThan(FOLD.batch);
    expect(diffs).toEqual([]);
  });

  it("drops the checkpoint when a late event lands before it, and still plays it", () => {
    const a = chatted(5);
    a.at(5 * ROUND + 5);
    expect(a.folded()).toBeGreaterThan(0);
    const late: ActorEvent = { type: "animation_start", start: 41, animation: "think", item: null };
    a.push(late);
    expect(a.folded()).toBe(0);
    const ref = fresh([...chatted(5).list(), late]);
    for (const t of [42, 100, 5 * ROUND + 5]) expect(a.at(t)).toEqual(ref.at(t));
  });

  it("answers an earlier time from the full history", () => {
    const a = chatted(5);
    a.at(5 * ROUND + 5);
    const ref = chatted(5);
    for (const t of [4, 50, 95]) expect(a.at(t)).toEqual(ref.at(t));
  });
});
