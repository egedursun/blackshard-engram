import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { animScript } from "../src/anim/scripts";
import { sceneScript } from "../src/anim/scenes";
import { pieces } from "../src/items/catalog";
import { GHOSTING, Ghosting, coverage, framePoints, keepOf, ownerParts, type OwnerParts } from "../src/scene/occlusion";
import { buildWorld } from "../src/world";
import { ISO } from "../src/scene/camera";
import { buildBatches, type Batches } from "../src/scene/instancer";

const FPS = 30;
let batches: Batches;
let index: Map<string, OwnerParts>;

beforeAll(() => {
  const ps = pieces();
  batches = buildBatches(ps);
  index = ownerParts(ps, batches.prototype);
});

type Run = { sets: Set<string>[]; live: Set<string>[]; times: number[] };

function run(script: ReturnType<typeof animScript>, from = 0, to = script.length): Run {
  const g = new Ghosting(index);
  const actor = script.cast[0].actor;
  const out: Run = { sets: [], live: [], times: [] };
  for (let t = from; t <= to; t += 1 / FPS) {
    const f = actor.at(t);
    const live = new Set(f.items.map((i) => i.id));
    out.sets.push(new Set(g.update(framePoints(f), { x: f.x, z: f.y }, t, live)));
    out.live.push(live);
    out.times.push(t);
  }
  return out;
}

function toggles(r: Run): Map<string, number[]> {
  const n = new Map<string, number[]>();
  for (let i = 1; i < r.sets.length; i++) {
    const a = r.sets[i - 1];
    const b = r.sets[i];
    for (const id of new Set([...a, ...b])) if (a.has(id) !== b.has(id)) n.set(id, [...(n.get(id) ?? []), r.times[i]]);
  }
  return n;
}

const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): OwnerParts => {
  const b = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
  return { box: b.clone(), parts: [b] };
};

