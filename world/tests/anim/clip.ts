import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { KITS } from "../../src/anim/kits";
import type { MoveDef } from "../../src/anim/kits/types";
import { spot } from "../../src/anim/spots";
import {
  applyPose,
  idlePose,
  walkPose,
  STRIDE,
  type Pose,
} from "../../src/character/pose";
import { PARENT, buildRig, type Rig } from "../../src/character/rig";
import {
  BODIES,
  lookFor,
  type BodyType,
  type Build,
  type Look,
} from "../../src/character/outfit";
import { fitBody, fitFor } from "../../src/anim/fit";
import { clonePose } from "../../src/anim/frame";
import type { Curve } from "../../src/anim/bake";
import { buildLive } from "../../src/fx/live";
import { partsOf, type OBB } from "../obb";
import { shrink } from "../models";
import {
  BODY_SHRINK,
  aabbOf,
  areaOf,
  bodiesFor,
  feedNearby,
  itemsFor,
  runFor,
  solidsOf,
  staticSolids,
  type Solid,
} from "./harness";
import { pending } from "./pending";
import { inSlice, sliceName, type Slice } from "./slice";
import type { DressView } from "../../src/protocol/DressView";

export const CLIP = {
  step: 0.1,
  walk: 24,
  idle: 12,
  idleSpan: 8.4,
  slack: 2 * BODY_SHRINK,
  through: 0.001,
};

export type Variant = { name: string; look: Look; only?: RegExp };

export const ARMS = /^body\.(hand|thumb|cuff|forearm|elbow|upperArm|upperArm\.bulk)$/;

export const PIECES: { mesh: RegExp; attach: string; soft: RegExp }[] = [
  { mesh: /^body\.hair/, attach: "head", soft: ARMS },
  { mesh: /^body\.(beard|stubble)/, attach: "head", soft: ARMS },
];

export function softPair(a: Part, b: Part): { piece: Part; arm: Part } | null {
  for (const p of PIECES) {
    if (p.mesh.test(a.mesh) && p.soft.test(b.mesh)) return { piece: a, arm: b };
    if (p.mesh.test(b.mesh) && p.soft.test(a.mesh)) return { piece: b, arm: a };
  }
  return null;
}

export const CORE = /^body\.(head|ear|nose|mouth|eye|brow|lash|lid)/;

export const HANGING = /\.drape$/;

export function pressed(
  piece: OBB,
  arm: OBB,
  core: OBB[],
  hanging = true,
): { d: number; t: number; head: boolean } | null {
  const c = contact(piece, arm);
  if (!c) return null;
  const under = hanging ? core.filter((k) => depth(k, piece) > 0) : core;
  if (under.length)
    return {
      d: Math.max(...under.map((k) => depth(k, arm))),
      t: 0,
      head: true,
    };
  return { d: c.d, t: 2 * radius(piece, c.n) - CLIP.through, head: false };
}

export function apart(a: Part, b: Part): boolean {
  for (const p of PIECES) {
    const x = p.mesh.test(a.mesh);
    const y = p.mesh.test(b.mesh);
    if (x && y) return false;
    if (
      (x && (b.bone === p.attach || p.soft.test(b.mesh))) ||
      (y && (a.bone === p.attach || p.soft.test(a.mesh)))
    )
      return false;
  }
  return true;
}

export type Part = {
  bone: string;
  mesh: string;
  obb: OBB;
  aabb: THREE.Box3;
  raw: OBB;
  box: THREE.Box3;
  mine: boolean;
};

export type Place = {
  pose: Pose;
  x: number;
  y: number;
  rootY: number;
  heading: number;
  props: Solid[];
  allow: MoveDef["allow"];
  t: number;
};

const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;

export const near = new Set<string>();
for (const [child, parent] of Object.entries(PARENT))
  if (parent) near.add(`${child}|${parent}`).add(`${parent}|${child}`);

