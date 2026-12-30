import * as THREE from "three";
import type { ActorFrame } from "../../src/anim/actor";
import type { Vec3 } from "../../src/character/pose";
import type { Held } from "../../src/anim/frame";
import type { Spot } from "../../src/anim/kits/types";
import { move } from "../../src/anim/moves";
import { spot } from "../../src/anim/spots";
import { heldMatrix } from "../../src/fx/held";
import { buildProp } from "../../src/fx/props";
import { toLocal } from "../../src/items/place";
import { itemsFor, runFor } from "./harness";
import { snap } from "./beat";

export const POUR = {
  step: 1 / 30,
  tilt: 0.5,
  peak: 0.9,
  low: 0.03,
  reach: 0.03,
  join: 0.03,
  samples: 3,
  level: Math.PI / 2 + 0.1,
};

export type Opening = { at: THREE.Vector3; r: number; box?: { hw: number; hd: number } };

export type PourSpec = {
  move: string;
  vessel: RegExp;
  mouth: Vec3 | ((kind: string) => Vec3);
  lip?: (kind: string) => number;
  into: (s: Spot, af: ActorFrame, mouth: THREE.Vector3) => Opening;
  stream?: string;
  item?: string;
  sealed?: RegExp;
};

export type Pouring = { t: number; af: ActorFrame; held: Held; m: THREE.Matrix4 };

const UP = new THREE.Vector3(0, 1, 0);

function tiltOf(m: THREE.Matrix4): number {
  return new THREE.Vector3(0, 1, 0).transformDirection(m).angleTo(UP);
}

export function heldWorld(af: ActorFrame, kind: RegExp): { held: Held; m: THREE.Matrix4 } | null {
  const held = af.held.find((h) => kind.test(h.kind) && h.opacity > 0.5);
  return held ? { held, m: heldMatrix(af, held) } : null;
}

export function pourFrames(spec: PourSpec, item: string): Pouring[] {
  const m = move(spec.move);
  const run = runFor(m, item, { loops: 1 });
  const all: (Pouring & { tilt: number })[] = [];
  for (let t = 0; t <= run.end; t += POUR.step) {
    const af = run.actor.at(t);
    const w = heldWorld(af, spec.vessel);
    if (w) all.push({ t, af, held: w.held, m: w.m, tilt: tiltOf(w.m) });
  }
  // A source at the levels it drains to through the pour (`.d<n>`, `.f<n>`) is one vessel: one peak.
  const family = (kind: string) => kind.replace(/\.[fd]\d+$/, "");
  const peaks = new Map<string, number>();
  for (const p of all) peaks.set(family(p.held.kind), Math.max(peaks.get(family(p.held.kind)) ?? 0, p.tilt));
  return all.filter((p) => {
    const peak = peaks.get(family(p.held.kind))!;
    return peak >= POUR.tilt && p.tilt >= POUR.peak * peak;
  });
}

function mouthOf(spec: PourSpec, kind: string, m: THREE.Matrix4): THREE.Vector3 {
  const at = new THREE.Vector3(...(typeof spec.mouth === "function" ? spec.mouth(kind) : spec.mouth)).applyMatrix4(m);
  const lip = spec.lip?.(kind) ?? 0;
  if (!lip) return at;
  const axis = new THREE.Vector3(0, 1, 0).transformDirection(m);
  const down = new THREE.Vector3(0, -1, 0).addScaledVector(axis, axis.y);
  return down.lengthSq() < 1e-9 ? at : at.addScaledVector(down.normalize(), lip);
}

const vertices = new Map<string, THREE.Vector3[]>();

function propVertices(kind: string): THREE.Vector3[] {
  let v = vertices.get(kind);
  if (!v) {
    const o = buildProp(kind);
    o.updateMatrixWorld(true);
    v = [];
    o.traverse((c) => {
      const mesh = c as THREE.Mesh;
      if (!mesh.isMesh) return;
      const pos = mesh.geometry.getAttribute("position");
      for (let i = 0; i < pos.count; i++) v!.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
    });
    vertices.set(kind, v);
  }
  return v;
}

function streamTop(o: THREE.Object3D): THREE.Vector3 {
  o.updateWorldMatrix(true, false);
  return new THREE.Vector3(0, 0.5, 0).applyMatrix4(o.matrixWorld);
}

export function pourProblems(spec: PourSpec, item = spec.item ?? (itemsFor(move(spec.move))[0] as string)): string[] {
  const s = spot(item);
  const frames = pourFrames(spec, item);
  if (!frames.length) return [`${spec.move}: no pour found`];
  const out: string[] = [];
  const once = (key: string, msg: string) => {
    if (!out.some((x) => x.startsWith(key))) out.push(`${key} ${msg}`);
  };
  if (spec.sealed) {
    const run = runFor(move(spec.move), item, { loops: 1 });
    for (let t = 0; t <= run.end; t += POUR.step) {
      const w = heldWorld(run.actor.at(t), spec.sealed);
      if (w && tiltOf(w.m) > POUR.level) {
        once(`${spec.move} sealed`, `${w.held.kind} tips mouth down still closed at ${t.toFixed(2)}`);
        break;
      }
    }
  }
  for (const p of frames) {
    const mouth = mouthOf(spec, p.held.kind, p.m);
    const low = Math.min(...propVertices(p.held.kind).map((v) => v.clone().applyMatrix4(p.m).y));
    if (mouth.y - low > POUR.low) once(`${spec.move} ${p.held.kind} mouth`, `is ${(mouth.y - low).toFixed(3)} m above the lowest point of the ${p.held.kind} at ${p.t.toFixed(2)}`);
    const o = spec.into(s, p.af, mouth);
    if (mouth.y <= o.at.y) once(`${spec.move} ${p.held.kind} height`, `mouth ${(o.at.y - mouth.y).toFixed(3)} m below the opening at ${p.t.toFixed(2)}`);
    if (o.box) {
      const [mx, mz] = toLocal(s.place, mouth.x, mouth.z);
      const [ox, oz] = toLocal(s.place, o.at.x, o.at.z);
      if (Math.abs(mx - ox) > o.box.hw || Math.abs(mz - oz) > o.box.hd) once(`${spec.move} ${p.held.kind} aim`, `mouth outside the opening at ${p.t.toFixed(2)}`);
    } else {
      const d = Math.hypot(mouth.x - o.at.x, mouth.z - o.at.z);
      if (d > o.r + POUR.reach) once(`${spec.move} ${p.held.kind} aim`, `mouth ${d.toFixed(3)} m from the opening at ${p.t.toFixed(2)}`);
    }
  }
  if (spec.stream) {
    const mid = frames.slice(Math.floor(frames.length * 0.2), Math.ceil(frames.length * 0.8));
    const picks = Array.from({ length: POUR.samples }, (_, i) => mid[Math.floor(((i + 0.5) * mid.length) / POUR.samples)]).filter(Boolean);
    for (const p of picks) {
      const sn = snap(spec.move, p.t, { item });
      const stream = sn.live?.parts(spec.stream).find((x) => x.visible) ?? null;
      if (!stream) {
        once(`${spec.move} stream`, `not shown at ${p.t.toFixed(2)}`);
        continue;
      }
      const w = heldWorld(sn.af, spec.vessel)!;
      const mouth = mouthOf(spec, w.held.kind, w.m);
      const d = streamTop(stream).distanceTo(mouth);
      if (d > POUR.join) once(`${spec.move} stream`, `starts ${d.toFixed(3)} m from the mouth at ${p.t.toFixed(2)}`);
    }
  }
  return out;
}
