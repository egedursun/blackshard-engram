import { describe, expect, it } from "vitest";
import { angleLerp, headingOf, makePath, pointAt, sample, walkSeconds } from "../src/anim/path";
import { WALK_SPEED, route, typewriter } from "../src/layout";

describe("walk path", () => {
  const path = makePath([
    { x: 0, y: 0 },
    { x: 3, y: 0 },
    { x: 3, y: 4 },
  ]);

  it("measures the polyline length", () => {
    expect(path.length).toBeCloseTo(7, 9);
    expect(path.cumulative).toEqual([0, 3, 7]);
  });

  it("finds points along the segments and clamps at both ends", () => {
    expect(pointAt(path, 1.5)).toEqual({ x: 1.5, y: 0 });
    expect(pointAt(path, 5)).toEqual({ x: 3, y: 2 });
    expect(pointAt(path, -1)).toEqual({ x: 0, y: 0 });
    expect(pointAt(path, 99)).toEqual({ x: 3, y: 4 });
  });

  it("faces along the direction of travel", () => {
    expect(sample(path, 1).heading).toBeCloseTo(headingOf(1, 0), 6);
    expect(sample(path, 6).heading).toBeCloseTo(headingOf(0, 1), 6);
    expect(sample(path, path.length).heading).toBeCloseTo(headingOf(0, 1), 6);
  });

  it("turns smoothly around corners", () => {
    const before = sample(path, 2.9).heading;
    const at = sample(path, 3).heading;
    const after = sample(path, 3.1).heading;
    expect(at).toBeGreaterThan(Math.min(before, after) - 1e-9);
    expect(at).toBeLessThan(Math.max(before, after) + 1e-9);
  });

  it("takes length divided by speed", () => {
    expect(walkSeconds(path, 2)).toBeCloseTo(3.5, 9);
  });

  it("walks the workshop route from the start to the typewriter stand at 2 m/s", () => {
    const r = makePath(route);
    expect(WALK_SPEED).toBe(2);
    expect(route[route.length - 1]).toEqual(typewriter.stand);
    expect(r.length).toBeGreaterThan(3);
    expect(r.length).toBeLessThan(8);
    expect(walkSeconds(r, WALK_SPEED)).toBeCloseTo(r.length / 2, 9);
  });

  it("interpolates angles the short way round", () => {
    expect(angleLerp(Math.PI - 0.1, -Math.PI + 0.1, 0.5)).toBeCloseTo(Math.PI, 6);
    expect(angleLerp(0, Math.PI / 2, 0.5)).toBeCloseTo(Math.PI / 4, 9);
  });

  it("rejects a path with a single point", () => {
    expect(() => makePath([{ x: 0, y: 0 }])).toThrow();
  });
});
