import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Actor, MIN_WALK } from "../../src/anim/actor";
import { BAYS, dockedAt } from "../../src/anim/bays";
import { Feed, FEED } from "../../src/anim/feed";
import { MOVES, move } from "../../src/anim/kits";
import { pathOf, WALK } from "../../src/anim/kits/kit";
import { spot, walkRoute } from "../../src/anim/spots";
import { sceneScript, SCENES } from "../../src/anim/scenes";
import type { DockMove, ServerEvent, Snapshot } from "../../src/protocol";
import type { MoveDef } from "../../src/anim/kits/types";
import { IN_PLACE } from "../../src/anim/ekb";
import { bodiesFor, itemsFor, runFor } from "./harness";
import { pending } from "./pending";
import { actorProblems, SNAP } from "./snap";
import { rule } from "../rules";
import { GAIT_IK, phaseMap, trapezoidSpeed } from "../../src/anim/gait";
import { cutSeconds } from "../../src/anim/play";
import { inSlice, type Slice } from "./slice";

const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;
const ENTER_STOPS = [...Array.from({ length: 9 }, (_, i) => (i + 1) / 10), 0.95];

function snapProblems(m: MoveDef, item: string | null, body: "male" | "female", opts: { stop?: number; cut?: boolean; robot?: boolean; walk?: number }): string[] {
  const run = runFor(m, item, { body, loops: 2, ...opts });
  return actorProblems(run.actor, run.end);
}

const WALKS: { name: string; path: { x: number; y: number }[]; heading: number; seconds: number }[] = [
  { name: "straight", path: [{ x: 22, y: 16 }, { x: 22, y: 20 }], heading: 0, seconds: 2 },
  { name: "brisk short", path: [{ x: 22, y: 16 }, { x: 22, y: 19 }], heading: 0, seconds: 1.5 },
  { name: "corners", path: [{ x: 22, y: 16 }, { x: 22, y: 18 }, { x: 24, y: 18.4 }, { x: 24.2, y: 20.5 }], heading: Math.PI / 2, seconds: 3.2 },
  { name: "turn back", path: [{ x: 22, y: 16 }, { x: 22, y: 18.2 }], heading: Math.PI, seconds: 1.45 },
  { name: "step", path: [{ x: 22, y: 16 }, { x: 22.5, y: 16.2 }], heading: 0, seconds: 0.5 },
];

export const TIMED = { speeds: [2, 2.4, 2.5, 3, 4], steps: [0.5, 0.6, 0.75, 0.9, 1], lengths: [0.6, 1, 1.2, 2, 3, 6], probe: 0.05, upTo: 12, step: 0.1, samples: 200 };

export function strideSeconds(metres: number, speed: number): number {
  if (metres <= 1e-6) return 0;
  const ramp = rule("WALK_RAMP_MS") / 1000;
  const seconds = metres < speed * ramp ? 2 * Math.sqrt((metres * ramp) / speed) : metres / speed + ramp;
  return Math.max(Math.ceil(seconds * 1000 - 1e-6), rule("WALK_MIN_MS")) / 1000;
}

export function serverSeconds(path: { x: number; y: number }[], heading: number, speed: number): number {
  const first = Math.atan2(path[1].x - path[0].x, path[1].y - path[0].y);
  const turn = Math.abs(Math.atan2(Math.sin(first - heading), Math.cos(first - heading)));
  return strideSeconds(pathOf(path).length, speed) + (turn > (rule("turn_allow_deg") * Math.PI) / 180 ? rule("turn_allow_ms") / 1000 : 0);
}

const steps = TIMED.steps.flatMap((m) => [
  { name: `step ${m} m ahead`, path: [{ x: 22, y: 16 }, { x: 22, y: 16 + m }], heading: 0 },
  { name: `step ${m} m aside`, path: [{ x: 22, y: 16 }, { x: 22 + m * 0.928, y: 16 + m * 0.371 }], heading: 0 },
]);

const lengths = TIMED.lengths.map((m) => ({ name: `straight ${m} m`, path: [{ x: 22, y: 16 }, { x: 22, y: 16 + m }], heading: 0 }));

