import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { choresIn, choresParam } from "../src/live/chores";
import { NEGLECT, NeglectLayer, neglectGeometry, sameStages, stagesAt } from "../src/scene/neglect";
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
    const meshes = layer.group.children.filter((c) => (c as THREE.Mesh).isMesh && c.visible);
    expect(meshes.length).toBeLessThanOrEqual(3);
    expect(layer.set(due(3), 2)).toBe(false);
    expect(layer.set([], 3)).toBe(true);
    expect(layer.step(NEGLECT.fade)).toBe(true);
    expect(layer.group.children.filter((c) => c.visible)).toHaveLength(0);
  });

  const due = (stages: Record<string, number>): ChoreView[] => Object.entries(stages).map(([chore, s]) => ({ chore, since: 0, stages: [0, s >= 2 ? 0 : 1e15, s >= 3 ? 0 : 1e15] }));
  const mesh = (layer: NeglectLayer, name: string) => layer.group.getObjectByName(name) as THREE.Mesh;
  const opacity = (layer: NeglectLayer, name: string) => (mesh(layer, name).material as THREE.MeshStandardMaterial).opacity;
  const drawn = (layer: NeglectLayer) => layer.group.children.filter((c) => c.visible && verts((c as THREE.Mesh).geometry) > 0).length;

  it("fades a done chore's pieces out over the fade, leaves the others standing, then disposes them", () => {
    const layer = new NeglectLayer();
    layer.set(due({ dishes: 3, sweep: 2 }), 1, true);
    expect(verts(mesh(layer, "neglect.solid").geometry)).toBe(verts(neglectGeometry({ dishes: 3, sweep: 2 }).solid));
    expect(layer.set(due({ sweep: 2 }), 2)).toBe(true);
    const out = mesh(layer, "neglect.fade.out");
    const going = out.geometry;
    let disposed = false;
    going.addEventListener("dispose", () => (disposed = true));
    expect(out.visible).toBe(true);
    expect(verts(going)).toBe(verts(neglectGeometry({ dishes: 3 }).solid));
    expect(verts(mesh(layer, "neglect.solid").geometry)).toBe(verts(neglectGeometry({ sweep: 2 }).solid));
    expect(opacity(layer, "neglect.fade.out")).toBe(1);
    let last = 1;
    for (let k = 0; k < 9; k++) {
      expect(layer.step(NEGLECT.fade / 10)).toBe(true);
      expect(out.visible).toBe(true);
      expect(disposed).toBe(false);
      expect(opacity(layer, "neglect.fade.out")).toBeLessThan(last);
      last = opacity(layer, "neglect.fade.out");
    }
    expect(last).toBeGreaterThan(0);
    expect(layer.step(NEGLECT.fade / 10 + 1e-6)).toBe(true);
    expect(disposed).toBe(true);
    expect(out.visible).toBe(false);
    expect(verts(out.geometry)).toBe(0);
    expect(verts(mesh(layer, "neglect.solid").geometry)).toBe(verts(neglectGeometry({ sweep: 2 }).solid));
    expect(layer.step(1)).toBe(false);
    expect(layer.fading).toBe(false);
  });

  it("fades a grown stage's new pieces in, and the film and the mist between their levels", () => {
    const layer = new NeglectLayer();
    layer.set(due({ dishes: 1, windows: 1 }), 1, true);
    expect(layer.set(due({ dishes: 3, windows: 3, dust: 2 }), 2)).toBe(true);
    const into = mesh(layer, "neglect.fade.in");
    expect(into.visible).toBe(true);
    expect(opacity(layer, "neglect.fade.in")).toBe(0);
    expect(mesh(layer, "neglect.fade.glass").visible).toBe(true);
    expect(opacity(layer, "neglect.fade.glass")).toBe(0);
    expect(opacity(layer, "neglect.glass")).toBeCloseTo(NEGLECT.mist[0]);
    expect(opacity(layer, "neglect.film")).toBe(0);
    layer.step(NEGLECT.fade / 2);
    expect(opacity(layer, "neglect.fade.in")).toBeGreaterThan(0.2);
    expect(opacity(layer, "neglect.fade.in")).toBeLessThan(0.8);
    expect(opacity(layer, "neglect.glass")).toBeGreaterThan(NEGLECT.mist[0]);
    expect(opacity(layer, "neglect.glass")).toBeLessThan(NEGLECT.mist[2]);
    expect(opacity(layer, "neglect.film")).toBeGreaterThan(0);
    expect(opacity(layer, "neglect.film")).toBeLessThan(NEGLECT.dust[1]);
    layer.step(NEGLECT.fade / 2);
    expect(into.visible).toBe(false);
    expect(mesh(layer, "neglect.fade.glass").visible).toBe(false);
    const full = neglectGeometry({ dishes: 3, windows: 3, dust: 2 });
    expect(verts(mesh(layer, "neglect.solid").geometry)).toBe(verts(full.solid));
    expect(verts(mesh(layer, "neglect.glass").geometry)).toBe(verts(full.glass));
    expect([opacity(layer, "neglect.glass"), opacity(layer, "neglect.film")]).toEqual([NEGLECT.mist[2], NEGLECT.dust[1]]);
  });

  it("keeps every chore's fade within three draw calls over the still layer, and back to it after", () => {
    const rest = Object.fromEntries(ALL.map((c) => [c, 2]));
    for (const chore of ALL)
      for (const [from, to] of [
        [3, 0],
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 1],
      ]) {
        const before = { ...rest, [chore]: from };
        const after = { ...rest, [chore]: to };
        const layer = new NeglectLayer();
        layer.set(due(before), 1, true);
        const still = drawn(layer);
        expect(still, chore).toBeLessThanOrEqual(3);
        layer.set(due(after), 2);
        for (let k = 0; k < 4; k++) {
          expect(drawn(layer), `${chore} ${from}->${to}`).toBeLessThanOrEqual(still + 3);
          layer.step(NEGLECT.fade / 3);
        }
        const settled = new NeglectLayer();
        settled.set(due(after), 1, true);
        expect(drawn(layer), `${chore} ${from}->${to}`).toBe(drawn(settled));
        for (const name of ["neglect.solid", "neglect.film", "neglect.glass"]) expect(verts(mesh(layer, name).geometry), `${chore} ${name}`).toBe(verts(mesh(settled, name).geometry));
      }
  });

  it("shows a snapshot at once, and fades faster with reduced motion", () => {
    const layer = new NeglectLayer({ reducedMotion: true });
    layer.set(due({ trash: 2 }), 1, true);
    expect(layer.fading).toBe(false);
    expect(mesh(layer, "neglect.fade.in").visible).toBe(false);
    layer.set([], 2);
    expect(layer.fading).toBe(true);
    expect(NEGLECT.fadeReduced).toBeLessThan(NEGLECT.fade);
    layer.step(NEGLECT.fadeReduced);
    expect(layer.fading).toBe(false);
    expect(drawn(layer)).toBe(0);
  });
});
