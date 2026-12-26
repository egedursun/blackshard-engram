import * as THREE from "three";
import type { MoveDef } from "../../src/anim/kits/types";
import { applyPose } from "../../src/character/pose";
import { buildRig } from "../../src/character/rig";
import { lookFor, type BodyType } from "../../src/character/outfit";
import { heldLayer } from "../../src/fx/held";
import { buildLive } from "../../src/fx/live";
import { spot } from "../../src/anim/spots";
import { ISO } from "../../src/scene/camera";
import { FACE_VIEW, eyesOf, faceSeen, faceShown, longestAway } from "../../src/scene/face";
import { FACE_PHASES } from "./face-phases";
import { runFor } from "./harness";

export const VIEW = {
  fps: 30,
  hidden: 0.1,
  opaque: 0.35,
  head: [
    [0, 0.12, 0],
    [0, 0.12, 0.13],
    [0, 0.24, 0],
  ] as [number, number, number][],
  torso: ["chest", "spine", "neck"] as const,
};

export type Seen = { frames: number; away: number; turned: number; covered: number; worst: number; mean: number; hidden: number; at: number };

export function staged(m: MoveDef): boolean {
  return (m.group === "tool" || m.group === "activity" || m.group === "idle_time" || m.group === "chore") && m.facing !== "free";
}

export function seen(m: MoveDef, item: string | null, body: BodyType, occlusion = false): Seen {
  const run = runFor(m, item, { body, loops: 1 });
  const rig = buildRig(lookFor(body));
  const scene = new THREE.Group();
  scene.add(rig.root);
  const live = item ? buildLive(spot(item).place) : null;
  if (live) scene.add(live.root);
  const held = heldLayer();
  scene.add(held.group);
  const eyes = eyesOf(rig.root);
  const ray = new THREE.Raycaster();
  ray.far = 40;
  const blocked = (p: THREE.Vector3): boolean => {
    if (!live) return false;
    ray.set(p, ISO);
    return ray.intersectObject(live.root, true).some((h) => {
      const mesh = h.object as THREE.Mesh;
      for (let q: THREE.Object3D | null = mesh; q; q = q.parent) if (!q.visible) return false;
      if (mesh.name.startsWith("glow.") || mesh.name.startsWith("fx.")) return false;
      const mat = mesh.material as THREE.Material & { opacity?: number };
      return !Array.isArray(mat) && (mat.opacity ?? 1) > VIEW.opaque && h.distance > 0.02;
    });
  };
  const out: Seen = { frames: 0, away: 0, turned: 0, covered: 0, worst: 0, mean: 0, hidden: 0, at: -1 };
  const shown: boolean[] = [];
  const times: number[] = [];
  const n = Math.ceil(run.end * VIEW.fps);
  for (let i = 0; i <= n; i++) {
    const t = i / VIEW.fps;
    const af = run.actor.at(t);
    if (af.phase !== "loop") continue;
    if (!occlusion && FACE_PHASES[m.id]?.during(t - m.enter)) continue;
    rig.root.position.set(af.x, af.rootY, af.y);
    rig.root.rotation.y = af.heading;
    applyPose(rig, af.pose);
    if (live) {
      const s = af.items.find((x) => x.id === live.id);
      if (s) live.update(s);
    }
    held.update(af);
    scene.updateMatrixWorld(true);
    out.frames++;
    const f = faceSeen(rig.joints.head, eyes, [scene], ray);
    out.mean += f.angle;
    out.worst = Math.max(out.worst, f.angle);
    if (f.angle > FACE_VIEW.angle) out.turned++;
    if (f.hidden) out.covered++;
    shown.push(faceShown(f));
    times.push(t);
    if (occlusion && live) {
      const pts = [...VIEW.head.map((p) => new THREE.Vector3(...p).applyMatrix4(rig.joints.head.matrixWorld)), ...VIEW.torso.map((j) => new THREE.Vector3().setFromMatrixPosition(rig.joints[j].matrixWorld))];
      if (pts.every(blocked)) out.hidden++;
    }
  }
  if (out.frames) out.mean /= out.frames;
  out.away = longestAway(shown) / VIEW.fps;
  const first = shown.indexOf(false);
  out.at = first >= 0 ? times[first] : -1;
  return out;
}
