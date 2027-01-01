import { minusBoxes, sunkenBoxes } from "../../src/scene/building";
import * as THREE from "three";
import { Actor, type ActorFrame } from "../../src/anim/actor";
import { IN_PLACE } from "../../src/anim/ekb";
import { move } from "../../src/anim/kits";
import type { MoveDef, Spot } from "../../src/anim/kits/types";
import type { BookView } from "../../src/protocol/BookView";
import type { DressView } from "../../src/protocol/DressView";
import type { BoardView } from "../../src/protocol/BoardView";
import { exitSeconds } from "../../src/anim/play";
import { AFTER_LIVE } from "../../src/anim/actor";
import { IN_PLACE_SPOT } from "../../src/anim/scripts";
import { copiesOf, spot } from "../../src/anim/spots";
import { applyPose } from "../../src/character/pose";
import { JOINTS } from "../../src/character/rig";
import { buildRig } from "../../src/character/rig";
import { BODIES, lookFor, type BodyType, type Build } from "../../src/character/outfit";
import type { Curve } from "../../src/anim/bake";
import { buildRobotRig } from "../../src/character/robot";
import { heldLayer } from "../../src/fx/held";
import { buildLive } from "../../src/fx/live";
import { house, type Box } from "../../src/house";
import { PARTITIONS } from "../../src/items/catalog";
import { nonSolid } from "../../src/scene/occlusion";
import { builtAll, shrink } from "../models";
import { useStation } from "../station-setup";
import { station } from "../../src/station/layout";
import { intersects, obbFrom, partsOf, type OBB } from "../obb";

export const FPS = 30;
export const BODY_SHRINK = 0.008;
export const NEAR = 2.2;
export const FULL_WALL = 3.0;
export const JUMP = 0.13;
export const LEG_JUMP = 0.22;
export const STEP_POP = 0.36;
export const ROOT_JUMP = 0.11;
export const REACH_TOL = 0.012;
export const FACING_TOL = 0.2;
export const LOOPS = 2;
export const LIMITS = { up: (20 * Math.PI) / 180, pitch: (35 * Math.PI) / 180, yaw: (70 * Math.PI) / 180, elbow: (150 * Math.PI) / 180, knee: (155 * Math.PI) / 180, hyper: (3 * Math.PI) / 180 };

export function limitProblems(pose: { joints: Record<string, number[]> }): string[] {
  const j = pose.joints;
  const out: string[] = [];
  const pitch = j.neck[0] + j.head[0];
  const yaw = j.neck[1] + j.head[1];
  if (pitch > LIMITS.pitch || -pitch > LIMITS.up) out.push(`head pitch ${((pitch * 180) / Math.PI).toFixed(0)}°`);
  if (Math.abs(yaw) > LIMITS.yaw) out.push(`head yaw ${((yaw * 180) / Math.PI).toFixed(0)}°`);
  for (const s of ["L", "R"]) {
    const elbow = -j[`forearm.${s}`][0];
    if (elbow > LIMITS.elbow || elbow < -LIMITS.hyper) out.push(`elbow.${s} ${((elbow * 180) / Math.PI).toFixed(0)}°`);
    const knee = j[`shin.${s}`][0];
    if (knee > LIMITS.knee || knee < -LIMITS.hyper) out.push(`knee.${s} ${((knee * 180) / Math.PI).toFixed(0)}°`);
  }
  return out;
}

export type Solid = { name: string; obb: OBB; aabb: THREE.Box3 };

export function aabbOf(o: OBB): THREE.Box3 {
  const e = new THREE.Vector3();
  for (let i = 0; i < 3; i++) {
    const a = o.axes[i];
    e.x += Math.abs(a.x) * o.half[i];
    e.y += Math.abs(a.y) * o.half[i];
    e.z += Math.abs(a.z) * o.half[i];
  }
  return new THREE.Box3(o.center.clone().sub(e), o.center.clone().add(e));
}

