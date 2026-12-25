import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { choresIn, choresParam } from "../src/live/chores";
import { NEGLECT, NeglectLayer, neglectGeometry, sameStages, stagesAt } from "../src/scene/neglect";
import type { ChoreView, ServerEnvelope } from "../src/protocol";

const ALL = ["dishes", "wipe_table", "make_bed", "laundry", "fold", "iron", "trash", "sweep", "dust", "mop", "clean_bathroom", "windows"];
const H = 3_600_000;

const verts = (g: THREE.BufferGeometry | null) => (g ? g.getAttribute("position").count : 0);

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
    expect(layer.group.children.filter((c) => c.visible)).toHaveLength(0);
  });
});
