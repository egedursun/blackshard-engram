import "./fixture";
import { describe, expect, it } from "vitest";
import { surfaceAt } from "../../src/sfx/director";
import { STEPS } from "../../src/sfx/rules";
import { station } from "../../src/station/layout";
import { spot } from "../../src/anim/spots";

// Footsteps on the beach: soft steps on the sand, the splash of a bare foot in the pool's and the lagoon's water,
// and stone steps on the pool deck, never the house's tile on the sand.
describe("beach footsteps", () => {
  const v = station.venues.find((q) => q.id === "plaj")!;
  const local = (x: number, y: number) => ({ x: v.box[0] + x, y: v.box[1] + y });
  it("are sand on the sand, water in the water and stone on the deck", () => {
    const lounger = spot("plaj_lounger_1").stand;
    expect(surfaceAt(lounger.x, lounger.y)).toBe("sand");
    const towel = spot("plaj_towel_1").stand;
    expect(surfaceAt(towel.x, towel.y)).toBe("sand");
    const pool = local(14, 4);
    expect(surfaceAt(pool.x, pool.y)).toBe("water");
    const lagoon = local(4, 15);
    expect(surfaceAt(lagoon.x, lagoon.y)).toBe("water");
    const lane = spot("plaj_lane_1").stand;
    expect(surfaceAt(lane.x, lane.y)).toBe("tile");
    expect(STEPS.sand.length).toBeGreaterThan(0);
    expect(STEPS.water).toEqual(["water-step"]);
  });
});
