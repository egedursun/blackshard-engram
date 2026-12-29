import type { Vec3 } from "../../../character/pose";
import { forwardOf } from "../../../layout";
import { PLAJ_CONTACT as C } from "../../../station/plaj/contact";
import { blend, type Frame, type Held } from "../../frame";
import { smooth } from "../../sequence";
import { nudge, STANCE } from "../../stance";
import { ANKLE } from "../../ik";
import { body, clamp01, held, spotOf } from "../kit";
import { grip, sm } from "../salon/common";
import { dirOf } from "../spa/common";
import { kneelReach, stepTurn } from "./pose";
import { HANDOVER, upAt } from "./trip";
import type { Ctx, Info, MoveDef, Phase, Spot } from "../types";

// Skipping stones on the lagoon (plaj_skip): at the end of the jetty, the engram bends to the basket of flat stones
// by its feet, takes one, turns to the horizon (west), winds up low and throws it sidearm, flat, so it skips over
// the calm water, each touch exactly on the surface with a small ring, and sinks before the far rim; it watches it go
// and turns back to the basket for the next. One stone a loop; the stone's flight is a pure function of the loop's
// time (no state carried between frames).
//
// Basket frame (Spot.model): +z south (towards the stand on the jetty), +x east; the horizon is at -x.

export const STONE = "plaj.stone";

const L = C.lagoon;

export const SKIP = {
  enter: 1.2,
  loop: 7.2,
  exit: 2.4,
  // Loop beats: bend and reach into the basket, the grip, back up; turn to the water; the wind-up, the release;
  // the follow-through and the watch; turning back.
  reach: [0.0, 1.4] as [number, number],
  grip: 1.3,
  rise: [1.4, 2.4] as [number, number],
  turn: [2.4, 3.0] as [number, number],
  wind: [3.0, 3.45] as [number, number],
  release: 3.75,
  follow: [3.75, 4.3] as [number, number],
  back: [6.2, 7.2] as [number, number],
  // The hops over the water after the release: each one's length along the throw and its time; the first is the
  // flight from the hand down to the first touch.
  hops: [
    [1.7, 0.3],
    [1.25, 0.3],
    [0.9, 0.26],
    [0.65, 0.22],
    [0.45, 0.18],
  ] as [number, number][],
  height: [0, 0.13, 0.09, 0.06, 0.035],
  sink: 0.45,
  // The ring a touch leaves on the water: its life and how wide it grows.
  ring: { life: 1.3, grow: 0.35, start: 0.04 },
};

// The throw's line: from the stand towards the horizon (west, the basket frame's -x).
function west(s: Spot): number {
  return dirOf(s, -Math.PI / 2);
}

// The crate's top layer of flat stones (basket frame x, z), in the order they are taken, one a throw; the stock
// layer draws them (and the layer under them) and leaves out the ones taken.
// Two rows either side of the crate's middle line, the nearest the middle taken first, so a hand reaching in stays
// clear of the walls.
export const STONE_SLOTS: [number, number][] = [0, 0.07, -0.07, 0.14, -0.14, 0.21, -0.21, 0.035, -0.105].map((x, i) => [x, i % 2 ? 0.026 : -0.026] as [number, number]);

export function stoneSlot(s: Spot, k: number): Vec3 {
  const [x, z] = STONE_SLOTS[((k % STONE_SLOTS.length) + STONE_SLOTS.length) % STONE_SLOTS.length];
  return s.model(x, C.stones.top - C.stones.stone.t / 2, z);
}

// Where the stone leaves the hand: low and out to the right side, ahead of the body, at the release.
const RELEASE: Vec3 = [-0.27, 0.9, 0.27];

function releasePoint(s: Spot): Vec3 {
  const f = upAt(s.stand, west(s), 0);
  return body(f, RELEASE);
}

export type Touch = { at: Vec3; t: number };

