import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { forwardOf, headingOf, rightOf } from "../../../layout";
import { toLocal } from "../../../items/place";
import { DESK_HEIGHT } from "../../../items/furniture";
import { blend, restHands, toRoot, toWorld, type Frame } from "../../frame";
import { fk } from "../../ik";
import { atStand, CAMERA_HEADING, clamp01, easedSpeed, easedWalk, lerp3, pathOf, ramp, spotOf, standing, stepBetween, walkAlong } from "../kit";
import { smooth } from "../../sequence";
import { chairNow, chairPlan, deskFrame, placeChair, seatedAt, DESK_SIT, type ChairPlan } from "../seat";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot, Stopped } from "../types";

export const COMMON = {
  step: 0.3,
  walk: 0.72,
  standEnter: 0.9,
  standExit: 0.8,
  hold: 1,
};

export type Work = (ctx: Ctx, f: Frame, t: number, info: Info) => Frame;

export function workPoint(s: Spot, inward: number, side = 0): { x: number; y: number; heading: number } {
  const f = forwardOf(s.poseLook);
  const r = rightOf(s.poseLook);
  return { x: s.pose.x + f.x * inward + r.x * side, y: s.pose.y + f.y * inward + r.y * side, heading: s.poseLook };
}

export function standMove(id: string, item: string, loop: number, inward: number, work: Work, extra: Partial<MoveDef> = {}, side = 0, turn = 0): MoveDef {
  const enter = extra.enter ?? COMMON.standEnter;
  const exit = extra.exit ?? COMMON.standExit;
  return {
    id,
    group: "tool",
    item,
    held: null,
    facing: "pose",
    ...extra,
    enter,
    loop,
    exit,
    frame(ctx: Ctx, phase: Phase, t: number, info: Info) {
      const s = spotOf(ctx);
      const p = workPoint(s, inward, side);
      const w = { ...p, heading: p.heading + turn };
      const at = (tt: number) => standing(w.x, w.y, w.heading, tt);
      if (phase === "loop") return work(ctx, at(t), t, info);
      const start = work(ctx, at(0), 0, info);
      const far = Math.hypot(w.x - s.stand.x, w.y - s.stand.y) > COMMON.step;
      const k = phase === "enter" ? (enter > 0 ? t / enter : 1) : exit > 0 ? t / exit : 1;
      if (far) {
        const W = COMMON.walk;
        if (phase === "enter") {
          const path = pathOf([s.stand, { x: w.x, y: w.y }]);
          if (k < W) return easedWalk(path, k / W, W * enter, t);
          return blend(easedWalk(path, 1, W * enter, t), start, smooth((k - W) / (1 - W)));
        }
        const path = pathOf([{ x: w.x, y: w.y }, s.stand]);
        const from = info.from;
        if (info.cut && from && info.stopped?.phase === "enter" && info.stopped.t < W * enter) {
          if (Math.hypot(from.x - s.stand.x, from.y - s.stand.y) < 0.05) return easedWalk(path, 1, W * exit, t);
          return backOut(from, s.stand, k, exit, t);
        }
        if (k < 1 - W) return blend(standing(w.x, w.y, w.heading, t), easedWalk(path, 0, W * exit, t), smooth(k / (1 - W)));
        return easedWalk(path, (k - (1 - W)) / W, W * exit, t);
      }
      if (phase === "enter") return stepBetween(atStand(s, t), start, k);
      return stepBetween(standing(w.x, w.y, w.heading, t), atStand(s, t), k);
    },
  };
}

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function backOut(from: Frame, to: { x: number; y: number }, k: number, seconds: number, t: number): Frame {
  const path = pathOf([{ x: from.x, y: from.y }, to]);
  const aim = headingOf(to.x - from.x, to.y - from.y);
  const gap = wrapAngle(aim - from.heading);
  const other = gap - Math.sign(gap || 1) * Math.PI * 2;
  const via = (g: number) => Math.abs(wrapAngle(from.heading + g / 2 - CAMERA_HEADING));
  const g = via(gap) <= via(other) ? gap : other;
  const heading = from.heading + g * smooth(ramp(k, 0, 0.7));
  return walkAlong(path, path.length * smooth(clamp01(k)), t, undefined, undefined, heading, undefined, easedSpeed(path.length, seconds));
}

