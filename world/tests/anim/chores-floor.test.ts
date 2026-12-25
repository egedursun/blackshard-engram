import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildCtx } from "../../src/anim/actor";
import { MULTI_STOP } from "../../src/anim/ekb";
import { FLOOR_KITS, homeShown } from "../../src/anim/kits/chores/floor";
import { FLOOR } from "../../src/anim/kits/chores/floor/common";
import { DUST } from "../../src/anim/kits/chores/floor/dust";
import { MOP } from "../../src/anim/kits/chores/floor/mop";
import { SWEEP } from "../../src/anim/kits/chores/floor/sweep";
import type { Ctx, FxState, MoveDef } from "../../src/anim/kits/types";
import { copiesOf } from "../../src/anim/spots";
import type { Frame } from "../../src/anim/frame";
import { hasProp } from "../../src/fx/props";
import { heldLayer } from "../../src/fx/held";
import { buildLive } from "../../src/fx/live";
import { builtAll } from "../models";
import { intersects, obbFrom } from "../obb";
import { itemsFor, runFor, staticSolids } from "./harness";

const MOVES: MoveDef[] = FLOOR_KITS.flatMap((k) => k.moves);
const byId = (id: string) => MOVES.find((m) => m.id === id)!;
const FLOOR_TOUCH = 0.01;
const SURFACE_TOUCH = 0.006;
const PROP_TOUCH = 0.004;
const STEP = 1 / 30;
const PARTS: Record<string, string[]> = { sweep: ["closet.broom"], mop: ["closet.mop", "closet.bucket"], dust: ["closet.cloth"], windows: ["closet.squeegee"] };
const TOOL: Record<string, string> = { sweep: "chore_broom", mop: "chore_mop", dust: "chore_cloth", windows: "chore_squeegee" };

function ctxOf(m: MoveDef): Ctx {
  const c = copiesOf("cleaning_closet")[0];
  return buildCtx(m, c.id, { x: c.stand.x, y: c.stand.y, heading: c.look }, null, false);
}

function loopFrames(m: MoveDef): { t: number; f: Frame }[] {
  const ctx = ctxOf(m);
  const out: { t: number; f: Frame }[] = [];
  for (let t = 0; t < m.loop; t += STEP) out.push({ t, f: m.frame(ctx, "loop", t, { cycle: 0, cut: false, from: null, stopped: null }) });
  return out;
}

function toolAt(f: Frame, kind: string): THREE.Vector3 {
  const h = f.held.find((x) => x.kind === kind)!;
  return new THREE.Vector3(...h.at!);
}

function boxesNamed(itemKind: string, name: string): THREE.Box3[] {
  const built = builtAll().find((b) => b.p.kind === itemKind)!;
  const out: THREE.Box3[] = [];
  built.root.updateMatrixWorld(true);
  built.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && mesh.name === name) out.push(new THREE.Box3().setFromObject(mesh));
  });
  return out;
}

function fx(move: string, phase: FxState["phase"], t: number, cut = false): FxState {
  return { move, phase, t, cycle: 0, k: 0, cut, stopped: null, after: 0, lit: 0, flash: 0, lock: 0, actor: null, time: 0, robot: false };
}

