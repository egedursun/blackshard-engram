import type { Vec3 } from "../../../character/pose";
import { forwardOf } from "../../../layout";
import { scopeParts } from "../../../station/kamp";
import { faceAt } from "../../face";
import type { Frame } from "../../frame";
import { nudge } from "../../stance";
import { body, bump, CAMERA_HEADING, lerp3, num, spotOf } from "../kit";
import { exitSeconds } from "../../play";
import { origin, plantStep, posed, reachTo, stand } from "../corridor/common";
import { goHome } from "../corridor/standing";
import type { Ctx, Info, MoveDef, Origin, Phase, Spot } from "../types";

export const CAMP_SCOPE = {
  enter: 1.6,
  loop: 10.0,
  exit: 1.4,
  bend: [
    [0, 0],
    [1.2, 0],
    [1.9, 1],
    [4.4, 1],
    [5.0, 0],
    [10.0, 0],
  ] as [number, number][],
  tall: [
    [0, 0],
    [5.0, 0],
    [5.6, 1],
    [6.6, 1],
    [7.2, 0],
    [10.0, 0],
  ] as [number, number][],
  stoop: 0.42,
  upright: 0.18,
  focus: [2.5, 3.5],
  point: [4.9, 7.2],
  glance: [7.2, 9.2],
  ramp: 0.6,
  lean: { hips: 0.62, spine: 0.12, chest: 0.06, head: 0.26, back: 0.06 },
  relief: [0, 0.035, 0.03] as Vec3,
  eye: [-0.035, 0.075, -0.02] as Vec3,
  tube: 0.05,
  sky: { up: 6, out: 4 },
  aim: [-0.44, 1.92, 0.17] as Vec3,
  turn: (30 * Math.PI) / 180,
  aside: 3.0,
  height: 1.3,
  twist: 0.5,
};

const ALLOW = [{ body: /^(hand|forearm)\.[LR]$/, part: /^scope\.(tube|knob|diag|eye|mount)$/ }];

type Fit = { at: Origin; lean: number };

const fits = new Map<string, Fit>();

function bent(f: Frame, k: number): Frame {
  if (k <= 0) return f;
  const L = CAMP_SCOPE.lean;
  f.body.hips = [f.body.hips[0], f.body.hips[1], f.body.hips[2] - L.back * k];
  nudge(f.body, "hips", L.hips * k);
  nudge(f.body, "spine", L.spine * k);
  nudge(f.body, "chest", L.chest * k);
  nudge(f.body, "head", L.head * k);
  return f;
}

function eyeOf(f: Frame): Vec3 {
  return faceAt(f, "mouth", {}, CAMP_SCOPE.eye);
}

function fitOf(s: Spot): Fit {
  const hit = fits.get(s.id);
  if (hit) return hit;
  const P = scopeParts();
  const R = CAMP_SCOPE.relief;
  const want = s.model(P.eye[0] + R[0], P.eye[1] + R[1], P.eye[2] + R[2]);
  let lo = 0;
  let hi = 1.6;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    const e = eyeOf(bent(posed(origin(0, 0, s.look), 0), mid));
    if (e[1] > want[1]) lo = mid;
    else hi = mid;
  }
  const e = eyeOf(bent(posed(origin(0, 0, s.look), 0), lo));
  const out = { at: origin(want[0] - e[0], want[2] - e[2], s.look), lean: lo };
  fits.set(s.id, out);
  return out;
}

function knobOf(s: Spot): Vec3 {
  return s.model(...scopeParts().knob);
}

function tubeOf(s: Spot): Vec3 {
  const P = scopeParts();
  return s.model(-0.075, P.back[1] + CAMP_SCOPE.tube + 0.04, P.back[2] - CAMP_SCOPE.tube);
}

function skyOf(s: Spot): Vec3 {
  const P = scopeParts();
  const S = CAMP_SCOPE.sky;
  return s.model(0, P.tip[1] + S.up, P.tip[2] - S.out);
}