export type DeskOpts = { workGap: number; extraIn: number; extraOut: number; flip?: boolean; wide?: number; feet?: number; spread?: number };

export function deskEnter(o: DeskOpts): number {
  return DESK_SIT.enter + o.extraIn;
}

export function deskExit(o: DeskOpts): number {
  return DESK_SIT.exit + o.extraOut;
}

export function planOf(s: Spot, o: DeskOpts): ChairPlan {
  const base = { ...chairPlan(s, 0, undefined, o.workGap), feet: o.feet, spread: o.spread };
  const plan = o.wide === undefined ? base : { ...base, cutWide: o.wide };
  if (!o.flip) return plan;
  const r = rightOf(plan.work.heading);
  const d = DESK_SIT.side;
  return { ...plan, side: { x: s.pose.x + r.x * d, y: s.pose.y + r.y * d, heading: plan.side.heading }, cutSide: 1 };
}

function mirrorGrip(f: Frame): Frame {
  const h = f.hands.R;
  if (!h) return f;
  const local = toRoot(f, h.p);
  const e = h.elbow ?? [-1, -0.6, -0.2];
  const w = h.wrist ?? [0, 0, 0];
  f.hands.L = { ...h, p: toWorld(f, [-local[0], local[1], local[2]]), elbow: [-e[0], e[1], e[2]], wrist: [w[0], -w[1], -w[2]], twist: -(h.twist ?? 0) };
  delete f.hands.R;
  return f;
}

function gripping(phase: Phase, t: number, o: DeskOpts, cut: boolean): boolean {
  if (!o.flip || cut) return false;
  const S = DESK_SIT.steps;
  const L = DESK_SIT.leave;
  if (phase === "enter") {
    const k = t / DESK_SIT.enter;
    return k >= S.side && k < S.pull;
  }
  if (phase === "exit") {
    const k = (t - o.extraOut) / DESK_SIT.exit;
    return k >= L.side && k < L.push;
  }
  return false;
}

function unsmooth(y: number): number {
  let a = 0;
  let b = 1;
  for (let i = 0; i < 30; i++) {
    const m = (a + b) / 2;
    if (smooth(m) < y) a = m;
    else b = m;
  }
  return (a + b) / 2;
}

export function cutStop(sp: Stopped | null): Stopped | null {
  if (!sp) return sp;
  if ((sp.phase === "enter" && sp.t > DESK_SIT.enter) || sp.phase === "exit") return { phase: "loop", t: 0 };
  const k = sp.t / DESK_SIT.enter;
  const S = DESK_SIT.steps;
  if (sp.phase !== "enter" || k < S.sit) return sp;
  const a = smooth((k - S.sit) / (1 - S.sit));
  if (a < DESK_REST.pulled) return sp;
  return { phase: "exit", t: DESK_SIT.leave.rise * 0.9 * unsmooth(1 - a) * DESK_SIT.exit };
}

export type Edge = (ctx: Ctx, f: Frame, k: number) => Frame;

export type CutEdge = (ctx: Ctx, f: Frame) => Frame;

