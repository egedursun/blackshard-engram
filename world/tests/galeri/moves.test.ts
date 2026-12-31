import { describe, expect, it } from "vitest";
import { GALERI_MOVES, ROUND, VIEW, facingWork, labelOf, readingSpot, ringAngle, workCentre } from "../../src/anim/kits/galeri";
import { toWorld } from "../../src/anim/frame";
import { DIM } from "../../src/character/rig";
import { copiesOf } from "../../src/anim/spots";
import type { Box } from "../../src/house";
import { angleGap } from "../../src/items/place";
import { station } from "../../src/station/layout";
import { WALK_SPEED } from "../../src/layout";
import { runFor } from "../anim/harness";
import { STEADY } from "../../src/anim/play";
import { useStation } from "../station-setup";

useStation();

// The gallery's moves on the gallery's own floor: the body never comes into a wall, the pool, a plinth, a bench or any
// other piece beside the one it works with; it faces the work it looks at and reads its label from in front of it;
// it walks round a sculpture on planted feet, at a slow pace, looking at the sculpture the whole way; it sits on the
// seat and gets up where it sat down.
const FPS = 30;
const BODY = 0.22;
const inside = (x: number, y: number, b: Box, r = 0) => x > b[0] - r && x < b[2] + r && y > b[1] - r && y < b[3] + r;
const venue = station.venues.find((v) => v.id === "galeri")!;
const blockers = (own: string): Box[] => [...station.walls.map((w) => w.box), ...station.obstacles.map((o) => o.box), ...station.items.filter((i) => i.id !== own).map((i) => i.box)];

describe("the gallery's moves keep clear of every wall and piece", () => {
  for (const m of GALERI_MOVES) {
    it(`${m.id} keeps its body ${BODY} m clear of the walls, the pool and every other piece at every copy, cut or not`, () => {
      const problems: string[] = [];
      for (const s of copiesOf(m.item!)) {
        const others = blockers(s.id);
        for (const opts of [{}, { stop: m.enter + m.loop * 0.37, cut: true }, { stop: m.enter + m.loop * 0.71, cut: true }]) {
          const run = runFor(m, s.id, opts);
          for (let f = 0; f <= Math.ceil(run.end * FPS); f++) {
            const a = run.actor.at(f / FPS);
            expect(inside(a.x, a.y, venue.box), `${s.id} stays in the gallery`).toBe(true);
            const hit = others.find((b) => inside(a.x, a.y, b, BODY));
            if (hit) {
              problems.push(`${s.id} ${opts.cut ? "cut" : "whole"} at ${(f / FPS).toFixed(2)}: root ${a.x.toFixed(2)},${a.y.toFixed(2)} within ${BODY} m of ${hit.join(",")}`);
              break;
            }
          }
        }
      }
      expect(problems).toEqual([]);
    });
  }
});

// How far `p` is from the segment from `a` to `b`.
function offLine(p: number[], a: number[], b: number[]): number {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
  const k = Math.min(1, Math.max(0, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / len));
  return Math.hypot(p[0] - a[0] - k * ab[0], p[1] - a[1] - k * ab[1], p[2] - a[2] - k * ab[2]);
}

describe("looking at a work", () => {
  const view = GALERI_MOVES.filter((m) => m.id === "galeri_view_artwork" || m.id === "galeri_view_own_drawing");
  for (const m of view)
    it(`${m.id} faces the work while it looks, reads the label from in front of it, and looks at both`, () => {
      for (const s of copiesOf(m.item!)) {
        const run = runFor(m, s.id, { loops: 1 });
        const wall = s.look;
        const near = readingSpot(s);
        const label = labelOf(s);
        const work = workCentre(s);
        // The gaze moves from the work to its label and back on the play's steadying box (play.ts STEADY): between
        // the two it is on the straight line from one to the other, and never for longer than the box.
        let gliding = 0;
        for (let f = 0; f <= Math.round(m.loop * FPS); f++) {
          const t = f / FPS;
          const a = run.actor.at(m.enter + t);
          if (a.phase !== "loop") continue;
          const look = a.frame.look?.p;
          expect(look, `${s.id} at ${t.toFixed(2)} looks somewhere`).toBeTruthy();
          const atWork = Math.hypot(look![0] - work[0], look![2] - work[2]) < 1e-6 && Math.abs(look![1] - work[1]) < 1e-6;
          const atLabel = Math.hypot(look![0] - label[0], look![2] - label[2]) < 1e-6 && Math.abs(look![1] - label[1]) < 1e-6;
          gliding = atWork || atLabel ? 0 : gliding + 1 / FPS;
          expect(atWork || atLabel || offLine(look!, work, label) < 1e-6, `${s.id} at ${t.toFixed(2)}: looks at the work or its label, or between them`).toBe(true);
          expect(gliding, `${s.id} at ${t.toFixed(2)}: the gaze settles on the work or its label`).toBeLessThanOrEqual(STEADY.step * (STEADY.steps + 1) + 1e-9);
          if (t >= VIEW.look[0] && t < VIEW.in[0]) expect(angleGap(a.heading, wall), `${s.id} at ${t.toFixed(2)}: faces the work`).toBeLessThan(0.05);
          if (t >= VIEW.read[0] && t < VIEW.read[1]) {
            expect(Math.hypot(a.x - near.x, a.y - near.y), `${s.id}: stands at the label`).toBeLessThan(1e-3);
            expect(atLabel, `${s.id} at ${t.toFixed(2)}: reads the label`).toBe(true);
            // In front of the label: the label lies ahead within a quarter turn, and closer than arm's length plus a step.
            const dir = Math.atan2(label[0] - a.x, label[2] - a.y);
            expect(angleGap(a.heading, dir), `${s.id}: the label is ahead`).toBeLessThan(Math.PI / 4);
            expect(Math.hypot(label[0] - a.x, label[2] - a.y)).toBeLessThan(0.9);
          }
          if (!facingWork(t)) expect(angleGap(a.heading, wall), `${s.id} at ${t.toFixed(2)}: three-quarter to the camera, not away`).toBeGreaterThan(0.5);
        }
      }
    });
});

