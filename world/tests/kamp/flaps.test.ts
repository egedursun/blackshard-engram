import { describe, expect, it } from "vitest";
import { installKamp } from "./fixture";

installKamp();

const { station } = await import("../../src/station/layout");
const { kampScene } = await import("../../src/station/kamp/index");
const { FLAP } = await import("../../src/station/kamp/flaps");
const { doorwayActors, passThroughDoors } = await import("../../src/scene/doorway");

// The tents' door flaps are doors: each rolls up for whoever comes to its door, the engram or anything registered to
// pass through doors (scene/doorway.ts, the house's rule; main.ts hands the station the doorway actors), and rolls down
// when they have gone. Nobody near: every flap stays shut.
describe("the tent door flaps", () => {
  const venue = station.venues.find((v) => v.id === "kamp")!;
  const settle = (layer: ReturnType<typeof kampScene>, actors: { x: number; y: number }[], seconds = 3) => {
    for (let t = 0; t < seconds; t += 1 / 30) layer.update!(t, 1 / 30, doorwayActors(actors));
  };

  it("has a flap on every tent, hanging to the floor while shut, laid in the camp's one matte mesh", () => {
    const layer = kampScene(venue);
    const tents = station.items.filter((i) => i.room === "kamp" && i.item === "kamp_tent");
    expect(layer.flaps.doors.length).toBe(tents.length);
    for (let i = 0; i < tents.length; i++) expect(layer.flaps.hem(i)).toBeLessThan(0.15);
    const meshes: string[] = [];
    layer.group.traverse((o) => {
      // The ghost copies (drawn only while a tent's shell is ghosted: tests/kamp/tent-ghost.test.ts) are hidden.
      if ((o as { isMesh?: boolean }).isMesh && /flap/.test(o.name) && o.visible) meshes.push(o.name);
    });
    expect(meshes, "no flap draws on its own").toEqual([]);
  });

  it("rolls the flap's cloth up in the mesh as it opens", () => {
    const layer = kampScene(venue);
    const d = layer.flaps.doors[0];
    const shut = layer.flaps.hem(0);
    settle(layer, [{ x: d.at.x, y: d.at.y + 0.4 }]);
    expect(layer.flaps.hem(0)).toBeGreaterThan(shut + 1);
    settle(layer, []);
    expect(layer.flaps.hem(0)).toBeCloseTo(shut, 5);
  });

  it("stays shut with nobody near, and with someone just out of reach", () => {
    const layer = kampScene(venue);
    settle(layer, []);
    expect(layer.flaps.open().every((k) => k === 0)).toBe(true);
    const d = layer.flaps.doors[0];
    settle(layer, [{ x: d.at.x + FLAP.trigger + 0.3, y: d.at.y }]);
    expect(layer.flaps.open().every((k) => k === 0)).toBe(true);
    expect(layer.moving!(() => true)).toBe(false);
  });

  it("rolls up for the engram at a door, only that tent's, eased, and down again when it has gone", () => {
    const layer = kampScene(venue);
    const d = layer.flaps.doors[0];
    const at = [{ x: d.at.x, y: d.at.y + 0.4 }];
    layer.update!(0, 1 / 30, doorwayActors(at));
    const first = layer.flaps.open()[0];
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(0.5);
    settle(layer, at);
    const open = layer.flaps.open();
    expect(open[0]).toBe(1);
    expect(open.slice(1).every((k) => k === 0)).toBe(true);
    settle(layer, []);
    expect(layer.flaps.open()[0]).toBe(0);
  });

  it("rolls up for a registered passer (anything that goes through doors)", () => {
    const layer = kampScene(venue);
    const d = layer.flaps.doors[layer.flaps.doors.length - 1];
    const stop = passThroughDoors("test.passer", () => [{ x: d.at.x, y: d.at.y + 0.3 }]);
    try {
      settle(layer, []);
      expect(layer.flaps.open()[layer.flaps.doors.length - 1]).toBe(1);
    } finally {
      stop();
    }
    settle(layer, []);
    expect(layer.flaps.open().every((k) => k === 0)).toBe(true);
  });
});
