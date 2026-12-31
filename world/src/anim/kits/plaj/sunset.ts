import type { Vec3 } from "../../../character/pose";
import { PLAJ_CONTACT as C } from "../../../station/plaj/contact";
import type { Frame } from "../../frame";
import { nudge } from "../../stance";
import { body, bump, seated, sitPhase, spotOf, type Seat } from "../kit";
import { sm } from "../salon/common";
import { upAt } from "./trip";
import type { Ctx, Info, MoveDef, Phase, Spot } from "../types";

// Watching the sunset (plaj_sunset): sitting on a sunset bench on the shore, facing the artificial horizon over the
// lagoon (west), the hands on the knees, then leaning back with them on the bench beside the hips, the gaze resting
// on the horizon. Bench frame (Spot.model): +z is west, the horizon; x runs along the bench.

// `arc`: how high a hand lifts off the knee on its way back to the bench, so it passes over the lap.
export const SUNSET = { sit: 2.6, loop: 14, exit: 3.4, ease: 0.8, seat: 0.04, arc: 0.06 };

// The seat: on the bench's middle, a little back from its front edge, facing the horizon.
function seatOf(s: Spot): Seat {
  const p = s.model(0, 0, SUNSET.seat);
  return { x: p[0], y: p[2], heading: s.poseLook, height: C.bench.seat, feet: 0.5 };
}

// A point on the horizon panel ahead, at sitting eye height, for the gaze.
function horizon(s: Spot): Vec3 {
  return s.model(0, 1.25, 9);
}

// The lean back (0 upright, hands on the knees; 1 leaning back on the hands, set on the bench beside the hips).
function leanAt(t: number): number {
  return bump(t, 3.0, 10.5, 1.6);
}

function sweepAt(t: number): number {
  return sm(t, 11.2, 12.4) - sm(t, 12.6, 13.8);
}

function sitting(s: Spot, t: number, k = leanAt(t), sweep = sweepAt(t)): Frame {
  const seat = seatOf(s);
  const f = seated(seat, t);
  nudge(f.body, "spine", -0.12 * k);
  nudge(f.body, "chest", -0.05 * k);
  if (k > 0) {
    // The hands go back to the bench either side of the hips, palms on the seat.
    const top = C.bench.seat + 0.012;
    for (const [side, x] of [
      ["L", 0.2],
      ["R", -0.2],
    ] as const) {
      const on = body(f, [x, top + 0.01 - (f.rootY ?? 0), 0.0]);
      const h = f.hands[side]!;
      f.hands[side] = { ...h, p: [h.p[0] + (on[0] - h.p[0]) * k, h.p[1] + (on[1] - h.p[1]) * k + SUNSET.arc * Math.sin(Math.PI * k), h.p[2] + (on[2] - h.p[2]) * k], elbow: [side === "L" ? 0.6 : -0.6, -1, 0.4] };
    }
  }
  f.look = { p: horizon(s), w: 0.85 };
  // A slow look along the horizon and back, now and then.
  nudge(f.body, "neck", 0, 0.25 * sweep);
  return f;
}

function sunsetFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "loop") return sitting(s, t);
  const stand = upAt(s.stand, s.look, t);
  const seat = seatOf(s);
  if (phase === "enter") {
    const f = sitPhase(stand, seat, t / SUNSET.sit, t, true);
    if (t >= SUNSET.sit) return sitting(s, 0);
    return f;
  }
  // Stopped while sitting down: it stands back up from where it had got.
  if (info.stopped?.phase === "enter") {
    const q0 = Math.min(1, info.stopped.t / SUNSET.sit);
    return sitPhase(stand, seat, q0 * (1 - Math.min(1, t / (SUNSET.exit * q0 + 1e-6))), t, true);
  }
  // From the loop's frame where it was stopped, the lean and the look ease off, then it stands up.
  const from = info.stopped?.phase === "loop" ? info.stopped.t : 0;
  const off = 1 - sm(t, 0, SUNSET.ease);
  if (t < SUNSET.ease) return sitting(s, t, leanAt(from) * off, sweepAt(from) * off);
  return sitPhase(stand, seat, 1 - Math.min(1, Math.max(0, (t - SUNSET.ease) / (SUNSET.exit - SUNSET.ease))), t, true);
}

export const plajSunset: MoveDef = {
  id: "plaj_sunset",
  group: "idle_time",
  item: "plaj_sunset_bench",
  held: null,
  enter: SUNSET.sit,
  loop: SUNSET.loop,
  exit: SUNSET.exit,
  // The sitter watches the painted sunset on the horizon to the west (owner: the benches face the horizon), as the
  // cinema seat watches its screen: the heading is the view's, not the camera's.
  facing: "free",
  walkOut: true,
  exitBlend: 0.12,
  allow: [{ body: /^(hips|thigh\.[LR]|spine)$/, part: /^(bench\.(seat|slat|back)|seat\.cushion)$/ }],
  frame: sunsetFrame,
};
