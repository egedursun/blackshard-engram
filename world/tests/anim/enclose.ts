import * as THREE from "three";
import type { ActorFrame } from "../../src/anim/actor";
import { dockedAt } from "../../src/anim/bays";
import { DOCK, chargerFor } from "../../src/anim/kits/robots";
import type { MoveDef, Spot } from "../../src/anim/kits/types";
import { spot } from "../../src/anim/spots";
import { applyPose } from "../../src/character/pose";
import { buildLive } from "../../src/fx/live";
import { lookFor, type BodyType } from "../../src/character/outfit";
import { JOINTS, buildRig } from "../../src/character/rig";
import { buildRobotRig } from "../../src/character/robot";
import { CABIN, cabinInner } from "../../src/items/command/lab";
import { toLocal, toWorld } from "../../src/items/place";
import { CABIN_H, SHOWER_CEILING, SHOWER_INSET, WC, WC_INSET } from "../../src/items/private/bath";
import { CRYO_CEILING, CRYO_LINER, POD_OPEN, POD_SEAT, POD_SIDES, POD_START, podRings } from "../../src/items/private/bedroom";
import { BAY_STAND_Z, CHARGER_TOWER } from "../../src/items/robots";
import type { Placement } from "../../src/items/spec";
import { shrink } from "../models";
import { corners, partsOf } from "../obb";
import { BODY_SHRINK, runFor } from "./harness";

export const ENCLOSE = { fps: 60, margin: 0.02, axis: 0.03, deep: 0.06, still: 0.4, drift: 0.004, alpha: 0.01 };

type Pair = [number, number];
type V3 = [number, number, number];

export type Volume = (q: V3) => number;

export type Enclosure = { item: string; moves: string[]; part?: string; door?: number; volume: (s: Spot) => Volume; rest: (s: Spot) => Pair[] };

export function cylinder(at: Pair, r: number, ceiling: number): Volume {
  return ([x, y, z]) => Math.max(Math.hypot(x - at[0], z - at[1]) - r, y - ceiling);
}

export function box(at: Pair, half: Pair, ceiling: number): Volume {
  return ([x, y, z]) => Math.max(Math.abs(x - at[0]) - half[0], Math.abs(z - at[1]) - half[1], y - ceiling);
}

export function egg(): Volume {
  const rings = podRings();
  const step = (Math.PI * 2) / POD_SIDES;
  const top = rings[0][0];
  const bottom = rings[rings.length - 1][0];
  return ([x, y, z]) => {
    if (y >= top || y <= bottom) return -Infinity;
    let i = 0;
    while (rings[i + 1][0] > y) i++;
    const [y0, r0] = rings[i];
    const [y1, r1] = rings[i + 1];
    const r = r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
    const a = (((Math.atan2(z, x) - POD_START) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const k = Math.floor(a / step);
    if (POD_OPEN.has(k)) return -Infinity;
    const mid = POD_START + (k + 0.5) * step;
    return Math.hypot(x, z) * Math.cos(Math.atan2(z, x) - mid) - r * Math.cos(step / 2);
  };
}

const local = (s: Spot, x: number, y: number): Pair => toLocal(s.place, x, y);

function chargerFront(s: Spot): number {
  const c = chargerFor(s.place as Placement);
  if (!c) return -s.place.d / 2;
  const [wx, wz] = toWorld(c, 0, -c.d / 2 + CHARGER_TOWER.back + CHARGER_TOWER.depth);
  return local(s, wx, wz)[1];
}

export const ENCLOSURES: Enclosure[] = [
  {
    item: "cryo_pod",
    moves: ["cryo_in", "cryo_out"],
    volume: () => cylinder([0, 0], CRYO_LINER, CRYO_CEILING),
    rest: () => [[0, 0]],
  },
  {
    item: "shower",
    moves: ["shower"],
    volume: (s) => box([0, 0], [s.place.w / 2 - SHOWER_INSET, s.place.d / 2 - SHOWER_INSET], SHOWER_CEILING),
    rest: () => [[0, 0]],
  },
  {
    item: "toilet",
    moves: ["toilet"],
    volume: (s) => box([0, 0], [s.place.w / 2 - WC_INSET, s.place.d / 2 - WC_INSET], CABIN_H),
    rest: (s) => [[0, -s.place.d / 2 + WC.post + WC.bowlBack + WC.bowlD / 2]],
  },
  {
    item: "scan_cabin",
    moves: ["see_own_face", "see_own_body"],
    volume: (s) => cylinder([0, 0], cabinInner(s.place.w, s.place.d), CABIN.height - CABIN.rim),
    rest: () => [[0, 0]],
  },
  {
    item: "robot_bay",
    moves: ["robot_lift_up", "robot_lift_down"],
    volume: () => cylinder([0, BAY_STAND_Z], DOCK.shaft * DOCK.ring, DOCK.beam),
    rest: () => [[0, BAY_STAND_Z]],
  },
  {
    item: "robot_bay",
    moves: ["robot_dock_in", "robot_dock_out"],
    volume: (s) => {
      const back = chargerFront(s);
      const front = s.place.d / 2;
      return box([0, (back + front) / 2], [s.place.w / 2, (front - back) / 2], Infinity);
    },
    rest: (s) => {
      const d = dockedAt(s);
      return [[0, BAY_STAND_Z], local(s, d.x, d.y)];
    },
  },
  {
    item: "hanging_chair",
    moves: ["swing"],
    part: "swing.pod",
    door: POD_SEAT,
    volume: () => egg(),
    rest: () => [[0, 0]],
  },
];

type Probe = { t: number; phase: string; name: string; e: number; where: number[]; top: number; hips: Pair; still: boolean; alpha: number };

function framePlace(f: ActorFrame): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(f.x, f.rootY, f.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.heading), new THREE.Vector3(1, 1, 1));
}