export function solidsOf(root: THREE.Object3D, by = 0.002): Solid[] {
  root.updateMatrixWorld(true);
  const out: Solid[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || nonSolid(mesh.name) || (mesh.material as THREE.ShaderMaterial).isShaderMaterial) return;
    for (let q: THREE.Object3D | null = mesh; q; q = q.parent) if (!q.visible) return;
    const mat = mesh.material as THREE.Material;
    if (!Array.isArray(mat) && mat.transparent && mat.opacity < 0.05) return;
    const name = mesh.name || mesh.parent?.name || "mesh";
    const push = (obb: OBB) => {
      const s = shrink(obb, by);
      out.push({ name, obb: s, aabb: aabbOf(s) });
    };
    const inst = mesh as THREE.InstancedMesh;
    if (inst.isInstancedMesh) {
      const mi = new THREE.Matrix4();
      for (let i = 0; i < inst.count; i++) {
        inst.getMatrixAt(i, mi);
        push(obbFrom(inst.geometry, mesh.matrixWorld.clone().multiply(mi)));
      }
    } else if (Array.isArray(mesh.userData.boxes)) {
      for (const b of mesh.userData.boxes as number[][]) {
        const g = new THREE.BufferGeometry();
        g.boundingBox = new THREE.Box3(new THREE.Vector3(b[0], b[1], b[2]), new THREE.Vector3(b[3], b[4], b[5]));
        push(obbFrom(g, mesh.matrixWorld));
      }
    } else push(obbFrom(mesh.geometry, mesh.matrixWorld));
  });
  return out;
}

let nearby = new Float64Array(15 * 64);

export function feedNearby(rig: { setNearby?(boxes: Float64Array, count: number): void }, props: Solid[]): void {
  if (props.length * 15 > nearby.length) nearby = new Float64Array(props.length * 30);
  props.forEach((s, k) => {
    const o = k * 15;
    nearby[o] = s.obb.center.x;
    nearby[o + 1] = s.obb.center.y;
    nearby[o + 2] = s.obb.center.z;
    s.obb.axes.forEach((a, i) => {
      nearby[o + 3 + i * 3] = a.x;
      nearby[o + 4 + i * 3] = a.y;
      nearby[o + 5 + i * 3] = a.z;
    });
    nearby[o + 12] = s.obb.half[0];
    nearby[o + 13] = s.obb.half[1];
    nearby[o + 14] = s.obb.half[2];
  });
  rig.setNearby?.(nearby, props.length);
}

function boxSolid(name: string, b: Box, y0: number, y1: number): Solid {
  const g = new THREE.BufferGeometry();
  g.boundingBox = new THREE.Box3(new THREE.Vector3(b[0], y0, b[1]), new THREE.Vector3(b[2], y1, b[3]));
  const obb = shrink(obbFrom(g, new THREE.Matrix4()));
  return { name, obb, aabb: aabbOf(obb) };
}

function near(a: Box, b: Box, d: number): boolean {
  return a[0] < b[2] + d && a[2] > b[0] - d && a[1] < b[3] + d && a[3] > b[1] - d;
}

const staticCache = new Map<string, Solid[]>();

// The station's water cut into its deck (the beach's pool and lagoon, and the holes the deck is cut back to round
// them: features of kind "sunk" and "hole"), open below the floor like the house's sunken spa pool.
function stationSunk(): Box[] {
  const g = station as unknown as { features?: { kind: string; box: Box }[] };
  return (g.features ?? []).filter((f) => f.kind === "sunk" || f.kind === "hole").map((f) => f.box);
}

export function staticSolids(area: Box, skip: Set<string>): Solid[] {
  const key = `${area.map((v) => v.toFixed(2)).join(",")}|${[...skip].sort().join(",")}`;
  const hit = staticCache.get(key);
  if (hit) return hit;
  const out: Solid[] = [];
  for (const b of builtAll()) {
    if (!near(b.p.box, area, NEAR)) continue;
    if (!skip.has(b.p.id)) out.push(...solidsOf(b.root));
    if (!skip.has(b.p.id)) for (const e of b.extras) out.push(...solidsOf(e));
  }
  for (const w of house.walls) if (near(w.box, area, NEAR)) out.push(boxSolid("wall", w.box, 0, w.height === "full" ? FULL_WALL : house.wall_cut_height));
  for (const o of house.obstacles) if (PARTITIONS[o.name] && near(o.box, area, NEAR)) out.push(boxSolid(`partition.${o.name}`, o.box, 0, FULL_WALL));
  for (const b of minusBoxes([area[0] - NEAR, area[1] - NEAR, area[2] + NEAR, area[3] + NEAR], [...sunkenBoxes(), ...stationSunk()])) out.push(boxSolid("floor", b, -0.5, -0.004));
  staticCache.set(key, out);
  return out;
}

export type Run = { actor: Actor; item: string | null; spot: Spot | null; end: number; stop: number | null; cut: boolean };

// The stage of a staged game for the moves that need one to show their motions: Never have I ever's shots (ms from
// the move's start, anim/kits/bar/never.ts), the engram's two in its two loops and the owner's three, so every gate
// sweeps the drink, the pour and the glasses turned over, not only the sitting.
export const STAGES: Record<string, BoardView> = {
  never_game: { game: "never_have_i_ever", color: "black", cells: [], mine: [], theirs: [], moved: null, ply: 0, never: { engram: [4500, 16500], owner: [6000, 9500, 18000] } },
};

