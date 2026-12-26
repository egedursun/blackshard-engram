import * as THREE from "three";
import { MATTRESS_TOP } from "../../../items/private/bedroom";
import { G, mat, put } from "../../../items/kit";
import { toWorld as placeWorld } from "../../../items/place";
import type { Placement } from "../../../items/spec";
import { TONES } from "../../../scene/theme";
import { blend, frame, toRoot, toWorld, type Frame } from "../../frame";
import { fk } from "../../ik";
import { calmBody, nudge } from "../../stance";
import { lerp3, seated, sitPhase, spotOf, standing } from "../kit";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase } from "../types";
import { clamp01, reachTo, seg, smooth } from "./util";
import { MAKE_BED_MOVE, makeBedFx } from "../chores/linen/bed";

export const SLEEP = {
  enter: 4.6,
  loop: 4.0,
  exit: 4.0,
  edgeIn: 0.07,
  out: 0.4,
  z: 0.36,
  hips: MATTRESS_TOP + 0.045 + 0.15 - 0.95,
  enterMarks: [0, 0.3, 0.74, 1],
  exitMarks: [0, 0.14, 0.6, 1],
  cutMarks: [0, 0.5, 1],
  cover: { enter: [0.76, 0.95] as [number, number], exit: [0, 0.13] as [number, number], cut: [0, 0.3] as [number, number] },
  breath: 4.0,
  swing: 0.34,
  quilt: { top: 0.97, legs: 0.95, mid: 0.74, chest: 0.3, width: 0.94, back: 0.3, ridge: { w: 0.66, shift: 0.17, torso: 0.78 } },
};

type Geo = { side: number; roll: number; face: number; lie: { x: number; y: number }; edge: { x: number; y: number }; head: { x: number; y: number } };

function camSide(place: Pick<Placement, "x" | "z" | "yaw">): number {
  const [ax, az] = placeWorld(place, 0, 0);
  const [bx, bz] = placeWorld(place, 1, 0);
  return (bx - ax) + (bz - az) >= 0 ? 1 : -1;
}

function geoOf(place: Placement): Geo {
  const side = camSide(place);
  const [lx, lz] = placeWorld(place, side * SLEEP.out, SLEEP.z);
  const [ex, ez] = placeWorld(place, side * (place.w / 2 - SLEEP.edgeIn), SLEEP.z);
  const [ox, oz] = placeWorld(place, 0, SLEEP.z);
  const [hx, hz] = placeWorld(place, 0, SLEEP.z - 1);
  const face = Math.atan2(lx - ox, lz - oz);
  const head = { x: hx - ox, y: hz - oz };
  const rootMinusX = { x: -Math.cos(face), y: Math.sin(face) };
  const roll = rootMinusX.x * head.x + rootMinusX.y * head.y >= 0 ? Math.PI / 2 : -Math.PI / 2;
  return { side, roll, face, lie: { x: lx, y: lz }, edge: { x: ex, y: ez }, head };
}

function geo(ctx: Ctx): Geo {
  return geoOf(spotOf(ctx).place);
}

function L(f: Pick<Frame, "x" | "y" | "heading">, g: Geo, along: number, out: number, up: number): [number, number, number] {
  return toWorld(f, [g.roll > 0 ? -along : along, up, out]);
}

function edgeSeat(g: Geo, t: number): Frame {
  return seated({ x: g.edge.x, y: g.edge.y, heading: g.face, height: MATTRESS_TOP }, t);
}

