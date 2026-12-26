import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { KITS } from "../../src/anim/kits";
import type { MoveDef } from "../../src/anim/kits/types";
import { spot } from "../../src/anim/spots";
import { applyPose, idlePose, walkPose, STRIDE, type Pose } from "../../src/character/pose";
import { PARENT, buildRig, type Rig } from "../../src/character/rig";
import { BODIES, lookFor, type BodyType, type Look } from "../../src/character/outfit";
import { buildLive } from "../../src/fx/live";
import { partsOf, type OBB } from "../obb";
import { shrink } from "../models";
import { BODY_SHRINK, aabbOf, areaOf, bodiesFor, itemsFor, runFor, solidsOf, staticSolids, type Solid } from "./harness";
import { pending } from "./pending";
import type { DressView } from "../../src/protocol/DressView";

export const CLIP = { step: 0.1, walk: 24, idle: 12, idleSpan: 8.4, slack: 2 * BODY_SHRINK };

export type Variant = { name: string; look: Look; only?: RegExp };

const ARMS = /^body\.(hand|thumb|cuff|forearm|elbow|upperArm)$/;

export const PIECES: { mesh: RegExp; attach: string; soft: RegExp }[] = [
  { mesh: /^body\.hair/, attach: "head", soft: ARMS },
  { mesh: /^body\.(beard|stubble)/, attach: "head", soft: ARMS },
];

function apart(a: Part, b: Part): boolean {
  for (const p of PIECES) {
    const x = p.mesh.test(a.mesh);
    const y = p.mesh.test(b.mesh);
    if (x && y) return false;
    if ((x && (b.bone === p.attach || p.soft.test(b.mesh))) || (y && (a.bone === p.attach || p.soft.test(a.mesh)))) return false;
  }
  return true;
}

type Part = { bone: string; mesh: string; obb: OBB; aabb: THREE.Box3; raw: OBB; box: THREE.Box3; mine: boolean };

type Place = { pose: Pose; x: number; y: number; rootY: number; heading: number; props: Solid[]; allow: MoveDef["allow"]; t: number };

const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;

const near = new Set<string>();
for (const [child, parent] of Object.entries(PARENT)) if (parent) near.add(`${child}|${parent}`).add(`${parent}|${child}`);

function radius(o: OBB, axis: THREE.Vector3): number {
  return o.half[0] * Math.abs(o.axes[0].dot(axis)) + o.half[1] * Math.abs(o.axes[1].dot(axis)) + o.half[2] * Math.abs(o.axes[2].dot(axis));
}

export function depth(a: OBB, b: OBB): number {
  const d = b.center.clone().sub(a.center);
  const axes: THREE.Vector3[] = [...a.axes, ...b.axes];
  for (const u of a.axes)
    for (const v of b.axes) {
      const c = u.clone().cross(v);
      if (c.lengthSq() > 1e-10) axes.push(c.normalize());
    }
  let least = Infinity;
  for (const axis of axes) {
    const gap = radius(a, axis) + radius(b, axis) - Math.abs(d.dot(axis));
    if (gap <= 0) return 0;
    least = Math.min(least, gap);
  }
  return least;
}

function pose(rig: Rig, at: Place, only?: RegExp, skip = false): Part[] {
  rig.root.position.set(at.x, at.rootY, at.y);
  rig.root.rotation.y = at.heading;
  applyPose(rig, at.pose);
  rig.root.updateMatrixWorld(true);
  const out: Part[] = [];
  rig.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (let q: THREE.Object3D | null = mesh; q; q = q.parent) if (!q.visible) return;
    const mine = !only || only.test(mesh.name);
    if (skip && !mine) return;
    let bone: THREE.Object3D | null = mesh.parent;
    while (bone && !(bone.name in PARENT)) bone = bone.parent;
    for (const obb of partsOf(mesh)) {
      const s = shrink(obb, BODY_SHRINK);
      out.push({ bone: bone?.name ?? "root", mesh: mesh.name, obb: s, aabb: aabbOf(s), raw: obb, box: aabbOf(obb), mine });
    }
  });
  return out;
}

type Seen = { hits: Set<string>; self: Map<string, { d: number; what: string }> };