export function stageOf(id: string): { view: BoardView; at: null } | null {
  return STAGES[id] ? { view: STAGES[id], at: null } : null;
}

export function runFor(m: MoveDef, itemId: string | null, opts: { stop?: number | null; cut?: boolean; loops?: number; body?: BodyType; build?: Build; robot?: boolean; book?: BookView | null; curves?: Map<string, Curve>; dress?: DressView | null; walk?: number | null } = {}): Run {
  const s = itemId ? spot(itemId) : null;
  const inPlace = m.item === null || m.item === IN_PLACE;
  const start = inPlace ? IN_PLACE_SPOT : m.startAt ? m.startAt(s!) : { x: s!.stand.x, y: s!.stand.y, heading: s!.look };
  const actor = new Actor({ start, robot: opts.robot ?? m.group === "robot", body: opts.body, build: opts.build, curves: opts.curves });
  actor.push({ type: "animation_start", start: 0, animation: m.id, item: inPlace ? null : itemId, book: opts.book ?? null, dress: opts.dress ?? null, walk: opts.walk ?? null, board: stageOf(m.id) });
  const loops = opts.loops ?? LOOPS;
  const stop = opts.stop === undefined ? m.enter + m.loop * loops : opts.stop;
  if (stop !== null) actor.push({ type: "animation_stop", at: stop, animation: m.id, cut: !!opts.cut });
  const end = stop === null ? m.enter + m.loop * loops : stop + exitSeconds(m, !!opts.cut) + AFTER_LIVE;
  return { actor, item: itemId, spot: s, end, stop, cut: !!opts.cut };
}

// The station is registered for every animation gate, so station items (the café's tables and its WC) are swept
// like the house's.
useStation();

// The guest seats of Kafe sokak and the beach's loungers are identical by kind: the move-wide gates take one of each
// (the café's tables, the restaurant's, the bar's stools and high tables, a beach lounger), as they take the house's
// single dining table, and each place's sweep (sweep-kafe, sweep-restoran, sweep-barsokak, sweep-plaj-buffet) takes
// every copy.
export const ONE_OF: Record<string, string> = { cafe_table: "kafe_table_1", restoran_table: "restoran_table_1", bar_stool: "bar_stool_1", bar_high_table: "bar_table_1", plaj_lounger: "plaj_lounger_1" };

export function itemsFor(m: MoveDef): (string | null)[] {
  if (m.item === null || m.item === IN_PLACE) return [null];
  if (ONE_OF[m.item]) return [ONE_OF[m.item]];
  return copiesOf(m.item).map((s) => s.id);
}

export type Hit = { body: string; part: string; t: number };

export function areaOf(m: MoveDef, run: Run): Box {
  const area: Box = run.spot ? [...run.spot.box] : [IN_PLACE_SPOT.x - 1, IN_PLACE_SPOT.y - 1, IN_PLACE_SPOT.x + 1, IN_PLACE_SPOT.y + 1];
  const grow = (p: { x: number; y: number }) => {
    area[0] = Math.min(area[0], p.x);
    area[1] = Math.min(area[1], p.y);
    area[2] = Math.max(area[2], p.x);
    area[3] = Math.max(area[3], p.y);
  };
  if (run.spot) for (const p of [run.spot.stand, run.spot.pose, ...(run.spot.alt ? [run.spot.alt.stand, run.spot.alt.pose] : [])]) grow(p);
  for (const k of m.stops ?? []) {
    const extra = copiesOf(k.replace(/\.alt$/, ""))[0];
    if (extra) for (const p of [extra.stand, extra.pose]) grow(p);
  }
  return area;
}

export type SweepResult = {
  hits: Hit[];
  jumps: { joint: string; t: number; d: number }[];
  reach: { side: string; t: number; e: number }[];
  limits: { t: number; what: string }[];
  frames: ActorFrame[];
  times: number[];
  held: { t: number; kinds: { kind: string; opacity: number }[] }[];
};

