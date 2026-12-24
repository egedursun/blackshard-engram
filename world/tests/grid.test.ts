import { describe, expect, it } from "vitest";

import { makeGrid } from "../src/anim/planner";
import { distanceToBox, house, houseBounds, type Box } from "../src/house";
import { houseBlockers } from "../src/nav";

function everyCell(bounds: Box, blockers: Box[], radius: number, step: number): Uint8Array {
  const x0 = Math.floor(bounds[0] / step) * step;
  const y0 = Math.floor(bounds[1] / step) * step;
  const cols = Math.ceil((bounds[2] - x0) / step) + 1;
  const rows = Math.ceil((bounds[3] - y0) / step) + 1;
  const blocked = new Uint8Array(cols * rows);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++)
      for (const b of blockers)
        if (distanceToBox(x0 + i * step, y0 + j * step, b) < radius - 1e-9) {
          blocked[j * cols + i] = 1;
          break;
        }
  return blocked;
}

function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

describe("the walking grid is built from each blocker's own neighbourhood", () => {
  it("blocks exactly the cells a check against every blocker would, for the whole house", () => {
    const bounds = houseBounds();
    const blockers = houseBlockers();
    const g = makeGrid(bounds, blockers, house.actor_radius, house.grid);
    expect(g.blocked.length).toBeGreaterThan(10_000);
    expect(Buffer.from(g.blocked).equals(Buffer.from(everyCell(bounds, blockers, house.actor_radius, house.grid)))).toBe(true);
  });

  it("matches the full check for scattered boxes, odd steps and boxes past the edges", () => {
    const rand = seeded(7);
    for (let n = 0; n < 12; n++) {
      const bounds: Box = [-1.3 + rand(), -0.7 + rand(), 6 + rand() * 4, 5 + rand() * 4];
      const blockers: Box[] = Array.from({ length: 25 }, () => {
        const x = bounds[0] - 1 + rand() * (bounds[2] - bounds[0] + 2);
        const y = bounds[1] - 1 + rand() * (bounds[3] - bounds[1] + 2);
        return [x, y, x + rand() * 1.5, y + rand() * 1.5] as Box;
      });
      const radius = 0.1 + rand() * 0.4;
      const step = [0.05, 0.07, 0.1, 0.13][n % 4];
      expect(Buffer.from(makeGrid(bounds, blockers, radius, step).blocked).equals(Buffer.from(everyCell(bounds, blockers, radius, step)))).toBe(true);
    }
  });
});
