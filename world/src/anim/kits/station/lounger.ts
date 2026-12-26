import type { Vec3 } from "../../../character/pose";
import { forwardOf } from "../../../layout";
import { PARK } from "../../../station/rules";
import { blend, toRoot, type Frame } from "../../frame";
import { fk, jointPoint } from "../../ik";
import { nudge } from "../../stance";
import { body, bump, CAMERA_HEADING, lerp3, spotOf, type Seat } from "../kit";
import { grip, seatedOn, sitDown, sm, standAt, standUp } from "../salon/common";
import type { Allow, Ctx, Info, MoveDef, Phase, Spot } from "../types";
import { modelYaw } from "./view";

export const LOUNGER = {
  enter: 3.0,
  loop: 10.0,
  exit: 3.6,
  height: PARK.lounger.seat + 0.075,
  hip: 0.12,
  edge: 0.14,
  sit: 0.45,
  back: 0.5,
  cut: 0.45,
  blend: 0.15,
  drop: 0.85,
  recline: { hips: -0.42, spine: -0.1, chest: -0.04, neck: 0.24, head: 0.16 },
  feet: { fwd: 0.52, up: 0.09, spread: 0.12 },
  swing: 0.36,
  stretch: { fwd: 0.82, at: [2.4, 6.6] as [number, number] },
  point: { at: [3.4, 6.2] as [number, number], up: 0.38, out: 0.24 },
  glance: [7.0, 9.4],
  ramp: 0.6,
  aside: 3.0,
  eye: 1.1,
};

const ALLOW: Allow[] = [
  { body: /^(hips|spine|chest|neck|head|thigh\.[LR]|upperArm\.[LR]|forearm\.[LR]|hand\.[LR])$/, part: /^lounger\.(cushion|pillow|slat)$/ },
  { body: /^(shin|foot)\.[LR]$/, part: /^lounger\.(cushion|towel|slat)$/ },
  { body: /^body\.hair/, part: /^lounger\.(cushion|pillow)$/ },
];

export function loungeGlance(t: number): number {
  return bump(t, LOUNGER.glance[0], LOUNGER.glance[1] + LOUNGER.ramp, LOUNGER.glance[1] - LOUNGER.glance[0]);
}

function edgeSeat(s: Spot): Seat {
  const a = s.alt!;
  const hip = a.lookAt;
  const d = Math.hypot(a.stand.x - hip.x, a.stand.y - hip.y);
  const u = { x: (a.stand.x - hip.x) / d, y: (a.stand.y - hip.y) / d };
  const half = Math.min(s.place.w, s.place.d) / 2;
  return { x: hip.x + u.x * (half - LOUNGER.edge), y: hip.y + u.y * (half - LOUNGER.edge), heading: Math.atan2(u.x, u.y), height: LOUNGER.height, feet: 0.44 };
}

function front(s: Spot): number {
  const e = edgeSeat(s);
  return Math.hypot(s.alt!.stand.x - e.x, s.alt!.stand.y - e.y);
}

function headPoint(f: Frame, local: Vec3): Vec3 {
  const p = jointPoint(fk(f.body), "head", local);
  return body(f, [p.x, p.y, p.z]);
}

function lieSeat(s: Spot): Seat {
  const a = s.alt!;
  return { x: a.lookAt.x, y: a.lookAt.y, heading: modelYaw(s), height: LOUNGER.height };
}

function lying(s: Spot, t: number, stretch = 0): Frame {
  const L = LOUNGER;
  const R = L.recline;
  const f = seatedOn(lieSeat(s), t);
  const breath = Math.sin((t / 5) * Math.PI * 2);
  nudge(f.body, "hips", R.hips);
  nudge(f.body, "spine", R.spine + 0.01 * breath);
  nudge(f.body, "chest", R.chest);
  nudge(f.body, "neck", R.neck);
  nudge(f.body, "head", R.head + 0.02 * breath);
  const fwd = L.feet.fwd + (L.stretch.fwd - L.feet.fwd) * stretch;
  f.feet = {
    L: { p: [L.feet.spread, L.height + L.feet.up, L.feet.fwd], knee: [0.1, 1, 0.2], toe: -0.4 },
    R: { p: [-L.feet.spread, L.height + L.feet.up - 0.03 * stretch, fwd], knee: [-0.1, 1 - 0.8 * stretch, 0.2 + 0.8 * stretch], toe: -0.4 },
  };
  f.hands.L = grip(headPoint(f, [0.11, 0.13, -0.16]), { elbow: [1, 0, -0.2], wrist: [0, 0, -0.5] });
  f.hands.R = grip(headPoint(f, [-0.11, 0.13, -0.16]), { elbow: [-1, 0, -0.2], wrist: [0, 0, 0.5] });
  return f;
}

function glance(s: Spot, f: Frame, k: number): Frame {
  if (k <= 0) return f;
  const c = forwardOf(CAMERA_HEADING);
  const a = s.alt!.lookAt;
  const p: Vec3 = [a.x + c.x * LOUNGER.aside, LOUNGER.eye, a.y + c.y * LOUNGER.aside];
  const cur = f.look?.p ?? p;
  f.look = { p: lerp3(cur, p, k), w: 0.9 };
  f.face = 2 * k;
  f.open = k;
  return f;
}

function sunLoop(s: Spot, t: number): Frame {
  const L = LOUNGER;
  const stretch = bump(t, L.stretch.at[0], L.stretch.at[1], 2.6);
  const f = lying(s, t, stretch);
  const fw = forwardOf(f.heading);
  f.look = { p: [f.x + fw.x * 3, 1.6, f.y + fw.y * 3], w: 0.5 };
  return glance(s, f, loungeGlance(t));
}