describe("floor chores take their tool from the cleaning closet", () => {
  it("are chores on the closet with the stops of the server and a prop for every tool", () => {
    for (const m of MOVES) {
      expect(m.group, m.id).toBe("chore");
      expect(m.item, m.id).toBe("cleaning_closet");
      expect(m.stops, m.id).toEqual(MULTI_STOP[m.id]);
      expect(m.enter, m.id).toBeGreaterThan(FLOOR.settle);
      expect(hasProp(TOOL[m.id]), m.id).toBe(true);
    }
    expect(MOVES.map((m) => m.id).sort()).toEqual(["dust", "mop", "sweep", "windows"]);
    expect(hasProp("chore_bucket")).toBe(true);
  });

  it("starts the loop where the enter ends and ends the exit back at the closet", () => {
    for (const m of MOVES) {
      const ctx = ctxOf(m);
      const info = { cycle: 0, cut: false, from: null, stopped: null };
      const a = m.frame(ctx, "enter", m.enter - 1e-6, info);
      const b = m.frame(ctx, "loop", 0, info);
      expect(Math.hypot(a.x - b.x, a.y - b.y), m.id).toBeLessThan(0.01);
      expect(toolAt(a, TOOL[m.id]).distanceTo(toolAt(b, TOOL[m.id])), m.id).toBeLessThan(0.02);
      const end = m.frame(ctx, "exit", m.exit, info);
      const c = copiesOf("cleaning_closet")[0];
      expect(Math.hypot(end.x - c.stand.x, end.y - c.stand.y), m.id).toBeLessThan(0.01);
      expect(end.held, m.id).toEqual([]);
    }
  });

  it("keeps the bristles and the mop pad on the floor while they work", () => {
    const sweep = loopFrames(byId("sweep")).filter(({ t }) => (t % SWEEP.stroke) / SWEEP.stroke < SWEEP.push);
    expect(sweep.length).toBeGreaterThan(20);
    for (const { t, f } of sweep) expect(toolAt(f, "chore_broom").y, `sweep ${t.toFixed(2)}`).toBeLessThan(FLOOR_TOUCH);
    const scrub = loopFrames(byId("mop")).filter(({ t }) => t < MOP.eight * MOP.eights);
    expect(scrub.length).toBeGreaterThan(40);
    for (const { t, f } of scrub) {
      const y = toolAt(f, "chore_mop").y;
      expect(y, `mop ${t.toFixed(2)}`).toBeLessThan(FLOOR_TOUCH);
      expect(y, `mop ${t.toFixed(2)}`).toBeGreaterThanOrEqual(0);
    }
  });

  it("dips the mop into the bucket standing beside the work", () => {
    const frames = loopFrames(byId("mop")).filter(({ t }) => t > MOP.eight * MOP.eights);
    const bucket = toolAt(frames[0].f, "chore_bucket");
    const over = frames.map(({ f }) => toolAt(f, "chore_mop")).filter((p) => Math.hypot(p.x - bucket.x, p.z - bucket.z) < 0.03);
    expect(over.length).toBeGreaterThan(10);
    expect(Math.min(...over.map((p) => p.y))).toBeLessThan(MOP.dipDepth + 0.01);
    expect(bucket.y).toBeLessThan(0.001);
  });

  it("wipes the bookshelf boards with the cloth resting on them", () => {
    const boards = boxesNamed("bookshelf", "shelf.board");
    const frames = loopFrames(byId("dust"));
    const wiping = frames.filter(({ t }) => t % DUST.span < DUST.span - DUST.move);
    expect(wiping.length).toBeGreaterThan(frames.length / 3);
    for (const { t, f } of wiping) {
      const p = toolAt(f, "chore_cloth");
      expect(boards.some((b) => Math.abs(b.max.y - p.y) < SURFACE_TOUCH && p.x > b.min.x && p.x < b.max.x && p.z > b.min.z && p.z < b.max.z), `dust ${t.toFixed(2)}`).toBe(true);
    }
    const heights = new Set(frames.map(({ f }) => toolAt(f, "chore_cloth").y).filter((y) => DUST.levels.some((l) => Math.abs(l - y) < 1e-6)).map((y) => y.toFixed(2)));
    expect(heights.size).toBe(DUST.levels.length);
  });

  it("draws the squeegee blade down the glass", () => {
    const panes = boxesNamed("glass_wall", "glasswall.pane");
    const frames = loopFrames(byId("windows"));
    let on = 0;
    for (const { f } of frames) {
      const p = toolAt(f, "chore_squeegee");
      if (panes.some((b) => b.distanceToPoint(p) < SURFACE_TOUCH)) on++;
    }
    expect(on / frames.length).toBeGreaterThan(0.5);
  });

  it("hides each tool in the closet while it is held and puts it back on a normal exit and on a cut", () => {
    for (const m of MOVES) {
      for (const part of PARTS[m.id]) {
        expect(homeShown(fx(m.id, "loop", 1))[part], `${m.id} loop`).toBe(0);
        expect(homeShown(fx(m.id, "idle", 0))[part], `${m.id} idle`).toBe(1);
        expect(homeShown(fx(m.id, "enter", 0.1))[part], `${m.id} before taking`).toBe(1);
        expect(homeShown(fx(m.id, "exit", m.exit))[part], `${m.id} exit end`).toBe(1);
        expect(homeShown(fx(m.id, "exit", 0.05, true))[part], `${m.id} cut start`).toBeLessThan(0.5);
        expect(homeShown(fx(m.id, "exit", m.exit, true))[part], `${m.id} cut end`).toBe(1);
      }
      for (const other of Object.values(PARTS).flat().filter((p) => !PARTS[m.id].includes(p))) expect(homeShown(fx(m.id, "loop", 1))[other], `${m.id} keeps ${other}`).toBe(1);
      const item = itemsFor(m)[0]!;
      const at = m.enter + m.loop * 0.4;
      const run = runFor(m, item, { stop: at, cut: true });
      const live = buildLive(copiesOf("cleaning_closet")[0].place);
      const end = run.actor.at(run.end);
      const s = end.items.find((x) => x.id === live.id);
      if (s) live.update(s);
      for (const part of PARTS[m.id]) expect(live.part(part)!.visible, `${m.id} ${part} back in the closet`).toBe(true);
      expect(end.held.filter((h) => h.opacity > 0.001), m.id).toEqual([]);
    }
  });

  for (const m of MOVES) {
    it(`${m.id} keeps its tools out of the furniture`, () => {
      const item = itemsFor(m)[0]!;
      const run = runFor(m, item, { loops: 1 });
      const s = run.spot!;
      const live = buildLive(s.place);
      const area: [number, number, number, number] = [0, 9, 10.5, 21.5];
      const statics = staticSolids(area, new Set(live.owners));
      const held = heldLayer();
      const hits = new Set<string>();
      for (let t = 0; t <= run.end; t += 1 / 10) {
        held.update(run.actor.at(t));
        held.group.updateMatrixWorld(true);
        held.group.children.forEach((o) => {
          if (!o.visible) return;
          o.traverse((c) => {
            const mesh = c as THREE.Mesh;
            if (!mesh.isMesh || !mesh.visible) return;
            const box = obbFrom(mesh.geometry, mesh.matrixWorld);
            const shrunk = { ...box, half: box.half.map((h) => Math.max(0, h - PROP_TOUCH)) };
            for (const st of statics) {
              if (st.name === "floor") continue;
              if (intersects(shrunk, st.obb)) hits.add(`${o.name} x ${st.name} at ${t.toFixed(1)}`);
            }
          });
        });
      }
      expect([...hits].slice(0, 8)).toEqual([]);
    });
  }
});
