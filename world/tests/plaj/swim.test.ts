import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { installPlaj } from "./fixture";
installPlaj();
import type { ActorFrame } from "../../src/anim/actor";
import { move } from "../../src/anim/kits";
import { WALK } from "../../src/anim/kits/kit";
import { legsTotal, type Leg } from "../../src/anim/kits/spa/route";
import { enterLegs, exitPlan, exitRest, EXIT_SWIM, LANE, LANE_LOOP, plajSwim, spaFrame, STEPS_FOOT } from "../../src/anim/kits/plaj/swim";
import { GRIP, localZ, railPost, SWIM } from "../../src/anim/kits/spa/swim";
import type { Info, MoveDef, Spot } from "../../src/anim/kits/types";
import { exitSeconds } from "../../src/anim/play";
import { PACED_SPEEDS, STAGE_WALK_MMS, walkMs } from "../../src/anim/paced";
import { copiesOf } from "../../src/anim/spots";
import { PLAJ_CONTACT as C } from "../../src/station/plaj/contact";
import { FPS, runFor, sweep } from "../anim/harness";

// Swimming in a lane of the beach pool: the same clock as the server's table at every walk speed, the whole way in
// and out by the steps (one foot plant per tread, both hands on the rails), no jump, no fast walk, the body inside
// its lane between the ropes, and the water line where it belongs (the head out, the body in).
const ID = "exercise.plaj_swim";
const P = C.pool;
const file = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "assets", "animations.json");
type Row = { id: string; enter?: number; loop?: number; exit?: number; walkOut?: boolean; legs?: { phase: string; kind: string; dur: number; ease_mm?: number; min_ms?: number; grain_ms?: number }[]; paced?: { walk_mms: number; enter: number; exit: number }[] };
const table = (JSON.parse(readFileSync(file, "utf8")) as { animations: Row[] }).animations;
const NONE: Info = { cycle: 0, cut: false, from: null, stopped: null };
const stoppedAt = (phase: "enter" | "loop", t: number): Info => ({ ...NONE, cut: true, stopped: { phase, t } }) as Info;
const lanes = () => copiesOf("plaj_lane");
const treads = [...Array.from({ length: P.steps.n }, (_, k) => -P.steps.rise * (k + 1)), P.floor];

function joint(af: ActorFrame, j: string): THREE.Vector3 {
  const place = new THREE.Matrix4().compose(new THREE.Vector3(af.x, af.rootY, af.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), af.heading), new THREE.Vector3(1, 1, 1));
  return new THREE.Vector3().setFromMatrixPosition(af.skeleton[j as keyof typeof af.skeleton]).applyMatrix4(place);
}

function local(s: Spot, w: THREE.Vector3): THREE.Vector3 {
  const o = s.model(0, 0, 0);
  const ex = s.model(1, 0, 0);
  const ez = s.model(0, 0, 1);
  const d = [w.x - o[0], w.y - o[1], w.z - o[2]];
  return new THREE.Vector3(d[0] * (ex[0] - o[0]) + d[2] * (ex[2] - o[2]), d[1], d[0] * (ez[0] - o[0]) + d[2] * (ez[2] - o[2]));
}

function windows(legs: Leg[], kind: "walk" | "climb", start = 0): { t0: number; t1: number; leg: Leg }[] {
  const out: { t0: number; t1: number; leg: Leg }[] = [];
  let at = start;
  for (const l of legs) {
    if (l.kind === kind) out.push({ t0: at, t1: at + l.dur, leg: l });
    at += l.dur;
  }
  return out;
}

function frameAt(frames: ActorFrame[], times: number[], t: number): ActorFrame {
  let i = 0;
  while (i < times.length - 1 && times[i + 1] <= t) i++;
  return frames[i];
}

function strides(label: string, frames: ActorFrame[], times: number[], t0: number, leg: Leg, ground: number): string[] {
  const out: string[] = [];
  const list = leg.strides!;
  const d = leg.dur / list.length;
  for (let i = 0; i < list.length; i++) {
    const st = list[i];
    const other = st.side === "L" ? "R" : "L";
    const a = t0 + i * d;
    const b = a + d;
    const landed = joint(frameAt(frames, times, b - 0.02), `foot.${st.side}`);
    const still0 = joint(frameAt(frames, times, a + 0.02), `foot.${other}`);
    const still1 = joint(frameAt(frames, times, b - 0.02), `foot.${other}`);
    if (Math.abs(landed.y - ground - st.to.h) >= 0.03) out.push(`${label} stride ${i} lands at ${(landed.y - ground).toFixed(3)}, not on the tread at ${st.to.h.toFixed(2)}`);
    if (Math.hypot(landed.x - st.to.x, landed.z - st.to.y) >= 0.05) out.push(`${label} stride ${i} lands off the tread`);
    if (still1.distanceTo(still0) >= 0.012) out.push(`${label} stride ${i}: the other foot slides ${still1.distanceTo(still0).toFixed(3)}`);
  }
  return out;
}

