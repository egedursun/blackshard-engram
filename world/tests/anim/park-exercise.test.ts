import * as THREE from "three";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ActorFrame } from "../../src/anim/actor";
import { EXTRA_IDS } from "../../src/anim/ekb";
import { move } from "../../src/anim/kits";
import { LAP_EXIT } from "../../src/anim/kits/park/exercise";
import { DIPS, STRETCH } from "../../src/anim/kits/park/exercise-bars";
import { RUN_LAP, WALK_LAP, courseOf, exitSeconds, type LapMove } from "../../src/anim/kits/park/exercise-lap";
import { cutSeconds, exitSeconds as playExit } from "../../src/anim/play";
import { floorAt, spot } from "../../src/anim/spots";
import { applyPose } from "../../src/character/pose";
import { buildRig, JOINTS } from "../../src/character/rig";
import { lookFor } from "../../src/character/outfit";
import { palmWorld } from "../../src/fx/held";
import { buildLive } from "../../src/fx/live";
import { placed } from "../../src/items/catalog";
import { angleGap } from "../../src/items/place";
import { stationPlacements } from "../../src/station";
import { station } from "../../src/station/layout";
import { PARK_DIMS } from "../../src/station/park/dims";
import type { Box } from "../../src/house";
import { intersects, partsOf } from "../obb";
import { rule } from "../rules";
import { aabbOf, BODY_SHRINK, bodiesFor, FACING_TOL, runFor, solidsOf, type Solid } from "./harness";
import { actorProblems, SNAP, soles } from "./snap";
import { shrink } from "../models";

// The park's exercise moves, measured: the laps (park_walk on the walking lane, exercise.park_run on the running
// lane) and the fitness corner's bar, parallel bars and stretching rails.

const FPS = rule("FRAME_HZ");
const ROOT = rule("ROOT_FRAME_MM") / 1000;
// The most a stopped lap goes on: a running gait cycle (two strides) and braking from the running pace (~6.3 m),
// against the tens of metres of a walk back round the loop.
const HALT_MAX = 7;
const LAPS: [LapMove, string, string, string][] = [
  [WALK_LAP, "park_walk", "park_trail_1", "park yuruyus seridi"],
  [RUN_LAP, "exercise.park_run", "park_track_1", "park kosu seridi"],
];
const features = (station as unknown as { features: { kind: string; name: string; box: Box; venue?: string }[] }).features.filter((f) => f.venue === "park");
const inBox = (x: number, y: number, b: Box, m = 0) => x >= b[0] + m && x <= b[2] - m && y >= b[1] + m && y <= b[3] - m;

function frames(actor: { at(t: number): ActorFrame }, from: number, to: number, fps = FPS): { t: number; f: ActorFrame }[] {
  const out: { t: number; f: ActorFrame }[] = [];
  for (let i = Math.ceil(from * fps); i <= Math.floor(to * fps); i++) out.push({ t: i / fps, f: actor.at(i / fps) });
  return out;
}

// Stance feet: a sole point on the floor under it moves no more than the house's slip limit in a frame.
function slips(list: { t: number; f: ActorFrame }[]): { d: number; t: number } {
  let worst = { d: 0, t: -1 };
  for (let i = 1; i < list.length; i++) {
    const a = soles(list[i - 1].f);
    const b = soles(list[i].f);
    a.forEach((p, k) => {
      const q = b[k];
      if (Math.abs(p.y - floorAt(p.x, p.z)) > SNAP.contact || Math.abs(q.y - floorAt(q.x, q.z)) > SNAP.contact) return;
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d > worst.d) worst = { d, t: list[i].t };
    });
  }
  return worst;
}

function airborne(f: ActorFrame): boolean {
  return soles(f).every((p) => p.y - floorAt(p.x, p.z) > 0.01);
}

