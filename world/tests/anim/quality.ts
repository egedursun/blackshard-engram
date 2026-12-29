import * as THREE from "three";
import { applyPose } from "../../src/character/pose";
import { buildRig } from "../../src/character/rig";
import { lookFor, type BodyType } from "../../src/character/outfit";
import { CAMERA_HEADING } from "../../src/anim/kits/kit";
import type { MoveDef } from "../../src/anim/kits/types";
import { heldLayer } from "../../src/fx/held";
import { buildLive } from "../../src/fx/live";
import { angleGap } from "../../src/items/place";
import { ISO } from "../../src/scene/camera";
import { onStationFloor } from "../../src/station/registry";
import { keptAt, seeThroughAll } from "../../src/station/seethrough";
import type { Live } from "../../src/anim/kits/types";
import { nearestOf, spot } from "../../src/anim/spots";
import { runFor, staticSolids } from "./harness";
import type { DressView } from "../../src/protocol/DressView";

export const QUALITY = {
  fps: 10,
  curl: (22 * Math.PI) / 180,
  knee: (22 * Math.PI) / 180,
  standing: -0.12,
  squat: -0.12,
  seatGap: 0.16,
  face: 0.1,
  facing: (100 * Math.PI) / 180,
  seam: 0.035,
  settle: 0.1,
  rising: 0.3,
  footStep: 0.01,
  footStill: 0.1,
};

export type Quality = { limits: string[]; squats: string[]; facing: number; occluded: number; frames: number; seam: number };

const D = 180 / Math.PI;

function supported(pelvis: THREE.Vector3, tops: THREE.Box3[]): boolean {
  return tops.some((b) => pelvis.x >= b.min.x - 0.05 && pelvis.x <= b.max.x + 0.05 && pelvis.z >= b.min.z - 0.05 && pelvis.z <= b.max.z + 0.05 && b.max.y <= pelvis.y + 0.02 && b.max.y >= pelvis.y - QUALITY.seatGap);
}

