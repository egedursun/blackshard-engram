import { describe, expect, it } from "vitest";
import { doorPassers, doorwayActors } from "../../src/scene/doorway";
import { station } from "../../src/station/layout";
import { parkScene } from "../../src/station/park";
import { useStation } from "../station-setup";

// Every door opens for the engram and the robots (scene/doorway.ts). The park has no door leaves: its gate is an open
// frame and its kiosk an open counter the buffet robot never leaves. Its robots still pass through doors like the
// house's, so a door added later opens for them.
describe("the park's doors", () => {
  useStation();

  it("has no door leaves: an open gate frame, an open kiosk counter", () => {
    const park = station.venues.find((v) => v.id === "park")!;
    const features = (station as unknown as { features?: { kind: string; venue?: string }[] }).features ?? [];
    expect(features.filter((f) => f.venue === "park" && f.kind === "door")).toEqual([]);
    expect(station.walls.filter((w) => w.venue === "park" && w.kind === "building")).toEqual([]);
    expect(park.gates.length).toBe(1);
  });

  it("puts its robots among the door passers", () => {
    const park = station.venues.find((v) => v.id === "park")!;
    const layer = parkScene(park, { reducedMotion: true });
    layer.update?.(0, 0, []);
    expect(doorPassers()).toContain("park");
    const robots = layer.roots?.() ?? [];
    expect(robots.length).toBeGreaterThan(0);
    const passing = doorwayActors([]);
    for (const r of robots) expect(passing.some((p) => Math.abs(p.x - r.x) < 1e-9 && Math.abs(p.y - r.y) < 1e-9), r.id).toBe(true);
  });
});