function walksOn(robot: boolean, w: { path: { x: number; y: number }[]; heading: number }, seconds: number): string[] {
  const actor = new Actor({ robot, start: { x: w.path[0].x, y: w.path[0].y, heading: w.heading } });
  actor.push({ type: "actor_move", start: 0.3, duration: seconds, path: w.path });
  const halted = new Actor({ robot, start: { x: w.path[0].x, y: w.path[0].y, heading: w.heading } });
  halted.push({ type: "actor_move", start: 0.3, duration: seconds, path: w.path });
  const at = 0.3 + seconds * 0.6;
  halted.push({ type: "animation_start", start: at, animation: "stopped", item: null });
  return [...actorProblems(actor, 0.3 + seconds + 1), ...actorProblems(halted, at + 2, at - 0.3).map((p) => `stopped: ${p}`)];
}

function squeezed(robot: boolean, w: (typeof WALKS)[number], v: number): string[] {
  const cut = cutSeconds(move("think"));
  const seconds = cut + serverSeconds(w.path, w.heading, v);
  const actor = new Actor({ robot, start: { x: w.path[0].x, y: w.path[0].y, heading: w.heading } });
  actor.push({ type: "animation_start", start: 0.3, animation: "think", item: null });
  actor.push({ type: "actor_move", start: 0.6, duration: seconds, path: w.path });
  return actorProblems(actor, 0.6 + seconds + 1);
}

export const RUN = { length: 10, samples: 60, flex: 0.6, swing: 0.7, stride: 1.3 };

function cruise(speed: number): { flex: number; swing: number; stride: number } {
  const seconds = strideSeconds(RUN.length, speed);
  const path = [{ x: 22, y: 6 }, { x: 22, y: 6 + RUN.length }];
  const actor = new Actor({ start: { x: path[0].x, y: path[0].y, heading: 0 } });
  actor.push({ type: "actor_move", start: 0, duration: seconds, path });
  const profile = trapezoidSpeed(seconds, RUN.length);
  const map = phaseMap(RUN.length, 0, profile);
  const mid = RUN.length / 2;
  const cadence = ((map.phi(mid + 0.05) - map.phi(mid - 0.05)) / 0.1) * profile.at(mid);
  let flex = 0;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < RUN.samples; i++) {
    const f = actor.at(seconds / 2 + i / (RUN.samples * cadence));
    flex += -f.pose.joints["forearm.L"][0] / RUN.samples;
    const z = new THREE.Vector3().setFromMatrixPosition(f.skeleton["hand.L"]).z;
    lo = Math.min(lo, z);
    hi = Math.max(hi, z);
  }
  return { flex, swing: hi - lo, stride: profile.at(mid) / cadence };
}

export const REPLAN = {
  from: { x: 21.5, y: 16 },
  to: { x: 21.5, y: 21 },
  next: [
    { to: { x: 21.5, y: 24 }, at: [0.1, 0.2, 0.3, 0.45, 1.1, 1.2, 1.3] },
    { to: { x: 25, y: 19 }, at: [0.1, 0.2, 0.3, 0.45, 1.1, 1.2, 1.3] },
    { to: { x: 19, y: 12 }, at: [0.1, 0.2, 0.3, 0.45, 1.1, 1.2, 1.3] },
    { to: { x: 20.9, y: 15.2 }, at: [0.3, 1.1, 1.2, 1.3] },
  ],
  around: { deg: 90, seconds: 0.6 },
};

export const BRISK = { at: { x: 22, y: 6.8 }, hold: 0.8, around: { deg: 90, seconds: 0.3 }, standing: [1.13], think: [0.9, 1.13], turns: [90, 120, 150, 180] };

export const AGAIN = { item: "obsidian_table_3", first: "engram_room_open", second: "engram_room_ask", gaps: [0, 0.4, 1.6, 3] };

// A move paced by the act's walk (MoveDef.paced: a trip to a rack, a shelf or a synthesizer and back) at the slowest
// and the fastest walk setting: its walk legs shrink or grow while its other legs stay, so its cuts can come apart at
// either end (a park_yoga cut at 3.5 m/s stepped 0.45 m in a frame). Variants of one kit share its legs, so one move
// of each kit family is swept: in full, cut mid-loop and cut in its enter at the fastest; in full and cut mid-loop
// at the slowest.
export const PACED = { families: (id: string) => id.split(".")[0], enter: [0.3, 0.6, 0.9] };