function seen(parts: Part[], at: Place): Seen {
  const hits = new Set<string>();
  for (const p of parts.filter((x) => x.mine))
    for (const s of at.props) {
      if (!p.aabb.intersectsBox(s.aabb)) continue;
      if ((at.allow ?? []).some((a) => a.body.test(p.bone) && a.part.test(s.name))) continue;
      if (depth(p.obb, s.obb) > 0) hits.add(`${p.bone}/${s.name}`);
    }
  const self = new Map<string, { d: number; what: string }>();
  for (let i = 0; i < parts.length; i++)
    for (let j = i + 1; j < parts.length; j++) {
      const a = parts[i];
      const b = parts[j];
      if ((!a.mine && !b.mine) || !apart(a, b) || a.bone === b.bone || near.has(`${a.bone}|${b.bone}`) || !a.box.intersectsBox(b.box)) continue;
      const d = depth(a.raw, b.raw);
      if (d <= 0) continue;
      const key = [a.bone, b.bone].sort().join("|");
      const was = self.get(key);
      if (!was || d > was.d) self.set(key, { d, what: `${a.mesh}@${a.bone} into ${b.mesh}@${b.bone}` });
    }
  return { hits, self };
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

export type Finding = { body: BodyType; variant: string; where: string; t: number; what: string; pair: string; d: number; was: number; world: boolean };

export function findings(body: BodyType, variants: Variant[], places: Place[], where: string): Finding[] {
  const out: Finding[] = [];
  for (const at of places) {
    const before = new Map<string, Seen & { parts: Part[] }>();
    for (const v of variants) {
      const build = v.only ? (v.look.build ?? "medium") : "medium";
      const key = `base:${body}:${build}`;
      let was = before.get(key);
      if (!was) {
        const parts = pose(rigOf(key, lookFor(body, undefined, build)), at);
        was = { ...seen(parts, at), parts };
        before.set(key, was);
      }
      const only = v.only;
      const parts = only ? [...was.parts.filter((p) => !only.test(p.mesh)).map((p) => ({ ...p, mine: false })), ...pose(rigOf(`${body}:${v.name}`, v.look), at, only, true)] : pose(rigOf(`${body}:${v.name}`, v.look), at);
      const now = seen(parts, at);
      for (const h of now.hits) if (!was.hits.has(h)) out.push({ body, variant: v.name, where, t: at.t, what: h.replace("/", " into "), pair: h, d: 0, was: 0, world: true });
      for (const [pair, s] of now.self) {
        const today = was.self.get(pair)?.d ?? 0;
        if (s.d > today + CLIP.slack) out.push({ body, variant: v.name, where, t: at.t, what: s.what, pair, d: s.d, was: today, world: false });
      }
    }
  }
  return out;
}

export function problems(body: BodyType, variants: Variant[], places: Place[], where: string): string[] {
  const told = new Set<string>();
  const out: string[] = [];
  for (const f of findings(body, variants, places, where)) {
    const key = `${f.variant}:${f.pair}`;
    if (told.has(key)) continue;
    told.add(key);
    out.push(`${f.body} ${f.variant} ${f.where} at ${f.t.toFixed(2)}: ${f.what}${f.world ? "" : ` ${(f.d * 1000).toFixed(1)} mm, today ${(f.was * 1000).toFixed(1)} mm`}`);
  }
  return out;
}

export function loopPlaces(m: MoveDef, item: string | null, body: BodyType, dress: DressView | null = null): Place[] {
  const loops = Math.max(1, dress?.beats.length ?? 1);
  const run = runFor(m, item, { body, loops, stop: null, dress });
  const live = item ? buildLive(spot(item).place) : null;
  const statics = staticSolids(areaOf(m, run), new Set(live ? live.owners : []));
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
    out.push({ pose: af.pose, x: af.x, y: af.y, rootY: af.rootY, heading: af.heading, props: [...statics, ...dyn], allow: m.allow, t });
  }
  return out;
}

export function freePlaces(): { name: string; places: Place[] }[] {
  const at = (p: Pose, t: number): Place => ({ pose: p, x: 0, y: 0, rootY: 0, heading: 0, props: [], allow: [], t });
  return [
    { name: "walk", places: Array.from({ length: CLIP.walk }, (_, i) => at(walkPose((STRIDE * i) / CLIP.walk, 1), (STRIDE * i) / CLIP.walk)) },
    { name: "idle", places: Array.from({ length: CLIP.idle }, (_, i) => at(idlePose((CLIP.idleSpan * i) / CLIP.idle), (CLIP.idleSpan * i) / CLIP.idle)) },
  ];
}

export function clipSuite(group: string, variantsOf: (body: BodyType) => Variant[]): void {
  const moves = KITS.flatMap((k) => k.moves).filter((m) => m.group !== "robot" && (!pick || pick.has(m.id)));
  describe(`${group}: no new piece passes through the body or the room in any loop`, () => {
    for (const f of freePlaces())
      it(`${f.name} keeps every ${group} piece clear on all six bodies`, () => {
        const out: string[] = [];
        for (const body of BODIES) out.push(...problems(body, variantsOf(body), f.places, f.name));
        expect(out).toEqual([]);
      });
    for (const m of moves)
      it.skipIf(pending(m.id, "clear"))(`${m.id} keeps every ${group} piece clear on all six bodies at every copy`, () => {
        const out: string[] = [];
        for (const body of bodiesFor(m))
          for (const item of itemsFor(m)) out.push(...problems(body, variantsOf(body), loopPlaces(m, item, body), item ?? "in place"));
        expect(out.slice(0, 12)).toEqual([]);
      });
  });
}
