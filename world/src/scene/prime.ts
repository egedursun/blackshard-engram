import * as THREE from "three";
import { Actor } from "../anim/actor";
import type { FxState, MoveDef } from "../anim/kits/types";
import { copiesOf } from "../anim/spots";
import { compactLive } from "../fx/compact";
import { cloneMaterials } from "../fx/glow";
import { HELD_NO_SHADOW } from "../fx/held";
import { buildLive, emptyFx } from "../fx/live";
import { PROP_BUILDS, buildProp } from "../fx/props";

export const PRIME = { samples: [0.25, 0.75], budget: 6, frame: 50, long: 3, calm: 10, calmGap: 20, steady: 1.5, patience: 8_000, steps: 30, most: 256, window: 31 };

export type Gpu = { primed: boolean; programs: number; cold: number };

type Renderer = Pick<THREE.WebGLRenderer, "compileAsync" | "render" | "info" | "getContext">;

export type Later = () => Promise<void>;

export class StillGroup extends THREE.Group {
  private held = true;

  settle(): void {
    this.held = false;
    try {
      this.updateMatrixWorld(true);
    } finally {
      this.held = true;
    }
  }

  override updateMatrixWorld(force?: boolean): void {
    if (!this.held) super.updateMatrixWorld(force);
  }
}

export function sliced(later: Later, budget = PRIME.budget, now: () => number = () => performance.now()): () => Promise<void> {
  let since = now();
  return async () => {
    if (now() - since < budget) return;
    await later();
    since = now();
  };
}

export function propKinds(): string[] {
  return Object.keys(PROP_BUILDS);
}

export function heldProp(kind: string): THREE.Object3D {
  const o = buildProp(kind);
  cloneMaterials(o);
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) {
      c.castShadow = !HELD_NO_SHADOW.test(kind);
      c.receiveShadow = true;
    }
  });
  return o;
}

export async function assemble(makers: readonly (() => THREE.Object3D)[], add: (o: THREE.Object3D) => void, pause: () => Promise<void>): Promise<void> {
  for (const make of makers) {
    add(make());
    await pause();
  }
}

export function statesOf(m: MoveDef, item: string): FxState[] {
  const s = copiesOf(m.item ?? "").find((c) => c.id === item);
  if (!s) return [];
  const start = m.startAt ? m.startAt(s) : { x: s.stand.x, y: s.stand.y, heading: s.look };
  const actor = new Actor({ start, robot: m.group === "robot" });
  actor.push({ type: "animation_start", start: 0, animation: m.id, item });
  const stop = m.enter + m.loop;
  actor.push({ type: "animation_stop", at: stop, animation: m.id });
  const out: FxState[] = [];
  for (const [from, length] of [
    [0, m.enter],
    [m.enter, m.loop],
    [stop, m.exit],
  ])
    for (const k of PRIME.samples) {
      const fx = actor.at(from + length * k).items.find((x) => x.id === item);
      if (fx) out.push(fx);
    }
  return out;
}

export async function litCopies(moves: readonly MoveDef[], add: (o: THREE.Object3D) => void, pause: () => Promise<void>): Promise<void> {
  const kinds = new Map<string, MoveDef[]>();
  for (const m of moves) if (m.item) kinds.set(m.item, [...(kinds.get(m.item) ?? []), m]);
  for (const [kind, list] of kinds) {
    const first = copiesOf(kind)[0];
    if (!first) continue;
    const live = buildLive(first.place);
    // Off the scene: its kit effects must not tell the venues' robots that the first table or seat has a guest.
    live.detached = true;
    compactLive(live);
    live.update({ ...emptyFx(0), lit: 1, flash: 0.5, lock: 1 });
    await pause();
    for (const m of list) {
      for (const s of statesOf(m, first.id)) live.update(s);
      await pause();
    }
    live.update({ ...emptyFx(0), lit: 1, flash: 0.5, lock: 1 });
    add(live.root);
    await pause();
  }
}