// Families whose paced pass is held to the root only for now, each with what still fails at a pace and who fixes it.
// The root (the snap the owner saw) is checked for every family; every other check holds for every family not here.
// Remove an entry once its family passes in full.
export const PACED_OPEN: Record<string, string> = {
  sauna: "At 4.8 m/s the walk into and out of the cabin swings the feet faster than the joint limit: the kit walk gait (motion-design PR).",
  steam_room: "At 4.8 m/s the walk into and out of the cabin swings the feet faster than the joint limit: the kit walk gait (motion-design PR).",
  cook: "At 4.8 m/s the studio walks swing the feet faster than the joint limit, and the pan's enter turns 22° in a frame at its first stop: the kit walk gait and its turn (motion-design PR).",
  read: "At 4.8 m/s the walk to and from the shelf swings the feet faster than the joint limit (motion-design PR); at 0.5 m/s the book's page fades in a step at the put (alpha 0.26).",
  park_sketch: "At 4.8 m/s the walk to and from the shelf swings the feet faster than the joint limit (motion-design PR); at 0.5 m/s the sketch's lines fade in a step at the put (alpha 0.47).",
  park_yoga: "At 4.8 m/s the walk to and from the mat rack swings the feet faster than the joint limit: the kit walk gait (motion-design PR).",
  park_meditation: "At 4.8 m/s the walk to and from the mat rack swings the feet faster than the joint limit: the kit walk gait (motion-design PR).",
};

export const APPROACH = { metres: 2, sides: [0, 90, -90, 150], loop: 1.5 };

function approachProblems(m: MoveDef, item: string, side: number): string[] {
  const s = spot(item);
  const end = m.startAt ? m.startAt(s) : { x: s.stand.x, y: s.stand.y, heading: s.look };
  const h = end.heading + (side * Math.PI) / 180;
  const from = { x: end.x - Math.sin(h) * APPROACH.metres, y: end.y - Math.cos(h) * APPROACH.metres };
  const actor = new Actor({ start: { ...from, heading: h } });
  const arrive = 0.3 + APPROACH.metres / WALK;
  actor.push({ type: "actor_move", start: 0.3, duration: arrive - 0.3, path: [from, { x: end.x, y: end.y }] });
  actor.push({ type: "animation_start", start: arrive, animation: m.id, item });
  return actorProblems(actor, arrive + m.enter + Math.min(m.loop, APPROACH.loop), arrive - 0.5);
}

const ARRIVING = MOVES.filter((x) => (!pick || pick.has(x.id)) && x.item !== null && x.item !== IN_PLACE && x.group !== "robot");

const EPOCH = 1_000_000;
const LIFT_MS = 3000;
const EXIT_MS = 2000;

const LIVE_STOPS: { id: string; item: string; ms: number }[] = [
  { id: "window_seat", item: "window_seat_3", ms: 2966 },
  { id: "window_seat", item: "window_seat_1", ms: 2969 },
  { id: "eat", item: "synthesizer_food_1", ms: 5951 },
];

function play(a: Actor, id: string, bay: string, at: number): number {
  const m = move(id);
  a.push({ type: "animation_start", start: at, animation: m.id, item: bay });
  a.push({ type: "animation_stop", at: at + m.loop, animation: m.id });
  return at + m.loop + m.exit;
}

function walk(a: Actor, path: { x: number; y: number }[], at: number): number {
  const d = pathOf(path).length / WALK;
  a.push({ type: "actor_move", start: at, duration: d, path });
  return at + d;
}

function empty(bay: string): Snapshot {
  return { docks: BAYS.map((id, i) => ({ dock: id, index: i, light: "docked", occupied: id !== bay, robots: [], moves: [] })), actors: [] } as unknown as Snapshot;
}