function radius(o: OBB, axis: THREE.Vector3): number {
  return (
    o.half[0] * Math.abs(o.axes[0].dot(axis)) +
    o.half[1] * Math.abs(o.axes[1].dot(axis)) +
    o.half[2] * Math.abs(o.axes[2].dot(axis))
  );
}

export function contact(
  a: OBB,
  b: OBB,
): { d: number; n: THREE.Vector3 } | null {
  const d = b.center.clone().sub(a.center);
  const axes: THREE.Vector3[] = [...a.axes, ...b.axes];
  for (const u of a.axes)
    for (const v of b.axes) {
      const c = u.clone().cross(v);
      if (c.lengthSq() > 1e-10) axes.push(c.normalize());
    }
  let least = Infinity;
  let n = axes[0];
  for (const axis of axes) {
    const gap = radius(a, axis) + radius(b, axis) - Math.abs(d.dot(axis));
    if (gap <= 0) return null;
    if (gap < least) {
      least = gap;
      n = d.dot(axis) >= 0 ? axis.clone() : axis.clone().negate();
    }
  }
  return { d: least, n };
}

export function depth(a: OBB, b: OBB): number {
  return contact(a, b)?.d ?? 0;
}

export function pose(rig: Rig, at: Place, only?: RegExp, skip = false): Part[] {
  rig.root.position.set(at.x, at.rootY, at.y);
  rig.root.rotation.y = at.heading;
  applyPose(rig, at.pose);
  feedNearby(rig, at.props);
  rig.root.updateMatrixWorld(true);
  const out: Part[] = [];
  rig.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (let q: THREE.Object3D | null = mesh; q; q = q.parent)
      if (!q.visible) return;
    const mine = !only || only.test(mesh.name);
    if (skip && !mine) return;
    let bone: THREE.Object3D | null = mesh.parent;
    while (bone && !(bone.name in PARENT)) bone = bone.parent;
    for (const obb of partsOf(mesh)) {
      const s = shrink(obb, BODY_SHRINK);
      out.push({
        bone: bone?.name ?? "root",
        mesh: mesh.name,
        obb: s,
        aabb: aabbOf(s),
        raw: obb,
        box: aabbOf(obb),
        mine,
      });
    }
  });
  return out;
}

export type Seen = {
  hits: Set<string>;
  self: Map<string, { d: number; what: string }>;
  deep: Map<
    string,
    { d: number; t: number; head: boolean; arm: string; what: string }
  >;
  inHead: Map<string, number>;
};

export function seen(parts: Part[], at: Place): Seen {
  const hits = new Set<string>();
  for (const p of parts.filter((x) => x.mine))
    for (const s of at.props) {
      if (!p.aabb.intersectsBox(s.aabb)) continue;
      if (
        (at.allow ?? []).some((a) => a.body.test(p.bone) && a.part.test(s.name))
      )
        continue;
      if (depth(p.obb, s.obb) > 0) hits.add(`${p.bone}/${s.name}`);
    }
  const self = new Map<string, { d: number; what: string }>();
  const deep = new Map<
    string,
    { d: number; t: number; head: boolean; arm: string; what: string }
  >();
  const core = parts
    .filter((p) => p.bone === "head" && CORE.test(p.mesh))
    .map((p) => p.raw);
  const inHead = new Map<string, number>();
  for (const p of parts)
    if (ARMS.test(p.mesh))
      for (const k of core)
        inHead.set(p.bone, Math.max(inHead.get(p.bone) ?? 0, depth(k, p.raw)));
  for (let i = 0; i < parts.length; i++)
    for (let j = i + 1; j < parts.length; j++) {
      const a = parts[i];
      const b = parts[j];
      const soft = softPair(a, b);
      if (soft && soft.piece.mine && a.box.intersectsBox(b.box)) {
        const p = pressed(soft.piece.raw, soft.arm.raw, core, HANGING.test(soft.piece.mesh));
        if (p && p.d > p.t) {
          const key = `${soft.piece.mesh}|${soft.arm.bone}`;
          const was = deep.get(key);
          if (!was || p.d - p.t > was.d - was.t)
            deep.set(key, {
              ...p,
              arm: soft.arm.bone,
              what: `${soft.arm.mesh}@${soft.arm.bone} into ${soft.piece.mesh}`,
            });
        }
      }
      if (
        (!a.mine && !b.mine) ||
        !apart(a, b) ||
        a.bone === b.bone ||
        near.has(`${a.bone}|${b.bone}`) ||
        !a.box.intersectsBox(b.box)
      )
        continue;
      const d = depth(a.raw, b.raw);
      if (d <= 0) continue;
      const key = [a.bone, b.bone].sort().join("|");
      const was = self.get(key);
      if (!was || d > was.d)
        self.set(key, {
          d,
          what: `${a.mesh}@${a.bone} into ${b.mesh}@${b.bone}`,
        });
    }
  return { hits, self, deep, inHead };
}