export function scopeGlance(t: number): number {
  const G = CAMP_SCOPE.glance;
  return bump(t, G[0], G[1] + CAMP_SCOPE.ramp, G[1] - G[0]);
}

export function scopeView(t: number): number {
  return num(t, CAMP_SCOPE.bend);
}

function scopeLoop(s: Spot, t: number): Frame {
  const C = CAMP_SCOPE;
  const fit = fitOf(s);
  const k = scopeView(t);
  const up = num(t, C.tall);
  const toward = Math.sign(Math.atan2(Math.sin(CAMERA_HEADING - fit.at.heading), Math.cos(CAMERA_HEADING - fit.at.heading))) || 1;
  const turned = origin(fit.at.x, fit.at.y, fit.at.heading + toward * C.turn);
  const base = up > 0 ? plantStep(posed(fit.at, t), posed(turned, t), up) : posed(fit.at, t);
  const f = bent(base, C.stoop + (fit.lean - C.stoop) * k + (C.upright - C.stoop) * up);
  const twist = bump(t, C.focus[0], C.focus[1], 0.4) * Math.sin(((t - C.focus[0]) / (C.focus[1] - C.focus[0])) * Math.PI * 4) * C.twist;
  reachTo(f, "L", tubeOf(s), 1 - up, { elbow: [1, -1, -0.3], wrist: [0.2, 0, -0.3] });
  reachTo(f, "R", knobOf(s), 1, { elbow: [-1, -1, -0.3], wrist: [0, 0, 0.3], twist });
  const point = bump(t, C.point[0], C.point[1], 1.0);
  if (point > 0) {
    const r = f.hands.R!;
    f.hands.R = { ...r, p: lerp3(r.p, body(f, C.aim), point), elbow: lerp3(r.elbow ?? [-1, -1, -0.3], [-0.7, -1, 0], point), wrist: [0, 0, 0.3 * (1 - point)], twist: (r.twist ?? 0) * (1 - point) };
  }
  const sky = skyOf(s);
  const P = scopeParts();
  const ahead = s.model(0, P.tip[1] + 0.6, P.tip[2] - 1.2);
  const look = k > 0.5 ? ahead : lerp3(ahead, sky, Math.min(1, bump(t, C.focus[1], C.glance[0], 1.0) + point));
  f.look = { p: look, w: 0.85 };
  const g = scopeGlance(t);
  if (g > 0) {
    const c = forwardOf(CAMERA_HEADING);
    const cam: Vec3 = [f.x + c.x * C.aside, C.height, f.y + c.y * C.aside];
    f.look = { p: lerp3(f.look.p, cam, g), w: 0.9 };
    f.face = 2 * g;
    f.open = g;
  }
  return f;
}

function scopeFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const C = CAMP_SCOPE;
  const s = spotOf(ctx);
  if (phase === "loop") return scopeLoop(s, t);
  const work = scopeLoop(s, 0);
  if (phase === "enter") {
    const k = t / C.enter;
    const f = plantStep(posed(stand(s), t), { ...work, hands: {} }, k);
    const h = Math.min(1, Math.max(0, (k - 0.3) / 0.7));
    for (const side of ["L", "R"] as const) {
      const w = work.hands[side]!;
      reachTo(f, side, w.p, h, { elbow: w.elbow, wrist: w.wrist });
    }
    f.look = work.look;
    return f;
  }
  return goHome(stand(s), info.from ?? work, t / C.exit, t, exitSeconds(C, info.cut));
}

export const campTelescope: MoveDef = {
  id: "camp_telescope",
  group: "idle_time",
  item: "kamp teleskobu",
  held: null,
  enter: CAMP_SCOPE.enter,
  loop: CAMP_SCOPE.loop,
  exit: CAMP_SCOPE.exit,
  facing: "item",
  allow: ALLOW,
  frame: scopeFrame,
};
