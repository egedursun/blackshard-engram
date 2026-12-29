import { describe, expect, it } from "vitest";
import { Feed, FEED } from "../../src/anim/feed";
import { BAYS } from "../../src/anim/bays";
import { stationBrief } from "../../src/station";
import { registerStation, stationLoaded } from "../../src/station/registry";
import { station } from "../../src/station/layout";
import type { Snapshot } from "../../src/protocol";

const EPOCH = 1_000_000;

// The screen loads the station right after the house is first drawn. A café order that is already running when
// the screen opens names a café table before that: the feed holds the engram's events until the station is in
// and then plays them in order, instead of starting the move without its table.
describe("a café move told before the station has loaded", () => {
  it("waits for the station and then plays at its café table", () => {
    expect(stationLoaded()).toBe(false);
    const table = station.items.find((i) => i.id === "kafe_table_6")!;
    const f = new Feed(EPOCH);
    f.snapshot({
      docks: BAYS.map((id, index) => ({ dock: id, index, light: "docked", occupied: true, robots: [], moves: [] })),
      actors: [{ actor: FEED.agent, robot: false, job_id: null, at: { x: table.stand[0], y: table.stand[1] }, walking: null, animation: null, title: null }],
    } as unknown as Snapshot);
    f.event({ type: "animation_start", actor: FEED.agent, animation: "kafe_eat.ramen", item: table.id, start: EPOCH + 1000, first_cycle_ms: 0 } as never);
    const c = f.cast.get(FEED.agent)!;
    expect(c.actor.at(3).move, "nothing plays without the table").not.toBe("kafe_eat.ramen");
    registerStation(stationBrief());
    const now = c.actor.at(3);
    expect(now.move).toBe("kafe_eat.ramen");
    expect(now.items.map((i) => i.id)).toContain(table.id);
  });
});
