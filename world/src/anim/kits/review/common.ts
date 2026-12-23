import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { forwardOf, rightOf } from "../../../layout";
import { toLocal } from "../../../items/place";
import { DESK_HEIGHT } from "../../../items/furniture";
import { restHands, toWorld, type Frame } from "../../frame";
import { fk } from "../../ik";
import { atStand, clamp01, lerp3, ramp, spotOf, standing, stepBetween } from "../kit";
import { chairNow, chairPlan, deskFrame, placeChair, seatedAt, DESK_SIT, type ChairPlan } from "../seat";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";

export const COMMON = {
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

export function standMove(id: string, item: string, loop: number, inward: number, work: Work, extra: Partial<MoveDef> = {}, side = 0): MoveDef {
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
      const w = workPoint(s, inward, side);
      const at = (tt: number) => standing(w.x, w.y, w.heading, tt);
      if (phase === "loop") return work(ctx, at(t), t, info);
      const start = work(ctx, at(0), 0, info);
      if (phase === "enter") return stepBetween(atStand(s, t), start, enter > 0 ? t / enter : 1);
      const k = exit > 0 ? t / exit : 1;
      return stepBetween(standing(w.x, w.y, w.heading, t), atStand(s, t), k);
    },
  };
}

export type DeskOpts = { workGap: number; extraIn: number; extraOut: number };

export function deskEnter(o: DeskOpts): number {
  return DESK_SIT.enter + o.extraIn;
}

export function deskExit(o: DeskOpts): number {
  return DESK_SIT.exit + o.extraOut;
}

export function planOf(s: Spot, o: DeskOpts): ChairPlan {
  return chairPlan(s, 0, undefined, o.workGap);
}

export type Edge = (ctx: Ctx, f: Frame, k: number) => Frame;

export function deskMove(id: string, item: string, loop: number, o: DeskOpts, work: Work, edges: { in?: Edge; out?: Edge } = {}, extra: Partial<MoveDef> = {}): MoveDef {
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
      const s = spotOf(ctx);
      const plan = planOf(s, o);
      const body = (f: Frame, tt: number) => work(ctx, f, tt, info);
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
        const st = info.stopped && info.stopped.phase === "enter" && info.stopped.t > DESK_SIT.enter ? { phase: "loop" as const, t: 0 } : info.stopped && info.stopped.phase === "exit" ? { phase: "loop" as const, t: 0 } : info.stopped;
        const f = deskFrame(s, plan, phase, (t / exit) * DESK_SIT.exit, DESK_SIT.enter, DESK_SIT.exit, { ...info, stopped: st }, body);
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
            const dx = f.x - start[0];
            const dz = f.y - start[2];
            const len = Math.hypot(dx, dz) || 1;
            const out = rightOf(f.heading);
            const sgn = side === "R" ? 1 : -1;
            const ahead = rootLocal(f, start)[2];
            const back: Vec3 = ahead >= R.reach ? [start[0] + (dx / len) * R.retreat, start[1] + 0.03, start[2] + (dz / len) * R.retreat] : [start[0] + out.x * sgn * R.retreat, start[1] - R.drop, start[2] + out.y * sgn * R.retreat];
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
    },
  };
}

export function deskChair(live: Live, st: FxState, s: Spot, o: DeskOpts): void {
  const plan = planOf(s, o);
  const shifted: FxState = { ...st };
  if (st.phase === "enter") shifted.t = Math.min(st.t, DESK_SIT.enter);
  if (st.phase === "exit") {
    if (st.cut) {
      shifted.t = (st.t / deskExit(o)) * DESK_SIT.exit;
      const sp = st.stopped;
      if (sp && ((sp.phase === "enter" && sp.t > DESK_SIT.enter) || sp.phase === "exit")) shifted.stopped = { phase: "loop", t: 0 };
    } else shifted.t = Math.max(0, st.t - o.extraOut);
  }
  placeChair(live, 0, chairNow(plan, shifted, DESK_SIT.enter, DESK_SIT.exit));
}

export const DESK_REST = { side: 0.19, up: 0.085, inset: 0.13, clear: 0.13, retreat: 0.16, retreatAt: 0.25, settleAt: 0.65, reach: 0.3, drop: 0.12 };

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
