import { describe, expect, it } from "vitest";
import { angleGap } from "../../src/items/place";
import { CAMERA_HEADING } from "../../src/anim/kits/kit";
import type { Kit, MoveDef } from "../../src/anim/kits/types";
import { exitSeconds, keepsHeld } from "../../src/anim/play";
import { bodiesFor, itemsFor, runFor, sweep, FACING_TOL } from "./harness";
import { pending } from "./pending";
import { inSlice, sliceName, type Slice } from "./slice";

const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;

export const LATE_DESK = { moves: ["web_search", "engram_search", "describe_video", "listen_audio", "search_audio", "fruit"], at: [0.85, 0.9, 0.95] };

// The forms one held object takes in turn: a shut book, its open halves and its turning page; a rolled and a spread
// mat; a sketchpad's pad, cover, drawing, turned sheets and pencil. A crossfade between forms is the same object, so a
// gate reads the object's total: the sum over its forms of each form's strongest copy, clipped to 1.
export function heldObject(kind: string): string {
  if (/^book(_half|_page)?(\.|$)/.test(kind)) return "book";
  if (/^mat_(roll|flat)$/.test(kind)) return "mat";
  if (/^sketch(book|_cover|_lines|_sheet|_pencil)$/.test(kind)) return "sketchbook";
  // The park buffet's order: the basket and its lid, the blanket in each of its folds, the thermos and the cup screwed
  // off it, the meal with its rest, piece and tool.
  if (/^park\.basket(\.|$)/.test(kind)) return "basket";
  if (/^park\.blanket(\.|$)/.test(kind)) return "blanket";
  if (/^park\.(thermos|cup)(\.|$)/.test(kind)) return "thermos";
  if (/^meal(\.|_|$)/.test(kind)) return "meal";
  return kind;
}

export function heldTotals(kinds: { kind: string; opacity: number }[]): Map<string, number> {
  const per = new Map<string, number>();
  for (const k of kinds) per.set(k.kind, Math.max(per.get(k.kind) ?? 0, k.opacity));
  const out = new Map<string, number>();
  for (const [kind, o] of per) out.set(heldObject(kind), Math.min(1, (out.get(heldObject(kind)) ?? 0) + o));
  return out;
}

// A walk-out move with stops puts what it holds back where it came from (a book on its shelf): the put-back is a
// crossfade with the copy left there, at most this long.
export const PUT_BACK = 0.5;

// What a cut does to the held objects of a move that walks out to its stops: nothing fades. Each object stays as solid
// as it was at the cut (never brighter, never a new one) until one put-back crossfade takes it to nothing, after which
// it never comes back.
export function keptHeld(held: { t: number; kinds: { kind: string; opacity: number }[] }[], at: number): string[] {
  const out: string[] = [];
  const before = held.filter((x) => x.t < at);
  const level = before.length ? heldTotals(before[before.length - 1].kinds) : new Map<string, number>();
  const putFrom = new Map<string, number>();
  // An object's strongest piece: gone in one frame from over a third is a pop, not a crossfade.
  let part = new Map<string, number>();
  for (const h of held.filter((x) => x.t >= at)) {
    const now = heldTotals(h.kinds);
    for (const [o, v] of now) {
      const was = level.get(o) ?? 0;
      // A rise under one 8-bit alpha step (a crossfade's rounding) is not visible.
      if (v > was + 1 / 255) out.push(`cut ${at.toFixed(2)}: ${o} brightened to ${v.toFixed(6)} from ${was.toFixed(6)} at ${h.t.toFixed(2)}`);
      if (v < was - 1e-3 && !putFrom.has(o)) putFrom.set(o, h.t);
      const from = putFrom.get(o);
      if (from !== undefined && v > 1e-3 && h.t - from > PUT_BACK) out.push(`cut ${at.toFixed(2)}: ${o} faded to ${v.toFixed(3)} at ${h.t.toFixed(2)} before its put-back (dimming since ${from.toFixed(2)})`);
      level.set(o, Math.min(was, v));
    }
    for (const [o, was] of level) if (!now.has(o) && was > 1e-3) {
      if (!putFrom.has(o)) putFrom.set(o, h.t);
      const p = part.get(o) ?? 0;
      if (p > 1 / 3) out.push(`cut ${at.toFixed(2)}: ${o} vanished from ${p.toFixed(3)} at ${h.t.toFixed(2)}`);
      level.set(o, 0);
    }
    part = new Map();
    for (const k of h.kinds) part.set(heldObject(k.kind), Math.max(part.get(heldObject(k.kind)) ?? 0, k.opacity));
  }
  return out;
}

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

export function sweepSuite(name: string, kits: Kit[], items: (m: MoveDef) => (string | null)[] = itemsFor, slice?: Slice): void {
  const moves = inSlice(
    kits.flatMap((k) => k.moves).filter((m) => !pick || pick.has(m.id)),
    slice,
  );
  describe(`${name}: every animation at every item copy${sliceName(slice)}`, () => {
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
          if (keepsHeld(m)) {
            problems.push(...keptHeld(r.held, at));
            continue;
          }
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