describe("screen-space ghosting", () => {
  it("counts only boxes between the body and the camera", () => {
    const body = [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0.3, 0)];
    const front = box(0.5, 0, 0.5, 1.5, 2, 1.5);
    const behind = box(-1.5, 0, -1.5, -0.5, 2, -0.5);
    expect(coverage(front, body)).toBe(1);
    expect(coverage(behind, body)).toBe(0);
    const p = body[0].clone().addScaledVector(ISO, 3);
    expect(coverage(box(p.x - 0.1, p.y - 0.1, p.z - 0.1, p.x + 0.1, p.y + 0.1, p.z + 0.1), body)).toBe(0.5);
  });

  it("enters above the enter threshold, holds through brief dips and leaves after the hold time", () => {
    const parts = new Map([["wall", box(0.5, 0, 0.5, 1.5, 2, 1.5)]]);
    const g = new Ghosting(parts);
    const points = (n: number) => Array.from({ length: 10 }, (_, i) => (i < n ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(5, 1, -5)));
    expect(g.update(points(1), { x: 0, z: 0 }, 0, new Set()).has("wall")).toBe(false);
    expect(g.update(points(2), { x: 0, z: 0 }, 0.1, new Set()).has("wall")).toBe(true);
    expect(g.update(points(0), { x: 0, z: 0 }, 0.2, new Set()).has("wall")).toBe(true);
    expect(g.update(points(1), { x: 0, z: 0 }, 0.5, new Set()).has("wall")).toBe(true);
    expect(g.update(points(0), { x: 0, z: 0 }, 0.5 + GHOSTING.hold * 0.9, new Set()).has("wall")).toBe(true);
    expect(g.update(points(0), { x: 0, z: 0 }, 0.5 + GHOSTING.hold * 1.1, new Set()).has("wall")).toBe(false);
  });

  it("never ghosts a kept (active) item or the item the character stands or sits in", () => {
    const parts = new Map([["desk", box(0.5, 0, 0.5, 1.5, 2, 1.5)], ["cabin", box(-0.5, 0, -0.5, 1.5, 2.4, 1.5)]]);
    const g = new Ghosting(parts);
    const body = [new THREE.Vector3(0, 1, 0)];
    expect([...g.update(body, { x: 0, z: 0 }, 0, new Set(["desk"]))]).toEqual([]);
  });

  it("does not ghost neighbouring stations or desks that do not cover the character", () => {
    const cases: [string, RegExp][] = [
      ["shell_run", /^hacker_station_/],
      ["draw", /^drawing_table_/],
      ["external_mcp", /^plasma_core_/],
      ["doc_read", /^editing_desk_/],
    ];
    for (const [id, other] of cases) {
      const r = run(animScript({ id, body: "male", stop: 12 }), 0, 14);
      const bad = new Set<string>();
      r.sets.forEach((s, i) => {
        const f = r.times[i];
        for (const o of s) if (other.test(o) && !r.live[i].has(o)) bad.add(`${o}@${f.toFixed(2)}`);
      });
      const loopBad = [...bad].filter((b) => {
        const t = Number(b.split("@")[1]);
        return t > 4 && t < 12;
      });
      expect(loopBad, id).toEqual([]);
    }
  });

  it("never flickers: an item keeps each ghost state for at least the hold time", () => {
    for (const id of ["external_mcp", "shell_run", "draw", "wine", "toilet", "chess", "read", "plants", "trigger_create", "exercise.weights", "shower"]) {
      const r = run(animScript({ id, body: "female", stop: 10 }), 0, 16);
      for (const [o, ts] of toggles(r)) {
        expect(ts.length, `${id} ${o}`).toBeLessThanOrEqual(6);
        for (let i = 1; i < ts.length; i++) expect(ts[i] - ts[i - 1], `${id} ${o} at ${ts[i].toFixed(2)}`).toBeGreaterThanOrEqual(GHOSTING.hold - 1e-6);
      }
    }
  });

  it("never ghosts the item in use", () => {
    for (const id of ["trigger_create", "plants", "read", "lounge", "wine", "shower", "toilet", "sleep", "shell_run"]) {
      const r = run(animScript({ id, body: "male", stop: 10 }), 0, 14);
      r.sets.forEach((s, i) => {
        for (const o of s) expect(r.live[i].has(o), `${id} ${o} at ${r.times[i].toFixed(2)}`).toBe(false);
      });
    }
  });

  it("never ghosts the armchair the agent sits in, even when the walk in had ghosted it", () => {
    const script = animScript({ id: "handheld", body: "male", stop: 10 });
    const actor = script.cast[0].actor;
    const world = buildWorld(null);
    world.sync(script.cast);
    const g = new Ghosting(index);
    const seat = actor.at(3);
    const behind = framePoints(seat).map((p) => p.clone().add(new THREE.Vector3(-0.7, -0.3, -0.7)));
    expect(g.update(behind, { x: seat.x - 0.7, z: seat.y - 0.7 }, 0, new Set()).has("armchair_1")).toBe(true);
    for (let t = 0.05; t <= 12; t += 1 / FPS) {
      const frames = world.update(t);
      const f = frames.get("agent")!;
      const keep = keepOf(world.lives.values(), f);
      if (f.items.some((i) => i.id === "armchair_1")) {
        expect(keep.has("armchair_1"), `kept at ${t.toFixed(2)}`).toBe(true);
        expect(g.update(framePoints(f), { x: f.x, z: f.y }, t, keep).has("armchair_1"), `ghosted at ${t.toFixed(2)}`).toBe(false);
      } else g.update(framePoints(f), { x: f.x, z: f.y }, t, keep);
    }
    expect(keepOf([], { items: [{ id: "armchair_1" }] }).has("armchair_1")).toBe(true);
    expect(keepOf([{ owners: ["sofa_1", "sofa_1.extra0"] }], null)).toEqual(new Set(["sofa_1", "sofa_1.extra0"]));
  });

  it("leaves neighbouring robot bays solid while a robot holds in its dock", () => {
    const script = sceneScript("dock_in", 1, "male");
    const r = run(script as ReturnType<typeof animScript>, script.length - 2.5, script.length - 0.6);
    for (const s of r.sets) expect([...s].filter((o) => o.startsWith("robot_bay_"))).toEqual([]);
  });

  it("draws a ghost as one clean front layer: depth pre-pass, front faces only, no shadows", () => {
    for (const owner of ["wine_corner_1", "weight_bench_1", "robot_bay_2", "hacker_station_2"]) {
      const g = batches.ghost(owner);
      let depth = 0;
      let colour = 0;
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        expect(m.castShadow).toBe(false);
        const mat = m.material as THREE.Material;
        if (m.name === "ghost.depth") {
          depth++;
          expect(mat.colorWrite).toBe(false);
          expect(mat.depthWrite).toBe(true);
          expect(m.renderOrder).toBe(0);
        } else {
          colour++;
          expect(mat.transparent).toBe(true);
          expect(mat.depthWrite).toBe(false);
          expect(mat.side).toBe(THREE.FrontSide);
          expect(mat.depthFunc).toBe(THREE.LessEqualDepth);
          expect(m.renderOrder).toBe(1);
        }
      });
      expect(depth, owner).toBeGreaterThan(0);
      expect(colour, owner).toBeGreaterThanOrEqual(depth);
    }
  });
});