function asleep(g: Geo, t: number): Frame {
  const p = calmBody(0);
  const breath = Math.sin((t / SLEEP.breath) * Math.PI * 2);
  p.hips = [0, SLEEP.hips + 0.004 * breath, 0];
  p.joints.hips = [0, 0, g.roll];
  const top = g.roll > 0 ? "L" : "R";
  const low = top === "L" ? "R" : "L";
  nudge(p, `thigh.${top}`, -1.22);
  nudge(p, `thigh.${low}`, -0.92);
  nudge(p, `shin.${top}`, 1.42);
  nudge(p, `shin.${low}`, 1.25);
  nudge(p, "foot.L", 0.35);
  nudge(p, "foot.R", 0.35);
  nudge(p, "spine", 0.1);
  nudge(p, "chest", 0.05 - 0.02 * breath);
  nudge(p, "neck", 0.08);
  nudge(p, "head", 0.06);
  const f = frame(g.lie.x, g.lie.y, g.face, p);
  f.lids = 1;
  const s = g.roll > 0 ? 1 : -1;
  reachTo(f, low, L(f, g, 0.6, 0.14, MATTRESS_TOP + 0.09), 1, { elbow: [0, -0.4, 1], wrist: [0, 0, 0] });
  reachTo(f, top, L(f, g, 0.24 - 0.005 * breath, 0.3, SLEEP.quilt.top + 0.03 + 0.006 * breath), 1, { elbow: [s * 0.8, 0.5, 0.6], wrist: [0.3, 0, 0] });
  return f;
}

function sleepFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const g = geo(ctx);
  if (phase === "loop") return asleep(g, t);
  const stand = standing(s.stand.x, s.stand.y, s.look, t);
  const seat = { x: g.edge.x, y: g.edge.y, heading: g.face, height: MATTRESS_TOP };
  if (phase === "enter") {
    const q = seg(t / SLEEP.enter, SLEEP.enterMarks);
    if (q.i === 0) return sitPhase(stand, seat, q.k, t);
    if (q.i === 1) return lieDown(g, t, q.k);
    return asleep(g, t);
  }
  if (info.cut) {
    const st = info.stopped;
    const e = st && st.phase === "enter" ? seg(st.t / SLEEP.enter, SLEEP.enterMarks) : null;
    if (e && e.i === 0) return sitPhase(stand, seat, e.k * (1 - t / SLEEP.exit), t);
    const q = seg(t / SLEEP.exit, SLEEP.cutMarks);
    if (q.i === 0) return lieDown(g, t, (e && e.i === 1 ? e.k : 1) * (1 - q.k));
    return sitPhase(stand, seat, 1 - q.k, t);
  }
  const q = seg(t / SLEEP.exit, SLEEP.exitMarks);
  if (q.i === 0) return asleep(g, t);
  if (q.i === 1) return lieDown(g, t, 1 - q.k);
  return sitPhase(stand, seat, 1 - q.k, t);
}

function lieDown(g: Geo, t: number, k: number): Frame {
  const a = edgeSeat(g, t);
  const b = asleep(g, t);
  const q = smooth(clamp01(k));
  const f = blend(a, b, q);
  const legs = smooth(clamp01((k - 0.1) / 0.8));
  const sk = fk(b.body);
  for (const side of ["L", "R"] as const) {
    const fa = a.feet[side]!;
    const m = sk[`foot.${side}`].elements;
    const end = toRoot(f, toWorld(b, [m[12], m[13], m[14]]));
    const p = lerp3(fa.p, end, legs);
    p[1] += SLEEP.swing * Math.sin(Math.PI * legs);
    f.feet[side] = { p, knee: lerp3(fa.knee ?? [0, 0.3, 1], [0, 0.2, 1], legs) };
  }
  return f;
}

const sleep: MoveDef = {
  id: "sleep",
  group: "activity",
  item: "bed",
  held: null,
  enter: SLEEP.enter,
  loop: SLEEP.loop,
  exit: SLEEP.exit,
  facing: "item",
  face: 1,
  exitBlend: 0.2,
  allow: [{ body: /.*/, part: /^bed\.(mattress|piping|duvet|throw|pillow)$/ }],
  frame: (ctx, phase, t, info) => {
    const f = sleepFrame(ctx, phase, t, info);
    const k = zzzAt(phase, t);
    if (k > 0) f.marks = [{ kind: "zzz", k }];
    return f;
  },
};