describe("beach lane swim: one clock with the server", () => {
  it("plays for exactly the time the server's table budgets, at the slowest, default and fastest walk speeds", () => {
    const e = table.find((x) => x.id === ID)!;
    expect(e, `${ID} is in animations.json`).toBeDefined();
    const m = move(ID);
    expect(e.enter ?? 0).toBeCloseTo(m.enter, 3);
    expect(e.loop).toBeCloseTo(m.loop, 3);
    expect(e.exit ?? 0).toBeCloseTo(m.exit, 3);
    expect(!!e.walkOut).toBe(true);
    expect(exitSeconds(m, true)).toBe(m.exit);
    for (const v of PACED_SPEEDS) {
      const p = m.paced!(v);
      const ms = (l: NonNullable<Row["legs"]>[number]) => (l.kind === "walk" && l.ease_mm !== undefined ? walkMs({ easeMm: l.ease_mm, minMs: l.min_ms ?? 0, grainMs: l.grain_ms ?? 100 }, v) : Math.round(l.dur * 1000));
      const sum = (phase: string) => e.legs!.filter((l) => l.phase === phase).reduce((a, l) => a + ms(l), 0) / 1000;
      expect(p.enter, `enter at ${v}`).toBeCloseTo(sum("enter"), 2);
      expect(p.exit, `exit at ${v}`).toBeCloseTo(sum("exit"), 2);
      const row = e.paced!.find((r) => r.walk_mms === v)!;
      expect(row.enter).toBeCloseTo(p.enter, 3);
      expect(row.exit).toBeCloseTo(p.exit, 3);
    }
  });

  it("builds an enter that lasts the move's enter at every lane and speed, and an exit that always lasts the whole exit, swimming back", () => {
    for (const v of PACED_SPEEDS) {
      const m = plajSwim.paced!(v);
      for (const s of lanes()) {
        expect(legsTotal(enterLegs(s, v)), `${s.id} enter at ${v}`).toBeCloseTo(m.enter, 3);
        for (let t = 0; t <= LANE_LOOP; t += 0.37) {
          const legs = exitPlan(s, stoppedAt("loop", t), v);
          expect(legsTotal(legs), `${s.id} stopped at loop ${t.toFixed(2)} at ${v}`).toBeCloseTo(m.exit, 3);
        }
        for (let t = 0; t <= m.enter; t += 0.25) expect(legsTotal(exitPlan(s, stoppedAt("enter", t), v)), `${s.id} stopped at enter ${t.toFixed(2)}`).toBeLessThanOrEqual(m.exit + 1e-6);
      }
    }
  });

  it("swims back to the steps at its own stroke and catches its breath there for at most a few seconds", () => {
    const s = lanes()[0];
    for (let t = 0; t <= LANE_LOOP; t += 0.1) {
      const rest = exitRest(s, t);
      expect(rest, `stopped at loop ${t.toFixed(1)}`).toBeGreaterThanOrEqual(0);
      expect(rest, `stopped at loop ${t.toFixed(1)}: a breath, not a wait`).toBeLessThanOrEqual(2 * SWIM.turn + 2 * SWIM.stroke + 1e-6);
    }
    expect(EXIT_SWIM).toBeGreaterThan((LANE.strokes + 1) * SWIM.stroke + SWIM.turn);
  });

  it("times the walks inside the move from the walk-speed setting", () => {
    for (const v of PACED_SPEEDS)
      for (const s of lanes())
        for (const legs of [enterLegs(s, v), exitPlan(s, stoppedAt("loop", 5), v)])
          for (const w of windows(legs, "walk")) expect(w.leg.dur, `walk at ${v}`).toBeCloseTo(walkMs(w.leg.spec!, v) / 1000, 6);
    expect(STAGE_WALK_MMS).toBe(2000);
  });
});

