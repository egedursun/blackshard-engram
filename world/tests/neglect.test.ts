import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { choresIn, choresParam } from "../src/live/chores";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CHORE_MS } from "../src/live/chores";
import { NEGLECT, NEGLECT_CHORES, NEGLECT_ENTER, NEGLECT_PLANT, NeglectLayer, choreMess, levelOf, neglectGeometry, neglectPieces, sameStages, stagesAt } from "../src/scene/neglect";
import { LAUNDRY } from "../src/anim/kits/chores/linen/laundry";
import { TRASH_BAG_OUT } from "../src/anim/kits/chores/kitchen/trash";
import { RECYCLER, SCRUBBER } from "../src/items/makine/dims";
import type { ChoreView, ServerEnvelope } from "../src/protocol";

const ALL = ["dishes", "wipe_table", "make_bed", "laundry", "fold", "iron", "trash", "sweep", "dust", "mop", "clean_bathroom", "windows"];
const H = 3_600_000;

const verts = (g: THREE.BufferGeometry | null) => g?.getAttribute("position")?.count ?? 0;

describe("the neglect in the house", () => {
  it("reads each due chore's stage from its stage times, and the upcoming ones show nothing", () => {
    const now = 10 * H;
    const chores: ChoreView[] = [
      { chore: "dishes", since: now - H, stages: [now - H, now - H, now + H] },
      { chore: "sweep", since: now - 30 * H, stages: [now - 30 * H, now - 6 * H, now - H] },
      { chore: "dust", since: now + H, stages: [now + H, now + 2 * H, now + 3 * H] },
    ];
    expect(stagesAt(chores, now)).toEqual({ dishes: 2, sweep: 3 });
    expect(sameStages({ dishes: 2 }, { dishes: 2 })).toBe(true);
    expect(sameStages({ dishes: 2 }, { dishes: 3 })).toBe(false);
    expect(choresParam("?chores=" + encodeURIComponent(JSON.stringify({ dishes: 3, mop: 1, iron: 0 })))!.map((c) => [c.chore, stagesAt([c], 1)[c.chore]])).toEqual([
      ["dishes", 3],
      ["mop", 1],
    ]);
    const env = (event: unknown) => ({ seq: 1, server_time: 0, event }) as unknown as ServerEnvelope;
    expect(choresIn(env({ type: "chores", chores }))).toEqual(chores);
    expect(choresIn(env({ type: "needs", open: true, at: 0, needs: [] }))).toBeNull();
  });

  it("draws every chore's neglect, grows it with the stage and clears it at once", () => {
    for (const chore of ALL) {
      const counts = [1, 2, 3].map((s) => {
        const b = neglectGeometry({ [chore]: s });
        return verts(b.solid) + verts(b.film) + verts(b.glass);
      });
      expect(counts[0], chore).toBeGreaterThan(0);
      expect(counts[2], chore).toBeGreaterThanOrEqual(counts[0]);
    }
    const clean = neglectGeometry({});
    expect([clean.solid, clean.film, clean.glass]).toEqual([null, null, null]);
    expect(neglectGeometry({ windows: 3 }).mist).toBe(NEGLECT.mist[2]);
    expect(neglectGeometry({ dust: 1 }).dust).toBe(NEGLECT.dust[0]);
  });

  it("is three meshes at most, whatever waits, and a done chore leaves nothing behind", () => {
    const layer = new NeglectLayer();
    const due = (stage: number): ChoreView[] => ALL.map((chore) => ({ chore, since: 0, stages: [0, stage >= 2 ? 0 : 1e15, stage >= 3 ? 0 : 1e15] }));
    expect(layer.set(due(3), 1)).toBe(true);
    layer.step(1 / 60, true);
    const meshes = layer.group.children.filter((c) => (c as THREE.Mesh).isMesh && c.visible);
    expect(meshes.length).toBeLessThanOrEqual(3);
    expect(layer.set(due(3), 2)).toBe(false);
    expect(layer.set([], 3)).toBe(true);
    for (let k = 0; k < 4 * 60; k++) layer.step(1 / 60);
    expect(layer.group.children.filter((c) => c.visible)).toHaveLength(0);
    expect(layer.fading).toBe(false);
  });

  it("reads the level between two stage times, and reaches a stage the piles brought forward at once", () => {
    const c: ChoreView = { chore: "sweep", since: 0, stages: [0, 10 * H, 30 * H] };
    expect([-1, 0, 5 * H, 10 * H, 20 * H, 30 * H, 99 * H].map((t) => levelOf(c, t))).toEqual([0, 1, 1.5, 2, 2.5, 3, 3]);
    expect(levelOf({ chore: "dishes", since: 0, stages: [0, 0, 24 * H] }, 6 * H)).toBe(2.25);
    expect(choresParam("?chores=" + encodeURIComponent(JSON.stringify({ make_bed: 1.5, trash: 2.5 })))!.map((v) => levelOf(v, 0))).toEqual([1.5, 2.5]);
  });

  it("only adds to a chore's mess as it builds: every piece of a stage lies in the next one, where it was", () => {
    for (const chore of ALL) {
      const mess = choreMess(chore);
      expect(mess.length, chore).toBeGreaterThan(0);
      expect(mess.every((p) => p.at > 0 && p.at <= 3 + 1e-9), chore).toBe(true);
      for (const s of [1, 2]) {
        const here = neglectPieces({ [chore]: s });
        const next = neglectPieces({ [chore]: s + 1 });
        for (const layer of ["solid", "film", "glass"] as const) {
          const ids = new Set(next[layer].map((p) => p.pose ? `${p.geo.id}:${p.key}:${p.at}` : `${p.geo.id}:${p.m.elements.map((e) => e.toFixed(5)).join(",")}`));
          for (const p of here[layer]) expect(ids.has(p.pose ? `${p.geo.id}:${p.key}:${p.at}` : `${p.geo.id}:${p.m.elements.map((e) => e.toFixed(5)).join(",")}`), `${chore} ${s} ${layer}`).toBe(true);
        }
      }
    }
    expect(Object.keys(NEGLECT_CHORES).sort()).toEqual([...ALL, "scrubber_filter", "tank_check"].sort());
  });

  it("keeps the chore lengths the server plays and the marks the moves clear at", () => {
    const rust = readFileSync(join(__dirname, "../server/src/rules/chores.rs"), "utf8");
    const table = rust.slice(rust.indexOf("pub const CHORE_MS"), rust.indexOf("];", rust.indexOf("pub const CHORE_MS")));
    const server = Object.fromEntries([...table.matchAll(/\("(\w+)",\s*(\d+)\s*\*\s*1000\)/g)].map((m) => [m[1], Number(m[2]) * 1000]));
    expect(server).toEqual(CHORE_MS);
    expect(NEGLECT_ENTER.trash[1]).toBe(TRASH_BAG_OUT);
    const H = SCRUBBER.hatch;
    expect(NEGLECT_PLANT).toEqual({
      scrubber: { hatch: { x0: H.x0, w: H.w, y0: H.y0, depth: H.depth }, bodyD: SCRUBBER.body.d },
      recycler: { tank: { z: RECYCLER.tank.z, d: RECYCLER.tank.d }, valve: { x: RECYCLER.valve.x, y: RECYCLER.valve.y }, skid: { h: RECYCLER.skid.h, d: RECYCLER.skid.d } },
    });
    const m = LAUNDRY.marks;
    expect(NEGLECT_ENTER.laundry).toEqual([m.step + m.dip, m.step + m.dip + m.lift]);
    expect(choreMess("trash").filter((p) => p.phase === "enter").length).toBeGreaterThan(0);
    expect(choreMess("laundry").every((p) => p.phase === "enter")).toBe(true);
  });
});
