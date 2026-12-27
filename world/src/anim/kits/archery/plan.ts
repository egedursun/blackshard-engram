import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { house, type Box } from "../../../house";
import { BENCH_SEAT } from "../../../items/corridor";
import { RANGE, onFace } from "../../../items/archery/dims";
import { bossFrame, faceZ } from "../../../items/archery/models";
import { forwardOf, rightOf } from "../../../layout";
import { bowRoutine, hashOf, type Routine } from "../../../panel/games/aim/routine";
import type { ArcheryStage } from "../../../protocol/ArcheryStage";
import { nearestOf } from "../../spots";
import type { Origin, Spot, Staged } from "../types";

export const ARCHERY_HOUSE = {
  enter: 2.2,
  exit: 11.5,
  open: 0.3,
  twist: 0.12,
  walk: 1.05,
  pivot: 0.35,
  step: 0.6,
  fetch: 2.1,
  settle: 0.35,
  follow: 0.55,
  lower: 0.7,
  stow: 0.75,
  rise: 1.0,
  sit: 1.25,
  react: 0.5,
  sitAfter: 1.6,
  wait: { right: 1.25, back: 0.8 },
  step0: { back: 0.55 },
  gallery: { right: 1.15, ahead: 2.15 },
  flight: RANGE.flight,
  demo: { cycle: 16, owner: 3.0, engram: 9.6, flight: 0.93, ends: 3 },
};

const H = ARCHERY_HOUSE;

export type Geo = {
  rack: Spot;
  target: Spot;
  heading: number;
  line: Origin;
  start: Origin;
  wait: Origin;
  front: Origin;
  gallery: Origin;
  seat: Origin & { height: number };
  seatFront: Origin;
  quiver: Vec3;
  face: { centre: Vec3; normal: Vec3; point(x: number, y: number): Vec3; frame: THREE.Matrix4 };
};

function centre(b: Box): { x: number; y: number } {
  return { x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 };
}

function nearestBox(name: string, x: number, y: number): Box {
  let best: Box | null = null;
  let d = Infinity;
  for (const o of house.obstacles) {
    if (o.name !== name) continue;
    const c = centre(o.box);
    const k = Math.hypot(c.x - x, c.y - y);
    if (k < d) {
      d = k;
      best = o.box;
    }
  }
  if (!best) throw new Error(`no ${name} near the archery line`);
  return best;
}

function along(o: { x: number; y: number }, heading: number, right: number, ahead: number): { x: number; y: number } {
  const r = rightOf(heading);
  const f = forwardOf(heading);
  return { x: o.x + r.x * right + f.x * ahead, y: o.y + r.y * right + f.y * ahead };
}

const geos = new Map<string, Geo>();

export function targetFrame(t: Spot): THREE.Matrix4 {
  const p = t.place;
  const holder = new THREE.Matrix4().compose(new THREE.Vector3(p.x, 0, p.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw), new THREE.Vector3(1, 1, 1));
  return holder.multiply(bossFrame(p)).multiply(new THREE.Matrix4().makeTranslation(0, 0, faceZ()));
}