// Every touch on the water for the stone of one throw, in loop time.
export function touches(s: Spot): Touch[] {
  const p0 = releasePoint(s);
  const d = forwardOf(west(s));
  const out: Touch[] = [];
  let run = 0;
  let t = SKIP.release;
  for (const [len, dur] of SKIP.hops) {
    run += len;
    t += dur;
    out.push({ at: [p0[0] + d.x * run, L.water, p0[2] + d.y * run], t });
  }
  return out;
}

// The stone in flight at loop time t (null before the release and once it has sunk): position and spin.
export function stoneAt(s: Spot, t: number): { at: Vec3; opacity: number; yaw: number } | null {
  if (t < SKIP.release) return null;
  const p0 = releasePoint(s);
  const d = forwardOf(west(s));
  const hits = touches(s);
  let prev: Vec3 = p0;
  let t0 = SKIP.release;
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    if (t <= h.t) {
      const q = (t - t0) / (h.t - t0);
      // The first flight falls from the hand to the water; the hops are low arcs off it.
      const y = i === 0 ? prev[1] + (h.at[1] - prev[1]) * q * q : L.water + SKIP.height[i] * 4 * q * (1 - q);
      return { at: [prev[0] + (h.at[0] - prev[0]) * q, y + 0.004, prev[2] + (h.at[2] - prev[2]) * q], opacity: 1, yaw: west(s) + t * 25 };
    }
    prev = h.at;
    t0 = h.t;
  }
  // After the last touch it slides a hand's breadth on and goes under.
  const q = (t - t0) / SKIP.sink;
  if (q >= 1) return null;
  return { at: [prev[0] + d.x * 0.12 * q, L.water - 0.08 * q, prev[2] + d.y * 0.12 * q], opacity: 1 - smooth(q), yaw: west(s) };
}

function handStone(f: Frame, side: "R", at: Vec3, opacity = 1): Held {
  void f;
  void side;
  return held(STONE, null, opacity, { at });
}

// Standing at the stand facing the basket, bent to it with the right hand on the top stone (r 0..1 the reach).
// Kneeling at the basket: the root steps in `step` (the back foot staying where it stood), and the front foot is set
// down beside the basket, out to the left of it and short of its front, so neither foot nor shin is ever in it.
const IN = { step: 0.2, front: { x: 0.3, z: 0.1 } };

// The toe tip of a foot's sole in the foot's frame (the snaps gate's front sole point).
const SOLE = { y: -0.061, z: 0.15 };