describe("the park's exercise moves keep client and server timings in one table", () => {
  const table = (JSON.parse(readFileSync(join(__dirname, "..", "..", "assets", "animations.json"), "utf8")) as { animations: { id: string; enter: number; loop: number; exit: number; item: string; group: string; walkOut?: boolean }[] }).animations;
  it("lists every park exercise move with the kit's enter, loop and exit, its item, group and walk-out", () => {
    for (const id of ["park_walk", "exercise.park_run", "exercise.park_pull_up", "exercise.park_dips", "exercise.park_stretch"]) {
      const m = move(id);
      const row = table.find((a) => a.id === id);
      expect(row, id).toBeTruthy();
      expect([row!.enter, row!.loop, row!.exit], id).toEqual([m.enter, m.loop, m.exit].map((v) => Math.round(v * 1000) / 1000));
      expect([row!.item, row!.group, !!row!.walkOut], id).toEqual([m.item, m.group, !!m.walkOut]);
      expect(EXTRA_IDS.some((l) => l.id === id && l.item === m.item && l.group === m.group), id).toBe(true);
    }
  });

  it("gives each lap the exit of its longest halt plus the breather, and lets an interrupted lap play all of it", () => {
    for (const [m, id, item] of LAPS) {
      expect(LAP_EXIT[m.kind], id).toBe(exitSeconds(m, spot(item)));
      expect(playExit(move(id), true), id).toBe(move(id).exit);
    }
  });

  it("writes each lap's halt table, every row of it where the kit's exit leaves the body", () => {
    for (const [, id] of LAPS) {
      const row = halts.find((a) => a.id === id)?.halts;
      expect(row, id).toBeTruthy();
      expect(row!).toEqual(move(id).halts!());
      expect(row!.points.length, id).toBe(Math.round((move(id).enter + move(id).loop) / row!.step) + 1);
    }
  });
});

// The server's reading of a lap's halt table (server/src/anims.rs halt_at): the stop's time in the enter or the
// first loop, and a straight line between the two rows round it.
const halts = (JSON.parse(readFileSync(join(__dirname, "..", "..", "assets", "animations.json"), "utf8")) as { animations: { id: string; enter: number; loop: number; halts?: { step: number; points: [number, number][] } }[] }).animations;
function serverHalt(id: string, seconds: number): { x: number; y: number } {
  const a = halts.find((r) => r.id === id)!;
  const h = a.halts!;
  const t = seconds < a.enter ? seconds : a.enter + ((seconds - a.enter) % a.loop);
  const k = t / h.step;
  const i = Math.min(Math.floor(k), h.points.length - 1);
  const j = Math.min(i + 1, h.points.length - 1);
  const f = Math.min(1, Math.max(0, k - i));
  return { x: h.points[i][0] + (h.points[j][0] - h.points[i][0]) * f, y: h.points[i][1] + (h.points[j][1] - h.points[i][1]) * f };
}

