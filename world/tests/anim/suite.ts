import { describe, expect, it } from "vitest";
import { angleGap } from "../../src/items/place";
import { CAMERA_HEADING } from "../../src/anim/kits/kit";
import type { Kit, MoveDef } from "../../src/anim/kits/types";
import { exitSeconds } from "../../src/anim/play";
import { bodiesFor, itemsFor, runFor, sweep, FACING_TOL } from "./harness";
import { pending } from "./pending";

const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;

export const LATE_DESK = { moves: ["web_search", "engram_search", "describe_video", "listen_audio", "search_audio", "fruit"], at: [0.85, 0.9, 0.95] };

function fmt(r: ReturnType<typeof sweep>): string[] {
  return [
    ...r.hits.slice(0, 8).map((h) => `hit ${h.body}/${h.part} at ${h.t.toFixed(2)}`),
    ...r.jumps.slice(0, 4).map((j) => `jump ${j.joint} ${j.d.toFixed(3)} at ${j.t.toFixed(2)}`),
    ...r.reach.slice(0, 4).map((x) => `reach ${x.side} ${x.e.toFixed(3)} at ${x.t.toFixed(2)}`),
    ...r.limits.slice(0, 4).map((x) => `limit ${x.what} at ${x.t.toFixed(2)}`),
  ];
}

function facingProblems(m: MoveDef, r: ReturnType<typeof sweep>): string[] {
  if (m.facing === "free" || m.facing === "item") return [];
  const out: string[] = [];
  r.frames.forEach((f, i) => {
    if (f.phase !== "loop") return;
    const t = r.times[i];
    if (m.facing === "camera") {
      if (angleGap(f.heading, CAMERA_HEADING) > FACING_TOL) out.push(`faces ${f.heading.toFixed(2)} not the camera at ${t.toFixed(2)}`);
      return;
    }
    const item = f.items[0];
    void item;
  });
  return out.slice(0, 3);
}

export function poseFacing(m: MoveDef, item: string | null, r: ReturnType<typeof sweep>, want: (frameIndex: number) => number | null): string[] {
  const out: string[] = [];
  r.frames.forEach((f, i) => {
    if (f.phase !== "loop") return;
    const w = want(i);
    if (w === null) return;
    if (angleGap(f.heading, w) > FACING_TOL) out.push(`${m.id}@${item}: heading ${f.heading.toFixed(2)} vs ${w.toFixed(2)} at ${r.times[i].toFixed(2)}`);
  });
  return out.slice(0, 3);
}

export function sweepSuite(name: string, kits: Kit[], items: (m: MoveDef) => (string | null)[] = itemsFor): void {
  const moves = kits.flatMap((k) => k.moves).filter((m) => !pick || pick.has(m.id));
  describe(`${name}: every animation at every item copy`, () => {
    if (!moves.length) {
      it.skip("has no moves", () => {});
      return;
    }
    for (const m of moves) {
      it.skipIf(pending(m.id, "clear"))(`${m.id} stays clear, continuous, on target and facing right`, () => {
        const problems: string[] = [];
        for (const body of bodiesFor(m))
        for (const item of items(m)) {
          const r = sweep(m, runFor(m, item, { body }));
          problems.push(...fmt(r).map((p) => `${body} ${item ?? "in place"}: ${p}`));
          problems.push(...facingProblems(m, r));
          if (m.facing === "pose" && item) {
            const s = r.frames.find((f) => f.phase === "loop");
            if (s) {
              const sp = runFor(m, item).spot!;
              problems.push(...poseFacing(m, item, r, (i) => (r.frames[i].phase === "loop" ? sp.poseLook : null)));
            }
          }
        }
        expect(problems).toEqual([]);
      });
      if (LATE_DESK.moves.includes(m.id))
        it(`${m.id} stopped or cut late in its enter rises and steps clear of the desk at every copy`, () => {
          const problems: string[] = [];
          for (const body of bodiesFor(m))
            for (const item of itemsFor(m))
              for (const k of LATE_DESK.at)
                for (const cut of [true, false]) {
                  const r = sweep(m, runFor(m, item, { stop: m.enter * k, cut, body }));
                  problems.push(...r.hits.slice(0, 4).map((h) => `${body} ${item} ${cut ? "cut" : "stopped"} at ${k} of the enter: hit ${h.body}/${h.part} at ${h.t.toFixed(2)}`));
                }
          expect(problems).toEqual([]);
        });
      it.skipIf(pending(m.id, "cut-sweep"))(`${m.id} cuts in at most one second with held objects fading`, () => {
        const item = itemsFor(m)[0];
        const problems: string[] = [];
        const cuts = [m.enter > 0.2 ? m.enter * 0.5 : null, m.enter + m.loop * 0.37, m.enter + m.loop * 1.71].filter((x): x is number => x !== null);
        for (const body of bodiesFor(m))
        for (const at of cuts) {
          const run = runFor(m, item, { stop: at, cut: true, body });
          const r = sweep(m, run);
          problems.push(...fmt(r).map((p) => `${body} cut ${at.toFixed(2)}: ${p}`));
          const after = r.frames.map((f, i) => ({ f, t: r.times[i] })).filter((x) => x.t >= at);
          const done = after.find((x) => x.f.phase === "done" || x.f.phase === "idle");
          if (!done || done.t - at > exitSeconds(m, true) + 1 / 30 + 1e-6) problems.push(`cut ${at.toFixed(2)}: exit took ${done ? (done.t - at).toFixed(2) : "forever"}`);
          const last = r.held[r.held.length - 1];
          if (last.kinds.some((k) => k.opacity > 0.001)) problems.push(`cut ${at.toFixed(2)}: still holding ${last.kinds.map((k) => k.kind).join(",")}`);
          let prev = new Map<string, number>();
          for (const h of r.held.filter((x) => x.t >= at)) {
            const now = new Map(h.kinds.map((k) => [k.kind, k.opacity]));
            for (const [k, o] of now) if ((prev.get(k) ?? 1) + 1e-6 < o && prev.has(k)) problems.push(`cut ${at.toFixed(2)}: ${k} brightened at ${h.t.toFixed(2)}`);
            prev = now;
          }
        }
        expect(problems.slice(0, 12)).toEqual([]);
      });
    }
  });
}