const rigs = new Map<string, Rig>();

export function rigOf(key: string, look: Look): Rig {
  let r = rigs.get(key);
  if (!r) {
    r = buildRig(look);
    rigs.set(key, r);
  }
  return r;
}

export type Finding = {
  body: BodyType;
  variant: string;
  where: string;
  t: number;
  what: string;
  pair: string;
  d: number;
  was: number;
  world: boolean;
};

export type Places = (build: Build) => Place[];

export function findings(
  body: BodyType,
  variants: Variant[],
  placesOf: Places,
  where: string,
): Finding[] {
  const out: Finding[] = [];
  const medium = placesOf("medium");
  const built = new Map<Build, Place[]>([["medium", medium]]);
  const at$ = (build: Build, i: number): Place => {
    let p = built.get(build);
    if (!p) {
      p = placesOf(build);
      built.set(build, p);
    }
    return p[i];
  };
  for (let i = 0; i < medium.length; i++) {
    const before = new Map<string, Seen & { parts: Part[] }>();
    for (const v of variants) {
      const worn = v.look.build ?? "medium";
      const build = v.only ? worn : "medium";
      const key = `base:${body}:${build}`;
      let was = before.get(key);
      if (!was) {
        const base = at$(build, i);
        const parts = pose(rigOf(key, lookFor(body, undefined, build)), base);
        was = { ...seen(parts, base), parts };
        before.set(key, was);
      }
      const only = v.only;
      const at = at$(worn, i);
      const parts = only
        ? [
            ...was.parts
              .filter((p) => !only.test(p.mesh))
              .map((p) => ({ ...p, mine: false })),
            ...pose(rigOf(`${body}:${v.name}`, v.look), at, only, true),
          ]
        : pose(rigOf(`${body}:${v.name}`, v.look), at);
      const now = seen(parts, at);
      for (const h of now.hits)
        if (!was.hits.has(h))
          out.push({
            body,
            variant: v.name,
            where,
            t: at.t,
            what: h.replace("/", " into "),
            pair: h,
            d: 0,
            was: 0,
            world: true,
          });
      for (const [pair, s] of now.deep)
        if (
          s.head
            ? s.d > (was.inHead.get(s.arm) ?? 0) + CLIP.slack
            : only || !was.deep.has(pair)
        )
          out.push({
            body,
            variant: v.name,
            where,
            t: at.t,
            what: s.head
              ? `${s.what} and ${(s.d * 1000).toFixed(1)} mm into the head under it`
              : `${s.what} through its whole ${((s.t + CLIP.through) * 1000).toFixed(1)} mm`,
            pair,
            d: s.d,
            was: s.t,
            world: true,
          });
      for (const [pair, s] of now.self) {
        const today = was.self.get(pair)?.d ?? 0;
        if (s.d > today + CLIP.slack)
          out.push({
            body,
            variant: v.name,
            where,
            t: at.t,
            what: s.what,
            pair,
            d: s.d,
            was: today,
            world: false,
          });
      }
    }
  }
  return out;
}

