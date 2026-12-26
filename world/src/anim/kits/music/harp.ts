import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { HARP, ORIGIN, harpNote, itemPoint } from "../../../items/music";
import { toWorld, type Frame } from "../../frame";
import { toLocal } from "../../../items/place";
import { nudge } from "../../stance";
import { smooth } from "../../sequence";
import { clamp01, spotOf } from "../kit";
import { DESK_SIT } from "../seat";
import { deskChair, deskMove, planOf, type DeskOpts } from "../review/common";
import { spot } from "../../spots";
import type { Ctx, FxState, Kit, Live, MoveDef, Spot } from "../types";
import { arc, mixHands, replay, restOf, rewound, sway, track } from "./common";
import { SCORES, barBeats, beatAt, loopSeconds } from "./score";

export const HARP_MOVE = {
  desk: { workGap: 0.19, extraIn: 1.6, extraOut: 1.3 } as DeskOpts,
  cutLean: [0.45, 0.9] as [number, number],
  tilt: [0.15, 0.7] as [number, number],
  side: 0.07,
  rollLead: 0.55,
  wide: 0.18,
  pluck: { pull: 0.035, out: 0.02, flick: 0.3 },
  lift: 0.03,
  feet: { spread: 0.36, ahead: 0.5, knee: 0.75, near: 0.35, clear: 0.3 },
  step: { reach: 0.48, lift: 0.26, from: -0.36, to: 0.64, edge: 0.22 },
  push: { angle: 0.32, end: 0.85 },
  lean: 0.03,
  look: [0.35, 1.2, 0.2] as Vec3,
  seatDrop: 0.35,
  sway: 0.05,
  elbow: { L: [0.9, -0.4, -0.2] as Vec3, R: [-0.95, -0.35, -0.25] as Vec3 },
  wrist: { L: [0.1, -1.2, -0.15] as Vec3, R: [0.1, 1.2, 0.15] as Vec3 },
};

const score = SCORES.harp;

export function harpLeanAngles(k: number): [number, number] {
  const q = clamp01(k);
  return [-HARP.tilt * smooth(clamp01((q - HARP_MOVE.rollLead) / (1 - HARP_MOVE.rollLead))), HARP.roll * smooth(clamp01(q / HARP_MOVE.rollLead))];
}

export function harpTilt(k: number): THREE.Matrix4 {
  const [x, z] = harpLeanAngles(k);
  return new THREE.Matrix4().makeTranslation(HARP.base.x, 0, HARP.base.z).multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x, 0, z, "XYZ")));
}

export function harpPoint(s: Spot, local: Vec3, k = 1): Vec3 {
  const p = new THREE.Vector3(local[0], local[1], local[2]).applyMatrix4(harpTilt(k));
  return itemPoint(s, p.x, p.y, p.z);
}

export function harpTarget(s: Spot, pitch: number, side: "L" | "R", pull = 0, out = 0): Vec3 {
  const n = harpNote(pitch);
  const sx = side === "L" ? 1 : -1;
  return harpPoint(s, [sx * (HARP_MOVE.side + out), n.y, n.z - pull]);
}

function harpWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const M = HARP_MOVE;
  const total = score.bars * score.meter;
  const beat = beatAt(score, t);
  nudge(f.body, "spine", M.lean);
  nudge(f.body, "chest", 0.02, sway(beat, total, M.sway));
  nudge(f.body, "head", 0.06, 0.1 + sway(beat, total, M.sway * 0.5), -0.12);
  for (const side of ["L", "R"] as const) {
    const tr = track(score, side, beat, 0.5);
    const from = tr.from?.pitch ?? (side === "L" ? 48 : 64);
    const to = tr.to?.pitch ?? from;
    const pluck = tr.press;
    const a = harpTarget(s, from, side, M.pluck.pull * pluck, M.pluck.out * pluck);
    const b = harpTarget(s, to, side);
    const p = arc(a, b, tr.move, M.lift);
    const w = M.wrist[side];
    f.hands[side] = { p, w: 1, elbow: M.elbow[side], wrist: [w[0] + M.pluck.flick * pluck, w[1], w[2]] };
  }
  f.look = { p: harpPoint(s, M.look), w: 0.75 };
  return f;
}

function rest(ctx: Ctx, f: Frame): Frame {
  return restOf(f, planOf(spotOf(ctx), HARP_MOVE.desk).height);
}