function starLoop(s: Spot, t: number): Frame {
  const L = LOUNGER;
  const f = lying(s, t);
  const fw = forwardOf(f.heading);
  const sky: Vec3 = [f.x + fw.x * 2.5, 7, f.y + fw.y * 2.5];
  const point = bump(t, L.point.at[0], L.point.at[1], 1.4);
  if (point > 0) {
    const r = f.hands.R!;
    const p = headPoint(f, [-L.point.out * 0.4, L.point.up, L.point.out]);
    f.hands.R = { ...r, p: lerp3(r.p, p, point), elbow: lerp3(r.elbow ?? [-1, 0, -0.2], [-0.6, -0.4, -0.6], point), wrist: [0, 0, 0.5 * (1 - point)] };
  }
  f.look = { p: [sky[0] + (point > 0 ? 0.6 : 0), sky[1], sky[2]], w: 0.85 };
  return glance(s, f, loungeGlance(t));
}

function settle(s: Spot, k: number, t: number): Frame {
  const seat = edgeSeat(s);
  const a = seatedOn(seat, t);
  const b = lying(s, 0);
  const f = blend(a, b, sm(k, 0, 1));
  const legs = bump(k, 0, 1, 0.55);
  for (const side of ["L", "R"] as const) {
    const ft = f.feet[side];
    if (ft) ft.p = [ft.p[0], ft.p[1] + LOUNGER.swing * legs, ft.p[2]];
  }
  const hq = sm(k, 0.3, 1);
  for (const side of ["L", "R"] as const) {
    const x = side === "L" ? 1 : -1;
    const lift = body(f, [x * 0.32, 1.12, 0.12]);
    const lap = body(f, toRoot(a, a.hands[side]!.p));
    const p = hq < 0.55 ? lerp3(lap, lift, sm(hq, 0, 0.55)) : lerp3(lift, b.hands[side]!.p, sm(hq, 0.55, 1));
    f.hands[side] = grip(p, { elbow: lerp3([0.6 * x, -1, -0.4], [x, 0, -0.2], sm(hq, 0.2, 0.7)), wrist: [0, 0, -0.5 * x * hq] });
  }
  return f;
}

function unwind(s: Spot, from: Frame, k: number, t: number, q0: number): Frame {
  const to = seatedOn(edgeSeat(s), t);
  const f = blend(from, to, sm(k, 0, 1));
  const legs = bump(k, 0, 1, 0.55) * (1 - bump(q0, 0, 1, 0.55));
  for (const side of ["L", "R"] as const) {
    const ft = f.feet[side];
    if (ft) ft.p = [ft.p[0], ft.p[1] + LOUNGER.swing * legs, ft.p[2]];
  }
  return f;
}

function loungeFrame(ctx: Ctx, phase: Phase, t: number, info: Info, loop: (s: Spot, t: number) => Frame): Frame {
  const L = LOUNGER;
  const s = spotOf(ctx);
  if (phase === "loop") return loop(s, t);
  const a = s.alt!;
  const stand = standAt(a.stand, a.look, t);
  const seat = edgeSeat(s);
  if (phase === "enter") {
    const k = t / L.enter;
    if (k < L.sit) return sitDown(stand, seat, k / L.sit, t, front(s));
    return settle(s, (k - L.sit) / (1 - L.sit), t);
  }
  const k = t / L.exit;
  const early = info.stopped?.phase === "enter";
  const q0 = early ? Math.min(1, Math.max(0, (info.stopped!.t / L.enter - L.sit) / (1 - L.sit))) : 1;
  const sat = !early || info.stopped!.t / L.enter >= L.sit * 0.9;
  if (!sat) return standUp(stand, seat, k, t, front(s));
  if (info.cut) {
    const lie = settle(s, q0, t);
    const f = k >= L.cut ? standUp(stand, seat, (k - L.cut) / (1 - L.cut), t, front(s)) : unwind(s, lie, k / L.cut, t, q0);
    const w = 1 - sm(k, 0, L.drop);
    for (const side of ["L", "R"] as const) {
      const x = side === "L" ? 1 : -1;
      const h = lie.hands[side]!;
      if (w <= 0.001) delete f.hands[side];
      else f.hands[side] = { p: body(f, toRoot(lie, h.p)), w, elbow: [x, -0.4 * (1 - w), -0.2], wrist: [0, 0, -0.5 * x * w] };
    }
    return f;
  }
  if (k < L.back) return settle(s, q0 * (1 - k / L.back), t);
  return standUp(stand, seat, (k - L.back) / (1 - L.back), t, front(s));
}

function loungeMove(id: string, item: string, loop: (s: Spot, t: number) => Frame): MoveDef {
  return {
    id,
    group: "idle_time",
    item,
    held: null,
    enter: LOUNGER.enter,
    loop: LOUNGER.loop,
    exit: LOUNGER.exit,
    stops: [`${item}.alt`],
    exitBlend: LOUNGER.blend,
    facing: "free",
    startAt: (s) => ({ x: s.alt!.stand.x, y: s.alt!.stand.y, heading: s.alt!.look }),
    allow: ALLOW,
    frame: (ctx, phase, t, info) => loungeFrame(ctx, phase, t, info, loop),
  };
}

export const beachLounger = loungeMove("beach_lounger", "plaj sezlongu", sunLoop);
export const parkLounger = loungeMove("park_lounger", "park sezlongu", sunLoop);
export const starLounger = loungeMove("star_lounger", "yildiz sezlongu", starLoop);