// Kneeling to the basket is a step in (IN.step) with the back foot staying where it stood and kneeling on it, while
// the front foot steps to beside the basket, lifted clear.
function atBasket(s: Spot, t: number, r: number, holding: boolean, slot = 0): Frame {
  // The body goes down first; the hand follows it to the stone.
  const k = smooth(clamp01(r / 0.7));
  const kh = smooth(clamp01((r - 0.3) / 0.7));
  const fw = forwardOf(s.look);
  const step = IN.step * k;
  const f = upAt({ x: s.stand.x + fw.x * step, y: s.stand.y + fw.y * step }, s.look, t);
  // Down on one knee to the low basket, leaning out over it.
  kneelReach(f, k, 1.3);
  // The back foot stays where it stood (the standing stance's place, less the step the root took); the front foot
  // steps through to the kneel's front, lifted clear.
  const back = f.feet.R;
  if (back) {
    // Kneeling, the back foot rises onto its toes (the kneel's toe pitch): the ankle moves so the toe tip stays put on
    // the boards rather than the foot pivoting about the ankle and sliding its toes.
    const a = back.toe ?? 0;
    const lift = -SOLE.y + SOLE.y * Math.cos(a) + SOLE.z * Math.sin(a);
    const fore = SOLE.z - SOLE.z * Math.cos(a) - SOLE.y * Math.sin(a);
    f.feet.R = { ...back, p: [-STANCE.footX, ANKLE + lift, STANCE.footZ - IN.step * k + fore] };
  }
  const front = f.feet.L;
  if (front) {
    // It lifts before it travels and is down before it stops, so it never slides on the boards. Its kneel place in
    // the world is the kneel's front foot, the root having stepped in.
    const go = smooth(clamp01((k - 0.1) / 0.65));
    const from = { x: STANCE.footX, z: STANCE.footZ - IN.step * k };
    // Where it lands, fixed in the world: the full kneel's front foot ahead of the full step in.
    const to = { x: IN.front.x, z: IN.front.z + IN.step * (1 - k) };
    f.feet.L = { ...front, p: [from.x + (to.x - from.x) * go, front.p[1] + 0.08 * Math.sin(Math.PI * k), from.z + (to.z - from.z) * go] };
  }
  const stone = stoneSlot(s, slot);
  const rest = body(f, [-0.2, 0.95 + f.body.hips[1], 0.15]);
  // The hand goes in over the crate's wall and comes straight down onto the stone (and back up the same way), so it
  // is never low inside the crate while it moves across: across first, then down.
  const across = smooth(clamp01(kh / 0.6));
  const down = smooth(clamp01((kh - 0.45) / 0.55));
  const high = Math.max(rest[1], C.stones.crate.h + 0.1);
  const p: Vec3 = [rest[0] + (stone[0] - rest[0]) * across, rest[1] + (high - rest[1]) * across * (1 - down) + (stone[1] + 0.012 - rest[1]) * down, rest[2] + (stone[2] - rest[2]) * across];
  f.hands.R = grip(p, { w: 1, elbow: [-0.6, -1, -0.3], wrist: [0.4, 0, 0] });
  f.look = { p: stone, w: 0.7 * kh };
  if (holding) f.held = [handStone(f, "R", [p[0], p[1] - 0.012, p[2]])];
  return f;
}

// Turned to the water, the stone in the right hand: `w` the wind-up (0 the ready stance, 1 the arm back low),
// `x` the throw (0 wound up, 1 the release, past 1 the follow-through).
function throwing(s: Spot, t: number, w: number, x: number, holding: boolean, heading = west(s)): Frame {
  const f = upAt(s.stand, heading, t);
  // The wind-up turns the shoulders back and leans over a little; the legs stay straight.
  const crouch = smooth(clamp01(w)) * (1 - 0.5 * smooth(clamp01(x)));
  nudge(f.body, "spine", 0.18 * crouch, -0.2 * crouch + 0.25 * smooth(clamp01(x)));
  const ready: Vec3 = [-0.25, 0.92, 0.25];
  const back: Vec3 = [-0.32, 0.9, 0.02];
  const out = RELEASE;
  const follow: Vec3 = [-0.14, 0.98, 0.36];
  const lerp = (a: Vec3, b: Vec3, k: number): Vec3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const local = x <= 0 ? lerp(ready, back, smooth(clamp01(w))) : x <= 1 ? lerp(back, out, smooth(x)) : lerp(out, follow, smooth(clamp01(x - 1)));
  const p = body(f, local);
  f.hands.R = grip(p, { w: 1, elbow: [-1, -0.5, -0.3], wrist: [0, 0, 0.2] });
  f.look = { p: s.model(-6, 0, 0), w: 0.8 };
  if (holding) f.held = [handStone(f, "R", [p[0], p[1] - 0.01, p[2]])];
  return f;
}

