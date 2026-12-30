import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { PRIME, StillGroup, drawn, only, sliced } from "../src/scene/prime";
import { Primer } from "../src/scene/primer";

function lights(root: THREE.Object3D): THREE.Light[] {
  const out: THREE.Light[] = [];
  root.traverse((o) => {
    if ((o as THREE.Light).isLight) out.push(o as THREE.Light);
  });
  return out;
}

function box(mat: THREE.Material, name: string): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(), mat);
  m.name = name;
  return m;
}

describe("the shader primer", () => {
  it("draws only the chunk, keeps the scene and its lights visible, and puts everything back", () => {
    const scene = new THREE.Scene();
    const rig = new THREE.Group();
    const sun = new THREE.DirectionalLight();
    rig.add(sun);
    const hidden = new THREE.Group();
    hidden.visible = false;
    const a = box(new THREE.MeshBasicMaterial(), "a");
    const b = box(new THREE.MeshBasicMaterial(), "b");
    const off = new THREE.MeshBasicMaterial();
    off.visible = false;
    const c = box(off, "c");
    hidden.add(a, c);
    scene.add(rig, hidden, b);
    const seen = only(scene, [a, c], () => {
      const out: string[] = [];
      scene.traverseVisible((o) => {
        if ((o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.Material).visible) out.push(o.name);
      });
      return { out, lit: lights(scene).filter((l) => l.visible && l.parent!.visible).length, root: scene.visible, culled: a.frustumCulled };
    });
    expect(seen).toEqual({ out: ["a", "c"], lit: 1, root: true, culled: false });
    expect([hidden.visible, a.visible, b.visible, off.visible, a.frustumCulled, rig.visible, scene.visible]).toEqual([false, true, true, false, true, true, true]);
  });

  it("hides only the siblings along the chunk's path, never walking the rest of the scene", () => {
    const scene = new THREE.Scene();
    const far = new THREE.Group();
    const deep = Array.from({ length: 500 }, (_, i) => box(new THREE.MeshBasicMaterial(), `deep${i}`));
    far.add(...deep);
    let writes = 0;
    for (const d of deep) {
      let v = true;
      Object.defineProperty(d, "visible", {
        get: () => v,
        set: (x: boolean) => {
          writes++;
          v = x;
        },
      });
    }
    const near = new THREE.Group();
    const a = box(new THREE.MeshBasicMaterial(), "a");
    near.add(a, box(new THREE.MeshBasicMaterial(), "sibling"));
    scene.add(far, near, new THREE.AmbientLight());
    const out = only(scene, [a], () => {
      const seen: string[] = [];
      scene.traverseVisible((o) => {
        if ((o as THREE.Mesh).isMesh) seen.push(o.name);
      });
      return seen;
    });
    expect(out).toEqual(["a"]);
    expect(writes).toBe(0);
    expect(far.visible).toBe(true);
  });

  it("compiles a whole chunk with one call, so the scene's lights are gathered once per chunk", async () => {
    const scene = new THREE.Scene();
    const parts = Array.from({ length: 40 }, (_, i) => box(new THREE.MeshBasicMaterial(), `p${i}`));
    scene.add(...parts);
    const calls: number[] = [];
    const renderer = {
      compileAsync: (o: THREE.Object3D) => {
        calls.push(o.children.length);
        return Promise.resolve(o);
      },
      render: () => {},
      getViewport: (v: THREE.Vector4) => v,
      setViewport: () => {},
      getScissor: (v: THREE.Vector4) => v,
      setScissor: () => {},
      getScissorTest: () => false,
      setScissorTest: () => {},
    } as unknown as ConstructorParameters<typeof Primer>[0];
    const clock = { t: 0 };
    const p = new Primer(renderer, scene, new THREE.PerspectiveCamera(), () => clock.t);
    p.load(drawn(scene));
    for (let i = 0; i < 200 && !p.finished; i++) {
      clock.t += 16;
      p.step();
      await Promise.resolve();
      await Promise.resolve();
    }
    expect(p.finished).toBe(true);
    expect(calls.reduce((a, b) => a + b, 0)).toBe(40);
    expect(calls.length).toBeLessThan(40);
    expect(parts.every((x) => x.parent === scene)).toBe(true);
  });

  it("primes one object per material and shape, so a thousand copies cost one draw", () => {
    const scene = new THREE.Scene();
    const shared = new THREE.MeshStandardMaterial();
    for (let i = 0; i < 1000; i++) scene.add(box(shared, `copy${i}`));
    const shadowed = box(shared, "shadowed");
    shadowed.castShadow = true;
    const many = new THREE.InstancedMesh(new THREE.BoxGeometry(), shared, 4);
    scene.add(shadowed, many, box(new THREE.MeshStandardMaterial(), "other"));
    many.name = "instanced";
    expect(drawn(scene).map((o) => o.name)).toEqual(["copy0", "shadowed", "instanced", "other"]);
  });

  function fakeRenderer(cost: { ms: number }, clock: { t: number }) {
    const compiled: string[] = [];
    const draws: string[][] = [];
    const renderer = {
      compileAsync: (o: THREE.Object3D) => {
        o.traverse((x) => {
          if ((x as THREE.Mesh).isMesh) compiled.push(x.name);
        });
        return Promise.resolve(o);
      },
      render: (s: THREE.Scene) => {
        clock.t += cost.ms;
        const out: string[] = [];
        s.traverseVisible((o) => {
          if ((o as THREE.Mesh).isMesh) out.push(o.name);
        });
        draws.push(out);
      },
      getViewport: (v: THREE.Vector4) => v.set(0, 0, 100, 100),
      setViewport: () => {},
      getScissor: (v: THREE.Vector4) => v.set(0, 0, 100, 100),
      setScissor: () => {},
      getScissorTest: () => false,
      setScissorTest: () => {},
    } as unknown as ConstructorParameters<typeof Primer>[0];
    return { renderer, compiled, draws };
  }

  async function frames(p: Primer, clock: { t: number }, gap = 16, most = 500): Promise<number[]> {
    const sizes: number[] = [];
    for (let i = 0; i < most && !p.finished; i++) {
      clock.t += gap;
      p.step();
      sizes.push(p.size);
      await Promise.resolve();
      await Promise.resolve();
    }
    return sizes;
  }

  it("compiles the next chunk while it draws the one before, and draws everything once", async () => {
    const scene = new THREE.Scene();
    const parts = Array.from({ length: 300 }, (_, i) => box(new THREE.MeshBasicMaterial(), `p${i}`));
    scene.add(...parts);
    const clock = { t: 0 };
    const f = fakeRenderer({ ms: 0 }, clock);
    const p = new Primer(f.renderer, scene, new THREE.PerspectiveCamera(), () => clock.t);
    p.load(drawn(scene));
    await frames(p, clock);
    expect(p.finished).toBe(true);
    expect(f.compiled.sort()).toEqual(parts.map((x) => x.name).sort());
    expect(f.draws.flat().sort()).toEqual(parts.map((x) => x.name).sort());
    expect(parts.every((x) => x.visible && x.frustumCulled)).toBe(true);
  });

  it("sizes the next chunk to the frame budget from the last step's cost, and halves it after a long frame", async () => {
    const scene = new THREE.Scene();
    scene.add(...Array.from({ length: 2000 }, (_, i) => box(new THREE.MeshBasicMaterial(), `p${i}`)));
    const clock = { t: 0 };
    const cost = { ms: 0 };
    const f = fakeRenderer(cost, clock);
    const p = new Primer(f.renderer, scene, new THREE.PerspectiveCamera(), () => clock.t);
    p.load(drawn(scene));
    const least = 1;
    expect(p.size).toBe(least);
    const cheap = await frames(p, clock, 16, PRIME.calm + 3);
    expect(cheap.at(-1)).toBeGreaterThan(least);
    const before = p.size;
    cost.ms = PRIME.budget * 2;
    await frames(p, clock, 16, 2);
    expect(p.size).toBeLessThan(before);
    cost.ms = 0;
    const settled = p.size;
    const drawsBefore = f.draws.length;
    await frames(p, clock, PRIME.frame * 2, 2);
    expect(p.size).toBeLessThan(settled);
    expect(p.size).toBeGreaterThanOrEqual(least);
    expect(f.draws.length).toBeGreaterThanOrEqual(drawsBefore);
  });

  it("on a software GL whose every frame takes a second, it still starts and finishes in about its step count", async () => {
    const scene = new THREE.Scene();
    const parts = Array.from({ length: 3000 }, (_, i) => box(new THREE.MeshBasicMaterial(), `p${i}`));
    scene.add(...parts);
    const clock = { t: 0 };
    const f = fakeRenderer({ ms: 400 }, clock);
    const p = new Primer(f.renderer, scene, new THREE.PerspectiveCamera(), () => clock.t);
    p.load(drawn(scene));
    const sizes = await frames(p, clock, 1000, PRIME.calm + PRIME.steps * 2 + 5);
    expect(p.finished).toBe(true);
    expect(sizes.length).toBeLessThanOrEqual(PRIME.calm + PRIME.steps + 3);
    expect(Math.min(...sizes.slice(PRIME.calm))).toBeGreaterThanOrEqual(Math.ceil(3000 / PRIME.steps));
    expect(f.draws.flat().length).toBe(3000);
  });
});

