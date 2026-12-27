import * as THREE from "three";
import { itemPlacements } from "../items/catalog";
import { TV, TV_KIND, screenLocal } from "../items/tv";
import type { Seen } from "../scene/motion";
import { Raster } from "../tv/raster";
import { showKey, type Painter, type Show } from "../tv/show";

export const SCREEN = { cols: 128, rows: 72, fps: 12, nearPx: 60, max: 65535, lift: 0.002 };

export type ScreenView = { camera: THREE.Camera; perPx: number; hidden: (owner: string) => boolean };

export type ScreenSpot = { name: string; kind: string; at: readonly [number, number, number]; w: number; h: number; cols?: number; rows?: number; material?: () => THREE.Material; order?: number };

export function tvSpot(): ScreenSpot {
  return { name: "fx.tv", kind: TV_KIND, at: screenLocal(), w: TV.active.w, h: TV.active.h };
}

export type ScreenStats = { on: boolean; shown: boolean; seen: boolean; near: boolean; paints: number; channel: string | null; program: string | null };

const LINEAR = (() => {
  const out = new Uint16Array(256);
  const c = new THREE.Color();
  for (let i = 0; i < 256; i++) out[i] = Math.round(c.setScalar(i / 255).convertSRGBToLinear().r * SCREEN.max);
  return out;
})();