type Drawer = Pick<THREE.WebGLRenderer, "render" | "compileAsync" | "getViewport" | "setViewport" | "getScissor" | "setScissor" | "getScissorTest" | "setScissorTest">;

export function shapeOf(o: THREE.Object3D): string {
  const mesh = o as THREE.Mesh;
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const g = mesh.geometry as THREE.BufferGeometry | undefined;
  const attrs = g ? Object.entries(g.attributes).map(([k, v]) => `${k}${v.itemSize}`).sort().join(" ") : "";
  const morph = g ? Object.keys(g.morphAttributes).sort().join(" ") : "";
  const inst = o as THREE.InstancedMesh;
  const kind = [inst.isInstancedMesh, (o as THREE.SkinnedMesh).isSkinnedMesh, (o as THREE.BatchedMesh).isBatchedMesh, !!inst.instanceColor, !!inst.morphTexture].map(Boolean);
  return [mats.map((m) => m.uuid).join(" "), o.type, ...kind, o.castShadow, o.receiveShadow, attrs, morph].join("|");
}

function meshes(root: THREE.Object3D): THREE.Object3D[] {
  const all: THREE.Object3D[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).material) all.push(o);
  });
  return all;
}

export function drawn(root: THREE.Object3D): THREE.Object3D[] {
  const seen = new Set<string>();
  return meshes(root).filter((o) => {
    const k = shapeOf(o);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export async function drawnSoon(root: THREE.Object3D, pause: () => Promise<void>): Promise<THREE.Object3D[]> {
  const seen = new Set<string>();
  const out: THREE.Object3D[] = [];
  for (const o of meshes(root)) {
    const k = shapeOf(o);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(o);
    }
    await pause();
  }
  return out;
}

export function lightsOf(scene: THREE.Object3D): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  scene.traverse((o) => {
    if ((o as THREE.Light).isLight) out.push(o);
  });
  return out;
}

export function only<T>(scene: THREE.Object3D, part: readonly THREE.Object3D[], run: () => T, lights: readonly THREE.Object3D[] = lightsOf(scene)): T {
  const path = new Set<THREE.Object3D>();
  const climb = (o: THREE.Object3D | null) => {
    for (let p = o; p && p !== scene && !path.has(p); p = p.parent) path.add(p);
  };
  for (const l of lights) climb(l.parent);
  for (const o of part) climb(o);
  const kept: [THREE.Object3D, boolean][] = [];
  const hide = (o: THREE.Object3D) => {
    if (path.has(o) || (o as THREE.Light).isLight) return;
    kept.push([o, o.visible]);
    o.visible = false;
  };
  for (const c of scene.children) hide(c);
  for (const o of path) {
    if (!o.visible) {
      kept.push([o, false]);
      o.visible = true;
    }
    for (const c of o.children) hide(c);
  }
  const culled: [THREE.Object3D, boolean][] = [];
  const mats: THREE.Material[] = [];
  for (const o of part) {
    culled.push([o, o.frustumCulled]);
    o.frustumCulled = false;
    const m = (o as THREE.Mesh).material;
    if (m) for (const x of Array.isArray(m) ? m : [m]) if (!x.visible) mats.push(x);
  }
  for (const m of mats) m.visible = true;
  try {
    return run();
  } finally {
    for (const [o, v] of kept) o.visible = v;
    for (const [o, c] of culled) o.frustumCulled = c;
    for (const m of mats) m.visible = false;
  }
}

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

export function gpuWatch(renderer: Pick<Renderer, "getContext" | "info">): { gpu(primed: boolean): Gpu; arm(): void } {
  const gl = renderer.getContext();
  const real = gl.getProgramParameter.bind(gl);
  let armed = false;
  let cold = 0;
  gl.getProgramParameter = ((p: WebGLProgram, name: number) => {
    if (armed && name === gl.ACTIVE_UNIFORMS) cold++;
    return real(p, name);
  }) as typeof gl.getProgramParameter;
  return {
    gpu: (primed) => ({ primed, programs: renderer.info.programs?.length ?? 0, cold }),
    arm: () => {
      armed = true;
    },
  };
}