describe("the primer waits for the screen to settle", () => {
  it("starts only after a run of calm frames, and a long frame restarts the count", async () => {
    const scene = new THREE.Scene();
    scene.add(box(new THREE.MeshBasicMaterial(), "only"));
    let compiled = 0;
    const renderer = {
      compileAsync: (o: THREE.Object3D) => {
        compiled++;
        return Promise.resolve(o);
      },
      render: () => {},
      getViewport: (v: THREE.Vector4) => v,
      setViewport: () => {},
      getScissor: (v: THREE.Vector4) => v,
      setScissor: () => {},
      getScissorTest: () => false,
      setScissorTest: () => {},
    } as unknown as ConstructorParameters<typeof Primer>[0];
    const clock = { t: 0 };
    const p = new Primer(renderer, scene, new THREE.PerspectiveCamera(), () => clock.t);
    p.load(drawn(scene));
    const tick = (gap: number) => {
      clock.t += gap;
      p.step();
    };
    for (let i = 0; i < PRIME.calm - 1; i++) tick(16);
    tick(PRIME.calmGap + 30);
    for (let i = 0; i < PRIME.calm - 1; i++) tick(16);
    expect(compiled).toBe(0);
    tick(16);
    expect(compiled).toBe(1);
  });
});

describe("the primer does not wait forever for a calm screen", () => {
  it("starts after its patience runs out although no frame run was calm", () => {
    const scene = new THREE.Scene();
    scene.add(box(new THREE.MeshBasicMaterial(), "only"));
    let compiled = 0;
    const renderer = {
      compileAsync: (o: THREE.Object3D) => {
        compiled++;
        return Promise.resolve(o);
      },
      render: () => {},
      getViewport: (v: THREE.Vector4) => v,
      setViewport: () => {},
      getScissor: (v: THREE.Vector4) => v,
      setScissor: () => {},
      getScissorTest: () => false,
      setScissorTest: () => {},
    } as unknown as ConstructorParameters<typeof Primer>[0];
    const clock = { t: 0 };
    const p = new Primer(renderer, scene, new THREE.PerspectiveCamera(), () => clock.t);
    p.load(drawn(scene));
    let frames = 0;
    while (compiled === 0 && frames < 1000) {
      clock.t += frames % 3 === 2 ? 200 : 16;
      p.step();
      frames++;
    }
    expect(compiled).toBe(1);
    expect(clock.t).toBeGreaterThanOrEqual(PRIME.patience);
    expect(clock.t).toBeLessThan(PRIME.patience + 500);
  });
});