export function deskMove(id: string, item: string, loop: number, o: DeskOpts, work: Work, edges: { in?: Edge; out?: Edge; cut?: CutEdge } = {}, extra: Partial<MoveDef> = {}): MoveDef {
  const enter = deskEnter(o);
  const exit = deskExit(o);
  return {
    id,
    group: "tool",
    item,
    held: null,
    facing: "pose",
    exitBlend: DESK_SIT.blend,
    allow: [{ body: /^(hips|thigh)/, part: /^chair\.(cushion|seat)$/ }],
    ...extra,
    enter,
    loop,
    exit,
    frame(ctx: Ctx, phase: Phase, t: number, info: Info) {
      const f = seatedFrame(ctx, phase, t, info);
      return gripping(phase, t, o, info.cut) ? mirrorGrip(f) : f;
    },
  };
  function seatedFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
      const s = spotOf(ctx);
      const plan = planOf(s, o);
      const body = (f: Frame, tt: number) => work(ctx, f, tt, info);
      const rest = (f: Frame, tt: number) => (edges.cut ? edges.cut(ctx, work(ctx, f, tt, info)) : work(ctx, f, tt, info));
      const before = (f: Frame, tt: number) => (edges.in ? edges.in(ctx, work(ctx, f, tt, info), 0) : work(ctx, f, tt, info));
      const after = (f: Frame, tt: number) => (edges.out ? edges.out(ctx, work(ctx, f, tt, info), 1) : work(ctx, f, tt, info));
      if (phase === "enter" && t > DESK_SIT.enter) {
        const f = deskFrame(s, plan, "loop", 0, DESK_SIT.enter, DESK_SIT.exit, info, body);
        return edges.in ? edges.in(ctx, f, clamp01((t - DESK_SIT.enter) / o.extraIn)) : f;
      }
      if (phase === "exit" && !info.cut && t < o.extraOut) {
        const f = deskFrame(s, plan, "loop", 0, DESK_SIT.enter, DESK_SIT.exit, info, body);
        return edges.out ? edges.out(ctx, f, clamp01(t / o.extraOut)) : f;
      }
      if (phase === "exit" && !info.cut) return deskFrame(s, plan, phase, t - o.extraOut, DESK_SIT.enter, DESK_SIT.exit, info, after);
      if (phase === "exit") {
        const k = exit > 0 ? t / exit : 1;
        const st = cutStop(info.stopped);
        const f = deskFrame(s, plan, phase, (t / exit) * DESK_SIT.exit, DESK_SIT.enter, DESK_SIT.exit, { ...info, stopped: st }, rest);
        const from = info.from;
        if (from && seatedAt(st, DESK_SIT.enter, DESK_SIT.exit) && !(st && st.phase === "enter" && st.t / DESK_SIT.enter < DESK_SIT.steps.sit)) {
          const lift = chestY(f) - chestY(from);
          const R = DESK_REST;
          for (const side of ["L", "R"] as const) {
            const a = from.hands[side];
            const b = f.hands[side] ?? restHands(f)[side];
            if (!a || a.w < 0.99) continue;
            const shift = ramp(k, 0, R.settleAt);
            const start: Vec3 = [a.p[0] + (f.x - from.x) * shift, a.p[1] + lift * shift, a.p[2] + (f.y - from.y) * shift];
            const dx = from.x - a.p[0];
            const dz = from.y - a.p[2];
            const len = Math.hypot(dx, dz) || 1;
            const out = rightOf(f.heading);
            const sgn = side === "R" ? 1 : -1;
            const ahead = rootLocal(from, a.p)[2];
            const front = toWorld(f, [side === "R" ? -0.2 : 0.2, 0, 0.3]);
            const high = a.p[1] > chestY(from) + 0.12;
            const back: Vec3 = high ? [front[0], Math.max(start[1] - 0.25, DESK_HEIGHT + 0.2), front[2]] : ahead >= R.reach ? [start[0] + (dx / len) * R.retreat, start[1] + R.lift, start[2] + (dz / len) * R.retreat] : [start[0] + out.x * sgn * R.retreat, Math.max(start[1] - R.drop, Math.min(start[1], DESK_HEIGHT + 0.2)), start[2] + out.y * sgn * R.retreat];
            const p = k < R.retreatAt ? lerp3(start, back, ramp(k, 0, R.retreatAt)) : lerp3(back, b.p, ramp(k, R.retreatAt, R.settleAt));
            f.hands[side] = { ...b, p, w: 1 };
          }
        }
        return f;
      }
      const f = deskFrame(s, plan, phase, t, DESK_SIT.enter, DESK_SIT.exit, info, phase === "enter" ? before : body);
      if (phase === "enter" && t / DESK_SIT.enter >= DESK_SIT.steps.sit) {
        const q = (t / DESK_SIT.enter - DESK_SIT.steps.sit) / (1 - DESK_SIT.steps.sit);
        const r = ramp(q, 0, 0.3) * (1 - ramp(q, 0.7, 1));
        for (const side of ["L", "R"] as const) {
          const h = f.hands[side];
          if (h) h.p = [h.p[0], h.p[1] + r * Math.max(0, DESK_HEIGHT + DESK_REST.clear - h.p[1]), h.p[2]];
        }
      }
      return f;
  }
}