describe("walking round a sculpture", () => {
  const m = GALERI_MOVES.find((x) => x.id === "galeri_view_sculpture")!;
  it("goes all the way round on the ring, slowly, on planted feet, looking at the sculpture", () => {
    for (const s of copiesOf("galeri_sculpture")) {
      const run = runFor(m, s.id, { loops: 1 });
      const c = { x: s.lookAt.x, y: s.lookAt.y };
      let turned = 0;
      let last = ringAngle(s, 0);
      let prev: ReturnType<typeof run.actor.at> | null = null;
      // A foot flat on the floor: its ankle at the height it has standing still (the frame's foot point is the ankle).
      // Between plants the house's gait rolls each foot heel to toe, which lifts the ankle up to 8 cm while the heel or
      // the toe is still down; a body with both ankles higher than that would be off the ground.
      const rest = run.actor.at(m.enter);
      const ankle = Math.min(...(["L", "R"] as const).map((k) => toWorld(rest.frame, rest.frame.feet[k]!.p)[1]));
      const floor = ankle + 0.005;
      const toe = ankle + 0.08;
      for (let f = 0; f <= Math.round(m.loop * FPS); f++) {
        const t = f / FPS;
        const a = run.actor.at(m.enter + t);
        const r = Math.hypot(a.x - c.x, a.y - c.y);
        expect(Math.abs(r - ROUND.radius), `${s.id} at ${t.toFixed(2)}: on the ring`).toBeLessThan(0.12);
        const look = a.frame.look!.p;
        expect(Math.hypot(look[0] - c.x, look[2] - c.y), `${s.id}: looks at the sculpture`).toBeLessThan(1e-6);
        const g = ringAngle(s, t);
        turned += Math.abs(Math.atan2(Math.sin(g - last), Math.cos(g - last)));
        last = g;
        if (prev) {
          const v = Math.hypot(a.x - prev.x, a.y - prev.y) * FPS;
          expect(v, `${s.id} at ${t.toFixed(2)}: a slow walk, never past half the house's walking pace`).toBeLessThan(WALK_SPEED * 0.55);
          // Feet: at least one stays on the floor, and a foot on the floor does not slide.
          const feet = (["L", "R"] as const).map((k) => {
            const now = toWorld(a.frame, a.frame.feet[k]!.p);
            const was = toWorld(prev!.frame, prev!.frame.feet[k]!.p);
            return { down: now[1] < floor && was[1] < floor, slide: Math.hypot(now[0] - was[0], now[2] - was[2]), y: now[1] };
          });
          expect(Math.min(...feet.map((q) => q.y)), `${s.id} at ${t.toFixed(2)}: a foot on the floor`).toBeLessThan(toe);
          for (const q of feet) if (q.down) expect(q.slide, `${s.id} at ${t.toFixed(2)}: a planted foot slides`).toBeLessThan(0.012);
        }
        prev = a;
      }
      expect(turned, `${s.id}: all the way round`).toBeGreaterThan(2 * Math.PI - 1e-3);
    }
  });
});

describe("sitting", () => {
  for (const m of GALERI_MOVES.filter((x) => x.id === "galeri_sit_bench" || x.id === "galeri_sit_pool"))
    it(`${m.id} sits on its seat, looking out from it, and stands up where it sat down`, () => {
      for (const s of copiesOf(m.item!)) {
        const run = runFor(m, s.id, { loops: 1 });
        for (let f = 0; f <= Math.round(m.loop * FPS); f++) {
          const a = run.actor.at(m.enter + f / FPS);
          const h = a.frame.body.hips;
          const hips = toWorld(a.frame, [h[0], DIM.hipHeight + h[1], h[2]]);
          expect(inside(hips[0], hips[2], s.box), `${s.id}: the hips are over the seat`).toBe(true);
          expect(hips[1], `${s.id}: on the seat, not in it`).toBeGreaterThan(0.4);
        }
        const end = run.actor.at(run.end);
        expect(Math.hypot(end.x - s.stand.x, end.y - s.stand.y), `${s.id}: back on its feet at the stand`).toBeLessThan(1e-3);
      }
    });
});