describe("the warm set is built in slices", () => {
  it("yields once the frame budget is spent, and not before", async () => {
    const clock = { t: 0 };
    let yields = 0;
    const pause = sliced(async () => {
      yields++;
    }, PRIME.budget, () => clock.t);
    await pause();
    clock.t += PRIME.budget - 1;
    await pause();
    expect(yields).toBe(0);
    clock.t += 1;
    await pause();
    expect(yields).toBe(1);
    await pause();
    expect(yields).toBe(1);
  });
});

describe("the warm set stays out of the per-frame matrix walk", () => {
  it("keeps a still group's subtree out of the scene's matrix update and settles it once on demand", () => {
    const scene = new THREE.Scene();
    const still = new StillGroup();
    still.position.y = -40;
    const inner = new THREE.Group();
    inner.position.x = 2;
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    leaf.position.z = 3;
    inner.add(leaf);
    still.add(inner);
    const moving = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    scene.add(still, moving);
    let walked = 0;
    const count = THREE.Object3D.prototype.updateMatrix;
    THREE.Object3D.prototype.updateMatrix = function (this: THREE.Object3D) {
      walked++;
      count.call(this);
    };
    try {
      scene.updateMatrixWorld();
      expect(walked).toBe(2);
      expect(leaf.matrixWorld.elements[13]).toBe(0);
      still.settle();
      expect(new THREE.Vector3().setFromMatrixPosition(leaf.matrixWorld).toArray()).toEqual([2, -40, 3]);
      walked = 0;
      moving.position.x = 1;
      for (let i = 0; i < 60; i++) scene.updateMatrixWorld();
      expect(walked).toBe(120);
      expect(moving.matrixWorld.elements[12]).toBe(1);
    } finally {
      THREE.Object3D.prototype.updateMatrix = count;
    }
  });

  it("builds the warm set as a still group and settles it right before the primer draws it", () => {
    const main = readFileSync(join(__dirname, "..", "src", "main.ts"), "utf8");
    expect(main).toMatch(/const under = new StillGroup\(\);\n\s+under\.name = "warm";/);
    expect(main).toMatch(/under\.settle\(\);\n\s+primer\.load\(targets\);/);
  });
});

