import { describe, expect, it } from "vitest";
import { MULTI_STOP } from "../../src/anim/ekb";
import { hasMove, move } from "../../src/anim/kits";
import { copiesOf } from "../../src/anim/spots";
import { runFor } from "./harness";

const NEAR = 0.2;
const STEP = 1 / 30;

function points(kind: string): { x: number; y: number }[] {
  const alt = kind.endsWith(".alt");
  const s = copiesOf(kind.replace(/\.alt$/, ""))[0];
  if (alt) return s.alt ? [s.alt.stand, s.alt.pose] : [];
  return [s.stand, s.pose];
}

describe("multi-stop moves visit their stops (spec 7.4)", () => {
  for (const [id, stops] of Object.entries(MULTI_STOP)) {
    it.skipIf(!hasMove(id))(`${id} visits ${stops.join(" → ")} in order`, () => {
      const m = move(id);
      const item = copiesOf(m.item!)[0].id;
      const run = runFor(m, item, { loops: 2 });
      const path: { x: number; y: number }[] = [];
      for (let t = 0; t <= run.end; t += STEP) path.push(run.actor.at(t));
      let from = 0;
      for (const kind of stops) {
        const targets = points(kind);
        expect(targets.length, kind).toBeGreaterThan(0);
        const hit = path.findIndex((p, i) => i >= from && targets.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < NEAR));
        expect(hit, `${id} never reaches ${kind}`).toBeGreaterThanOrEqual(0);
        from = hit;
      }
    });
  }

  it("chess goes from its seat to the camera-side corner and back every loop", () => {
    if (!hasMove("chess")) return;
    const m = move("chess");
    const s = copiesOf("chess_table")[0];
    const run = runFor(m, s.id, { loops: 2 });
    const sides: number[] = [];
    for (let t = m.enter; t <= m.enter + m.loop * 2; t += STEP) {
      const p = run.actor.at(t);
      const a = Math.hypot(p.x - s.pose.x, p.y - s.pose.y);
      const b = s.alt ? Math.hypot(p.x - s.alt.pose.x, p.y - s.alt.pose.y) : Infinity;
      const side = a < NEAR ? 0 : b < NEAR ? 1 : -1;
      if (side >= 0 && sides[sides.length - 1] !== side) sides.push(side);
    }
    expect(sides.length).toBeGreaterThanOrEqual(3);
  });
});