describe("the laps: one lap a loop on the lane, closing on itself", () => {
  for (const [m, id, item, laneName] of LAPS) {
    const mv = move(id);
    const s = spot(item);
    const c = courseOf(m, s);

    it(`${id} closes its lap: the frame at the loop's end is the frame at its start, place, heading and gait`, () => {
      const ctx = { move: id, copy: 0, spot: s, stops: [], origin: { x: 0, y: 0, heading: 0 }, robot: false };
      const a = mv.frame(ctx, "loop", 0, { cycle: 1, cut: false, from: null, stopped: null });
      const b = mv.frame(ctx, "loop", mv.loop, { cycle: 0, cut: false, from: null, stopped: null });
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-3);
      expect(angleGap(a.heading, b.heading)).toBeLessThan(1e-3);
      for (const side of ["L", "R"] as const) for (let i = 0; i < 3; i++) expect(Math.abs(a.feet[side]!.p[i] - b.feet[side]!.p[i]), `${side} ${i}`).toBeLessThan(2e-3);
      expect(c.cycles).toBeGreaterThan(10);
    });

    it(`${id} has no snap, pop or slipping foot at ${FPS} fps through enter, every lap seam and exit, stopped or cut anywhere`, () => {
      const problems: string[] = [];
      const stops = [mv.enter * 0.15, mv.enter * 0.6, mv.enter + mv.loop * 0.04, mv.enter + mv.loop * 0.31, mv.enter + mv.loop * 0.5, mv.enter + mv.loop * 0.77, mv.enter + mv.loop * 0.995, mv.enter + mv.loop * 2];
      for (const stop of stops)
        for (const cut of [false, true]) {
          const r = runFor(mv, item, { stop, cut });
          problems.push(...actorProblems(r.actor, r.end).map((p) => `${cut ? "cut" : "stopped"} ${stop.toFixed(1)}: ${p}`));
          const list = frames(r.actor, 0, r.end);
          const w = slips(list);
          if (w.d > SNAP.slip) problems.push(`${cut ? "cut" : "stopped"} ${stop.toFixed(1)}: stance foot slips ${(w.d * 1000).toFixed(1)} mm at ${w.t.toFixed(3)}`);
          let rootWorst = 0;
          for (let i = 1; i < list.length; i++) rootWorst = Math.max(rootWorst, Math.hypot(list[i].f.x - list[i - 1].f.x, list[i].f.y - list[i - 1].f.y, list[i].f.rootY - list[i - 1].f.rootY));
          if (rootWorst > ROOT) problems.push(`${cut ? "cut" : "stopped"} ${stop.toFixed(1)}: root steps ${rootWorst.toFixed(3)} m in a frame`);
          // It comes to rest where it stopped, a stride and its braking on, never walking back round to the board or
          // post, and exactly where the server's halt table puts the body (the next walk starts there).
          const end = r.actor.at(r.end);
          const want = serverHalt(id, stop);
          if (Math.hypot(end.x - want.x, end.y - want.y) > 0.02) problems.push(`${cut ? "cut" : "stopped"} ${stop.toFixed(1)}: ends at ${end.x.toFixed(2)},${end.y.toFixed(2)}, not at the server's halt ${want.x.toFixed(2)},${want.y.toFixed(2)}`);
          let after = 0;
          const tail = list.filter((x) => x.t >= stop);
          for (let i = 1; i < tail.length; i++) after += Math.hypot(tail[i].f.x - tail[i - 1].f.x, tail[i].f.y - tail[i - 1].f.y);
          if (after > HALT_MAX) problems.push(`${cut ? "cut" : "stopped"} ${stop.toFixed(1)}: goes ${after.toFixed(2)} m after the stop, more than a stride and its braking`);
        }
      expect(problems.slice(0, 12)).toEqual([]);
    });

    it(`${id} stays inside its lane on every frame of a lap: every joint and sole, never on the planting or the other lane`, () => {
      const lane = features.filter((f) => f.name === laneName).map((f) => f.box);
      const r = runFor(mv, item, { loops: 1 });
      const out: string[] = [];
      for (const { t, f } of frames(r.actor, mv.enter, mv.enter + mv.loop, 30)) {
        const place = new THREE.Matrix4().compose(new THREE.Vector3(f.x, f.rootY, f.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.heading), new THREE.Vector3(1, 1, 1));
        const pts = [...JOINTS.map((j) => new THREE.Vector3().setFromMatrixPosition(f.skeleton[j]).applyMatrix4(place)), ...soles(f)];
        // Inside the lane's union (its four runs) with 5 cm to spare on every side.
        const m = 0.05;
        const inLane = (x: number, z: number) => [-m, 0, m].every((dx) => [-m, 0, m].every((dz) => lane.some((b) => inBox(x + dx, z + dz, b))));
        for (const p of pts) if (!inLane(p.x, p.z)) out.push(`${t.toFixed(2)}: a point at ${p.x.toFixed(2)},${p.z.toFixed(2)} is off the lane`);
      }
      expect(out.slice(0, 4)).toEqual([]);
    });

    it(`${id} faces along its path on every frame of the loop`, () => {
      const r = runFor(mv, item, { loops: 1 });
      const list = frames(r.actor, mv.enter, mv.enter + mv.loop);
      let worst = 0;
      for (let i = 1; i + 1 < list.length; i++) {
        const a = list[i - 1].f;
        const b = list[i + 1].f;
        const travel = Math.atan2(b.x - a.x, b.y - a.y);
        worst = Math.max(worst, angleGap(list[i].f.heading, travel));
      }
      expect(worst).toBeLessThan(FACING_TOL);
    });
  }

  it("runs with a flight phase, takes more steps a second the faster it goes and leans forward; the walk never leaves the floor", () => {
    const run = runFor(move("exercise.park_run"), "park_track_1", { loops: 1 });
    const walk = runFor(move("park_walk"), "park_trail_1", { loops: 1 });
    const loopFrames = (r: typeof run, m: string) => frames(r.actor, move(m).enter, move(m).enter + move(m).loop);
    const rf = loopFrames(run, "exercise.park_run");
    const wf = loopFrames(walk, "park_walk");
    const c = courseOf(RUN_LAP, spot("park_track_1"));
    const speedOf = (k: number) => Math.hypot(rf[k + 1].f.x - rf[k - 1].f.x, rf[k + 1].f.y - rf[k - 1].f.y) / (2 / FPS);
    const fast = rf.filter((_, k) => k > 0 && k + 1 < rf.length && speedOf(k) > c.profile.top - 0.05);
    const flying = fast.filter((x) => airborne(x.f)).length / fast.length;
    expect(flying).toBeGreaterThan(0.15);
    expect(wf.filter((x) => airborne(x.f)).length).toBe(0);
    // Strikes a second on the straights and through the corners, from the soles reaching the floor.
    const strikes = (list: typeof rf, keep: (k: number) => boolean) => {
      let n = 0;
      let seconds = 0;
      const down = (f: ActorFrame, side: number) => soles(f).slice(side * 3, side * 3 + 3).some((p) => p.y - floorAt(p.x, p.z) < 0.006);
      for (let k = 1; k + 1 < list.length; k++) {
        if (!keep(k)) continue;
        seconds += 1 / FPS;
        for (const side of [0, 1]) if (down(list[k].f, side) && !down(list[k - 1].f, side)) n++;
      }
      return n / seconds;
    };
    const straight = strikes(rf, (k) => speedOf(k) > c.profile.top - 0.05);
    const corner = strikes(rf, (k) => speedOf(k) < c.profile.corner + 0.1);
    expect(straight).toBeGreaterThan(2.5);
    expect(straight).toBeLessThan(3.1);
    expect(corner).toBeLessThan(straight);
    const lean = (list: typeof rf) => list.reduce((a, x) => a + x.f.pose.joints.spine[0] + x.f.pose.joints.hips[0], 0) / list.length;
    expect(lean(rf) - lean(wf)).toBeGreaterThan(0.08);
  });
});

