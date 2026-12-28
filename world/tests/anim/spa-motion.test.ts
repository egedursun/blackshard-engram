import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { ActorFrame } from "../../src/anim/actor";
import { move } from "../../src/anim/kits";
import { WALK } from "../../src/anim/kits/kit";
import { cabinLegs, EXIT_PAD, SAUNA_CABIN, STEAM_CABIN, type Cabin } from "../../src/anim/kits/spa/cabins";
import { legsTotal, type Leg } from "../../src/anim/kits/spa/route";
import { PACED_SPEEDS, STAGE_WALK_MMS, walkMs } from "../../src/anim/paced";
import { enterLegs as swimEnter, exitPlan as swimExit, GRIP, localZ, railPost, STAIRS, SWIM_LOOP } from "../../src/anim/kits/spa/swim";
import { TUB_CABIN } from "../../src/anim/kits/spa/tub";
import type { Info, MoveDef, Spot } from "../../src/anim/kits/types";
import { exitSeconds } from "../../src/anim/play";
import { copiesOf } from "../../src/anim/spots";
import { treadTop } from "../../src/items/spa/models";
import { POOL, SAUNA, TABLE, TUB } from "../../src/items/spa/dims";
import { builtAll } from "../models";
import { FPS, runFor, sweep } from "./harness";

const file = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "assets", "animations.json");
const table = (JSON.parse(readFileSync(file, "utf8")) as { animations: { id: string; enter?: number; loop?: number; exit?: number; walkOut?: boolean; legs?: { phase: string; kind: string; dur: number; ease_mm?: number; min_ms?: number; grain_ms?: number }[]; paced?: { walk_mms: number; enter: number; exit: number }[] }[] }).animations;

const SPA = ["swim", "poolside", "sauna", "steam_room", "jacuzzi", "massage", "massage.robot", "massage.chair"];
const ROUTES: [string, Cabin][] = [
  ["sauna", SAUNA_CABIN],
  ["steam_room", STEAM_CABIN],
  ["jacuzzi", TUB_CABIN],
];
const NONE: Info = { cycle: 0, cut: false, from: null, stopped: null };
const stoppedAt = (phase: "enter" | "loop", t: number): Info => ({ ...NONE, cut: true, stopped: { phase, t } } as Info);

function pacedOf(id: string, v: number): MoveDef {
  const m = move(id);
  return m.paced ? m.paced(v) : m;
}

function legsOf(id: string, s: Spot, phase: "enter" | "exit", info: Info = NONE, speed = STAGE_WALK_MMS): Leg[] {
  if (id === "swim") return phase === "enter" ? swimEnter(s, speed) : swimExit(s, info, speed);
  const c = ROUTES.find(([k]) => k === id)![1];
  return cabinLegs(c, s, phase, info, speed);
}

const PACED = ["swim", "sauna", "steam_room", "jacuzzi"];

const joint = (af: ActorFrame, j: string) => {
  const place = new THREE.Matrix4().compose(new THREE.Vector3(af.x, af.rootY, af.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), af.heading), new THREE.Vector3(1, 1, 1));
  return new THREE.Vector3().setFromMatrixPosition(af.skeleton[j as keyof typeof af.skeleton]).applyMatrix4(place);
};

function facing(af: ActorFrame, j: string): THREE.Vector3 {
  const place = new THREE.Matrix4().compose(new THREE.Vector3(af.x, af.rootY, af.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), af.heading), new THREE.Vector3(1, 1, 1));
  const x = new THREE.Vector3();
  const y = new THREE.Vector3();
  const z = new THREE.Vector3();
  place.multiply(af.skeleton[j as keyof typeof af.skeleton]).extractBasis(x, y, z);
  return z.normalize();
}

function local(s: Spot, w: THREE.Vector3): THREE.Vector3 {
  const o = s.model(0, 0, 0);
  const ex = s.model(1, 0, 0);
  const ez = s.model(0, 0, 1);
  const d = [w.x - o[0], w.y - o[1], w.z - o[2]];
  return new THREE.Vector3(d[0] * (ex[0] - o[0]) + d[2] * (ex[2] - o[2]), d[1], d[0] * (ez[0] - o[0]) + d[2] * (ez[2] - o[2]));
}

