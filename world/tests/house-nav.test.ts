import { describe, expect, it } from "vitest";
import { findPath, isFree } from "../src/anim/planner";
import { house } from "../src/house";
import { houseGrid, snapToFree, stops } from "../src/nav";

const SNAPPED = ["wine_corner_1/alt", "chess_table_1/stand"];
const WALK_IN_STANDS = ["jump_rope", "robot_bay"];

describe("whole-house navigation (spec 20 test 4, layout part)", () => {
  const g = houseGrid();
  const all = stops();

  it("covers every stand point and every alt stand", () => {
    expect(all.filter((s) => s.kind === "stand")).toHaveLength(house.items.length);
    expect(all.filter((s) => s.kind === "alt")).toHaveLength(house.items.filter((i) => i.alt).length);
  });

  it("finds a free cell at or within one step of every stand point", () => {
    const snapped: string[] = [];
    for (const s of all) {
      const q = snapToFree(g, s.at);
      expect(q, `${s.id}/${s.kind}`).not.toBeNull();
      if (!isFree(g, s.at)) snapped.push(`${s.id}/${s.kind}`);
    }
    const walkIn = new Set(house.items.filter((i) => WALK_IN_STANDS.includes(i.item)).map((i) => i.id));
    expect(snapped.filter((s) => !walkIn.has(s.split("/")[0]))).toEqual(SNAPPED);
  });

  it("reaches every stand point from every other with the A* planner", () => {
    const hub = snapToFree(g, all[0].at)!;
    const unreachable: string[] = [];
    for (const s of all.slice(1)) {
      const q = snapToFree(g, s.at)!;
      if (!findPath(g, hub, q)) unreachable.push(`${s.id}/${s.kind}`);
    }
    expect(unreachable).toEqual([]);
  }, 120000);
});
