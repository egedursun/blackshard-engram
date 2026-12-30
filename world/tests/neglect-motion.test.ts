import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CHORE_MS, choreWork, type ChoreWork } from "../src/live/chores";
import { NEGLECT, NEGLECT_ENTER, NeglectLayer } from "../src/scene/neglect";
import type { ChoreView } from "../src/protocol";
import type { ActorFrame } from "../src/anim/actor";
import { diff, mass, total } from "./neglect-mass";

// The neglect gate: every chore's mess, sampled frame by frame as it builds up, as it is cleaned and as it clears,
// never jumps. What is measured is what the camera gets: each visible triangle's area times its opacity, binned in
// 10 cm cells, so a pop, a swap, a see-through ghost or a pile that reshuffles all show, whatever draws them.

const ALL = ["dishes", "wipe_table", "make_bed", "laundry", "fold", "iron", "trash", "sweep", "dust", "mop", "clean_bathroom", "windows", "scrubber_filter", "tank_check"];
const FPS = 60;
const DT = 1 / FPS;
// The most of the chore's full mess (build-up 3) that may change on screen in one 60 Hz frame.
const JUMP = 0.06;
const H = 3_600_000;

// A chore view that stands at `level` at time `now` and keeps climbing by its stage times like the server's.
function due(chore: string, level: number, now: number, since = 0): ChoreView {
  const span = 12 * H;
  const whole = Math.max(1, Math.min(3, Math.floor(level)));
  const frac = whole >= 3 ? 0 : level - whole;
  const reached = now - frac * span;
  const stages = [0, 1, 2].map((k) => (k < whole ? reached - (whole - 1 - k) * span : reached + (k - whole + 1) * span));
  // The server's `since` is when the chore came due; it stays as the chore builds up, and only a done chore changes it.
  return { chore, since: since || 1, stages };
}

// A layer showing `chore` at `level`, at rest, as a screen that has been open for a while.
function settled(chore: string, level: number, now = 100 * H, options: { reducedMotion?: boolean } = {}): NeglectLayer {
  const layer = new NeglectLayer(options);
  layer.set(level > 0 ? [due(chore, level, now)] : [], now);
  layer.step(DT, true);
  return layer;
}

type Run = { jump: number; frames: number; at: string };

// Steps the layer frame by frame for `seconds`, calling `each` before each frame, and returns the largest one-frame
// change on screen as a share of `full`.
function run(layer: NeglectLayer, seconds: number, full: number, each?: (t: number) => void, start = 0): Run {
  let was = mass(layer);
  let worst: Run = { jump: 0, frames: 0, at: "" };
  const n = Math.round(seconds * FPS);
  for (let f = 0; f < n; f++) {
    const t = start + f * DT;
    each?.(t);
    layer.step(DT);
    const now = mass(layer);
    const j = diff(was, now).moved / full;
    if (j > worst.jump) worst = { jump: j, frames: n, at: `${t.toFixed(2)} s` };
    was = now;
  }
  return worst;
}

const fullOf = (chore: string) => total(mass(settled(chore, 3)));

