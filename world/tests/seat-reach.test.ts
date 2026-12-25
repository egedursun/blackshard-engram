import { describe, expect, it } from "vitest";
import { EK_B } from "../src/anim/ekb";
import { hasMove, move } from "../src/anim/kits";
import { findPath } from "../src/anim/planner";
import type { BodyType } from "../src/character/outfit";
import { house } from "../src/house";
import { houseGrid, snapToFree } from "../src/nav";
import { itemsFor, runFor } from "./anim/harness";

const BODIES: BodyType[] = ["male", "female"];
const SEATS = new Set(["bench", "sofa", "window_seat", "armchair", "swivel_chair", "hanging_chair", "garden_bench"]);

const seatMoves = EK_B.filter((l) => (l.group === "general" || l.group === "idle_time") && l.item && SEATS.has(l.item) && hasMove(l.id)).map((l) => move(l.id));

describe("every seat a beat or a pastime uses", () => {
  const g = houseGrid();
  const corridor = house.items.find((i) => i.room === "koridor" && i.item === "bench")!;
  const hub = snapToFree(g, { x: corridor.stand[0], y: corridor.stand[1] })!;

  it("covers the brief sits and the seated pastimes", () => {
    const ids = seatMoves.map((m) => m.id);
    for (const id of ["sit_brief.bench", "sit_brief.sofa", "sit_brief.window_seat", "lounge", "spin", "handheld", "swing", "window_seat", "bench", "garden"]) expect(ids, id).toContain(id);
    expect(hub).not.toBeNull();
  });

  for (const body of BODIES)
    it(`is walked to and left from the corridor on the walk grid by the ${body} body`, () => {
      const lost: string[] = [];
      for (const m of seatMoves)
        for (const item of itemsFor(m)) {
          const run = runFor(m, item, { body });
          for (const [when, t] of [
            ["start", 0],
            ["end", run.end],
          ] as const) {
            const f = run.actor.at(t);
            const q = snapToFree(g, { x: f.x, y: f.y });
            if (!q || !findPath(g, hub, q)) lost.push(`${m.id}@${item} ${when} ${f.x.toFixed(2)},${f.y.toFixed(2)}`);
          }
        }
      expect(lost).toEqual([]);
    }, 120000);
});
