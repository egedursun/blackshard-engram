import { describe, expect, it } from "vitest";
import { MOVES } from "../../src/anim/kits";
import { angleGap } from "../../src/items/place";
import { exitSeconds } from "../../src/anim/play";
import { buildCtx } from "../../src/anim/actor";
import { itemsFor, runFor } from "./harness";
import { pending } from "./pending";


const PLACE = 0.04;

function standingAt(f: { pose: { hips: number[] }; phase: string }): boolean {
  return f.pose.hips[1] > -0.12;
}
const TURN = 0.12;
const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;

describe("an interrupted animation ends where its normal exit ends", () => {
  for (const m of MOVES.filter((x) => x.group !== "robot" && x.id !== "walk" && (!pick || pick.has(x.id)) && !pending(x.id, "cut"))) {
    it(`${m.id} cut exits land on the normal end pose`, () => {
      const item = itemsFor(m)[0];
      const normal = runFor(m, item, { loops: 1 });
      const end = normal.actor.at(normal.end);
      const ctx = buildCtx(m, item, { x: 0, y: 0, heading: 0 }, null, false);
      // A quick cut ends at the stop it was nearest; a walk-out move plays its whole exit even when cut (the park's
      // trips carry their prop home), so it ends where its normal exit ends.
      const points = m.stops?.length && !m.walkOut ? m.stops.map((k, i) => (k.endsWith(".alt") ? ctx.stops[i].alt!.stand : ctx.stops[i].stand)) : [];
      const problems: string[] = [];
      for (const at of [m.enter * 0.3, m.enter * 0.8, m.enter + m.loop * 0.5].filter((x) => x > 0.05)) {
        const run = runFor(m, item, { stop: at, cut: true });
        const got = run.actor.at(at + exitSeconds(m, true) + 0.02);
        const here = run.actor.at(at);
        const want = points.length ? (() => {
          const p = points.reduce((a, b) => (Math.hypot(b.x - here.x, b.y - here.y) < Math.hypot(a.x - here.x, a.y - here.y) ? b : a));
          return { x: p.x, y: p.y, heading: got.heading };
        })() : end;
        const d = Math.min(Math.hypot(got.x - want.x, got.y - want.y), points.length ? Math.hypot(got.x - here.x, got.y - here.y) + (standingAt(here) ? 0 : Infinity) : Infinity);
        if (d > PLACE) problems.push(`cut ${at.toFixed(2)} ends ${d.toFixed(2)} m from the normal end`);
        if (angleGap(got.heading, want.heading) > TURN) problems.push(`cut ${at.toFixed(2)} ends facing ${got.heading.toFixed(2)} not ${want.heading.toFixed(2)}`);
        const later = run.actor.at(at + exitSeconds(m, true) + 0.6);
        if (Math.hypot(later.x - got.x, later.y - got.y) > 0.01) problems.push(`cut ${at.toFixed(2)} still moves after the exit`);
        for (const f of later.items) if (f.phase !== "idle") problems.push(`cut ${at.toFixed(2)} leaves ${f.id} in ${f.phase}`);
      }
      expect(problems).toEqual([]);
    });
  }
});