describe("the neglect builds up without a jump", () => {
  it("brings each chore from clean to build-up 3 a piece at a time, and stands where the same level stands at rest", () => {
    const bad: string[] = [];
    for (const chore of ALL) {
      const full = fullOf(chore);
      expect(full, chore).toBeGreaterThan(0);
      const now = 100 * H;
      const layer = settled(chore, 0, now);
      for (const level of [1, 2, 3]) {
        layer.set([due(chore, level, now)], now);
        const r = run(layer, 8, full);
        if (r.jump > JUMP) bad.push(`${chore} to ${level}: ${(r.jump * 100).toFixed(1)}% of the mess in one frame at ${r.at}`);
        const after = mass(layer);
        const rest = mass(settled(chore, level, now));
        const off = diff(after, rest).moved / full;
        if (off > 1e-6) bad.push(`${chore} at ${level}: ${(off * 100).toFixed(2)}% away from the same level at rest`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("brings the new pieces of a stage the piles bring forward one after another, not all at once", () => {
    for (const chore of ["dishes", "trash", "laundry", "wipe_table"]) {
      const now = 100 * H;
      const layer = settled(chore, 1.2, now);
      layer.set([due(chore, 2, now)], now);
      const counts: number[] = [];
      for (let f = 0; f < 4 * FPS; f++) {
        layer.step(DT);
        counts.push(new Set(layer.state()[chore].pieces.filter((p) => p.w > 0).map((p) => p.thing)).size);
      }
      const rises = counts.filter((c, i) => i > 0 && c > counts[i - 1]).length;
      expect(rises, chore).toBeGreaterThan(1);
      expect(Math.max(...counts.map((c, i) => (i ? c - counts[i - 1] : 0))), chore).toBeLessThanOrEqual(2);
    }
  });

  it("thickens slowly between two stage times as the hours pass, and stands where the server's level says", () => {
    for (const chore of ALL) {
      const now = 100 * H;
      const layer = settled(chore, 1, now);
      const view = due(chore, 1, now);
      const full = fullOf(chore);
      let worst = 0;
      for (let h = 0; h <= 12; h++) {
        const t = now + h * H;
        const before = mass(layer);
        layer.tick(t);
        for (let f = 0; f < 2 * FPS; f++) layer.step(DT);
        worst = Math.max(worst, diff(before, mass(layer)).moved / full);
      }
      expect(layer.state()[chore].shown, chore).toBeCloseTo(2, 5);
      expect(diff(mass(layer), mass(settled(chore, 2, now))).moved / full, chore).toBeLessThan(1e-6);
      void view;
      expect(worst, chore).toBeLessThan(0.75);
    }
  });

  it("draws solids opaque and only the film and the mist see-through, in three meshes at most", () => {
    const layer = settled("dishes", 0);
    const views = ALL.map((c) => due(c, 3, 100 * H));
    layer.set(views, 100 * H);
    for (let f = 0; f < 3 * FPS; f++) {
      layer.step(DT);
      const shown = layer.group.children.filter((c) => (c as THREE.Mesh).isMesh && c.visible) as THREE.Mesh[];
      expect(shown.length).toBeLessThanOrEqual(3);
      for (const m of shown) {
        const mat = m.material as THREE.MeshStandardMaterial;
        if (m.name === "neglect.solid") expect([mat.transparent, mat.opacity, mat.alphaHash]).toEqual([false, 1, false]);
        else expect(["neglect.film", "neglect.glass"]).toContain(m.name);
      }
    }
  });

  it("eases a snapshot that differs while the screen draws, and shows at once what changed while the window was hidden", () => {
    for (const chore of ALL) {
      const now = 100 * H;
      const full = fullOf(chore);
      const layer = settled(chore, 1, now);
      layer.set([due(chore, 3, now)], now);
      expect(run(layer, 6, full).jump, chore).toBeLessThanOrEqual(JUMP);
      const away = settled(chore, 1, now);
      away.visibility(false);
      away.set([due(chore, 3, now)], now);
      away.step(DT);
      away.visibility(true);
      away.step(DT);
      expect(diff(mass(away), mass(settled(chore, 3, now))).moved / full, chore).toBeLessThan(1e-6);
    }
  });

  it("builds up in view when it arrives after the house is drawn, and is there at once before the first frame", () => {
    const now = 100 * H;
    const late = new NeglectLayer();
    late.set([due("dishes", 3, now)], now);
    expect(run(late, 6, fullOf("dishes")).jump).toBeLessThanOrEqual(JUMP);
    const early = new NeglectLayer();
    early.set([due("dishes", 3, now)], now, true);
    early.step(DT);
    expect(diff(mass(early), mass(settled("dishes", 3, now))).moved).toBeLessThan(1e-9);
  });
});

// The work on a chore as the actor frames give it: the move's enter, then its loop for the chore's work, then its
// exit. `at` is the server time the move started.
function working(chore: string, at: number, now: number, enter = 2): ChoreWork | null {
  const need = CHORE_MS[chore] - enter * 1000;
  const t = (now - at) / 1000;
  const loopAt = at + enter * 1000;
  if (t < 0) return null;
  if (t < enter) return { chore, phase: "enter", t, cut: false, loopAt, enter };
  if (now < loopAt + need) return { chore, phase: "loop", t: ((now - loopAt) / 1000) % 3, cut: false, loopAt, enter };
  if (t < enter + need / 1000 + 2) return { chore, phase: "exit", t: t - enter - need / 1000, cut: false, loopAt, enter };
  return null;
}

describe("the work clears the mess as it goes", () => {
  it("clears every chore's mess in step with its move, the last piece as the loop ends, and the done chore leaves no jump", () => {
    const bad: string[] = [];
    for (const chore of ALL) {
      const full = fullOf(chore);
      const now = 100 * H;
      const layer = settled(chore, 3, now);
      const start = total(mass(layer));
      const things = new Set(layer.state()[chore].pieces.map((p) => p.thing)).size;
      const enter = NEGLECT_ENTER[chore] ? 3 : 2;
      const need = (CHORE_MS[chore] - enter * 1000) / 1000;
      const at = (t: number) => now + t * 1000;
      const each = (t: number) => {
        const w = working(chore, now, at(t), enter);
        layer.working(w ? [w] : [], at(t));
        layer.tick(at(t));
      };
      const half = NEGLECT_ENTER[chore] ? (NEGLECT_ENTER[chore][0] + NEGLECT_ENTER[chore][1]) / 2 + 0.4 : enter + need / 2;
      const r1 = run(layer, half, full, each);
      const mid = total(mass(layer)) / start;
      const r2 = run(layer, enter + need + 1 - half, full, each, half);
      const end = total(mass(layer)) / start;
      layer.set([], at(enter + need + 1));
      const r3 = run(layer, 3, full, each, enter + need + 1);
      for (const [r, when] of [
        [r1, "first half"],
        [r2, "second half"],
        [r3, "after"],
      ] as [Run, string][])
        if (r.jump > JUMP) bad.push(`${chore} ${when}: ${(r.jump * 100).toFixed(1)}% in one frame at ${r.at}`);
      if (NEGLECT_ENTER[chore] || things <= 4 ? mid > 0.95 : mid < 0.15 || mid > 0.85) bad.push(`${chore}: ${(mid * 100).toFixed(0)}% of the mess left half way through the work`);
      if (end > 1e-6) bad.push(`${chore}: ${(end * 100).toFixed(1)}% left when the loop has ended`);
      if (total(mass(layer)) > 1e-9) bad.push(`${chore}: left after the chore is done`);
    }
    expect(bad).toEqual([]);
  });

  it("keeps what a cut left: the half-done chore shows half its mess, also after a reload", () => {
    const now = 100 * H;
    const layer = settled("dishes", 3, now);
    const start = total(mass(layer));
    for (let f = 0; f < 32 * FPS; f++) {
      const t = now + f * DT * 1000;
      layer.working([working("dishes", now, t)!], t);
      layer.step(DT);
    }
    const cutAt = now + 32_000;
    layer.working([{ chore: "dishes", phase: "exit", t: 0.2, cut: true, loopAt: now + 2000, enter: 2 }], cutAt);
    for (let f = 0; f < FPS; f++) layer.step(DT);
    const left = total(mass(layer));
    expect(left / start).toBeGreaterThan(0.3);
    expect(left / start).toBeLessThan(0.7);
    layer.working([], cutAt + 2000);
    const view = { ...due("dishes", 3, now), done: 52 };
    layer.set([view], cutAt + 2000);
    for (let f = 0; f < 2 * FPS; f++) layer.step(DT);
    const reload = new NeglectLayer();
    reload.set([view], cutAt + 2000);
    reload.step(DT, true);
    expect(Math.abs(total(mass(reload)) - total(mass(layer))) / start).toBeLessThan(0.08);
  });

  it("shows a screen that joins mid-way what a watching screen shows, within one saved step of the work", () => {
    for (const chore of ["dishes", "sweep", "windows", "make_bed"]) {
      const now = 100 * H;
      const watched = settled(chore, 3, now);
      const full = fullOf(chore);
      let view = due(chore, 3, now);
      for (let f = 0; f < 22 * FPS; f++) {
        const t = now + f * DT * 1000;
        // The server saves the work every 5 s and sends the chore with it.
        if (f % (5 * FPS) === 0 && f > 2 * FPS) {
          view = { ...view, done: Math.floor(((t - now - 2000) / (CHORE_MS[chore] - 2000)) * 100) };
          watched.set([view], t);
        }
        watched.working([working(chore, now, t)!], t);
        watched.step(DT);
      }
      const t = now + 22 * FPS * DT * 1000;
      const joined = new NeglectLayer();
      joined.set([view], t);
      joined.working([working(chore, now, t)!], t);
      joined.step(DT, true);
      expect(Math.abs(joined.state()[chore].loop - watched.state()[chore].loop), chore).toBeLessThan(5000 / (CHORE_MS[chore] - 2000) + 0.01);
      expect(diff(mass(joined), mass(watched)).moved / full, chore).toBeLessThan(0.15);
    }
  });

  it("unwinds a mess whose chore was done with no work seen, in order and without a jump", () => {
    for (const chore of ALL) {
      const layer = settled(chore, 3);
      const full = fullOf(chore);
      layer.set([], 100 * H + 1);
      const r = run(layer, NEGLECT.unwind + NEGLECT.gone + 0.5, full);
      expect(r.jump, chore).toBeLessThanOrEqual(JUMP);
      expect(total(mass(layer)), chore).toBeLessThan(1e-9);
    }
  });

  it("brings a meal's dishes back after the washing, one by one, when the server keeps the chore for them", () => {
    const now = 100 * H;
    const layer = settled("dishes", 2, now);
    const full = fullOf("dishes");
    layer.set([due("dishes", 1, now + 1, now + 1)], now + 1);
    const r = run(layer, 6, full);
    expect(r.jump).toBeLessThanOrEqual(JUMP);
    expect(diff(mass(layer), mass(settled("dishes", 1, now))).moved / full).toBeLessThan(1e-6);
  });

  it("reads the same work from the engram, a robot it handed the chore to and a robot that took it over on its own", () => {
    const item = (robot: boolean) => ({ id: "kitchen_sink_1", move: "dishes", phase: "loop" as const, t: 1.2, cycle: 3, k: 0.4, cut: false, stopped: null, after: 0, lit: 1, flash: 0, lock: 0, actor: null, time: 50, robot, loopAt: 30, enter: 2 });
    const frame = (robot: boolean) => ({ items: [item(robot)] }) as unknown as ActorFrame;
    const engram = choreWork([frame(false)], 50, 1_000_000);
    const handed = choreWork([frame(true)], 50, 1_000_000);
    // A takeover is the same hand-off with source `auto` and no job: the frame is the same.
    const auto = choreWork([frame(true)], 50, 1_000_000);
    expect(engram).toEqual([{ chore: "dishes", phase: "loop", t: 1.2, cut: false, loopAt: 1_000_000 - 20_000, enter: 2 }]);
    expect(handed).toEqual(engram);
    expect(auto).toEqual(engram);
    const now = 100 * H;
    const a = settled("dishes", 3, now);
    const b = settled("dishes", 3, now);
    for (let f = 0; f < 20 * FPS; f++) {
      const t = now + f * DT * 1000;
      a.working([working("dishes", now, t)!], t);
      b.working(choreWork([{ items: [{ ...item(true), move: "dishes", ...toItem(working("dishes", now, t)!, t) }] } as unknown as ActorFrame], t / 1000, t), t);
      a.step(DT);
      b.step(DT);
    }
    expect(diff(mass(a), mass(b)).moved).toBeLessThan(1e-9);
  });
});

function toItem(w: ChoreWork, nowMs: number): { phase: ChoreWork["phase"]; t: number; cut: boolean; loopAt: number; enter: number } {
  return { phase: w.phase, t: w.t, cut: w.cut, loopAt: (w.loopAt - nowMs) / 1000 + nowMs / 1000, enter: w.enter };
}
