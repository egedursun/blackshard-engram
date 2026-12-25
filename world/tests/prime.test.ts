import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { PRIME, Primer, drawn, only, sliced } from "../src/scene/prime";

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
        compiled.push(o.name);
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