function partBox(itemId: string, name: string): THREE.Box3 {
  const b = builtAll().find((x) => x.p.id === itemId)!;
  const box = new THREE.Box3();
  b.root.traverse((o) => {
    if (o.name === name && (o as THREE.Mesh).isMesh) box.union(new THREE.Box3().setFromObject(o));
  });
  expect(box.isEmpty(), `${itemId} has ${name}`).toBe(false);
  return box;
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

function at(frames: ActorFrame[], times: number[], t: number): ActorFrame {
  let i = 0;
  while (i < times.length - 1 && times[i + 1] <= t) i++;
  return frames[i];
}

function checkStrides(label: string, frames: ActorFrame[], times: number[], t0: number, leg: Leg, ground: number): void {
  const strides = leg.strides!;
  const d = leg.dur / strides.length;
  for (let i = 0; i < strides.length; i++) {
    const st = strides[i];
    const other = st.side === "L" ? "R" : "L";
    const a = t0 + i * d;
    const b = a + d;
    const moving = joint(at(frames, times, a + 0.02), `foot.${st.side}`);
    const landed = joint(at(frames, times, b - 0.02), `foot.${st.side}`);
    const still0 = joint(at(frames, times, a + 0.02), `foot.${other}`);
    const still1 = joint(at(frames, times, b - 0.02), `foot.${other}`);
    expect(Math.abs(landed.y - ground - st.to.h), `${label} stride ${i} lands on the tread at ${st.to.h.toFixed(2)} (${(landed.y - ground).toFixed(3)})`).toBeLessThan(0.03);
    expect(Math.hypot(landed.x - st.to.x, landed.z - st.to.y), `${label} stride ${i} lands on the tread`).toBeLessThan(0.05);
    expect(still1.distanceTo(still0), `${label} stride ${i}: the other foot stays planted`).toBeLessThan(0.012);
    expect(landed.distanceTo(moving), `${label} stride ${i}: the foot moves`).toBeGreaterThan(0.08);
    let peaks = 0;
    let prev = -Infinity;
    let rising = false;
    for (let t = a + 1 / FPS; t <= b; t += 1 / FPS) {
      const y = joint(at(frames, times, t), `foot.${st.side}`).y;
      if (y > prev + 1e-4) rising = true;
      else if (rising && y < prev - 1e-4) {
        peaks++;
        rising = false;
      }
      prev = y;
    }
    expect(peaks, `${label} stride ${i}: one lift per tread, no extra steps`).toBeLessThanOrEqual(1);
  }
}

describe("spa timing parity (no fast motion)", () => {
  it("plays every spa move for exactly the time the server's table budgets, cut or not", () => {
    for (const id of SPA) {
      const m = move(id);
      const e = table.find((x) => x.id === id)!;
      expect(e.enter ?? 0, id).toBeCloseTo(m.enter, 3);
      expect(e.loop, id).toBeCloseTo(m.loop, 3);
      expect(e.exit ?? 0, id).toBeCloseTo(m.exit, 3);
      expect(!!e.walkOut, id).toBe(!!m.walkOut);
      if (m.walkOut) expect(exitSeconds(m, true), id).toBe(m.exit);
    }
  });

  it("builds enter and exit routes that last exactly the move's enter and exit at every copy, and never longer when cut", () => {
    for (const id of ["swim", ...ROUTES.map(([k]) => k)]) {
      const m = move(id);
      for (const s of copiesOf(m.item!)) {
        expect(legsTotal(legsOf(id, s, "enter")), `${id} ${s.id} enter`).toBeCloseTo(m.enter, 3);
        if (id !== "swim") expect(legsTotal(legsOf(id, s, "exit")) + EXIT_PAD, `${id} ${s.id} exit`).toBeCloseTo(m.exit, 3);
        for (let t = 0; t <= m.enter; t += 0.1) expect(legsTotal(legsOf(id, s, "exit", stoppedAt("enter", t))), `${id} cut at enter ${t.toFixed(1)}`).toBeLessThanOrEqual(m.exit + 1e-6);
        for (let t = 0; t <= (id === "swim" ? SWIM_LOOP : m.loop); t += 0.25) expect(legsTotal(legsOf(id, s, "exit", stoppedAt("loop", t))), `${id} cut at loop ${t.toFixed(2)}`).toBeLessThanOrEqual(m.exit + 1e-6);
      }
    }
  });

  it("times every walk leg inside the spa from the walk-speed setting, at the slowest, default and fastest speeds", () => {
    for (const v of PACED_SPEEDS)
      for (const id of PACED) {
        const m = pacedOf(id, v);
        for (const s of copiesOf(m.item!))
          for (const phase of ["enter", "exit"] as const)
            for (const w of windows(legsOf(id, s, phase, NONE, v), "walk")) {
              expect(w.leg.dur, `${id} ${phase} walk at ${v} mm/s`).toBeCloseTo(walkMs(w.leg.spec!, v) / 1000, 6);
              const f0 = w.leg.frame(0, 0);
              const wet = (f0.rootY ?? 0) < -0.5;
              let top = 0;
              for (let q = 0; q < 1; q += 0.01) {
                const a = w.leg.frame(q, 0);
                const b = w.leg.frame(q + 0.01, 0);
                top = Math.max(top, Math.hypot(b.x - a.x, b.y - a.y) / (0.01 * w.leg.dur));
              }
              expect(top, `${id} ${phase} walk tops out at the setting`).toBeLessThanOrEqual((v / 1000) * (wet ? 1 / STAIRS.wade : 1) * 1.03);
            }
      }
  });

  it("budgets the same paced enter and exit as the server sums from the table's legs, at the slowest, default and fastest speeds", () => {
    for (const v of PACED_SPEEDS)
      for (const id of PACED) {
        const m = pacedOf(id, v);
        const e = table.find((x) => x.id === id)!;
        const ms = (l: { kind: string; dur: number; ease_mm?: number; min_ms?: number; grain_ms?: number }) => (l.kind === "walk" && l.ease_mm !== undefined ? walkMs({ easeMm: l.ease_mm, minMs: l.min_ms ?? 0, grainMs: l.grain_ms ?? 100 }, v) : Math.round(l.dur * 1000));
        const sum = (phase: string) => e.legs!.filter((l) => l.phase === phase).reduce((a, l) => a + ms(l), 0) / 1000;
        expect(m.enter, `${id} enter at ${v}`).toBeCloseTo(sum("enter"), 2);
        expect(m.exit, `${id} exit at ${v}`).toBeCloseTo(sum("exit"), 2);
        const row = e.paced!.find((r) => r.walk_mms === v)!;
        expect(row.enter, `${id} row at ${v}`).toBeCloseTo(m.enter, 3);
        expect(row.exit, `${id} row at ${v}`).toBeCloseTo(m.exit, 3);
        for (const s of copiesOf(m.item!)) {
          expect(legsTotal(legsOf(id, s, "enter", NONE, v)), `${id} ${s.id} enter at ${v}`).toBeCloseTo(m.enter, 2);
          for (let t = 0; t <= m.enter; t += 0.25) expect(legsTotal(legsOf(id, s, "exit", stoppedAt("enter", t), v)), `${id} cut at enter ${t} at ${v}`).toBeLessThanOrEqual(m.exit + 0.002);
          for (let t = 0; t <= m.loop; t += 0.5) expect(legsTotal(legsOf(id, s, "exit", stoppedAt("loop", t), v)), `${id} cut at loop ${t} at ${v}`).toBeLessThanOrEqual(m.exit + 0.002);
        }
      }
  });

  it("never moves the body faster than the walk speed while entering or leaving a spa use point", () => {
    for (const id of ["swim", "sauna", "steam_room", "jacuzzi"]) {
      const m = move(id) as MoveDef;
      const s = copiesOf(m.item!)[0];
      for (const run of [runFor(m, s.id, { loops: 1 }), runFor(m, s.id, { stop: m.enter * 0.5, cut: true })]) {
        const r = sweep(m, run);
        let worst = 0;
        for (let i = 1; i < r.frames.length; i++) {
          const a = r.frames[i - 1];
          const b = r.frames[i];
          if (a.phase === "loop" || b.phase === "loop") continue;
          if (id === "swim" && (Math.min(a.rootY, b.rootY) < POOL.floor + 0.2) && a.phase !== "enter") continue;
          worst = Math.max(worst, Math.hypot(b.x - a.x, b.y - a.y) * FPS);
        }
        expect(worst, `${id} stop ${run.stop}`).toBeLessThanOrEqual(WALK * 1.05);
      }
    }
  });
});

describe("spa stairs: one foot plant per real tread", () => {
  const treads = {
    swim: [...Array.from({ length: POOL.steps.n }, (_, k) => treadTop(k)), POOL.floor],
    sauna: [0.025, SAUNA.lower.top],
    jacuzzi: [TUB.step.h, TUB.rim + 0.045, TUB.ledge.h, TUB.base],
  } as Record<string, number[]>;

  for (const id of Object.keys(treads)) {
    it(`${id}: the climb plants each foot once per stride, on the real treads`, () => {
      const m = move(id);
      const s = copiesOf(m.item!)[0];
      const r = sweep(m, runFor(m, s.id, { stop: null, loops: 0 }));
      const climbs = windows(legsOf(id, s, "enter"), "climb");
      const strides = climbs.flatMap((w) => w.leg.strides!);
      const want = strides.map((x) => x.to.h);
      const ground = joint(r.frames[0], "foot.L").y;
      for (const w of climbs) checkStrides(id, r.frames, r.times, w.t0, w.leg, ground);
      const out = windows(legsOf(id, s, "exit", stoppedAt("loop", 1)), "climb");
      expect(out.flatMap((w) => w.leg.strides!).length, `${id} climbs out over as many treads as it climbs in`).toBe(strides.length);
      for (const h of treads[id]) expect(want.some((x) => Math.abs(x - h) < 1e-6), `${id} uses the tread at ${h}`).toBe(true);
      for (const h of want) expect(treads[id].some((x) => Math.abs(x - h) < 1e-6), `${id} plants only on real treads (${h})`).toBe(true);
    });
  }

  it("swim: leaves the pool tread by tread with the hands on the rails, without a jump", () => {
    const m = move("swim");
    const s = copiesOf(m.item!)[0];
    const stop = m.enter + 3;
    const run = runFor(m, s.id, { stop, cut: true });
    const r = sweep(m, run);
    const legs = swimExit(s, stoppedAt("loop", 3));
    const climbs = windows(legs, "climb", stop);
    expect(climbs.length).toBe(1);
    const { t0, t1, leg } = climbs[0];
    const strides = leg.strides!;
    const ground = joint(r.frames[0], "foot.L").y;
    checkStrides("swim exit", r.frames, r.times, t0, leg, ground);
    const d = leg.dur / strides.length;
    for (let i = 1; i < r.frames.length; i++) {
      const t = r.times[i];
      if (t < t0 || t > t1) continue;
      const done = Math.min(strides.length, Math.floor((t - t0) / d));
      const planted = [POOL.floor, ...strides.slice(0, done + 1).map((x) => x.to.h)];
      const lead = Math.max(...planted);
      const a = r.frames[i - 1];
      const b = r.frames[i];
      expect((b.rootY - a.rootY) * FPS, `rise speed at ${t.toFixed(2)}`).toBeLessThan(0.75);
      expect(b.rootY, `root above the planted tread at ${t.toFixed(2)}`).toBeLessThanOrEqual(lead + 0.02);
      const f = b.frame;
      const z = localZ(s, f);
      if (z < railPost() + 0.35 && z > -(4.2 / 2 - POOL.inset) + GRIP.early + 0.05) for (const side of ["L", "R"] as const) expect(f.hands[side]?.w ?? 0, `${side} hand on the rail at ${t.toFixed(2)}`).toBeGreaterThan(0.9);
    }
  });
});

describe("spa heads rest at the head end", () => {
  it("massage: the face lies in the face cradle through the whole loop", () => {
    const m = move("massage");
    const s = copiesOf(m.item!)[0];
    const r = sweep(m, runFor(m, s.id, { stop: null, loops: 1 }));
    const box = partBox(s.id, "table.cradle").expandByScalar(0.04);
    box.max.y += 0.3;
    r.frames.forEach((af, i) => {
      if (af.phase !== "loop") return;
      expect(facing(af, "chest").y, `the chest faces the table (prone) at ${r.times[i].toFixed(2)}`).toBeLessThan(-0.9);
      expect(facing(af, "head").y, `the face looks down into the cradle at ${r.times[i].toFixed(2)}`).toBeLessThan(-0.8);
      const h = joint(af, "head");
      expect(box.containsPoint(h), `head ${h.toArray().map((v) => v.toFixed(2))} at ${r.times[i].toFixed(2)} vs ${box.min.toArray().map((v) => v.toFixed(2))}..${box.max.toArray().map((v) => v.toFixed(2))}`).toBe(true);
    });
    const feet = local(s, joint(r.frames[r.frames.length - 1], "foot.L"));
    expect(feet.x, "feet at the far end").toBeGreaterThan(TABLE.body + 0.4);
  });

  it("massage robot: kneads the upper back from the shoulders down, never the head", () => {
    const m = move("massage");
    const s = copiesOf(m.item!)[0];
    const person = sweep(m, runFor(m, s.id, { stop: null, loops: 1 }));
    const af = person.frames.find((f) => f.phase === "loop")!;
    const shoulder = local(s, joint(af, "upperArm.L")).x;
    const hips = local(s, joint(af, "hips")).x;
    const robot = move("massage.robot");
    const rr = sweep(robot, runFor(robot, s.id, { stop: null, loops: 1, robot: true }));
    for (const f of rr.frames.filter((x) => x.phase === "loop"))
      for (const side of ["L", "R"] as const) {
        const hx = local(s, joint(f, `hand.${side}`)).x;
        expect(hx, "hand behind the shoulders").toBeGreaterThan(Math.min(shoulder, hips) - 0.08);
        expect(hx, "hand above the hips").toBeLessThan(Math.max(shoulder, hips) + 0.12);
      }
  });

  it("poolside: the head lies on the lounger pillow", () => {
    const m = move("poolside");
    for (const s of copiesOf(m.item!)) {
      const r = sweep(m, runFor(m, s.id, { stop: null, loops: 1 }));
      const box = partBox(s.id, "lounger.pillow").expandByScalar(0.16);
      for (const af of r.frames.filter((f) => f.phase === "loop")) expect(box.containsPoint(joint(af, "head")), s.id).toBe(true);
    }
  });

  it("sauna: the head sits above the upper bench, against the backrest", () => {
    const m = move("sauna");
    const s = copiesOf(m.item!)[0];
    const r = sweep(m, runFor(m, s.id, { stop: null, loops: 1 }));
    for (const af of r.frames.filter((f) => f.phase === "loop")) {
      const h = local(s, joint(af, "head"));
      expect(h.x).toBeGreaterThan(SAUNA.upper.x[0]);
      expect(h.x).toBeLessThan(SAUNA.upper.x[1]);
      expect(h.z).toBeGreaterThan(SAUNA.upper.z[0] - 0.05);
      expect(h.z).toBeLessThan(SAUNA.upper.z[1]);
      expect(h.y).toBeGreaterThan(SAUNA.upper.top + 0.45);
    }
  });

  it("massage chair: the head rests by the headrest", () => {
    const m = move("massage.chair");
    const s = copiesOf(m.item!)[0];
    const r = sweep(m, runFor(m, s.id, { stop: null, loops: 1 }));
    const box = partBox(s.id, "chair.head").expandByScalar(0.2);
    for (const af of r.frames.filter((f) => f.phase === "loop")) expect(box.containsPoint(joint(af, "head"))).toBe(true);
  });
});