export function sweep(m: MoveDef, run: Run): SweepResult {
  const rig = run.actor.robot ? buildRobotRig() : buildRig(lookFor(run.actor.body));
  const scene = new THREE.Group();
  scene.add(rig.root);
  const live = run.item ? buildLive(spot(run.item).place) : null;
  if (live) scene.add(live.root);
  const held = heldLayer();
  scene.add(held.group);
  const owners = new Set<string>(live ? live.owners : []);
  const statics = staticSolids(areaOf(m, run), owners);
  const allow = m.allow ?? [];
  const body: THREE.Mesh[] = [];
  rig.root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) body.push(o as THREE.Mesh);
  });
  const hits = new Map<string, Hit>();
  const jumps: SweepResult["jumps"] = [];
  const reach: SweepResult["reach"] = [];
  const limits: SweepResult["limits"] = [];
  const frames: ActorFrame[] = [];
  const times: number[] = [];
  const heldLog: SweepResult["held"] = [];
  let prev: Map<string, THREE.Vector3> | null = null;
  let prevRoot: THREE.Vector3 | null = null;
  let prevWorld: Map<string, THREE.Vector3> | null = null;
  let beforeWorld: Map<string, THREE.Vector3> | null = null;
  const n = Math.ceil(run.end * FPS);
  for (let f = 0; f <= n; f++) {
    const t = f / FPS;
    const af = run.actor.at(t);
    frames.push(af);
    times.push(t);
    rig.root.position.set(af.x, af.rootY, af.y);
    rig.root.rotation.y = af.heading;
    applyPose(rig, af.pose);
    if (live) {
      const s = af.items.find((i) => i.id === live.id);
      if (s) live.update(s);
    }
    held.update(af);
    heldLog.push({ t, kinds: held.shown().map((h) => ({ kind: h.kind, opacity: h.opacity })) });
    scene.updateMatrixWorld(true);
    const dyn = live ? solidsOf(live.root) : [];
    const props = [...statics, ...dyn];
    for (const mesh of body) {
      const parts = partsOf(mesh).map((o) => shrink(o, BODY_SHRINK));
      const boxes = parts.map(aabbOf);
      const bname = mesh.parent?.name ?? "body";
      for (const p of props) {
        if (!boxes.some((b) => b.intersectsBox(p.aabb))) continue;
        if (allow.some((a) => a.body.test(bname) && a.part.test(p.name))) continue;
        if (parts.some((o) => intersects(o, p.obb))) {
          const key = `${bname}/${p.name}`;
          if (!hits.has(key)) hits.set(key, { body: bname, part: p.name, t });
        }
      }
    }
    const pts = new Map<string, THREE.Vector3>();
    for (const j of JOINTS) pts.set(j, new THREE.Vector3().setFromMatrixPosition(af.skeleton[j]));
    const root = new THREE.Vector3(af.x, af.rootY, af.y);
    const place = new THREE.Matrix4().compose(root, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), af.heading), new THREE.Vector3(1, 1, 1));
    const world = new Map<string, THREE.Vector3>();
    for (const j of JOINTS) world.set(j, pts.get(j)!.clone().applyMatrix4(place));
    const stepping = !!af.frame.planted && !!frames[frames.length - 2]?.frame.planted;
    if (prev && af.opacity > 0.99 && frames[frames.length - 2].opacity > 0.99) {
      for (const j of JOINTS) {
        const leg = /^(foot|shin)/.test(j);
        if (leg && stepping) {
          if (!prevWorld || !beforeWorld) continue;
          const d = world.get(j)!.clone().sub(prevWorld.get(j)!).sub(prevWorld.get(j)!.clone().sub(beforeWorld.get(j)!)).length();
          if (d > STEP_POP) jumps.push({ joint: j, t, d });
          continue;
        }
        const d = pts.get(j)!.distanceTo(prev.get(j)!);
        if (d > (leg ? LEG_JUMP : JUMP)) jumps.push({ joint: j, t, d });
      }
      const rd = root.distanceTo(prevRoot!);
      if (rd > ROOT_JUMP) jumps.push({ joint: "root", t, d: rd });
    }
    prev = pts;
    beforeWorld = prevWorld;
    prevWorld = world;
    prevRoot = root;
    for (const what of limitProblems(af.pose)) if (!limits.some((l) => l.what.split(" ")[0] === what.split(" ")[0])) limits.push({ t, what });
    for (const side of ["L", "R"] as const) {
      const e = af.reach[side];
      const h = af.frame.hands[side];
      if (e !== undefined && h && !h.blended && h.w >= 0.999 && e > REACH_TOL) reach.push({ side, t, e });
    }
  }
  return { hits: [...hits.values()], jumps, reach, limits, frames, times, held: heldLog };
}

export function report(list: { t: number }[], fmt: (x: never) => string, max = 6): string[] {
  return list.slice(0, max).map((x) => fmt(x as never));
}

export { move };

export function bodiesFor(m: MoveDef): BodyType[] {
  if (m.group === "robot") return ["male"];
  const only = process.env.BODIES;
  return only ? BODIES.filter((b) => only.split(",").includes(b)) : BODIES;
}