// ---- body against the park's planting, furniture and equipment ----------------------------------------------------

let parkSolids: Solid[] | null = null;

function parkStatics(): Solid[] {
  if (parkSolids) return parkSolids;
  const v = station.venues.find((x) => x.id === "park")!;
  const out: Solid[] = [];
  for (const p of stationPlacements()) {
    if (!inBox(p.x, p.z, v.box)) continue;
    out.push(...solidsOf(placed(p)));
  }
  parkSolids = out;
  return out;
}

function bodyHits(id: string, item: string, body: "male" | "female", stop?: number): string[] {
  const m = move(id);
  const r = runFor(m, item, { body, loops: 1, stop });
  const rig = buildRig(lookFor(body));
  const statics = parkStatics();
  const own = spot(item);
  const out = new Set<string>();
  const meshes: THREE.Mesh[] = [];
  rig.root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  for (const { t, f } of frames(r.actor, 0, r.end, 30)) {
    rig.root.position.set(f.x, f.rootY, f.y);
    rig.root.rotation.y = f.heading;
    applyPose(rig, f.pose);
    rig.root.updateMatrixWorld(true);
    const near = statics.filter((s) => Math.abs(s.obb.center.x - f.x) < 2.5 && Math.abs(s.obb.center.z - f.y) < 2.5);
    for (const mesh of meshes) {
      const parts = partsOf(mesh).map((o) => shrink(o, BODY_SHRINK));
      const boxes = parts.map(aabbOf);
      for (const s of near) {
        if (inBox(s.obb.center.x, s.obb.center.z, own.box)) continue;
        if (!boxes.some((b) => b.intersectsBox(s.aabb))) continue;
        if (parts.some((o) => intersects(o, s.obb))) out.add(`${mesh.parent?.name ?? "body"}/${s.name} at ${t.toFixed(2)}`);
      }
    }
  }
  return [...out];
}

describe("the park's exercise moves keep clear of the park round them", () => {
  for (const [id, item] of [
    ["park_walk", "park_trail_1"],
    ["exercise.park_run", "park_track_1"],
    ["exercise.park_pull_up", "park_pull_up_bar_1"],
    ["exercise.park_dips", "park_parallel_bars_1"],
    ["exercise.park_stretch", "park_stretch_1"],
  ] as const)
    it(`${id} touches no hedge, bed, tree, lamp or other piece in the park on any frame`, () => {
      const problems: string[] = [];
      for (const body of bodiesFor(move(id))) problems.push(...bodyHits(id, item, body).map((h) => `${body}: ${h}`));
      expect(problems.slice(0, 8)).toEqual([]);
    });
});

// ---- hands and heels on the bars -----------------------------------------------------------------------------------

