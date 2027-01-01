import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { KITS } from "../../src/anim/kits";
import { applyPose } from "../../src/character/pose";
import { buildRig, type Rig } from "../../src/character/rig";
import { BODIES, BUILDS, type BodyType, type Build, type Look } from "../../src/character/outfit";
import { corners, partsOf } from "../obb";
import { shrink } from "../models";
import { BODY_SHRINK, bodiesFor, feedNearby, itemsFor, type Solid } from "./harness";
import { depth, freePlaces, loopPlaces, type Places } from "./clip";
import { pending } from "./pending";
import { inSlice, sliceName, type Slice } from "./slice";

export const CLOSED = { top: 0.02, step: 0.01, lift: 0.005, hole: 0.0005, hem: 0.02 };

export type Dressed = { name: string; look: (body: BodyType, build: Build) => Look };

const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;

const EDGES: [number, number][] = [];
for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) if ([1, 2, 4].includes(a ^ b)) EDGES.push([a, b]);

function shown(o: THREE.Object3D): boolean {
  for (let q: THREE.Object3D | null = o; q; q = q.parent) if (!q.visible) return false;
  return true;
}

function under(o: THREE.Object3D, name: string): boolean {
  for (let q: THREE.Object3D | null = o.parent; q; q = q.parent) if (q.name === name) return true;
  return false;
}

function meshes(rig: Rig, test: (m: THREE.Mesh) => boolean): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  rig.root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && shown(m) && test(m)) out.push(m);
  });
  return out;
}

type Frame = { o: THREE.Vector3; down: THREE.Vector3; across: THREE.Vector3; view: THREE.Vector3 };

function section(points: THREE.Vector3[], f: Frame, c: number): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of EDGES) {
    const da = points[a].clone().sub(f.o).dot(f.down) - c;
    const db = points[b].clone().sub(f.o).dot(f.down) - c;
    if (da * db > 0 || da === db) continue;
    const p = points[a].clone().lerp(points[b], da / (da - db)).sub(f.o);
    out.push([p.dot(f.across), p.dot(f.view)]);
  }
  return out;
}

function cut(points: THREE.Vector3[], f: Frame, c: number): [number, number, number, number] | null {
  const pts = section(points, f, c);
  if (!pts.length) return null;
  return [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))];
}

function within(points: THREE.Vector3[], f: Frame, c: number, near: number, far: number): [number, number] | null {
  let poly = section(points, f, c);
  if (poly.length < 3) return null;
  const mx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
  const mw = poly.reduce((s, p) => s + p[1], 0) / poly.length;
  poly.sort((p, q) => Math.atan2(p[1] - mw, p[0] - mx) - Math.atan2(q[1] - mw, q[0] - mx));
  for (const [edge, keep] of [
    [near, (w: number) => w >= near],
    [far, (w: number) => w <= far],
  ] as const) {
    const next: [number, number][] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if (keep(a[1])) next.push(a);
      if (keep(a[1]) !== keep(b[1])) next.push([a[0] + ((b[0] - a[0]) * (edge - a[1])) / (b[1] - a[1]), edge]);
    }
    poly = next;
    if (!poly.length) return null;
  }
  return [Math.min(...poly.map((p) => p[0])), Math.max(...poly.map((p) => p[0]))];
}

function hole(spans: [number, number][], from: number, to: number): [number, number] | null {
  let at = from;
  for (const [a, b] of [...spans].sort((p, q) => p[0] - q[0])) {
    if (b <= at) continue;
    if (a > at + CLOSED.hole) return [at, Math.min(a, to)];
    at = b;
    if (at >= to) return null;
  }
  return at >= to - CLOSED.hole ? null : [at, to];
}