export function screenGeometry(cols: number, rows: number, w: number, h: number): THREE.BufferGeometry {
  const n = cols * rows;
  const pos = new Float32Array(n * 12);
  const nor = new Float32Array(n * 12);
  const idx = new Uint32Array(n * 6);
  const pw = w / cols;
  const ph = h / rows;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      const x0 = -w / 2 + i * pw;
      const y1 = h / 2 - j * ph;
      const corners = [x0, y1 - ph, x0 + pw, y1 - ph, x0 + pw, y1, x0, y1];
      for (let c = 0; c < 4; c++) {
        pos.set([corners[c * 2], corners[c * 2 + 1], 0], k * 12 + c * 3);
        nor.set([0, 0, 1], k * 12 + c * 3);
      }
      idx.set([k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3], k * 6);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  const color = new THREE.BufferAttribute(new Uint16Array(n * 12), 3, true);
  color.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute("color", color);
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

let material: THREE.MeshBasicMaterial | null = null;

export function screenMaterial(): THREE.MeshBasicMaterial {
  material ??= new THREE.MeshBasicMaterial({ vertexColors: true });
  return material;
}

export function upload(r: Raster, attr: THREE.BufferAttribute): void {
  const out = attr.array as Uint16Array;
  const d = r.data;
  for (let p = 0, n = r.w * r.h; p < n; p++) {
    const red = LINEAR[d[p * 4]];
    const green = LINEAR[d[p * 4 + 1]];
    const blue = LINEAR[d[p * 4 + 2]];
    for (let c = 0; c < 4; c++) {
      const o = p * 12 + c * 3;
      out[o] = red;
      out[o + 1] = green;
      out[o + 2] = blue;
    }
  }
  attr.needsUpdate = true;
}

export function defaultPainter(): Promise<Painter> {
  return import("../tv/paint").then((m) => m.paint);
}

type Panel = { owner: string; mesh: THREE.Mesh; box: THREE.Box3 };

export class ScreenLayer {
  readonly group = new THREE.Group();
  readonly raster: Raster;
  readonly stats: ScreenStats = { on: false, shown: false, seen: false, near: false, paints: 0, channel: null, program: null };
  private readonly panels: Panel[] = [];
  private readonly frustum = new THREE.Frustum();
  private readonly m = new THREE.Matrix4();
  private show: Show | null = null;
  private key = "";
  private painter: Painter | null = null;
  private loading: Promise<void> | null = null;
  private next = 0;
  private dirty = false;
  private loaded: (() => void) | null = null;
  private fresh = false;
  private content = false;
  private readonly linked: ScreenLayer[] = [];

  constructor(
    private readonly load: () => Promise<Painter> = defaultPainter,
    readonly spot: ScreenSpot = tvSpot(),
  ) {
    this.group.name = spot.name;
    this.raster = new Raster(spot.cols ?? SCREEN.cols, spot.rows ?? SCREEN.rows);
    const geo = screenGeometry(this.raster.w, this.raster.h, spot.w, spot.h);
    for (const p of itemPlacements().filter((q) => q.kind === spot.kind)) {
      const holder = new THREE.Group();
      holder.position.set(p.x, 0, p.z);
      holder.rotation.y = p.yaw;
      const mesh = new THREE.Mesh(geo, spot.material?.() ?? screenMaterial());
      mesh.name = `${spot.name}.screen`;
      mesh.renderOrder = spot.order ?? 0;
      const [x, y, z] = spot.at;
      mesh.position.set(x, y, z + SCREEN.lift);
      mesh.visible = false;
      mesh.frustumCulled = true;
      holder.add(mesh);
      this.group.add(holder);
      holder.updateMatrixWorld(true);
      this.panels.push({ owner: p.id, mesh, box: new THREE.Box3().setFromObject(mesh) });
    }
  }

  get bounds(): THREE.Box3 {
    const out = new THREE.Box3();
    for (const p of this.panels) out.union(p.box);
    return out;
  }

  set(show: Show | null): void {
    const key = showKey(show);
    if (key === this.key) return;
    this.key = key;
    this.show = show;
    this.next = 0;
    this.dirty = true;
    this.fresh = true;
    this.content = false;
    this.stats.on = show !== null;
    this.stats.channel = show?.channel ?? null;
    this.stats.program = show?.program ?? null;
    if (show && !this.painter && !this.loading)
      this.loading = this.load().then((p) => {
        this.painter = p;
        this.next = 0;
        this.dirty = true;
        this.loaded?.();
      });
  }

  private look(camera: THREE.Camera): void {
    camera.updateMatrixWorld();
    this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.m);
  }

  step(time: number, view: ScreenView): boolean {
    const on = this.show !== null && this.painter !== null;
    this.look(view.camera);
    let shown = false;
    let seen = false;
    for (const p of this.panels) {
      const visible = on && !view.hidden(p.owner);
      shown ||= visible;
      seen ||= visible && this.frustum.intersectsBox(p.box);
    }
    const near = view.perPx > 0 && this.spot.w / view.perPx >= SCREEN.nearPx;
    this.stats.shown = shown;
    this.stats.seen = seen;
    this.stats.near = near;
    let painted = false;
    if (seen && (near || this.fresh) && time >= this.next && this.painter && this.show) {
      this.painter(this.raster, this.show, Math.max(0, time - this.show.since));
      for (const p of this.panels) upload(this.raster, p.mesh.geometry.getAttribute("color") as THREE.BufferAttribute);
      this.stats.paints++;
      this.next = time + 1 / SCREEN.fps;
      this.fresh = false;
      this.content = true;
      this.dirty = true;
      painted = true;
    }
    for (const p of this.panels) {
      const visible = on && this.content && !view.hidden(p.owner);
      if (p.mesh.visible === visible) continue;
      p.mesh.visible = visible;
      this.dirty = true;
    }
    return painted;
  }

  dueMs(time: number): number {
    const own = !this.stats.seen || (!this.stats.near && !this.fresh) ? Infinity : Math.max(0, (this.next - time) * 1000);
    return Math.min(own, ...this.linked.map((l) => l.dueMs(time)));
  }

  link(other: ScreenLayer): void {
    this.linked.push(other);
  }

  moving(seen: Seen): boolean {
    const d = this.dirty;
    this.dirty = false;
    const others = this.linked.map((l) => l.moving(seen));
    return (d && seen(this.bounds)) || others.some(Boolean);
  }

  onLoad(cb: () => void): void {
    this.loaded = cb;
  }

  ready(): Promise<void> {
    return this.loading ?? Promise.resolve();
  }
}