export function reversed(st: FxState): FxState {
  if (st.phase === "exit" && st.cut) return { ...st, t: st.k * seatedHarp.exit };
  return replay(st, seatedHarp.enter);
}

export function harpLean(raw: FxState): number {
  const M = HARP_MOVE;
  const st = reversed(raw);
  if (st.move !== "harp" || st.phase === "idle") return 0;
  if (st.phase === "loop") return 1;
  const sitEnd = DESK_SIT.enter;
  const lean = (t: number) => smooth(clamp01(((t - sitEnd) / M.desk.extraIn - M.tilt[0]) / (M.tilt[1] - M.tilt[0])));
  if (st.phase === "enter") return lean(st.t);
  const from = st.stopped?.phase === "enter" ? lean(st.stopped.t) : 1;
  return from * (1 - smooth(clamp01((st.k - M.cutLean[0]) / (M.cutLean[1] - M.cutLean[0]))));
}

export function harpPush(st: FxState): number {
  const P = HARP_MOVE.push;
  if (st.move !== "harp" || st.phase !== "exit" || !st.cut) return 0;
  return P.angle * Math.sin(Math.PI * clamp01(st.k / P.end));
}

function leaned(ctx: Ctx, f: Frame, k: number): Frame {
  return mixHands(rest(ctx, f), f, k, 0.08, 0, HARP_MOVE.wide);
}

const seatedHarp: MoveDef = deskMove(
  "harp",
  "harp",
  loopSeconds(score),
  HARP_MOVE.desk,
  (ctx, f, t) => harpWork(ctx, f, t),
  {
    in: (ctx, f, k) => leaned(ctx, f, clamp01((k - 0.45) / 0.55)),
    out: (ctx, f, k) => leaned(ctx, f, 1 - clamp01(k / 0.6)),
    cut: (ctx, f) => rest(ctx, f),
  },
  {
    group: "idle_time",
    held: null,
    beats: barBeats(score),
    allow: [
      { body: /^(hips|thigh\.[LR])$/, part: /^stool\.(cushion|frame)$/ },
      { body: /^foot\.[LR]$/, part: /^harp\.mat$/ },
      { body: /^(upperArm\.R|forearm\.R|chest)$/, part: /^harp\.soundbox$/ },
      { body: /^hand\.R$/, part: /^harp\.(soundbox|board)$/ },
      { body: /^hand\.[LR]$/, part: /^harp\.strings(\.red|\.blue)?$/ },
    ],
  },
);

export function straddle(ctx: Ctx, f: Frame): Frame {
  const M = HARP_MOVE;
  const s = spotOf(ctx);
  const w = planOf(s, M.desk).work;
  const near = 1 - smooth(clamp01((Math.hypot(f.x - w.x, f.y - w.y) - M.feet.near) / M.feet.clear));
  const k = Math.max(near, clamp01(-f.body.hips[1] / M.seatDrop));
  const base = f.feet;
  f.feet = {};
  for (const side of ["L", "R"] as const) {
    const ft = base[side];
    if (!ft) continue;
    const sx = side === "L" ? 1 : -1;
    const x = ft.p[0] + (sx * M.feet.spread - ft.p[0]) * k;
    const kn = ft.knee ?? [0, 0, 1];
    const world = toWorld(f, [x, ft.p[1], ft.p[2]]);
    const [ux, uz] = toLocal(s.place, world[0], world[2]);
    const lx = ux + ORIGIN.harp.x;
    const lz = uz + ORIGIN.harp.z;
    const inZ = smooth(clamp01((lz - M.step.from) / M.step.edge)) * smooth(clamp01((M.step.to - lz) / M.step.edge));
    const over = smooth(Math.max(0, 1 - Math.abs(lx - HARP.base.x) / M.step.reach)) * inZ;
    f.feet[side] = { ...ft, p: [x, ft.p[1] + M.step.lift * over, ft.p[2]], knee: [kn[0] + (sx * M.feet.knee - kn[0]) * k, kn[1], kn[2]] };
  }
  return f;
}

export const harp: MoveDef = rewound(seatedHarp, straddle);

export function harpFx(live: Live) {
  const s = spot(live.id);
  const tilt = live.part("harp.tilt");
  return (st: FxState) => {
    deskChair(live, reversed(st), s, HARP_MOVE.desk);
    if (!tilt) return;
    const [x, z] = harpLeanAngles(harpLean(st));
    tilt.rotation.set(x + harpPush(st), 0, z);
  };
}

export const HARP_KIT: Kit = { kind: "harp", moves: [harp], fx: harpFx };
