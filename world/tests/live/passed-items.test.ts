import { describe, expect, it } from "vitest";

import type { Actor } from "../../src/anim/actor";
import { itemsBetween } from "../../src/live/scene";

const actor = (spans: [number, number, string, number, number][]) =>
  ({
    at: (t: number) => ({ items: spans.filter(([from, to]) => t >= from && t < to).map(([, , id, lit, lock]) => ({ id, lit, lock })) }),
  }) as unknown as Actor;

describe("the probe names the item states shown between two drawn frames", () => {
  it("a copy lit and locked for less than the gap between frames is still reported, lit and locked together", () => {
    const agent = actor([[10.3, 10.9, "orb_cabinet_1", 1, 1]]);
    expect(itemsBetween([["agent", agent]], 10, 12).orb_cabinet_1).toEqual([{ lit: true, lock: true }]);
  });

  it("lit and lock are only reported as a pair seen at the same moment", () => {
    const agent = actor([
      [1, 1.5, "orb_cabinet_1", 1, 0],
      [2, 2.5, "orb_cabinet_1", 0, 1],
    ]);
    const seen = itemsBetween([["agent", agent]], 0, 3).orb_cabinet_1;
    expect(seen).toContainEqual({ lit: true, lock: false });
    expect(seen).toContainEqual({ lit: false, lock: true });
    expect(seen).not.toContainEqual({ lit: true, lock: true });
  });

  it("server item states that came and went between frames are reported from the trail", () => {
    const trail = [
      { id: "hacker_station_1", lit: true, lock: true },
      { id: "hacker_station_1", lit: true, lock: false },
      { id: "hacker_station_1", lit: false, lock: false },
    ];
    expect(itemsBetween([], 0, 1, trail)).toEqual({ hacker_station_1: [{ lit: true, lock: true }, { lit: true, lock: false }] });
  });

  it("docked residents are never sampled, and dark copies are not listed", () => {
    const resident = actor([[0, 5, "robot_station_1", 1, 1]]);
    const agent = actor([[0, 5, "orb_cabinet_1", 0, 0]]);
    expect(itemsBetween([["dock:robot_bay_2", resident], ["agent", agent]], 0, 3)).toEqual({});
  });
});

describe("the probe keeps every item state each frame showed", () => {
  it("a lock one frame showed is still there after later frames, with its time, and the trail stays bounded", async () => {
    const { ITEM_TRAIL, noteItems } = await import("../../src/probe-kit");
    const hook: { itemTrail?: { t: number; id: string; lit: boolean; lock: boolean }[] } = {};
    noteItems(hook, 10, { hacker_station_1: [{ lit: false, lock: true }] }, { orb_cabinet_1: { lit: true, lock: false, queue: null } });
    noteItems(hook, 14, {}, { orb_cabinet_1: { lit: false, lock: false, queue: null } });
    expect(hook.itemTrail).toEqual([
      { t: 10, id: "hacker_station_1", lit: false, lock: true },
      { t: 10, id: "orb_cabinet_1", lit: true, lock: false },
    ]);
    for (let i = 0; i < ITEM_TRAIL; i++) noteItems(hook, 20 + i, {}, { orb_cabinet_1: { lit: true, lock: true, queue: null } });
    expect(hook.itemTrail).toHaveLength(ITEM_TRAIL);
    expect(hook.itemTrail!.at(-1)!.t).toBe(20 + ITEM_TRAIL - 1);
  });
});
