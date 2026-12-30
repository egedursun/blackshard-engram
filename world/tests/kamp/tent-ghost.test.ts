import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { installKamp } from "./fixture";

installKamp();

const { move } = await import("../../src/anim/kits");
const { spot } = await import("../../src/anim/spots");
const { buildLive } = await import("../../src/fx/live");
const { GHOST_OPACITY } = await import("../../src/scene/instancer");
const { runFor } = await import("../anim/harness");
const { TENT_SHELL, shellPieces } = await import("../../src/anim/kits/kamp/tent");
const { station } = await import("../../src/station/layout");
const { kampScene } = await import("../../src/station/kamp/index");
const { tentGhost } = await import("../../src/station/kamp/flaps");

// The engram asleep in a tent is seen as the house sees a body behind a wall: while it is inside, the tent's shell on
// the camera's side (the flysheet and the gable facing the camera, the ridge, the poles and the guys) fades whole, all
// together, to the house's ghost opacity, and back as it comes out; the door flap on a ghosted gable fades with it.
// The far flysheet and the far gable stay solid behind it, and nothing inside (the groundsheet, the pad, the sleeping
// bag, the pillow, the pack, the lantern) is ever ghosted. An empty tent is solid all round.
const INSIDE = /^(tent\.(floor|pad|bag|pillow|pack|lantern\..*)|kamp_tent\.bag.*|lantern\..*)$/;

describe("the tent's shell", () => {
  const s = spot("kamp_tent_1");
  const m = move("kamp_sleep");
  const look = (mesh: THREE.Mesh) => mesh.material as THREE.MeshStandardMaterial;
  const meshes = (live: ReturnType<typeof buildLive>, test: (name: string) => boolean) => {
    const out: THREE.Mesh[] = [];
    live.model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && test(o.name)) out.push(o as THREE.Mesh);
    });
    return out;
  };

  it("is built of whole pieces: each gable one triangle (the front one two halves round a triangular door), no stepped layers", () => {
    const live = buildLive(s.place);
    const walls = meshes(live, (n) => n === "tent.wall");
    expect(walls.length).toBe(3);
    for (const w of walls) expect((w.geometry as THREE.BufferGeometry).getAttribute("position").count).toBeLessThan(40);
  });

  it("names which pieces ghost: the flysheet and the gable facing the camera and every line of the frame", () => {
    const live = buildLive(s.place);
    const { ghosted, solid, front } = shellPieces(live);
    const names = new Set(ghosted.map((x) => x.name));
    for (const n of TENT_SHELL.lines) expect(names.has(n), n).toBe(true);
    expect(ghosted.filter((x) => x.name === "tent.fly").length).toBe(1);
    expect(solid.filter((x) => x.name === "tent.fly").length).toBe(1);
    expect(ghosted.some((x) => x.name === "tent.wall")).toBe(true);
    expect(solid.some((x) => x.name === "tent.wall")).toBe(true);
    // The camp's tents open to the south, toward the camera: the front gable (and the door flap with it) ghosts.
    expect(front).toBe(true);
    for (const x of ghosted) expect(INSIDE.test(x.name), x.name).toBe(false);
  });

  it("is solid all round in an empty tent", () => {
    const live = buildLive(s.place);
    live.update({ move: null, phase: "idle", t: 0, cycle: 0, k: 0, cut: false, stopped: null, after: 0, lit: 0, flash: 0, lock: 0, actor: null, time: 0, robot: false });
    for (const f of meshes(live, () => true)) {
      expect(look(f).opacity, f.name).toBe(1);
      expect(look(f).transparent && f.name.startsWith("tent."), f.name).toBe(false);
    }
  });

  it("ghosts the near shell whole and together while the engram lies inside, keeps the far side and everything inside solid, and fades smoothly", () => {
    const live = buildLive(s.place);
    const { ghosted, solid } = shellPieces(live);
    const inside = meshes(live, (n) => INSIDE.test(n));
    expect(inside.length).toBeGreaterThan(4);
    const run = runFor(m, s.id, { body: "male", loops: 1 });
    let last = 1;
    let step = 0;
    let lying = 0;
    for (let t = 0; t <= run.end; t += 1 / 30) {
      const af = run.actor.at(t);
      const st = af.items.find((i) => i.id === s.id);
      if (st) live.update(st);
      const o = look(ghosted[0]).opacity;
      // Every shell piece at the same opacity in every frame: the shell fades as one.
      for (const g of ghosted) expect(look(g).opacity, g.name).toBeCloseTo(o, 6);
      step = Math.max(step, Math.abs(o - last));
      last = o;
      for (const x of [...solid, ...inside]) expect(look(x).opacity, x.name).toBe(1);
      if (af.phase === "loop") {
        lying++;
        for (const g of ghosted) {
          expect(look(g).opacity, g.name).toBeCloseTo(GHOST_OPACITY, 5);
          expect(look(g).depthWrite, g.name).toBe(false);
        }
      }
    }
    expect(lying).toBeGreaterThan(0);
    // Faded over the crawl through the door, never popped.
    expect(step).toBeLessThan(0.05);
    // Out again and standing at the stand: solid.
    expect(last).toBe(1);
    for (const g of ghosted) expect(look(g).transparent, g.name).toBe(false);
  });

  it("fades the door flap with a ghosted front gable: the merged flap folds away and its ghost copy shows at the shell's opacity", () => {
    const v = station.venues.find((x) => x.id === "kamp")!;
    const layer = kampScene(v, { reducedMotion: true });
    const id = layer.flaps.doors[0].id;
    layer.update!(0, 1 / 30, []);
    const copy = layer.flaps.ghosts.children.find((c) => c.name === `kamp.flap.ghost.${id}`) as THREE.Mesh;
    expect(copy.visible).toBe(false);
    const shut = layer.flaps.hem(0);
    expect(shut).toBeLessThan(0.15);
    tentGhost(id, 1);
    layer.update!(0.03, 1 / 30, []);
    expect(copy.visible).toBe(true);
    expect((copy.material as THREE.Material).opacity).toBeCloseTo(GHOST_OPACITY, 5);
    expect(Number.isFinite(layer.flaps.hem(0)) && layer.flaps.hem(0) > shut + 0.5).toBe(true);
    tentGhost(id, 0);
    layer.update!(0.06, 1 / 30, []);
    expect(copy.visible).toBe(false);
    expect(layer.flaps.hem(0)).toBeCloseTo(shut, 5);
  });
});