describe("a restored GPU context is primed before the house draws again", () => {
  it("compiles the scene's shaders in parallel before the next draw, draws nothing meanwhile, then warms up again", () => {
    const main = readFileSync(join(__dirname, "..", "src", "main.ts"), "utf8");
    const restore = main.slice(main.indexOf("stage.restored(() => {"));
    expect(restore).toMatch(/restoring = stage\.renderer\n\s+\.compileAsync\(stage\.scene, stage\.camera\)/);
    expect(restore).toMatch(/restoring = null;\n\s+warmed = false;/);
    expect(main).toMatch(/if \(restoring\) \{\n\s+frameCount\(lead\?\.phase \?\? "idle", frames, false\);\n\s+loop\.next\(false\);\n\s+return;\n\s+\}\n\s+warm\?\.primer\?\.step\(\);/);
  });

  it("waits for the station before it lists the shapes to warm, so the station's shaders are primed too", () => {
    const main = readFileSync(join(__dirname, "..", "src", "main.ts"), "utf8");
    expect(main).toMatch(/const stationDone = lateItems\n\s+\.then\(\(\) => import\("\.\/station"\)\)/);
    expect(main).toMatch(/\.then\(\(\) => stationDone\)\n\s+\.then\(\(\) => drawnSoon\(stage\.scene, pause\)\)/);
  });
});
