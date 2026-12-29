import { describe, expect, it } from "vitest";
import { Actor } from "../src/anim/actor";
import { pathOf } from "../src/anim/kits/kit";
import type { Box } from "../src/house";
import { house } from "../src/house";
import { houseGrid, route } from "../src/nav";
import { gateInside, homeDoor, station, stationBlockerBoxes, venueAt } from "../src/station/layout";
import { useStation } from "./station-setup";
import { actorProblems } from "./anim/snap";
import { rule } from "./rules";

const RADIUS = house.actor_radius;

function segToBox(a: { x: number; y: number }, b: { x: number; y: number }, r: Box): number {
  let best = Infinity;
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.02));
  for (let i = 0; i <= n; i++) {
    const x = a.x + ((b.x - a.x) * i) / n;
    const y = a.y + ((b.y - a.y) * i) / n;
    best = Math.min(best, Math.hypot(Math.max(r[0] - x, 0, x - r[2]), Math.max(r[1] - y, 0, y - r[3])));
  }
  return best;
}

function crosses(path: { x: number; y: number }[], y: number, x0: number, x1: number): boolean {
  return path.some((p, k) => {
    if (!k) return false;
    const a = path[k - 1];
    if ((a.y - y) * (p.y - y) > 0 || a.y === p.y) return false;
    const x = a.x + ((p.x - a.x) * (y - a.y)) / (p.y - a.y);
    return x >= x0 - 1e-6 && x <= x1 + 1e-6;
  });
}

// The server's stride time for a walk of `metres` at `v` m/s (rules.rs stride_ms).
function strideMs(metres: number, v: number): number {
  const ramp = rule("WALK_RAMP_MS") / 1000;
  const seconds = metres < v * ramp ? 2 * Math.sqrt((metres * ramp) / v) : metres / v + ramp;
  return Math.max(Math.ceil(seconds * 1000 - 1e-6), rule("WALK_MIN_MS"));
}

describe("walking to the station on the house's own map", () => {
  useStation();
  const grid = houseGrid();
  const home = homeDoor(RADIUS);
  const boxes: Box[] = [...house.walls.map((w) => w.box), ...house.items.filter((i) => !["robot_bay", "jump_rope", "dance_mark"].includes(i.item)).map((i) => i.box), ...house.obstacles.map((o) => o.box), ...stationBlockerBoxes()];
  const door = station.airlock.door;
  const outer = station.airlock.outer;

  it("reaches the station: one grid covers house and station", () => {
    expect(grid.x0).toBeLessThanOrEqual(station.hull[0]);
    expect(grid.y0).toBeLessThanOrEqual(station.hull[1]);
  });

  for (const v of station.venues)
    it(`walks from the house through the airlock to the ${v.id} gate and back, clear of every wall and piece, in the server's stride time with no snap`, () => {
      const gate = gateInside(v.gates[0]);
      expect(venueAt(gate.x, gate.y)?.id).toBe(v.id);
      for (const [from, to, way] of [
        [home, gate, "out"],
        [gate, home, "back"],
      ] as const) {
        const path = route([from.x, from.y], [to.x, to.y]);
        expect(path, `${v.id} ${way}`).not.toBeNull();
        const p = [from, ...path!.slice(1, -1), to];
        expect(crosses(p, (door[1] + door[3]) / 2, door[0], door[2]), `${v.id} ${way}: through the house door`).toBe(true);
        expect(crosses(p, (outer[1] + outer[3]) / 2, outer[0], outer[2]), `${v.id} ${way}: through the station door`).toBe(true);
        let clear = Infinity;
        for (let k = 1; k < p.length; k++) for (const b of boxes) clear = Math.min(clear, segToBox(p[k - 1], p[k], b));
        expect(clear, `${v.id} ${way}: closest approach to a wall or piece`).toBeGreaterThanOrEqual(RADIUS - 0.05);
        const metres = pathOf(p).length;
        const ms = strideMs(metres, rule("walk_speed_mms") / 1000);
        const actor = new Actor({ start: { x: from.x, y: from.y, heading: Math.atan2(p[1].x - p[0].x, p[1].y - p[0].y) } });
        actor.push({ type: "actor_move", start: 0, duration: ms / 1000, path: p });
        const end = actor.frameAt(ms / 1000 + 0.05);
        expect(Math.hypot(end.x - to.x, end.y - to.y), `${v.id} ${way}: arrives when the server says it does`).toBeLessThan(0.01);
        const mid = actor.frameAt(ms / 2000);
        expect(Math.hypot(mid.x - to.x, mid.y - to.y), `${v.id} ${way}: not there before its time`).toBeGreaterThan(1);
        expect(actorProblems(actor, ms / 1000 + 0.2), `${v.id} ${way}`).toEqual([]);
      }
    });
});