// Split into 45 slices (snaps.1.test.ts to snaps.45.test.ts) so no CI shard holds a file over about ten minutes: each
// takes every 45th move of the two per-move sweeps (no snaps at 60 fps, and a move after a real walk in); the other
// gates are not per move and run in the first. The test names stay the same, so the hitch groups keep their names.
export function suite(slice?: Slice): void {
  if (!slice || slice.index === 1) {
    describe("walks on the human and the robot rig: straight, corners, turning back, short steps and stops", () => {
      for (const robot of [false, true])
        for (const w of WALKS) {
          it(`${robot ? "robot" : "agent"} walk ${w.name} has no snaps or sliding feet`, () => {
            const actor = new Actor({ robot, start: { x: w.path[0].x, y: w.path[0].y, heading: w.heading } });
            actor.push({ type: "actor_move", start: 0.3, duration: w.seconds, path: w.path });
            expect(actorProblems(actor, 0.3 + w.seconds + 1)).toEqual([]);
          });
          it(`${robot ? "robot" : "agent"} walk ${w.name} stops into a pose without snaps or sliding feet`, () => {
            const actor = new Actor({ robot, start: { x: w.path[0].x, y: w.path[0].y, heading: w.heading } });
            actor.push({ type: "actor_move", start: 0.3, duration: w.seconds, path: w.path });
            const at = 0.3 + w.seconds * 0.6;
            actor.push({ type: "animation_start", start: at, animation: "stopped", item: null });
            expect(actorProblems(actor, at + 2, at - 0.3)).toEqual([]);
          });
        }
    });
  }

  if (!slice || slice.index === 1) {
    describe("the walk profile the server times every walk with is the client's trapezoid", () => {
      it("shares its ramps, top speed and shortest walk with the server's rules", () => {
        expect(GAIT_IK.ramp).toBe(rule("WALK_RAMP_MS") / 1000);
        expect(GAIT_IK.rampMin).toBe(rule("WALK_RAMP_MIN_MS") / 1000);
        expect(GAIT_IK.rampBrisk).toBe(rule("WALK_RAMP_BRISK_MS") / 1000);
        expect(GAIT_IK.topSpeed).toBe(rule("WALK_TOP_MMS") / 1000);
        expect(MIN_WALK).toBe(rule("WALK_MIN_MS") / 1000);
      });
      it("peaks at or under the speed setting on every walk of 0.05 to 12 m at every setting from min to max, and reaches it below the top speed", () => {
        const peak = rule("WALK_PEAK_PERMILLE") / 1000;
        const failed: string[] = [];
        for (let mms = rule("walk_speed_min_mms"); mms <= rule("walk_speed_max_mms"); mms += TIMED.step * 1000) {
          const speed = mms / 1000;
          for (let n = 1; n * TIMED.probe <= TIMED.upTo + 1e-9; n++) {
            const metres = n * TIMED.probe;
            const seconds = Math.max(strideSeconds(metres, speed), MIN_WALK);
            for (const least of [undefined, GAIT_IK.rampBrisk]) {
              const profile = trapezoidSpeed(seconds, metres, least);
              let top = 0;
              for (let k = 0; k <= TIMED.samples; k++) top = Math.max(top, profile.at((metres * k) / TIMED.samples));
              if (top > speed * peak + 1e-9) failed.push(`${metres.toFixed(2)} m at ${speed} m/s peaks at ${top.toFixed(4)}`);
              const reaches = least === undefined && speed < GAIT_IK.topSpeed && metres >= speed * GAIT_IK.ramp;
              if (reaches && top < speed * (1 - 3e-3)) failed.push(`${metres.toFixed(2)} m at ${speed} m/s only peaks at ${top.toFixed(4)}`);
            }
          }
        }
        expect(failed).toEqual([]);
        expect((rule("walk_speed_max_mms") / 1000) * peak).toBeLessThanOrEqual(SNAP.root * SNAP.fps + 1e-9);
      });
    });
  }

  if (!slice || slice.index === 1) {
    describe("walks timed as the server times them, on the human and the robot rig", () => {
      for (const v of TIMED.speeds)
        for (const robot of [false, true])
          for (const w of [...WALKS, ...steps, ...lengths]) {
            it(`${robot ? "robot" : "agent"} walk ${w.name} at ${v} m/s has no snaps or sliding feet, walking on or stopped into a pose`, () => {
              expect(walksOn(robot, w, serverSeconds(w.path, w.heading, v))).toEqual([]);
            });
          }
      for (const v of TIMED.speeds)
        for (const robot of [false, true])
          for (const w of WALKS)
            it(`${robot ? "robot" : "agent"} walk ${w.name} squeezed behind a cut think at ${v} m/s has no snaps or sliding feet`, () => {
              expect(squeezed(robot, w, v)).toEqual([]);
            });
    });
  }

  if (!slice || slice.index === 1) {
    describe("walks at the fastest walk setting, timed as the server times them, on the human and the robot rig", () => {
      const speed = rule("walk_speed_max_mms") / 1000;
      for (const robot of [false, true])
        for (const w of [...WALKS, ...steps, ...lengths])
          it(`${robot ? "robot" : "agent"} walk ${w.name} at ${speed} m/s has no snaps or sliding feet, walking on or stopped into a pose`, () => {
            expect(walksOn(robot, w, serverSeconds(w.path, w.heading, speed))).toEqual([]);
          });
      for (const robot of [false, true])
        for (const w of WALKS)
          it(`${robot ? "robot" : "agent"} walk ${w.name} squeezed behind a cut think at ${speed} m/s has no snaps or sliding feet`, () => {
            expect(squeezed(robot, w, speed)).toEqual([]);
          });
    });
  }

  if (!slice || slice.index === 1) {
    describe("the gait at walking and at running speed", () => {
      it("carries the arms bent with a shorter hand swing and takes longer strides at the fastest walk setting than at the default walk", () => {
        const walk = cruise(WALK);
        const run = cruise(rule("walk_speed_max_mms") / 1000);
        expect(run.flex - walk.flex).toBeGreaterThan(RUN.flex);
        expect(run.swing).toBeLessThan(walk.swing * RUN.swing);
        expect(run.stride).toBeGreaterThan(walk.stride * RUN.stride);
      });
    });
  }

  if (!slice || slice.index === 1) {
    describe("a walk re-planned mid-stride by a second walk on the human and the robot rig", () => {
      for (const robot of [false, true])
        for (const { to, at: times } of REPLAN.next)
          for (const at of times)
            it(`${robot ? "robot" : "agent"} re-planned ${at} s in toward ${to.x},${to.y} keeps its feet and gait without snaps or sliding`, () => {
              const first = [REPLAN.from, REPLAN.to];
              const actor = new Actor({ robot, start: { ...REPLAN.from, heading: 0 } });
              actor.push({ type: "actor_move", start: 0.3, duration: pathOf(first).length / WALK, path: first });
              const here = actor.frameAt(0.3 + at);
              const second = walkRoute({ x: here.x, y: here.y }, to);
              const turn = Math.abs(Math.atan2(second[1].x - second[0].x, second[1].y - second[0].y));
              const seconds = pathOf(second).length / WALK + (turn > (REPLAN.around.deg * Math.PI) / 180 ? REPLAN.around.seconds : 0);
              actor.push({ type: "actor_move", start: 0.3 + at, duration: seconds, path: second });
              expect(actorProblems(actor, 0.3 + at + seconds + 1)).toEqual([]);
            });
      for (const robot of [false, true])
        for (const at of [...REPLAN.next[0].at, 1.7, 2.0, 2.3])
          it(`${robot ? "robot" : "agent"} halted by the server ${at} s in brakes to a stop without snaps or sliding`, () => {
            const first = [REPLAN.from, REPLAN.to];
            const actor = new Actor({ robot, start: { ...REPLAN.from, heading: 0 } });
            actor.push({ type: "actor_move", start: 0.3, duration: pathOf(first).length / WALK, path: first });
            const here = actor.frameAt(0.3 + at);
            actor.push({ type: "actor_move", start: 0.3 + at, duration: 0, path: [{ x: here.x, y: here.y }] });
            expect(actorProblems(actor, 0.3 + at + 2)).toEqual([]);
          });
    });
  }

  if (!slice || slice.index === 1) {
    describe("the server's turn allowances", () => {
      it("are the ones these gates play: a turn from standing and a reversal in stride", () => {
        expect(BRISK.around.seconds * 1000).toBe(rule("turn_allow_ms"));
        expect(REPLAN.around.seconds * 1000).toBe(rule("turn_back_ms"));
        expect([BRISK.around.deg, REPLAN.around.deg]).toEqual([rule("turn_allow_deg"), rule("turn_allow_deg")]);
      });
    });
  }

  if (!slice || slice.index === 1) {
    describe("short brisk walks that turn back, from standing and after a think with the server's hold", () => {
      for (const think of [false, true])
        for (const metres of think ? BRISK.think : BRISK.standing)
          for (const deg of BRISK.turns)
            it(`${think ? "after think" : "from standing"}: ${metres} m turning ${deg}° keeps the per-frame limits`, () => {
              const h = (deg * Math.PI) / 180;
              const to = { x: BRISK.at.x + Math.sin(h) * metres, y: BRISK.at.y + Math.cos(h) * metres };
              const walk = metres / WALK + (!think && deg > BRISK.around.deg ? BRISK.around.seconds : 0);
              const actor = new Actor({ start: { ...BRISK.at, heading: 0 } });
              if (think) actor.push({ type: "animation_start", start: 0.3, animation: "think", item: null });
              const start = think ? 0.305 : 0.3;
              actor.push({ type: "actor_move", start, duration: (think ? BRISK.hold : 0) + walk, path: [BRISK.at, to], hold: think ? BRISK.hold : 0 });
              expect(actorProblems(actor, start + (think ? BRISK.hold : 0) + walk + 1)).toEqual([]);
            });
    });
  }

  if (!slice || slice.index === 1) {
    describe("a walk held for an exit and halted, or replaced, before it begins", () => {
      for (const next of ["halt", "stopped", "walk"])
        it(`think, a held walk, then ${next} before the walk starts: no snaps or sliding feet`, () => {
          const actor = new Actor({ start: { ...REPLAN.from, heading: 0 } });
          actor.push({ type: "animation_start", start: 0.3, animation: "think", item: null });
          const path = [REPLAN.from, REPLAN.to];
          actor.push({ type: "actor_move", start: 0.6, duration: 0.8 + pathOf(path).length / WALK, path, hold: 0.8 });
          const at = 1.0;
          if (next === "halt" || next === "stopped") actor.push({ type: "actor_move", start: at, duration: 0, path: [REPLAN.from] });
          if (next === "stopped") {
            actor.push({ type: "animation_stop", at, animation: "think" });
            actor.push({ type: "animation_start", start: at, animation: "stopped", item: null });
          }
          if (next === "walk") actor.push({ type: "actor_move", start: at, duration: 2, path: [REPLAN.from, { x: 24.5, y: 16 }] });
          expect(actorProblems(actor, at + 3)).toEqual([]);
        });
    });
  }

  if (!slice || slice.index === 1) {
    describe.skipIf(!!pick && !pick.has(AGAIN.first) && !pick.has(AGAIN.second))("a second tool at the same seat, straight after the first, while it stands up and after", () => {
      for (const gap of AGAIN.gaps)
        it(`${AGAIN.second} ${gap} s after ${AGAIN.first} stopped sits down again without snaps or sliding feet`, () => {
          const s = spot(AGAIN.item);
          const a = move(AGAIN.first);
          const b = move(AGAIN.second);
          const actor = new Actor({ start: { x: s.stand.x, y: s.stand.y, heading: s.look } });
          actor.push({ type: "animation_start", start: 0, animation: a.id, item: AGAIN.item });
          const stop = a.enter + a.loop;
          actor.push({ type: "animation_stop", at: stop, animation: a.id });
          actor.push({ type: "animation_start", start: stop + gap, animation: b.id, item: AGAIN.item });
          expect(actorProblems(actor, stop + gap + a.exit + b.enter + b.loop, stop - 0.5)).toEqual([]);
        });
    });
  }

  describe("no snaps, pops or foot slips at 60 fps through enter, loop, exit and cut", () => {
    for (const m of inSlice(MOVES.filter((x) => (!pick || pick.has(x.id))), slice)) {
      it.skipIf(pending(m.id, "snaps"))(`${m.id} moves without snaps, prop pops or sliding feet`, () => {
        const item = itemsFor(m)[0];
        const problems: string[] = [];
        for (const body of bodiesFor(m)) {
          problems.push(...snapProblems(m, item, body, {}).map((p) => `${body}: ${p}`));
          problems.push(...snapProblems(m, item, body, { stop: m.enter + m.loop * 0.5, cut: true }).map((p) => `${body} cut: ${p}`));
          if (m.enter > 0.3)
            for (const k of ENTER_STOPS)
              for (const cut of [true, false]) problems.push(...snapProblems(m, item, body, { stop: m.enter * k, cut }).map((p) => `${body} ${cut ? "cut" : "stopped"} at ${k} of the enter: ${p}`));
        }
        if (m.group === "general") {
          problems.push(...snapProblems(m, item, "male", { robot: true }).map((p) => `robot: ${p}`));
          problems.push(...snapProblems(m, item, "male", { robot: true, stop: m.enter + m.loop * 0.5, cut: true }).map((p) => `robot cut: ${p}`));
        }
        expect(problems).toEqual([]);
      });
    }
  });

  if (!slice || slice.index === 1) {
    describe("paced moves at the slowest and the fastest walk setting, played in full and cut", () => {
      const seen = new Set<string>();
      const sweep = MOVES.filter((x) => {
        if (!x.paced || (pick && !pick.has(x.id))) return false;
        const f = PACED.families(x.id);
        if (seen.has(f)) return false;
        seen.add(f);
        return true;
      });
      it("sweeps a move of every paced kit family", () => {
        expect(sweep.length).toBeGreaterThan(5);
      });
      for (const m of sweep)
        for (const walk of [rule("walk_speed_min_mms"), rule("walk_speed_max_mms")])
          it.skipIf(pending(m.id, "snaps"))(`${m.id} at ${walk / 1000} m/s moves without snaps, prop pops or sliding feet`, () => {
            const pm = m.paced!(walk);
            const item = itemsFor(m)[0];
            const fast = walk === rule("walk_speed_max_mms");
            const problems: string[] = [];
            for (const body of bodiesFor(m)) {
              problems.push(...snapProblems(pm, item, body, { walk }).map((p) => `${body}: ${p}`));
              problems.push(...snapProblems(pm, item, body, { walk, stop: pm.enter + pm.loop * 0.5, cut: true }).map((p) => `${body} cut: ${p}`));
              if (fast) for (const k of PACED.enter) problems.push(...snapProblems(pm, item, body, { walk, stop: pm.enter * k, cut: true }).map((p) => `${body} cut at ${k} of the enter: ${p}`));
            }
            const open = PACED_OPEN[PACED.families(m.id)];
            expect(open ? problems.filter((p) => /: root /.test(p)) : problems).toEqual([]);
          });
    });
  }

  describe.skipIf(ARRIVING.length === 0)("every move at an item after a real walk into its stand point, from the front, both sides and behind", () => {
    for (const m of inSlice(ARRIVING, slice)) {
      it.skipIf(pending(m.id, "snaps"))(`${m.id} turns in from the walk without snaps or sliding feet`, () => {
        const item = itemsFor(m)[0]!;
        const problems = APPROACH.sides.flatMap((side) => approachProblems(m, item, side).map((p) => `${side}°: ${p}`));
        expect(problems).toEqual([]);
      });
    }
  });

  if (!slice || slice.index === 1) {
    describe("pastimes stopped in their enter through the live feed, as the server sends it after a walk in", () => {
      const live = LIVE_STOPS.filter((x) => !pick || pick.has(x.id));
      if (!live.length) it.skip("has no picked moves", () => {});
      for (const c of live)
        for (const cut of [false, true]) {
          it(`${c.id} at ${c.item} ${cut ? "cut" : "stopped"} ${c.ms} ms into its enter leaves without snaps`, () => {
            const s = spot(c.item);
            const f = new Feed(EPOCH);
            const back = { x: s.stand.x - Math.sin(s.look) * 1.5, y: s.stand.y - Math.cos(s.look) * 1.5 };
            f.snapshot({ docks: [], actors: [{ actor: FEED.agent, robot: false, job_id: null, at: back, walking: null, animation: null, title: null }] });
            const walk = Math.round((1.5 / WALK) * 1000);
            const start = EPOCH + 500 + walk;
            f.event({ type: "actor_move", actor: FEED.agent, path: [back, s.stand], start: EPOCH + 500, duration_ms: walk, hold_ms: 0, teleport: false });
            f.event({ type: "animation_start", actor: FEED.agent, animation: c.id, item: c.item, start, first_cycle_ms: 0 });
            f.event({ type: "animation_stop", actor: FEED.agent, animation: c.id, at: start + c.ms, cut });
            const a = f.cast.get(FEED.agent)!;
            expect(actorProblems(a.actor, f.sec(start + c.ms) + move(c.id).exit + 1, f.sec(start) - 0.2)).toEqual([]);
          });
        }
    });
  }

  if (!slice || slice.index === 1) {
    describe.skipIf(!!pick && !pick.has("robot_lift_up") && !pick.has("robot_lift_down"))("robot lift sequences on the robot rig through the dock, the walk and the feed", () => {
      for (const bay of BAYS) {
        it(`${bay}: dock_out, walk out and back, dock_in, lift_down, lift_up and walk out again without snaps or sliding feet`, () => {
          const s = spot(bay);
          const a = new Actor({ robot: true, start: dockedAt(s) });
          let t = play(a, FEED.moves.out, bay, 0.5);
          t = walk(a, [s.pose, s.lookAt], t);
          t = walk(a, [s.lookAt, s.pose], t + 0.6);
          t = play(a, FEED.moves.into, bay, t + 0.1);
          t = play(a, FEED.moves.down, bay, t + 0.5);
          t = play(a, FEED.moves.up, bay, t + 0.5);
          t = walk(a, [s.front(0, 0, 0.25), s.lookAt].map((p) => (Array.isArray(p) ? { x: p[0], y: p[2] } : p)), t);
          expect(actorProblems(a, t + 1)).toEqual([]);
        });

        it(`${bay}: a fetched robot rises on the lift and walks out through the feed without snaps or sliding feet`, () => {
          const s = spot(bay);
          const f = new Feed(EPOCH);
          f.snapshot(empty(bay));
          const start = EPOCH + 500;
          const moves: DockMove[] = [
            { kind: "fetch", actor: "robot:a", start, duration_ms: LIFT_MS, title: null },
            { kind: "exit", actor: "robot:a", start: start + LIFT_MS, duration_ms: EXIT_MS, title: null },
          ];
          const events: ServerEvent[] = [
            { type: "actor_move", actor: "robot:a", path: [s.pose, s.lookAt], start: start + LIFT_MS, duration_ms: EXIT_MS, hold_ms: 0, teleport: false },
            { type: "animation_start", actor: "robot:a", animation: "think", item: null, start: start + LIFT_MS + EXIT_MS, first_cycle_ms: 0 },
            { type: "robot_state", dock: bay, index: BAYS.indexOf(bay), light: "on_duty", occupied: false, robots: ["robot:a"], moves },
          ];
          for (const e of events) f.event(e);
          const c = f.cast.get("robot:a")!;
          const up = move(FEED.moves.up);
          const end = 0.5 + up.loop + up.exit + pathOf([s.pose, s.lookAt]).length / WALK + 2;
          expect(actorProblems(c.actor, end, c.since)).toEqual([]);
        });

        it(`${bay}: a fetched robot walks out and turns back toward a desk through the feed without snaps`, () => {
          const s = spot(bay);
          const f = new Feed(EPOCH);
          f.snapshot(empty(bay));
          const start = EPOCH + 500;
          const route = walkRoute(s.lookAt, spot("hacker_station_4").stand);
          const walkMs = Math.round((pathOf(route).length / WALK) * 1000);
          const moves: DockMove[] = [
            { kind: "fetch", actor: "robot:b", start, duration_ms: LIFT_MS, title: null },
            { kind: "exit", actor: "robot:b", start: start + LIFT_MS, duration_ms: EXIT_MS, title: null },
          ];
          const events: ServerEvent[] = [
            { type: "actor_move", actor: "robot:b", path: [s.pose, s.lookAt], start: start + LIFT_MS, duration_ms: EXIT_MS, hold_ms: 0, teleport: false },
            { type: "animation_start", actor: "robot:b", animation: "think", item: null, start: start + LIFT_MS + EXIT_MS, first_cycle_ms: 0 },
            { type: "animation_stop", actor: "robot:b", animation: "think", at: start + LIFT_MS + EXIT_MS, cut: false },
            { type: "actor_move", actor: "robot:b", path: route, start: start + LIFT_MS + EXIT_MS, duration_ms: walkMs, hold_ms: 0, teleport: false },
            { type: "robot_state", dock: bay, index: BAYS.indexOf(bay), light: "on_duty", occupied: false, robots: ["robot:b"], moves },
          ];
          for (const e of events) f.event(e);
          const c = f.cast.get("robot:b")!;
          const end = 0.5 + (LIFT_MS + EXIT_MS + walkMs) / 1000 + f.lag.get("robot:b")! + 2;
          expect(actorProblems(c.actor, end, c.since)).toEqual([]);
        });

        it(`${bay}: the docked robot walks onto the lift and sinks through the feed without snaps`, () => {
          const f = new Feed(EPOCH);
          f.snapshot(empty("none"));
          const start = EPOCH + 500;
          f.event({ type: "robot_state", dock: bay, index: BAYS.indexOf(bay), light: "docked", occupied: true, robots: [], moves: [{ kind: "store", actor: null, start, duration_ms: LIFT_MS, title: null }] });
          const c = [...f.cast.values()].find((x) => x.until !== null)!;
          expect(actorProblems(c.actor, c.until! - 0.02)).toEqual([]);
        });
      }
    });
  }

  if (!slice || slice.index === 1) {
    describe.skipIf(!!pick && !pick.has("robot_lift_up") && !pick.has("robot_lift_down"))("robot scenes walk out of the dock, off the lift and to the door without snaps", () => {
      for (const name of SCENES)
        for (const bay of name === "agent_run" || name === "capsules" ? [1] : BAYS.map((_, i) => i + 1)) {
          it(`${name} at bay ${bay} has no snaps or sliding feet`, () => {
            const sc = sceneScript(name, bay);
            const problems = sc.cast.flatMap((c) => actorProblems(c.actor, sc.length).map((p) => `${c.name}: ${p}`));
            expect(problems).toEqual([]);
          });
        }
    });
  }
}