function partBoxes(item: string, name: RegExp): THREE.Box3[] {
  const live = buildLive(spot(item).place);
  live.root.updateMatrixWorld(true);
  const out: THREE.Box3[] = [];
  live.root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && name.test(o.name)) out.push(new THREE.Box3().setFromObject(o));
  });
  expect(out.length, `${item} has parts ${name}`).toBeGreaterThan(0);
  return out;
}

// A palm (or heel) in contact: within CONTACT of a part's surface, resting on its top (not sunk below it).
const CONTACT = 0.025;

function onTop(p: THREE.Vector3, boxes: THREE.Box3[]): number {
  let best = Infinity;
  for (const b of boxes) {
    const dx = Math.max(b.min.x - p.x, 0, p.x - b.max.x);
    const dz = Math.max(b.min.z - p.z, 0, p.z - b.max.z);
    const dy = p.y - b.max.y;
    best = Math.min(best, dy < -0.006 ? Infinity : Math.hypot(dx, Math.max(0, dy), dz));
  }
  return best;
}

describe("hands and heels in real contact with the bars and rails", () => {
  it("hangs from the park pull-up bar with both palms on it through every rep", () => {
    const m = move("exercise.park_pull_up");
    const bar = partBoxes("park_pull_up_bar_1", /^pullup\.(bar|grip)$/);
    const r = runFor(m, "park_pull_up_bar_1", { loops: 1 });
    let worst = 0;
    for (const { f } of frames(r.actor, m.enter, m.enter + 2.4, 30))
      for (const side of ["L", "R"] as const) {
        const p = palmWorld(f, side);
        const d = Math.min(...bar.map((b) => b.distanceToPoint(p)));
        worst = Math.max(worst, d);
      }
    expect(worst).toBeLessThan(CONTACT);
  });

  it("dips with both palms on top of the parallel rails, the feet off the floor on straight and bent arms", () => {
    const m = move("exercise.park_dips");
    const rails = partBoxes("park_parallel_bars_1", /^dips\.rail$/);
    const r = runFor(m, "park_parallel_bars_1", { loops: 1 });
    let worst = 0;
    let lowest = Infinity;
    for (const { f } of frames(r.actor, m.enter, m.enter + m.loop, 30)) {
      for (const side of ["L", "R"] as const) worst = Math.max(worst, onTop(palmWorld(f, side), rails));
      for (const p of soles(f)) lowest = Math.min(lowest, p.y - floorAt(p.x, p.z));
    }
    expect(worst).toBeLessThan(CONTACT);
    expect(lowest).toBeGreaterThan(0.1);
    expect(DIPS.depth).toBeGreaterThan(0.2);
  });

  it("stretches with the hands on the high rail, a heel on the low rail and a hand on the rail in the quad stretch", () => {
    const m = move("exercise.park_stretch");
    const high = partBoxes("park_stretch_1", /^stretch\.high$/);
    const low = partBoxes("park_stretch_1", /^stretch\.low$/);
    const r = runFor(m, "park_stretch_1", { loops: 1 });
    // The holds' windows in loop time (each posture held after its move), from the routine's own numbers.
    const holds = { calf: [1.2, 4.8], ham: [11.8, 15.4], quad: [22.8, 26.4] };
    const problems: string[] = [];
    const at = (k: number) => r.actor.at(m.enter + k);
    for (let k = holds.calf[0]; k <= holds.calf[1]; k += 0.2) {
      const f = at(k);
      for (const side of ["L", "R"] as const) if (onTop(palmWorld(f, side), high) > CONTACT) problems.push(`calf ${k.toFixed(1)}: ${side} palm off the high rail`);
    }
    for (let k = holds.ham[0]; k <= holds.ham[1]; k += 0.2) {
      const f = at(k);
      const heel = soles(f).filter((_, i) => i % 3 === 0);
      if (Math.min(...heel.map((p) => onTop(p, low))) > CONTACT) problems.push(`hamstring ${k.toFixed(1)}: no heel on the low rail`);
    }
    for (let k = holds.quad[0]; k <= holds.quad[1]; k += 0.2) {
      const f = at(k);
      if (Math.min(onTop(palmWorld(f, "L"), high), onTop(palmWorld(f, "R"), high)) > CONTACT) problems.push(`quad ${k.toFixed(1)}: no hand on the high rail`);
    }
    expect(problems.slice(0, 6)).toEqual([]);
    expect(STRETCH.exit).toBeGreaterThan(cutSeconds(m));
    expect(PARK_DIMS.stretch.low).toBeLessThan(PARK_DIMS.stretch.high);
  });
});