export function quality(m: MoveDef, item: string | null, body: BodyType, dress: DressView | null = null, prepare: ((live: Live) => void) | null = null): Quality {
  const run = runFor(m, item, { body, loops: Math.max(2, dress?.beats.length ?? 0), dress });
  const rig = buildRig(lookFor(body));
  const scene = new THREE.Group();
  scene.add(rig.root);
  const live = item ? buildLive(spot(item).place) : null;
  if (live) prepare?.(live);
  // The screen gives every item's materials the station's see-through cut (main.ts: seeThroughAll(items.group)); it
  // only cuts while the engram is on the station floor, and only where its window lies (keptAt, below).
  if (live) seeThroughAll(live.root);
  if (live) scene.add(live.root);
  const held = heldLayer();
  scene.add(held.group);
  const area = run.spot ? ([...run.spot.box] as [number, number, number, number]) : null;
  // A trip between places (a camp meal: the deck, the grill, a chair) has its loop at one of its stops: every stop it
  // goes to is in the area, as actor.ts resolves them (the nearest of each kind).
  const stops = run.spot && m.stops?.length ? m.stops.map((k) => k.replace(/\.alt$/, "")).map((k) => (k === run.spot!.kind ? run.spot! : nearestOf(k, run.spot!.stand))) : [];
  if (area && run.spot)
    for (const s of [run.spot, ...stops]) {
      const b = s.box;
      for (const p of [s.stand, s.pose, { x: b[0], y: b[1] }, { x: b[2], y: b[3] }]) {
        area[0] = Math.min(area[0], p.x);
        area[1] = Math.min(area[1], p.y);
        area[2] = Math.max(area[2], p.x);
        area[3] = Math.max(area[3], p.y);
      }
    }
  // The other places of a trip, built as the screen builds them (the chair a camp meal is eaten in).
  const others = stops.filter((x) => x.id !== run.spot?.id).filter((x, i, all) => all.findIndex((y) => y.id === x.id) === i).map((x) => buildLive(x.place));
  for (const o of others) o.root.updateMatrixWorld(true);
  const statics = area ? staticSolids([area[0] - 1, area[1] - 1, area[2] + 1, area[3] + 1], new Set(live ? live.owners : [])) : [];
  const out: Quality = { limits: [], squats: [], facing: 0, occluded: 0, frames: 0, seam: 0 };
  const ray = new THREE.Raycaster();
  const gaps: number[] = [];
  const n = Math.ceil(run.end * QUALITY.fps);
  for (let i = 0; i <= n; i++) {
    const t = i / QUALITY.fps;
    const af = run.actor.at(t);
    if (af.phase !== "loop") continue;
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
    gaps.push(angleGap(af.heading, CAMERA_HEADING));
    const j = af.pose.joints;
    const near = run.actor.at(t + QUALITY.settle);
    const moving = Math.abs(near.pose.hips[1] - af.pose.hips[1]) / QUALITY.settle > QUALITY.rising;
    const standing = af.pose.hips[1] > QUALITY.standing && !moving;
    const curl = j.spine[0] + j.chest[0];
    if (standing && curl > QUALITY.curl && !out.limits.some((x) => x.startsWith("curl"))) out.limits.push(`curl ${(curl * D).toFixed(0)}° at ${t.toFixed(1)}`);
    const before = run.actor.at(t - QUALITY.footStep).frame.feet;
    const after = run.actor.at(t + QUALITY.footStep).frame.feet;
    for (const side of ["L", "R"] as const) {
      const foot = af.frame.feet[side];
      const a = before[side];
      const b = after[side];
      const still = !!a && !!b && Math.abs(b.p[1] - a.p[1]) / (2 * QUALITY.footStep) < QUALITY.footStill;
      const planted = foot && foot.p[1] < 0.075 && still;
      const knee = j[`shin.${side}`][0];
      if (standing && planted && knee > QUALITY.knee && !out.limits.some((x) => x.startsWith("knee"))) out.limits.push(`knee ${(knee * D).toFixed(0)}° standing at ${t.toFixed(1)}`);
    }
    if (af.pose.hips[1] < QUALITY.squat && !moving) {
      const pelvis = new THREE.Vector3().setFromMatrixPosition(rig.joints.hips.matrixWorld);
      pelvis.y -= 0.1;
      const dyn: THREE.Box3[] = [];
      for (const l of [live, ...others]) if (l) l.root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh && mesh.visible) dyn.push(new THREE.Box3().setFromObject(mesh));
      });
      if (!supported(pelvis, [...statics.map((s) => s.aabb), ...dyn]) && !out.squats.length) out.squats.push(`hips ${af.pose.hips[1].toFixed(2)} with nothing under the pelvis at ${t.toFixed(1)}`);
    }
    const head = rig.joints.head.matrixWorld;
    const face = new THREE.Vector3(0, 0.13, 0.15).applyMatrix4(head);
    ray.set(face, ISO);
    ray.far = 40;
    const targets: THREE.Object3D[] = [held.group];
    if (live) targets.push(live.root.children[0]);
    // Where the engram is on the station floor, the screen's cut (station/seethrough.ts) thins what is in front of it:
    // a surface hides the face only as much as the screen keeps of it there.
    const cutAt = onStationFloor({ x: af.x, y: af.y }) ? { x: af.x, z: af.y } : null;
    const hit = ray.intersectObjects(targets, true).find((h) => {
      const mesh = h.object as THREE.Mesh;
      for (let q: THREE.Object3D | null = mesh; q; q = q.parent) if (!q.visible) return false;
      const mat = mesh.material as THREE.Material & { opacity?: number };
      return !Array.isArray(mat) && (mat.opacity ?? 1) * keptAt(mat, h.point, cutAt) > 0.35 && h.distance > 0.02;
    });
    if (hit) out.occluded++;
  }
  out.facing = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0;
  const seam = m.enter + m.loop;
  const h = 1 / 60;
  const world = (t: number) => {
    const f = run.actor.at(t);
    const place = new THREE.Matrix4().compose(new THREE.Vector3(f.x, f.rootY, f.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.heading), new THREE.Vector3(1, 1, 1));
    return Object.values(f.skeleton).map((x) => new THREE.Vector3().setFromMatrixPosition(x).applyMatrix4(place));
  };
  const [p3, p1, q1, q3] = [seam - 3 * h, seam - h, seam + h, seam + 3 * h].map(world);
  out.seam = Math.max(...p1.map((p, k) => p.distanceTo(q1[k]) - Math.max(p3[k].distanceTo(p), q1[k].distanceTo(q3[k]))));
  return out;
}