export function openings(rig: Rig, props: Solid[] = []): string[] {
  const out: string[] = [];
  const J = rig.joints;
  const across = new THREE.Vector3().setFromMatrixColumn(J.hips.matrixWorld, 0).normalize();
  const hipOf = (s: "L" | "R") => new THREE.Vector3().setFromMatrixPosition(J[`thigh.${s}`].matrixWorld);
  const kneeOf = (s: "L" | "R") => new THREE.Vector3().setFromMatrixPosition(J[`shin.${s}`].matrixWorld);
  const o = hipOf("L").add(hipOf("R")).multiplyScalar(0.5);
  const down = kneeOf("L").sub(hipOf("L")).normalize().add(kneeOf("R").sub(hipOf("R")).normalize());
  down.addScaledVector(across, -down.dot(across)).normalize();
  const f: Frame = { o, down, across, view: across.clone().cross(down) };
  const cloth = new Set(meshes(rig, (m) => m.name === "body.skirt").map((m) => m.material));
  const reachOf = new THREE.Box3();
  for (const m of meshes(rig, (q) => cloth.has(q.material as THREE.Material))) reachOf.expandByObject(m);
  const close = props.filter((s) => s.aabb.intersectsBox(reachOf));
  const items = close.map((s) => corners(s.obb));
  const skirt = meshes(rig, (m) => cloth.has(m.material as THREE.Material)).flatMap((m) => partsOf(m).map(corners));
  const reach = (s: "L" | "R") => {
    const j = J[`thigh.${s}`];
    const back = j.matrixWorld.clone().invert();
    const pts = meshes(rig, (m) => m.name === "body.skirt" && under(m, `thigh.${s}`)).flatMap((m) => partsOf(m).flatMap(corners));
    const low = Math.min(...pts.map((p) => p.clone().applyMatrix4(back).y));
    return Math.min(...pts.filter((p) => p.clone().applyMatrix4(back).y <= low + CLOSED.hem).map((p) => p.clone().sub(o).dot(down)));
  };
  const end = Math.min(reach("L"), reach("R")) - CLOSED.lift;
  const axis = (s: "L" | "R", c: number) => {
    const a = hipOf(s);
    const b = kneeOf(s);
    const da = a.clone().sub(o).dot(down);
    const db = b.clone().sub(o).dot(down);
    return a.lerp(b, (c - da) / (db - da)).sub(o).dot(across);
  };
  for (let c = CLOSED.top; c <= end; c += CLOSED.step) {
    const xs = [axis("L", c), axis("R", c)];
    const cuts = skirt.map((p) => cut(p, f, c)).filter((s): s is [number, number, number, number] => s !== null);
    const spans: [number, number][] = cuts.map((s) => [s[0], s[1]]);
    if (cuts.length) {
      const near = Math.min(...cuts.map((s) => s[2]));
      const far = Math.max(...cuts.map((s) => s[3]));
      for (const p of items) {
        const s = within(p, f, c, near, far);
        if (s) spans.push(s);
      }
    }
    const gap = hole(spans, Math.min(...xs), Math.max(...xs));
    if (gap) {
      out.push(`see-through gap ${((gap[1] - gap[0]) * 1000).toFixed(1)} mm wide at ${(c * 1000).toFixed(0)} mm below the hips`);
      break;
    }
  }
  for (const b of meshes(rig, (m) => under(m, "body.skirt.bridge")))
    for (const q of partsOf(b))
      for (const s of close) {
        const d = depth(q, s.obb);
        if (d > CLOSED.hole) out.push(`the centre panel pierces ${s.name} by ${(d * 1000).toFixed(1)} mm`);
      }
  const legs = meshes(rig, (m) => /^body\.(thigh|knee|shin)$/.test(m.name)).flatMap((m) => partsOf(m).map((p) => ({ m, p: shrink(p, BODY_SHRINK) })));
  for (const b of meshes(rig, (m) => under(m, "body.skirt.bridge")))
    for (const q of partsOf(b).map((p) => shrink(p, BODY_SHRINK)))
      for (const l of legs) {
        const d = depth(q, l.p);
        if (d > 0) out.push(`the centre panel cuts ${l.m.name}@${l.m.parent?.name} by ${(d * 1000).toFixed(1)} mm`);
      }
  return out;
}

const rigs = new Map<string, Rig>();

function rigOf(key: string, look: Look): Rig {
  let r = rigs.get(key);
  if (!r) {
    r = buildRig(look);
    rigs.set(key, r);
  }
  return r;
}

function check(body: BodyType, dressed: Dressed[], places: Places, where: string): string[] {
  const out: string[] = [];
  const told = new Set<string>();
  for (const build of BUILDS)
    for (const v of dressed) {
      const rig = rigOf(`${body}:${build}:${v.name}`, v.look(body, build));
      for (const at of places(build)) {
        rig.root.position.set(at.x, at.rootY, at.y);
        rig.root.rotation.y = at.heading;
        applyPose(rig, at.pose);
        feedNearby(rig, at.props);
        rig.root.updateMatrixWorld(true);
        for (const p of openings(rig, at.props)) {
          const key = `${build}:${v.name}:${p.replace(/[\d.]+ mm/g, "")}`;
          if (told.has(key)) continue;
          told.add(key);
          out.push(`${body} ${build} ${v.name} ${where} at ${at.t.toFixed(2)}: ${p}`);
        }
      }
    }
  return out;
}

export function closedSuite(group: string, dressed: Dressed[], slice?: Slice): void {
  const moves = inSlice(
    KITS.flatMap((k) => k.moves).filter((m) => m.group !== "robot" && (!pick || pick.has(m.id))),
    slice,
  );
  describe(`${group}: the skirt stays one closed garment, front and back, in every loop${sliceName(slice)}`, () => {
    for (const name of !slice || slice.index === 1 ? ["walk", "idle"] : [])
      it(`${name} keeps every ${group} closed on all six bodies`, () => {
        const out: string[] = [];
        for (const body of BODIES) out.push(...check(body, dressed, freePlaces(body).find((f) => f.name === name)!.places, name));
        expect(out.slice(0, 12)).toEqual([]);
      });
    for (const m of moves)
      it.skipIf(pending(m.id, "clear"))(`${m.id} keeps every ${group} closed on all six bodies at every copy`, () => {
        const out: string[] = [];
        for (const body of bodiesFor(m)) for (const item of itemsFor(m)) out.push(...check(body, dressed, (build) => loopPlaces(m, item, body, build), item ?? "in place"));
        expect(out.slice(0, 12)).toEqual([]);
      });
  });
}