export function probe(m: MoveDef, item: string, body: BodyType, opts: { stop?: number; cut?: boolean }, enc: Enclosure): Probe[] {
  const run = runFor(m, item, { body, loops: 2, ...opts });
  const s = run.spot!;
  const v = enc.volume(s);
  const rig = run.actor.robot ? buildRobotRig() : buildRig(lookFor(body));
  const meshes: THREE.Mesh[] = [];
  rig.root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  const live = enc.part ? buildLive(s.place) : null;
  const part = live && enc.part ? live.part(enc.part) : null;
  const inv = new THREE.Matrix4();
  const toItem = (p: THREE.Vector3): V3 => {
    if (!part) {
      const q = local(s, p.x, p.z);
      return [q[0], p.y, q[1]];
    }
    const q = p.clone().applyMatrix4(inv);
    return [q.x, q.y, q.z];
  };
  const out: Probe[] = [];
  const n = Math.ceil(run.end * ENCLOSE.fps);
  for (let i = 0; i <= n; i++) {
    const t = i / ENCLOSE.fps;
    const f = run.actor.at(t);
    rig.root.position.set(f.x, f.rootY, f.y);
    rig.root.rotation.y = f.heading;
    applyPose(rig, f.pose);
    rig.root.updateMatrixWorld(true);
    if (live && part) {
      const st = f.items.find((x) => x.id === live.id);
      if (st) live.update(st);
      live.root.updateMatrixWorld(true);
      inv.copy(part.matrixWorld).invert();
    }
    let worst = -Infinity;
    let name = "";
    let where: number[] = [];
    let top = -Infinity;
    const at = (p: THREE.Vector3, label: string) => {
      top = Math.max(top, p.y);
      const q = toItem(p);
      const e = v(q);
      if (e > worst) {
        worst = e;
        name = label;
        where = q;
      }
    };
    const place = framePlace(f);
    for (const j of JOINTS) at(new THREE.Vector3().setFromMatrixPosition(f.skeleton[j]).applyMatrix4(place), `bone ${j}`);
    for (const mesh of meshes) {
      let shown = true;
      for (let q: THREE.Object3D | null = mesh; q; q = q.parent) if (!q.visible) shown = false;
      if (!shown) continue;
      for (const c of partsOf(mesh).flatMap((o) => corners(shrink(o, BODY_SHRINK)))) at(c, `mesh ${mesh.name || mesh.parent?.name || "body"}`);
    }
    const hips = new THREE.Vector3().setFromMatrixPosition(f.skeleton.hips).applyMatrix4(place);
    const hq = toItem(hips);
    const h: Pair = [hq[0], hq[2]];
    out.push({ t, phase: f.phase, name, e: worst, where, top, hips: h, still: false, alpha: f.opacity });
  }
  const span = Math.round((ENCLOSE.still / 2) * ENCLOSE.fps);
  for (let i = 0; i < out.length; i++) {
    const a = out[Math.max(0, i - span)].hips;
    let still = i - span >= 0 && i + span < out.length;
    for (let k = i - span; still && k <= i + span; k++) if (Math.hypot(out[k].hips[0] - a[0], out[k].hips[1] - a[1]) > ENCLOSE.drift) still = false;
    out[i].still = still;
  }
  return out;
}

function nearest(rest: Pair[], p: Pair): number {
  return Math.min(...rest.map((r) => Math.hypot(p[0] - r[0], p[1] - r[1])));
}

export function enclosureProblems(m: MoveDef, item: string, body: BodyType, opts: { stop?: number; cut?: boolean }, enc: Enclosure): string[] {
  const list = probe(m, item, body, opts, enc).filter((p) => p.alpha > ENCLOSE.alpha);
  const rest = enc.rest(spot(item));
  const door = enc.door ?? Infinity;
  const flag = list.map((p) => (p.e <= -ENCLOSE.margin && nearest(rest, p.hips) <= door) || (p.still && nearest(rest, p.hips) <= ENCLOSE.deep));
  const first = flag.indexOf(true);
  const last = flag.lastIndexOf(true);
  const out: string[] = [];
  const reached = opts.stop === undefined || opts.stop >= m.enter;
  if (first < 0) return reached ? ["never inside"] : out;
  let poke: Probe | null = null;
  let off: { p: Probe; d: number } | null = null;
  for (let i = first; i <= last; i++) {
    const p = list[i];
    if (p.e > -ENCLOSE.margin && (!poke || p.e > poke.e)) poke = p;
    const d = nearest(rest, p.hips);
    if (p.still && d > ENCLOSE.axis && (!off || d > off.d)) off = { p, d };
  }
  if (poke) out.push(`${poke.name} ${((poke.e + ENCLOSE.margin) * 100).toFixed(1)} cm past the ${ENCLOSE.margin * 100} cm margin at ${poke.t.toFixed(3)} (${poke.phase})`);
  if (off) out.push(`hips ${(off.d * 100).toFixed(1)} cm off the axis while still at ${off.p.t.toFixed(3)} (${off.p.phase})`);
  return out;
}
