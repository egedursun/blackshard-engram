import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { installKamp } from "./fixture";

installKamp();

const { move } = await import("../../src/anim/kits");
const { spot } = await import("../../src/anim/spots");
const { buildLive } = await import("../../src/fx/live");
const { GHOST_OPACITY } = await import("../../src/scene/instancer");
const { ISO } = await import("../../src/scene/camera");
const { runFor } = await import("../anim/harness");

// The engram asleep in a tent is seen as the house sees a body behind its furniture: while it is inside, the tent's
// flysheet on the camera's side fades to the house's ghost opacity, and back as it comes out. The far flysheet and
// the floor stay solid, and an empty tent is solid all round.
describe("the tent's near flysheet", () => {
  const s = spot("kamp_tent_1");
  const m = move("kamp_sleep");

  const flies = (live: ReturnType<typeof buildLive>) => {
    const out: THREE.Mesh[] = [];
    live.model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o.name === "tent.fly") out.push(o as THREE.Mesh);
    });
    live.root.updateMatrixWorld(true);
    // The camera's side: the fly whose centre is further toward the camera from the tent's middle.
    const mid = new THREE.Vector3(s.place.x, 0, s.place.z);
    const toward = (f: THREE.Mesh) => new THREE.Vector3().setFromMatrixPosition(f.matrixWorld).sub(mid).dot(ISO);
    out.sort((a, b) => toward(b) - toward(a));
    return { near: out[0], far: out[1] };
  };
  const look = (mesh: THREE.Mesh) => mesh.material as THREE.MeshStandardMaterial;

  it("is solid in an empty tent", () => {
    const live = buildLive(s.place);
    live.update({ move: null, phase: "idle", t: 0, cycle: 0, k: 0, cut: false, stopped: null, after: 0, lit: 0, flash: 0, lock: 0, actor: null, time: 0, robot: false });
    const { near, far } = flies(live);
    for (const f of [near, far]) {
      expect(look(f).opacity).toBe(1);
      expect(look(f).transparent).toBe(false);
    }
  });

  it("ghosts the near fly while the engram lies inside, keeps the far fly and the floor solid, and fades smoothly", () => {
    const live = buildLive(s.place);
    const { near, far } = flies(live);
    const floor = live.part("tent.floor") as THREE.Mesh;
    const run = runFor(m, s.id, { body: "male", loops: 1 });
    let last = 1;
    let step = 0;
    let lying = 0;
    for (let t = 0; t <= run.end; t += 1 / 30) {
      const af = run.actor.at(t);
      const st = af.items.find((i) => i.id === s.id);
      if (st) live.update(st);
      const o = look(near).opacity;
      step = Math.max(step, Math.abs(o - last));
      last = o;
      expect(look(far).opacity).toBe(1);
      expect(look(far).transparent).toBe(false);
      expect((floor.material as THREE.Material).opacity).toBe(1);
      if (af.phase === "loop") {
        lying++;
        expect(o).toBeCloseTo(GHOST_OPACITY, 5);
        expect(look(near).depthWrite).toBe(false);
      }
    }
    expect(lying).toBeGreaterThan(0);
    // Faded over the crawl through the door, never popped.
    expect(step).toBeLessThan(0.05);
    // Out again and standing at the stand: solid.
    expect(last).toBe(1);
    expect(look(near).transparent).toBe(false);
  });
});