function loopFrame(s: Spot, t: number, cycle = 0): Frame {
  const K = SKIP;
  const flying = stoneAt(s, t);
  const fly: Held[] = flying ? [held(STONE, null, flying.opacity, { at: flying.at, rot: [0, flying.yaw, 0] })] : [];
  const withStone = (f: Frame) => {
    f.held = [...f.held, ...fly];
    return f;
  };
  if (t < K.rise[0]) {
    const f = atBasket(s, t, sm(t, K.reach[0], K.grip), t >= K.grip, cycle);
    // The stone in hand fades in over the hand-over as the fingers close on it at the basket.
    if (t >= K.grip) f.held = f.held.map((h) => ({ ...h, opacity: Math.min(1, (t - K.grip) / HANDOVER) }));
    return withStone(f);
  }
  if (t < K.rise[1]) {
    const f = atBasket(s, t, 1 - sm(t, K.rise[0], K.rise[1]), true, cycle);
    f.held = f.held.map((h) => ({ ...h, opacity: Math.min(1, (t - K.grip) / HANDOVER) }));
    return withStone(f);
  }
  if (t < K.turn[1]) {
    // Stepping round from the basket to the water, the stone held ready.
    const k = sm(t, K.turn[0], K.turn[1]);
    const h = s.look + Math.atan2(Math.sin(west(s) - s.look), Math.cos(west(s) - s.look)) * smooth(k);
    const f = stepTurn(throwing(s, t, 0, 0, true, h), s.look, west(s), k);
    // The hand comes from where it rose to the ready over the turn's first part; the feet are the turn's own.
    const g = blend(atBasket(s, t, 0, true, cycle), f, sm(k, 0, 0.3));
    g.feet = f.feet;
    g.heading = f.heading;
    return withStone(g);
  }
  if (t < K.wind[1]) return withStone(throwing(s, t, sm(t, K.wind[0], K.wind[1]), 0, true));
  if (t < K.release) return withStone(throwing(s, t, 1, sm(t, K.wind[1], K.release), true));
  if (t < K.follow[1]) return withStone(throwing(s, t, 1, 1 + sm(t, K.release, K.follow[1]), false));
  // Watching it skip: the gaze follows the stone, the arm comes down.
  if (t < K.back[0]) {
    const k = sm(t, K.follow[1], K.follow[1] + 0.8);
    const f = blend(throwing(s, t, 1, 2, false), upAt(s.stand, west(s), t), k);
    if (flying) f.look = { p: flying.at, w: 0.85 };
    return withStone(f);
  }
  const k = sm(t, K.back[0], K.back[1]);
  return withStone(stepTurn(upAt(s.stand, west(s), t), west(s), s.look, k));
}

function skipFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "loop") return loopFrame(s, t, info.cycle);
  if (phase === "enter") return upAt(s.stand, s.look, t);
  // Out of the loop: a stone in hand is set back in the basket before standing; one in flight finishes its skips.
  const st = info.stopped;
  const lt = st && st.phase === "loop" ? st.t : 0;
  const from = info.from;
  const home = upAt(s.stand, s.look, t);
  const fly = stoneAt(s, lt + t);
  const flying: Held[] = fly && lt >= SKIP.release ? [held(STONE, null, fly.opacity, { at: fly.at, rot: [0, fly.yaw, 0] })] : [];
  const inHand = lt >= SKIP.grip && lt < SKIP.release;
  let f: Frame;
  if (inHand) {
    const q = t / SKIP.exit;
    f = q < 0.6 ? atBasket(s, t, sm(q, 0, 0.5), true, info.cycle) : atBasket(s, t, 1 - sm(q, 0.6, 1), false, info.cycle);
    if (q >= 0.5) f.held = f.held.map((h) => ({ ...h, opacity: Math.max(0, 1 - (q - 0.5) * SKIP.exit / HANDOVER) })).filter((h) => h.opacity > 0.001);
  } else f = home;
  f.held = [...f.held, ...flying];
  return from && t < 0.5 ? { ...blend(from, f, smooth(t / 0.5)), held: f.held } : f;
}

export const plajSkip: MoveDef = {
  id: "plaj_skip",
  group: "idle_time",
  item: "plaj_skip",
  held: STONE,
  enter: SKIP.enter,
  loop: SKIP.loop,
  exit: SKIP.exit,
  facing: "free",
  walkOut: true,
  exitBlend: 0.05,
  allow: [{ body: /^hand\.R$/, part: /^(basket|stones)\./ }],
  frame: skipFrame,
};
