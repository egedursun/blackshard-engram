import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { move } from "../../src/anim/kits";
import { NAP } from "../../src/anim/kits/naptime";
import { NAP_MOVES } from "../../src/anim/kits/nap";
import { cutSeconds } from "../../src/anim/play";
import type { BodyType } from "../../src/character/outfit";
import { DOZE, markLayer } from "../../src/fx/marks";
import { itemsFor } from "./harness";
import { loopAt, marked, snap } from "./beat";

const BODIES: BodyType[] = ["male", "female"];
const SEATS = ["sofa", "armchair", "swivel_chair", "hanging_chair", "window_seat"];

function headY(s: ReturnType<typeof snap>): number {
  return new THREE.Vector3().setFromMatrixPosition(s.af.skeleton.head).y + s.af.rootY;
}

function chestPitch(s: ReturnType<typeof snap>): number {
  return s.af.pose.joints.chest[0];
}

describe("nap at every sofa and comfortable armchair", () => {
  it("has one move for every nap seat kind and none for desk chairs or stools", () => {
    expect(NAP_MOVES.map((m) => m.item)).toEqual(SEATS);
    for (const m of NAP_MOVES) expect(m.group).toBe("idle_time");
  });

  for (const m of NAP_MOVES)
    for (const body of BODIES)
      it(`${m.id} sleeps with closed eyes, breathes slowly and lets light z's rise, then wakes with open eyes for the ${body} body`, () => {
        for (const item of itemsFor(m).filter((i): i is string => i !== null)) {
          const a = snap(m.id, loopAt(m.id, 0.25), { body, item });
          const b = snap(m.id, loopAt(m.id, 0.75), { body, item });
          for (const s of [a, b]) {
            expect(s.af.lids, `${item} eyes`).toBeGreaterThan(0.95);
            expect(marked(s, "doze"), `${item} z`).toBe(true);
            expect(marked(s, "zzz"), `${item} no bed z`).toBe(false);
          }
          expect(Math.abs(chestPitch(a) - chestPitch(b)), `${item} breath`).toBeGreaterThan(0.03);
          expect(m.loop).toBeGreaterThanOrEqual(4);
          const out = snap(m.id, m.enter * 0.2, { body, item });
          expect(out.af.lids, `${item} eyes open on the way in`).toBeLessThan(0.05);
          const stop = loopAt(m.id, 0.5);
          const woke = snap(m.id, stop + m.exit * (NAP.wake / m.exit) * NAP.lids.open[1] * 1.2, { body, item, stop });
          expect(woke.af.lids, `${item} eyes open first`).toBeLessThan(0.05);
          const up = snap(m.id, stop + m.exit + 0.05, { body, item, stop });
          expect(up.af.lids).toBe(0);
          expect(marked(up, "doze")).toBe(false);
          expect(headY(up), `${item} stands up`).toBeGreaterThan(1.3);
          const cut = cutSeconds(m);
          expect(cut).toBeLessThanOrEqual(1);
          expect(cut).toBeGreaterThanOrEqual(0.8);
          const early = snap(m.id, stop + cut * NAP.lids.cut[1] * 1.1, { body, item, stop, cut: true });
          expect(early.af.lids, `${item} a job opens the eyes at once`).toBeLessThan(0.05);
          const ready = snap(m.id, stop + cut + 0.02, { body, item, stop, cut: true });
          expect(headY(ready), `${item} is up within the quick exit`).toBeGreaterThan(1.3);
        }
      });

  it("lies along the sofa and reclines in the armchairs", () => {
    const lying = snap("nap.sofa", loopAt("nap.sofa", 0.5));
    const sitting = snap("nap.armchair", loopAt("nap.armchair", 0.5));
    expect(headY(lying)).toBeLessThan(headY(sitting));
    expect(move("nap.sofa").facing).toBe("free");
  });

  it("draws its light z's in one call that rise and grow", () => {
    const layer = markLayer();
    const solved = snap("nap.armchair", loopAt("nap.armchair", 0.5)).af;
    layer.update(solved, 1.3);
    layer.frame({ quaternion: new THREE.Quaternion(), perPx: 14 / 1440 });
    const g = layer.group.getObjectByName("fx.mark.doze")!;
    const meshes: THREE.Mesh[] = [];
    g.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    expect(meshes).toHaveLength(1);
    const ink = meshes[0] as THREE.InstancedMesh;
    expect(ink.isInstancedMesh).toBe(true);
    expect(ink.count).toBe(DOZE.count);
    expect((ink.material as THREE.MeshBasicMaterial).opacity).toBeLessThan(0.8);
    const at = new THREE.Matrix4();
    const ys: number[] = [];
    for (let i = 0; i < ink.count; i++) {
      ink.getMatrixAt(i, at);
      ys.push(new THREE.Vector3().setFromMatrixPosition(at).y);
    }
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.4);
  });
});
