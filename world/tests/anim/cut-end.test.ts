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

// The server's reading of a halt table (server/src/anims.rs halt_at).
function haltOf(h: { step: number; points: [number, number][] }, enter: number, loop: number, seconds: number): { x: number; y: number } {
  const t = seconds < enter ? seconds : enter + ((seconds - enter) % loop);
  const k = t / h.step;
  const i = Math.min(Math.floor(k), h.points.length - 1);
  const j = Math.min(i + 1, h.points.length - 1);
  const f = Math.min(1, Math.max(0, k - i));
  return { x: h.points[i][0] + (h.points[j][0] - h.points[i][0]) * f, y: h.points[i][1] + (h.points[j][1] - h.points[i][1]) * f };
}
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
        // A move that halts where it was stopped (the park's laps) ends where the same stop without the cut ends, at
        // the halt the server reads from its table (animations.json `halts`), not back at its stand.
        const halted = m.halts ? (() => {
          const stopped = runFor(m, item, { stop: at, cut: false });
          return stopped.actor.at(at + exitSeconds(m, false) + 0.02);
        })() : null;
        if (halted && m.halts) {
          const h = haltOf(m.halts(), m.enter, m.loop, at);
          if (Math.hypot(halted.x - h.x, halted.y - h.y) > PLACE) problems.push(`stop ${at.toFixed(2)} halts ${Math.hypot(halted.x - h.x, halted.y - h.y).toFixed(2)} m from the server's halt`);
        }
        const want = halted ?? (points.length ? (() => {
          const p = points.reduce((a, b) => (Math.hypot(b.x - here.x, b.y - here.y) < Math.hypot(a.x - here.x, a.y - here.y) ? b : a));
          return { x: p.x, y: p.y, heading: got.heading };
        })() : end);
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