export function zzzStrength(st: FxState): number {
  if (st.move !== "sleep" || !st.actor) return 0;
  return zzzAt(st.phase, st.t);
}

export function zzzAt(phase: Phase | "idle", t: number): number {
  if (phase === "loop") return 1;
  if (phase === "enter") return smooth((t / SLEEP.enter - 0.85) / 0.15);
  if (phase === "exit") return 1 - smooth(t / SLEEP.exit / 0.12);
  return 0;
}

export function coverAt(st: Pick<FxState, "move" | "phase" | "t" | "cut"> & { stopped?: FxState["stopped"] }): number {
  if (st.move !== "sleep") return 0;
  const C = SLEEP.cover;
  if (st.phase === "loop") return 1;
  if (st.phase === "enter") return smooth((st.t / SLEEP.enter - C.enter[0]) / (C.enter[1] - C.enter[0]));
  if (st.phase === "exit") {
    const k = st.t / SLEEP.exit;
    const w = st.cut ? C.cut : C.exit;
    const was = st.stopped?.phase === "enter" ? coverAt({ move: st.move, phase: "enter", t: st.stopped.t, cut: false }) : 1;
    return was * (1 - smooth((k - w[0]) / (w[1] - w[0])));
  }
  return 0;
}

function bedFx(live: Live) {
  const place = live.place;
  const side = camSide(place);
  const Q = SLEEP.quilt;
  const foot = place.d / 2 + 0.01;
  const chest = SLEEP.z - Q.chest;
  const len = foot - chest;
  const cx = side * Math.min(place.w / 2 - Q.width / 2 - 0.02, SLEEP.out + Q.width / 2 - Q.back);
  const pivot = new THREE.Group();
  pivot.name = "fx.bed.cover";
  pivot.position.set(cx, 0, foot);
  live.overlay.add(pivot);
  const duvet = mat(TONES.bedroom.duvet, { rough: 0.92 });
  const cuff = mat(TONES.bedroom.duvetCuff, { rough: 0.9 });
  const base = MATTRESS_TOP - 0.01;
  const rx = side * (SLEEP.out + Q.ridge.shift) - cx;
  const torso = Q.ridge.torso;
  put(pivot, G.bev(Q.width, Q.mid - base, len, 0.06), duvet, [0, (Q.mid + base) / 2, -len / 2], { name: "fx.bed.quilt" });
  put(pivot, G.bev(Q.ridge.w, Q.top - Q.mid + 0.06, torso, 0.08), duvet, [rx, (Q.top + Q.mid - 0.06) / 2, -len + torso / 2], { name: "fx.bed.quilt" });
  put(pivot, G.bev(Q.ridge.w - 0.06, Q.legs - Q.mid + 0.06, len - torso - 0.04, 0.08), duvet, [rx, (Q.legs + Q.mid - 0.06) / 2, -(len - torso - 0.04) / 2 - 0.02], { name: "fx.bed.quilt" });
  put(pivot, G.bev(Q.width + 0.02, Q.mid - base + 0.02, 0.16, 0.04), cuff, [0, (Q.mid + base + 0.02) / 2, -len + 0.08], { name: "fx.bed.quilt" });
  put(pivot, G.bev(Q.ridge.w + 0.02, Q.top - Q.mid + 0.08, 0.16, 0.05), cuff, [rx, (Q.top + Q.mid - 0.04) / 2, -len + 0.08], { name: "fx.bed.quilt" });
  pivot.visible = false;
  return (st: FxState) => {
    const c = coverAt(st);
    pivot.visible = c > 0.01;
    pivot.scale.set(1, 0.55 + 0.45 * c, Math.max(0.01, c));
  };
}

function bedAll(live: Live) {
  const sleepFx = bedFx(live);
  const makeFx = makeBedFx(live);
  return (st: FxState) => {
    sleepFx(st);
    makeFx(st);
  };
}

export const BED_KITS: Kit[] = [{ kind: "bed", moves: [sleep, MAKE_BED_MOVE], fx: bedAll }];
