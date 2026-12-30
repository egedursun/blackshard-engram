import * as THREE from "three";
import type { RenderError } from "../protocol/RenderError";
import { poster } from "./frame-stats";

// The safety net under the frame loop (scene/loop.ts catches a frame that throws). An error is reported once per
// distinct message, as a render_error line in the log, and counted for frame_stats. When the same error comes back on
// following frames, the scene is checked for a mesh three.js cannot cull (no geometry, no positions it can bound, a
// non-finite bound) and that mesh is set aside on a layer no camera sees, so the rest of the world keeps drawing.
// The render smoke script and tests/render-bounds.test.ts fail on any render_error: this keeps the owner's screen
// alive, it never hides a bug.
export const GUARD = { layer: 31, repeat: 2, route: "/api/render-error", stackLines: 4 };

export function unboundable(mesh: THREE.Mesh): string | null {
  const g = mesh.geometry as THREE.BufferGeometry | null | undefined;
  if (!g) return "no geometry";
  if (!g.attributes?.position) return null;
  const own = mesh as THREE.Mesh & { boundingSphere?: THREE.Sphere | null; computeBoundingSphere?: () => void };
  try {
    const s = own.boundingSphere !== undefined && own.computeBoundingSphere ? (own.computeBoundingSphere(), own.boundingSphere) : (g.computeBoundingSphere(), g.boundingSphere);
    return s && Number.isFinite(s.radius) ? null : "no bounds";
  } catch (e) {
    return String(e);
  }
}

/// Sets aside every visible mesh three.js could not cull. Returns their names.
export function quarantine(root: THREE.Object3D): string[] {
  const out: string[] = [];
  root.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || mesh.userData.quarantined) return;
    const why = unboundable(mesh);
    if (!why) return;
    mesh.userData.quarantined = why;
    mesh.layers.set(GUARD.layer);
    out.push(mesh.name || mesh.type);
  });
  return out;
}

export type Send = (report: RenderError) => void;

export function postRenderError(fetcher: typeof fetch = fetch): Send {
  return poster<RenderError>(GUARD.route, fetcher);
}

export class RenderGuard {
  errors = 0;
  private readonly told = new Set<string>();
  private last = "";
  private repeats = 0;
  quarantined: string[] = [];

  constructor(
    private readonly scene: () => THREE.Object3D,
    private readonly send: Send,
    private readonly log: (line: string) => void = (line) => console.error(line),
    private readonly counted?: () => void,
  ) {}

  failed(error: unknown): void {
    this.errors++;
    this.counted?.();
    const e = error as { message?: string; stack?: string } | null;
    const message = String(e?.message ?? error).slice(0, 300);
    this.repeats = message === this.last ? this.repeats + 1 : 1;
    this.last = message;
    let set: string[] = [];
    if (this.repeats >= GUARD.repeat) {
      set = quarantine(this.scene());
      this.quarantined.push(...set);
    }
    if (this.told.has(message) && !set.length) return;
    this.told.add(message);
    const stack = String(e?.stack ?? "").split("\n").slice(0, GUARD.stackLines).join(" | ");
    this.log(`render_error ${message}`);
    this.send({ message, stack, mesh: set.join(" ") || "", repeats: this.repeats, quarantined: this.quarantined.length });
  }

}
