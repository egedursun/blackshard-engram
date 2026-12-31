import * as THREE from "three";

import { PRIME, lightsOf, only, type Drawer } from "./prime";

// The shader warm-up's stepper (docs/en/architecture.md "Warm-up in batches"). It runs only after the world opens, so
// main.ts loads it after the first frame and it stays out of the startup JavaScript (LAZY in vite.config.ts).
type Chunk = { part: THREE.Object3D[]; done: boolean };

export class Primer {
  private queue: THREE.Object3D[] = [];
  private compiling: Chunk | null = null;
  private last: number | null = null;
  private calm = 0;
  private started = false;
  private gaps: number[] = [];
  private total = 0;
  private since: number | null = null;
  size = 1;
  loaded = false;

  constructor(
    private readonly renderer: Drawer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.Camera,
    private readonly now: () => number = () => performance.now(),
  ) {}

  private lights: THREE.Object3D[] = [];

  load(targets: readonly THREE.Object3D[]): void {
    this.queue = [...targets];
    this.lights = lightsOf(this.scene);
    this.total = targets.length;
    this.loaded = true;
  }

  get finished(): boolean {
    return this.loaded && this.queue.length === 0 && this.compiling === null;
  }

  private get typical(): number {
    if (!this.gaps.length) return 0;
    const sorted = [...this.gaps].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }

  private get least(): number {
    return this.typical > PRIME.frame ? Math.max(1, Math.ceil(this.total / PRIME.steps)) : 1;
  }

  step(): void {
    if (!this.loaded) return;
    const began = this.now();
    this.since ??= began;
    const gap = this.last === null ? 0 : began - this.last;
    if (this.last !== null && gap > 0) {
      this.gaps.push(gap);
      if (this.gaps.length > PRIME.window) this.gaps.shift();
    }
    const long = gap > Math.max(PRIME.frame, this.typical * PRIME.long);
    if (!this.started) {
      this.calm = this.last !== null && gap <= Math.max(PRIME.calmGap, this.typical * PRIME.steady) ? this.calm + 1 : 0;
      this.last = began;
      if (this.calm < PRIME.calm && began - this.since < PRIME.patience) return;
      this.started = true;
      this.size = Math.max(this.size, this.least);
    }
    if (long) this.size = Math.max(this.least, Math.floor(this.size / 2));
    const ready = this.compiling?.done ? this.compiling : null;
    if (ready) {
      this.draw(ready.part);
      this.compiling = null;
    }
    if (!this.compiling && this.queue.length) this.compiling = this.compile(this.queue.splice(0, this.size));
    this.last = began;
    const spent = this.now() - began;
    if (!long) this.size = Math.max(this.least, Math.min(PRIME.most, this.size * 2, Math.floor((this.size * PRIME.budget) / Math.max(spent, 0.25))));
  }

  private compile(part: THREE.Object3D[]): Chunk {
    const c: Chunk = { part, done: false };
    const finish = () => {
      c.done = true;
    };
    const batch = new THREE.Object3D();
    batch.children = part;
    this.renderer.compileAsync(batch, this.camera, this.scene).then(finish, finish);
    return c;
  }

  private draw(part: readonly THREE.Object3D[]): void {
    const r = this.renderer;
    const view = r.getViewport(new THREE.Vector4());
    const scissor = r.getScissor(new THREE.Vector4());
    const cut = r.getScissorTest();
    r.setViewport(0, 0, 1, 1);
    r.setScissor(0, 0, 1, 1);
    r.setScissorTest(true);
    const auto = this.scene.matrixWorldAutoUpdate;
    this.scene.matrixWorldAutoUpdate = false;
    try {
      only(this.scene, part, () => r.render(this.scene, this.camera), this.lights);
    } finally {
      this.scene.matrixWorldAutoUpdate = auto;
      r.setViewport(view);
      r.setScissor(scissor);
      r.setScissorTest(cut);
    }
  }
}
