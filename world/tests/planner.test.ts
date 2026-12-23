import { describe, expect, it } from "vitest";
import { clearance, findPath, lineClear, makeGrid, pathLength } from "../src/anim/planner";
import type { Box } from "../src/house";

describe("grid path planner", () => {
  const wall: Box = [2, 0, 2.2, 3];
  const grid = makeGrid([0, 0, 5, 5], [wall], 0.3, 0.1);

  it("goes around a wall and keeps the actor radius", () => {
    const p = findPath(grid, { x: 1, y: 1 }, { x: 4, y: 1 })!;
    expect(p).not.toBeNull();
    expect(p[0]).toEqual({ x: 1, y: 1 });
    expect(p[p.length - 1]).toEqual({ x: 4, y: 1 });
    expect(p.length).toBeGreaterThan(2);
    for (let k = 1; k < p.length; k++) expect(lineClear(grid, p[k - 1], p[k])).toBe(true);
    expect(Math.max(...p.map((q) => q.y))).toBeGreaterThanOrEqual(3.3 - 1e-9);
    expect(pathLength(p)).toBeLessThan(3 + 2 * 2.5);
  });

  it("walks straight when nothing is in the way", () => {
    expect(findPath(grid, { x: 1, y: 4 }, { x: 4, y: 4 })).toEqual([{ x: 1, y: 4 }, { x: 4, y: 4 }]);
  });

  it("refuses to start or end inside the clearance", () => {
    expect(clearance(grid, 2.1, 1)).toBe(0);
    expect(findPath(grid, { x: 2.1, y: 1 }, { x: 4, y: 1 })).toBeNull();
  });
});