export function geoOf(s: Spot): Geo {
  const hit = geos.get(s.id);
  if (hit) return hit;
  const target = nearestOf("archery_target", s.stand);
  const frame = targetFrame(target);
  const c = new THREE.Vector3().setFromMatrixPosition(frame);
  const n = new THREE.Vector3(0, 0, 1).transformDirection(frame);
  const flat = new THREE.Vector3(n.x, 0, n.z).normalize();
  const foot = c.clone().addScaledVector(flat, RANGE.distance);
  const heading = Math.atan2(flat.z, -flat.x);
  const line: Origin = { x: foot.x, y: foot.z, heading: heading + H.open };
  const quiverBox = nearestBox("ok sehpasi", line.x, line.y);
  const q = centre(quiverBox);
  const w = along(line, heading, H.wait.right, -H.wait.back);
  const wait: Origin = { x: w.x, y: w.y, heading: Math.atan2(-flat.x, -flat.z) };
  const f = along(line, heading, 0, -H.step0.back);
  const front: Origin = { x: f.x, y: f.y, heading };
  const benchBox = nearestBox("koridor banki", wait.x, wait.y);
  const bc = centre(benchBox);
  const toWait = { x: wait.x - bc.x, y: wait.y - bc.y };
  const wide = benchBox[2] - benchBox[0] > benchBox[3] - benchBox[1];
  const face = wide ? { x: 0, y: Math.sign(toWait.y) || 1 } : { x: Math.sign(toWait.x) || 1, y: 0 };
  const seatH = Math.atan2(face.x, face.y);
  const seat = { x: bc.x + face.x * 0.02, y: bc.y + face.y * 0.02, heading: seatH, height: BENCH_SEAT };
  const seatFront: Origin = { x: seat.x + face.x * 0.41, y: seat.y + face.y * 0.41, heading: seatH };
  const gal = along(line, heading, H.gallery.right, H.gallery.ahead);
  const point = (x: number, y: number): Vec3 => {
    const v = new THREE.Vector3(x, y, 0).applyMatrix4(frame);
    return [v.x, v.y, v.z];
  };
  const g: Geo = {
    rack: s,
    target,
    heading,
    line,
    start: { x: s.stand.x, y: s.stand.y, heading: s.look },
    wait,
    front,
    gallery: { x: gal.x, y: gal.y, heading: Math.atan2(wait.x - gal.x, wait.y - gal.y) },
    seat,
    seatFront,
    quiver: [q.x, RANGE.quiver.nock + 0.03, q.y],
    face: { centre: [c.x, c.y, c.z], normal: [n.x, n.y, n.z], point, frame },
  };
  geos.set(s.id, g);
  return g;
}

export type Shot = { engram: boolean; index: number; end: number; spot: [number, number]; at: number; flight: number; routine: Routine | null };

export type Plan = { game: number; from: number; over: boolean; next: boolean; shots: Shot[]; demo: boolean };

const plans = new WeakMap<object, Plan>();

export function planOf(board: Staged | null | undefined): Plan | null {
  const stage: ArcheryStage | undefined = board?.view.skill?.archery;
  if (!board || !stage) return null;
  const hit = plans.get(stage);
  if (hit) return hit;
  const sec = (ms: number) => ms / 1000 + (board.shift ?? 0);
  const shots = [...stage.arrows]
    .sort((a, b) => a.index - b.index)
    .map((a): Shot => {
      const flight = a.flight_ms > 0 ? a.flight_ms / 1000 : H.demo.flight;
      return { engram: a.engram, index: a.index, end: a.end, spot: onFace(a.x_mm, a.y_mm), at: sec(a.at), flight, routine: a.engram ? bowRoutine(hashOf(stage.game, a.index), flight) : null };
    });
  const plan: Plan = { game: stage.game, from: sec(stage.from), over: stage.over, next: stage.next_engram, shots, demo: false };
  plans.set(stage, plan);
  return plan;
}

function demoSpot(k: number): [number, number] {
  const a = k * 2.399;
  const r = 90 + ((k * 37) % 5) * 55;
  return onFace(Math.cos(a) * r, Math.sin(a) * r);
}

const demos = new Map<string, Plan>();

export function demoPlan(started: number, cycle: number): Plan {
  const key = `${started}|${cycle}`;
  const hit = demos.get(key);
  if (hit) return hit;
  const D = H.demo;
  const ls = started + H.enter;
  const shots: Shot[] = [];
  for (let c = Math.max(0, cycle - D.ends); c <= cycle; c++) {
    const t0 = ls + c * D.cycle;
    const end = Math.floor(c / D.ends);
    shots.push({ engram: false, index: c * 2, end, spot: demoSpot(c * 2), at: t0 + D.owner, flight: D.flight, routine: null });
    shots.push({ engram: true, index: c * 2 + 1, end, spot: demoSpot(c * 2 + 1), at: t0 + D.engram, flight: D.flight, routine: bowRoutine(hashOf(1, c * 2 + 1), D.flight) });
  }
  const plan: Plan = { game: 1, from: started, over: false, next: false, shots, demo: true };
  demos.set(key, plan);
  if (demos.size > 64) demos.delete(demos.keys().next().value!);
  return plan;
}
