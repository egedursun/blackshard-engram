import { describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ playAt: 0 }));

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

import { Actor } from "../src/anim/actor";

const ROUND = 40;

function worked(rounds: number): { actor: Actor; end: number } {
  const actor = new Actor({ start: { x: 20, y: 4, heading: 0 } });
  for (let r = 0; r < rounds; r++) {
    const t = r * ROUND;
    actor.push({ type: "animation_start", start: t, animation: "web_search", item: "hacker_station_2" });
    actor.push({ type: "animation_stop", at: t + 10, animation: "web_search" });
    actor.push({ type: "animation_start", start: t + 15, animation: "coffee", item: "coffee_machine_1" });
    actor.push({ type: "animation_stop", at: t + 25, animation: "coffee" });
  }
  return { actor, end: rounds * ROUND };
}

function playsPerFrame(rounds: number): number {
  const { actor, end } = worked(rounds);
  actor.at(end + 5);
  calls.playAt = 0;
  for (let k = 0; k < 10; k++) actor.at(end + 5 + k / 60);
  return calls.playAt / 10;
}

describe("a frame's cost does not grow with the work the agent has already finished", () => {
  it("evaluates only the plays that can still light an item, after a short or a long session", () => {
    const short = playsPerFrame(3);
    const long = playsPerFrame(120);
    expect(short).toBeGreaterThan(0);
    expect(long).toBe(short);
  });

  it("still lights the items of plays that just ended, and only the last one long after", () => {
    const { actor, end } = worked(4);
    expect(actor.at(end - ROUND + 11).items.map((i) => i.id)).toContain("hacker_station_2");
    expect(actor.at(end + 30).items.map((i) => i.id)).toEqual(["coffee_machine_1"]);
  });
});
