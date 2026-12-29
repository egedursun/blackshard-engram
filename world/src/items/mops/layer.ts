import * as THREE from "three";
import { roomBox } from "../../house";
import type { MopsView } from "../../protocol";
import { MOP_LIGHT, MopFleet } from "./model";
import { Trail, makeScan, showScan, type Scan } from "./fx";
import { MOP_PLAN, heldAt, mopDocks, nextChange, poseOf, trailOf, type Dock, type MopPose, type TrailDot } from "./plan";

export const MOP_LAYER = { spinHz: 0.6, breatheHz: 0.35, quiet: 0.55, frozen: 0.35, ease: 9, substep: 1 / 120, reach: 6 };

export type Heard = { robot: number; x: number; y: number; heading: number; kind: MopPose["kind"]; moving: boolean; edge: "undock" | "dock" | "scan" | null };

function lightOf(p: MopPose, frozen: boolean, quiet: boolean, t: number): [string, number] {
  if (frozen) return [MOP_LIGHT.frozen, 1];
  const dim = quiet ? MOP_LAYER.quiet : 1;
  const breathe = 0.65 + 0.35 * Math.sin((t / 1000) * Math.PI * 2 * MOP_LAYER.breatheHz);
  switch (p.kind) {
    case "docked":
      return p.charging ? [MOP_LIGHT.charging, breathe * dim] : [MOP_LIGHT.ready, 0.8 * dim];
    case "scan":
      return [MOP_LIGHT.scanning, (0.75 + 0.25 * Math.sin(t / 60)) * dim];
    case "mop":
      return [MOP_LIGHT.mopping, breathe * dim];
    case "aside":
    case "wait":
      return [MOP_LIGHT.yielding, dim];
    default:
      return [MOP_LIGHT.going, dim];
  }
}

export class MopLayer {
  readonly group = new THREE.Group();
  private view: MopsView | null = null;
  private readonly docks: Map<string, Dock>;
  private readonly fleet: MopFleet;
  private readonly trail: Trail;
  private readonly scans: Scan[] = [];
  private readonly shown: number[] = [];
  private readonly edges: (string | null)[] = [];
  private spin = 0;
  private turning: number[] = [];
  private last = -1;
  private changed = true;
  private moved = false;
  private readonly bounds: THREE.Sphere[] = [];
  heard: Heard[] = [];

  constructor(readonly reduced = false) {
    this.group.name = "mops";
    this.docks = mopDocks();
    const n = Math.max(1, this.docks.size);
    this.fleet = new MopFleet(n);
    this.trail = new Trail(n * MOP_PLAN.trailMax);
    this.group.add(this.fleet.group, this.trail.mesh);
    for (let k = 0; k < n; k++) {
      const s = makeScan();
      this.scans.push(s);
      this.group.add(s.mesh);
      this.shown.push(NaN);
      this.edges.push(null);
      this.bounds.push(new THREE.Sphere(new THREE.Vector3(), MOP_LAYER.reach));
    }
    this.group.visible = false;
  }

  get quiet(): boolean {
    return this.view?.quiet ?? false;
  }

  set(view: MopsView | null): void {
    this.view = view;
    this.changed = true;
  }

  due(t: number): number {
    return this.view ? nextChange(this.view, heldAt(this.view, t)) : Infinity;
  }

  update(t: number): void {
    const view = this.view;
    if (!view || !view.robots.length) {
      this.group.visible = false;
      this.heard = [];
      return;
    }
    this.group.visible = true;
    const at = heldAt(view, t);
    const dt = this.last < 0 ? 0 : Math.min(0.25, Math.max(0, (t - this.last) / 1000));
    this.last = t;
    const frozen = view.frozen_at !== null && t >= view.frozen_at;
    let any = false;
    const heard: Heard[] = [];
    const dots: TrailDot[] = [];
    if (!frozen && !this.reduced) this.spin += dt * Math.PI * 2 * MOP_LAYER.spinHz;
    for (const r of view.robots) {
      const dock = this.docks.get(r.dock);
      if (!dock || r.index >= this.scans.length) continue;
      const p = poseOf(r, at, dock, Number.isFinite(this.shown[r.index]) ? this.shown[r.index] : null);
      const was = this.shown[r.index];
      let h = p.heading;
      if (Number.isFinite(was) && !this.reduced) {
        // A critically damped turn toward the heading the leg faces: its turn rate rises and falls smoothly, so a
        // robot that sets off in a new direction never starts turning at full speed (a first-order ease did).
        const w = MOP_LAYER.ease;
        let v = this.turning[r.index] ?? 0;
        h = was;
        for (let left = dt; left > 1e-9; left -= MOP_LAYER.substep) {
          const step = Math.min(MOP_LAYER.substep, left);
          const g = Math.atan2(Math.sin(p.heading - h), Math.cos(p.heading - h));
          v += (w * w * g - 2 * w * v) * step;
          h += v * step;
        }
        this.turning[r.index] = v;
      } else this.turning[r.index] = 0;
      this.shown[r.index] = h;
      const [light, level] = lightOf(p, frozen, view.quiet, t);
      this.fleet.place(r.index, p.x, p.y, h, p.moving || p.kind === "scan" ? this.spin : 0, light, level);
      const room = p.kind === "scan" && p.room ? roomBox(p.room) : null;
      showScan(this.scans[r.index], room, p.phase, room ? { x: p.x, y: p.y } : null);
      dots.push(...trailOf(r, at));
      this.bounds[r.index].center.set(p.x, 0.1, p.y);
      const kind = p.kind;
      const edge = kind === "undock" || kind === "dock" || kind === "scan" ? kind : null;
      const fresh = edge !== null && this.edges[r.index] !== edge ? edge : null;
      this.edges[r.index] = edge;
      heard.push({ robot: r.index, x: p.x, y: p.y, heading: h, kind, moving: p.moving && !frozen, edge: frozen ? null : fresh });
      any = any || (p.moving && !frozen) || kind === "scan";
    }
    this.trail.set(dots, MOP_PLAN.trailFade);
    this.fleet.commit();
    this.heard = heard;
    this.moved = any || dots.length > 0;
  }

  moving(seen: (b: THREE.Sphere) => boolean): boolean {
    const was = this.changed;
    this.changed = false;
    if (!this.group.visible) return was;
    return was || (this.moved && this.bounds.some((b) => seen(b)));
  }

  positions(): { x: number; y: number }[] {
    return this.heard.filter((h) => h.kind !== "docked" && h.kind !== "dock" && h.kind !== "undock").map((h) => ({ x: h.x, y: h.y }));
  }

  fx(): { trail: number; scans: number } {
    return { trail: this.trail.mesh.count, scans: this.scans.filter((s) => s.mesh.visible).length };
  }

  dispose(): void {
    this.fleet.dispose();
  }
}
