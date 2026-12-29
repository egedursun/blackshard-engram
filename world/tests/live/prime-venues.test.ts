import { describe, expect, it } from "vitest";
import { MOVES } from "../../src/anim/kits";
import { KAFE_ORDERS, TABLE_CLOCK, TABLE_STATES } from "../../src/anim/kits/kafe/plan";
import { PARK_CLOCK, PARK_STATES } from "../../src/anim/kits/park/states";
import { restoranDrinkMove } from "../../src/anim/kits/kafe/guest";
import { BEVERAGES } from "../../src/items/beverages";
import { litCopies } from "../../src/scene/prime";
import { kafeScene } from "../../src/station/kafe";
import { station } from "../../src/station/layout";
import { installKafeSokak } from "../restoran/fixture";
import { rule } from "../rules";

// The GPU warm-up draws a lit copy of the first item of every kind through every move (scene/prime.ts litCopies),
// at the start and again after every context restore (a return to the window, a wake). Those copies are off the
// scene: their effects must never publish to the venues' shared state. The owner's log showed what it did: while
// the engram was nowhere near Kafe sokak, the café's and the restaurant's west robots flickered between their post
// and the warm-up's "guest" table (14-15 m, from and to the same spot over the episode), 14-18 s after a return.

installKafeSokak();
const STEP = rule("ROOT_FRAME_MM") / 1000;
const venueMoves = MOVES.filter((m) => /^(kafe_|restoran_|barsokak_|park_)/.test(m.id));

describe("the warm-up's lit copies and the venues' robots", () => {
  it("never publish a table, a seat or a park item's state, nor their clocks", async () => {
    TABLE_STATES.clear();
    PARK_STATES.clear();
    const table = { ...TABLE_CLOCK };
    const park = { time: PARK_CLOCK.time, frame: PARK_CLOCK.frame };
    expect(venueMoves.length).toBeGreaterThan(20);
    await litCopies(venueMoves, () => {}, async () => {});
    expect([...TABLE_STATES.keys()]).toEqual([]);
    expect([...PARK_STATES.keys()]).toEqual([]);
    expect({ time: TABLE_CLOCK.time, frame: TABLE_CLOCK.frame }).toEqual({ time: table.time, frame: table.frame });
    expect({ time: PARK_CLOCK.time, frame: PARK_CLOCK.frame }).toEqual(park);
  }, 120_000);

  it("leave every Kafe sokak robot at rest, frame by frame, while the warm-up runs with no guest anywhere", async () => {
    TABLE_STATES.clear();
    KAFE_ORDERS.clear();
    const layer = kafeScene(station.venues.find((v) => v.id === "kafe")!);
    const prev = new Map<string, { x: number; y: number }>();
    const found: string[] = [];
    let k = 0;
    const frame = () => {
      const time = 30 + k++ / 60;
      layer.update?.(time, 1 / 60, [{ x: 500, y: 500 }]);
      for (const r of layer.roots?.() ?? []) {
        const p = prev.get(r.id);
        const d = p ? Math.hypot(r.x - p.x, r.y - p.y) : 0;
        if (d > STEP + 1e-6 && !found.some((x) => x.startsWith(r.id))) found.push(`${r.id}: ${d.toFixed(2)} m in a frame`);
        prev.set(r.id, r);
      }
    };
    for (let i = 0; i < 120; i++) frame();
    // One frame drawn between every batch of the warm-up, as the screen does.
    await litCopies([...venueMoves, ...MOVES.filter((m) => m.id === restoranDrinkMove(BEVERAGES[0]))], () => {}, async () => frame());
    for (let i = 0; i < 120; i++) frame();
    expect(found).toEqual([]);
  }, 120_000);
});
