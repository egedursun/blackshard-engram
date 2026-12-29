import { describe, expect, it } from "vitest";
import { station } from "../../src/station/layout";
import { installKafe } from "./fixture";

const recipe = installKafe();

describe("the café in the station layout", () => {
  it("is in the generated station exactly as its recipe builds it", () => {
    const mine = station.items.filter((i) => i.room === "kafe" && i.id.startsWith("kafe_")).map((i) => i.id);
    expect(mine.sort()).toEqual(recipe.items.map((i) => i.id).sort());
    const venue = station.venues.find((v) => v.id === "kafe")!;
    expect(venue.sections.map((s) => [s.id, s.pending])).toEqual([
      ["kafe", false],
      ["restoran", false],
      ["bar", false],
    ]);
  });

  it("keeps every piece inside the café's part of the footprint", () => {
    const venue = station.venues.find((v) => v.id === "kafe")!;
    const inner = [venue.box[0] + 0.45, venue.box[1] + 0.45, venue.box[2] - 0.45, venue.box[3] - 0.45];
    for (const b of [...recipe.walls.map((w) => w.box), ...recipe.obstacles.map((o) => o.box), ...recipe.items.map((i) => i.box)]) {
      expect(b[0] >= inner[0] - 1e-6 && b[1] >= inner[1] - 1e-6 && b[2] <= inner[2] + 1e-6 && b[3] <= inner[3] + 1e-6, JSON.stringify(b)).toBe(true);
    }
  });

  it("keeps the café section near-square", () => {
    const s = recipe.sections.find((x) => x.id === "kafe")!.box;
    const w = s[2] - s[0];
    const d = s[3] - s[1];
    expect(Math.max(w, d) / Math.min(w, d)).toBeLessThan(1.3);
  });
});