export function problems(
  body: BodyType,
  variants: Variant[],
  places: Places,
  where: string,
): string[] {
  const told = new Set<string>();
  const out: string[] = [];
  for (const f of findings(body, variants, places, where)) {
    const key = `${f.variant}:${f.pair}`;
    if (told.has(key)) continue;
    told.add(key);
    out.push(
      `${f.body} ${f.variant} ${f.where} at ${f.t.toFixed(2)}: ${f.what}${f.world ? "" : ` ${(f.d * 1000).toFixed(1)} mm, today ${(f.was * 1000).toFixed(1)} mm`}`,
    );
  }
  return out;
}

export function loopPlaces(
  m: MoveDef,
  item: string | null,
  body: BodyType,
  build: Build = "medium",
  curves?: Map<string, Curve>,
  dress: DressView | null = null,
): Place[] {
  const loops = Math.max(1, dress?.beats.length ?? 1);
  const run = runFor(m, item, { body, build, loops, stop: null, curves, dress });
  const live = item ? buildLive(spot(item).place) : null;
  const statics = staticSolids(
    areaOf(m, run),
    new Set(live ? live.owners : []),
  );
  const out: Place[] = [];
  const n = Math.max(1, Math.round((m.loop * loops) / CLIP.step));
  for (let i = 0; i < n; i++) {
    const t = m.enter + (m.loop * loops * i) / n;
    const af = run.actor.at(t);
    if (af.phase !== "loop") continue;
    let dyn: Solid[] = [];
    if (live) {
      const s = af.items.find((x) => x.id === live.id);
      if (s) live.update(s);
      dyn = solidsOf(live.root);
    }
    out.push({
      pose: af.pose,
      x: af.x,
      y: af.y,
      rootY: af.rootY,
      heading: af.heading,
      props: [...statics, ...dyn],
      allow: m.allow,
      t,
    });
  }
  return out;
}

export function freePlaces(body: BodyType): { name: string; places: Places }[] {
  const at = (build: Build, p: Pose, t: number): Place => {
    const fit = fitFor(body, build);
    const q = clonePose(p);
    if (fit) fitBody(q, fit, {});
    return {
      pose: q,
      x: 0,
      y: 0,
      rootY: 0,
      heading: 0,
      props: [],
      allow: [],
      t,
    };
  };
  return [
    {
      name: "walk",
      places: (b) =>
        Array.from({ length: CLIP.walk }, (_, i) =>
          at(
            b,
            walkPose((STRIDE * i) / CLIP.walk, 1),
            (STRIDE * i) / CLIP.walk,
          ),
        ),
    },
    {
      name: "idle",
      places: (b) =>
        Array.from({ length: CLIP.idle }, (_, i) =>
          at(
            b,
            idlePose((CLIP.idleSpan * i) / CLIP.idle),
            (CLIP.idleSpan * i) / CLIP.idle,
          ),
        ),
    },
  ];
}

export function clipSuite(
  group: string,
  variantsOf: (body: BodyType) => Variant[],
  slice?: Slice,
): void {
  const moves = inSlice(
    KITS.flatMap((k) => k.moves).filter((m) => m.group !== "robot" && (!pick || pick.has(m.id))),
    slice,
  );
  describe(`${group}: no new piece passes through the body or the room in any loop${sliceName(slice)}`, () => {
    for (const name of !slice || slice.index === 1 ? ["walk", "idle"] : [])
      it(`${name} keeps every ${group} piece clear on all six bodies`, () => {
        const out: string[] = [];
        for (const body of BODIES)
          out.push(
            ...problems(
              body,
              variantsOf(body),
              freePlaces(body).find((f) => f.name === name)!.places,
              name,
            ),
          );
        expect(out).toEqual([]);
      });
    for (const m of moves)
      it.skipIf(pending(m.id, "clear"))(
        `${m.id} keeps every ${group} piece clear on all six bodies at every copy`,
        () => {
          const out: string[] = [];
          for (const body of bodiesFor(m))
            for (const item of itemsFor(m))
              out.push(
                ...problems(
                  body,
                  variantsOf(body),
                  (build) => loopPlaces(m, item, body, build),
                  item ?? "in place",
                ),
              );
          expect(out.slice(0, 12)).toEqual([]);
        },
      );
  });
}