describe("beach lane swim: in and out by the steps", () => {
  it("plants each foot once per tread on the real treads going in and coming out, with both hands on the rails", () => {
    for (const s of lanes()) {
      const m = move(ID) as MoveDef;
      const r = sweep(m, runFor(m, s.id, { stop: m.enter + 3, cut: true }));
      const ground = joint(r.frames[0], "foot.L").y;
      const problems: string[] = [];
      const ins = windows(enterLegs(s), "climb");
      expect(ins.length).toBe(1);
      for (const w of ins) problems.push(...strides(`${s.id} in`, r.frames, r.times, w.t0, w.leg, ground));
      const outs = windows(exitPlan(s, stoppedAt("loop", 3)), "climb", m.enter + 3);
      expect(outs.length).toBe(1);
      for (const w of outs) problems.push(...strides(`${s.id} out`, r.frames, r.times, w.t0, w.leg, ground));
      const used = [...ins, ...outs].flatMap((w) => w.leg.strides!.map((x) => x.to.h));
      for (const h of treads) if (!used.some((x) => Math.abs(x - h) < 1e-6)) problems.push(`${s.id}: no foot on the tread at ${h}`);
      for (const h of used) if (!treads.some((x) => Math.abs(x - h) < 1e-6) && Math.abs(h) > 1e-6) problems.push(`${s.id}: a foot off the treads at ${h}`);
      const sf = spaFrame(s);
      for (const w of outs) {
        const d = w.leg.dur / w.leg.strides!.length;
        for (let i = 1; i < r.frames.length; i++) {
          const t = r.times[i];
          if (t < w.t0 || t > w.t1) continue;
          const done = Math.min(w.leg.strides!.length, Math.floor((t - w.t0) / d));
          const lead = Math.max(P.floor, ...w.leg.strides!.slice(0, done + 1).map((x) => x.to.h));
          const a = r.frames[i - 1];
          const b = r.frames[i];
          if ((b.rootY - a.rootY) * FPS >= 0.75) problems.push(`${s.id}: rises ${((b.rootY - a.rootY) * FPS).toFixed(2)} m/s at ${t.toFixed(2)} (a jump)`);
          if (b.rootY > lead + 0.02) problems.push(`${s.id}: root above the planted tread at ${t.toFixed(2)}`);
          const z = localZ(sf, b.frame);
          if (z < railPost() + 0.35 && z > -(4.2 / 2 - 0.3) + GRIP.early + 0.05) for (const side of ["L", "R"] as const) if ((b.frame.hands[side]?.w ?? 0) <= 0.9) problems.push(`${s.id}: ${side} hand off the rail at ${t.toFixed(2)}`);
        }
      }
      expect(problems.slice(0, 12)).toEqual([]);
    }
  });

  it("never moves the body faster than a walk on the deck and the steps, in and out, cut or not", () => {
    const m = move(ID) as MoveDef;
    const s = lanes()[0];
    for (const run of [runFor(m, s.id, { stop: m.enter + 40 }), runFor(m, s.id, { stop: m.enter * 0.5, cut: true })]) {
      const r = sweep(m, run);
      let worst = 0;
      for (let i = 1; i < r.frames.length; i++) {
        const a = r.frames[i - 1];
        const b = r.frames[i];
        if (Math.min(a.rootY, b.rootY) < P.floor + 0.2) continue;
        worst = Math.max(worst, Math.hypot(b.x - a.x, b.y - a.y) * FPS);
      }
      expect(worst, `stop ${run.stop}`).toBeLessThanOrEqual(WALK * 1.05);
    }
  });
});

describe("beach lane swim: in the lane, at the water line", () => {
  it("keeps every joint inside its lane, between the ropes, and the head out of the water while it swims", () => {
    const half = P.lane / 2 - P.rope.float / 2;
    for (const s of lanes()) {
      const m = move(ID) as MoveDef;
      const r = sweep(m, runFor(m, s.id, { stop: m.enter + LANE_LOOP + 7 }));
      const problems: string[] = [];
      r.frames.forEach((af, i) => {
        const t = r.times[i];
        if (af.rootY > P.floor + 0.05) return;
        // The ropes run from the west wall to just short of the foot of the steps; on the steps the hands are on the rails.
        for (const j of ["head", "chest", "hips", "hand.L", "hand.R", "foot.L", "foot.R", "forearm.L", "forearm.R", "shin.L", "shin.R"]) {
          const p = local(s, joint(af, j));
          if (Math.abs(p.x) > half && p.z < STEPS_FOOT - P.rope.end) problems.push(`${s.id} ${j} at x ${p.x.toFixed(3)} crosses the lane rope at ${t.toFixed(2)}`);
          if (p.z < -P.length / 2 + 0.05) problems.push(`${s.id} ${j} through the west wall at ${t.toFixed(2)}`);
          if (p.y < P.floor - 0.02) problems.push(`${s.id} ${j} under the pool floor at ${t.toFixed(2)}`);
        }
        if (af.phase === "loop") {
          const head = joint(af, "head");
          const hips = joint(af, "hips");
          if (head.y < P.water + 0.04) problems.push(`${s.id} head under the water (${head.y.toFixed(3)}) at ${t.toFixed(2)}`);
          if (hips.y > P.water + 0.02) problems.push(`${s.id} hips out of the water (${hips.y.toFixed(3)}) at ${t.toFixed(2)}`);
        }
      });
      expect(problems.slice(0, 10)).toEqual([]);
    }
  });

  it("continues from the last frame of the loop into its first and keeps the root continuous through a whole lap", () => {
    const m = move(ID) as MoveDef;
    const s = lanes()[1];
    const r = sweep(m, runFor(m, s.id, { stop: m.enter + LANE_LOOP * 1.5 }));
    expect(r.jumps.filter((j) => j.joint === "root")).toEqual([]);
    expect(r.jumps.slice(0, 6)).toEqual([]);
  });
});