export function deskChair(live: Live, st: FxState, s: Spot, o: DeskOpts): void {
  const plan = planOf(s, o);
  const shifted: FxState = { ...st };
  if (st.phase === "enter") shifted.t = Math.min(st.t, DESK_SIT.enter);
  if (st.phase === "exit") {
    if (st.cut) {
      shifted.t = (st.t / deskExit(o)) * DESK_SIT.exit;
      shifted.stopped = cutStop(st.stopped);
    } else shifted.t = Math.max(0, st.t - o.extraOut);
  }
  placeChair(live, 0, chairNow(plan, shifted, DESK_SIT.enter, DESK_SIT.exit));
}

export const DESK_REST = { pulled: 0.5, side: 0.19, up: 0.085, inset: 0.13, clear: 0.13, lift: 0.03, retreat: 0.16, retreatAt: 0.25, settleAt: 0.65, reach: 0.3, drop: 0.12 };

export function deskRest(s: Spot, f: Frame, side: 1 | -1): Vec3 {
  const [lx] = toLocal(s.place, f.x, f.y);
  const r = rightOf(f.heading);
  const [rx] = toLocal(s.place, f.x + r.x, f.y + r.y);
  const dir = Math.sign(rx - lx) || 1;
  return s.model(lx - dir * side * DESK_REST.side, DESK_HEIGHT + DESK_REST.up, s.place.d / 2 - DESK_REST.inset);
}

function chestY(f: Frame): number {
  return new THREE.Vector3().setFromMatrixPosition(fk(f.body).chest).y;
}

export function headPoint(f: Frame, local: Vec3 = [0, 0.12, 0.0]): { p: Vec3; rot: Vec3 } {
  const sk = fk(f.body);
  const p = new THREE.Vector3(...local).applyMatrix4(sk.head);
  const e = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().extractRotation(sk.head), "YXZ");
  return { p: toWorld(f, [p.x, p.y, p.z]), rot: [e.x, e.y, e.z] };
}

export function rootLocal(f: Frame, world: Vec3): Vec3 {
  const dx = world[0] - f.x;
  const dz = world[2] - f.y;
  const c = Math.cos(f.heading);
  const s = Math.sin(f.heading);
  return [dx * c - dz * s, world[1], dx * s + dz * c];
}

export function named(root: THREE.Object3D, name: string): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if (o.name === name && (o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}

export function near(m: THREE.Object3D, x: number, y: number, tol = 0.012): boolean {
  return Math.abs(m.position.x - x) < tol && Math.abs(m.position.y - y) < tol;
}

export function pivot(parent: THREE.Object3D, at: Vec3, members: THREE.Object3D[], name: string): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(at[0], at[1], at[2]);
  parent.add(g);
  for (const m of members) {
    m.position.sub(g.position);
    g.add(m);
  }
  return g;
}

export function instanceVisible(mesh: THREE.InstancedMesh, visible: boolean, base: THREE.Matrix4[]): void {
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < mesh.count; i++) mesh.setMatrixAt(i, visible ? base[i] : zero);
  mesh.instanceMatrix.needsUpdate = true;
}

export function matrices(mesh: THREE.InstancedMesh): THREE.Matrix4[] {
  const out: THREE.Matrix4[] = [];
  for (let i = 0; i < mesh.count; i++) {
    const m = new THREE.Matrix4();
    mesh.getMatrixAt(i, m);
    out.push(m);
  }
  return out;
}

export function active(st: FxState, id: string): boolean {
  return st.move === id && st.phase !== "idle";
}

export { COMMON as REVIEW_COMMON };
