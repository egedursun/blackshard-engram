import * as THREE from "three";
import { G, mat, put } from "../../../items/kit";
import { KAMP_DIMS } from "../../../station/kamp/dims";
import { KAMP_TONES } from "../../../station/kamp/theme";
import type { Vec3 } from "../../../character/pose";
import { blend, frame, rootMatrix, toWorld, type Frame, type Solved } from "../../frame";
import { smooth } from "../../sequence";
import { calmBody, nudge, seatBody } from "../../stance";
import { ARM_LOWER, ARM_UPPER, fk, jointPoint } from "../../ik";
import { clamp01, spotOf, standing } from "../kit";
import { lying, reachTo } from "../private/util";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";
import { GRIDS, PARTS } from "./hammock";
import { GHOST_OPACITY } from "../../../scene/instancer";
import { ISO } from "../../../scene/camera";
import { tentGhost } from "../../../station/kamp/ghost";

// Sleeping in a tent (the owner's decision of 29 Dec: when the engram stays the night at the camp it sleeps in a tent,
// in a sleeping bag, under the house's sleep rules, which are the server's). The tents are always pitched. From the
// tent's stand it goes down onto its hands and knees and crawls in through the door (the flap rolls up for it: the
// camp scene's door flaps, station/kamp/flaps.ts), turns and sits on the sleeping bag along the tent's left side,
// slides its legs into the bag and lies back with its head on the pillow; the bag's top rises over the body (the kit
// fx lays it over the body, never through it). It sleeps as in the house bed, breathing slowly, the zzz marks over it.
// Out again: it sits up out of the bag, goes onto its hands and knees facing the door, crawls out and stands up.

export const SLEEP_MOVE = "kamp_sleep";

const P = KAMP_DIMS.tent;
const B = P.bag;

export const TENT = {
  // Into the tent: down onto all fours, the crawl in, the turn to sit on the bag, lying back.
  kneel: 2.0,
  crawl: 4.6,
  turn: 2.8,
  lie: 2.4,
  shuffle: 1.4,
  // Out (the way in backwards), then a breath standing.
  hold: 0.4,
  loop: 8.0,
  breath: 4.0,
  // The crawl: hips over the knees, the stride, the reach from hips to the hands, the hands' and knees' spread.
  crawlHips: 0.56,
  stride: 0.3,
  shoulders: 0.5,
  handSide: 0.12,
  kneeSide: 0.08,
  lift: 0.06,
  // The ankles' height off the ground on all fours, and the share of kneeling down spent going down upright.
  ankle: 0.15,
  upright: 0.55,
  // Where the crawl in ends (model x, z), where the hips lie on the bag (model z), and the bag's top.
  inside: [0.08, 0.3] as [number, number],
  hipsZ: -0.08,
  sitX: -0.04,
  // Sitting: how far back from all fours it sits down, the share of the turn spent sitting down, the knees up for the
  // turn round on the bottom and bent a little after, and the hunch under the roof.
  sitBack: 0.34,
  sitDown: 0.35,
  kneesUp: 1.2,
  knees: 0.5,
  hunch: 0.26,
  stoop: 0.35,
  hug: 0.32,
  curl: 0.8,
  curlPeak: 0.7,
  // The head's tilt up onto the pillow (neck and head).
  pillowNeck: 0.42,
  pillowHead: 0.14,
  pillowTilt: 0.12,
  // How far toward the head of the hips the body's place is while it lies (m), and how far in from the bag's middle
  // toward the ridge it lies, the head (a hat's brim, an afro) clear of the sloping fly over the bag's outer side.
  lyingRoot: 0.3,
  inward: 0.06,
  // How far over the body the bag's top rises (the body's top plus this), and how it slopes to its rest beside it.
  bagClear: 0.02,
  bagEase: 0.8,
};

const T = TENT;

// The shares of the crawl in at which the head and then the hips pass the door (the stand 0.94 m out from the front
// wall, the crawl 1.6 m long, eased in and out): for the sounds of the body brushing through it.
export const TENT_DOOR = { head: 0.18, hips: 0.58 };

// The way in's length, and when it sits down by the bag, lies back on it and has settled onto it.
export const TENT_IN = T.kneel + T.crawl + T.turn + T.lie + T.shuffle;
export const TENT_AT = {
  door: (share: number) => T.kneel + T.crawl * share,
  sit: T.kneel + T.crawl + T.turn * T.sitDown,
  lie: T.kneel + T.crawl + T.turn + T.lie * 0.75,
  bag: T.kneel + T.crawl + T.turn + T.lie + T.shuffle * 0.5,
};

// The width of a support's soft edge (m).
const EDGE = 0.06;

// The top of the tent's groundsheet (models.ts tent(): 12 mm thick, its middle at 16 mm).
const FLOOR = 0.022;

type Geo = {
  s: Spot;
  at(x: number, z: number): { x: number; y: number };
  into: number;
  outward: number;
  bagX: number;
  surface: number;
  // The height of what is under a world point (x, z): the tent's floor, the pad, the bag, the bag's top, or the ground.
  under(x: number, z: number): number;
};

function geoOf(s: Spot): Geo {
  const o = s.model(0, 0, 0);
  const ex = s.model(1, 0, 0);
  const ez = s.model(0, 0, 1);
  const out = Math.atan2(ez[0] - o[0], ez[2] - o[2]);
  const hw = s.place.w / 2 - P.inset;
  const len = s.place.d - P.inset * 2 - 0.3;
  const bagX = B.x * hw;
  // A soft-edged box (its height falls off over a few centimetres at its edges), so a hand or a knee moving onto the
  // pad or the bag rises onto it smoothly rather than in a step.
  const soft = (d: number, half: number) => smooth(clamp01((half - Math.abs(d)) / EDGE + 0.5));
  const rect = (mx: number, mz: number, cx: number, cz: number, w: number, d: number, h: number) => h * soft(mx - cx, w / 2) * soft(mz - cz, d / 2);
  return {
    s,
    at: (x, zz) => {
      const p = s.model(x, 0, zz);
      return { x: p[0], y: p[2] };
    },
    into: out + Math.PI,
    outward: out,
    bagX,
    surface: 0.012 + P.mat + B.h * 0.5,
    under: (x, z) => {
      const dx = x - o[0];
      const dz = z - o[2];
      const mx = dx * (ex[0] - o[0]) + dz * (ex[2] - o[2]);
      const mz = dx * (ez[0] - o[0]) + dz * (ez[2] - o[2]);
      return Math.max(
        rect(mx, mz, bagX, -0.1 + 0.16, B.w, B.len - 0.32, 0.012 + P.mat + B.h),
        rect(mx, mz, bagX, -0.1, B.w, B.len, 0.012 + P.mat + B.h * 0.5),
        rect(mx, mz, bagX, -0.1, B.w + 0.08, B.len + 0.1, 0.012 + P.mat),
        rect(mx, mz, 0, -0.1, hw * 2, len, FLOOR),
      );
    },
  };
}

// The highest thing under a hand or a knee of the given half-size round a world point.
function underAt(g: Geo, p: Vec3, r: number): number {
  let h = 0;
  for (const dx of [-r, 0, r]) for (const dz of [-r, 0, r]) h = Math.max(h, g.under(p[0] + dx, p[2] + dz));
  return h;
}

// A hand's place in the root's frame, brought in along the line from its shoulder to what the arm can reach.
function reachable(body: Frame["body"], side: "L" | "R", want: THREE.Vector3): THREE.Vector3 {
  const shoulder = jointPoint(fk(body), `upperArm.${side}`);
  const reach = ARM_UPPER + ARM_LOWER - 0.02;
  const d = want.clone().sub(shoulder);
  return d.length() > reach ? shoulder.addScaledVector(d.normalize(), reach) : want;
}

// ---- poses ---------------------------------------------------------------------------------------------------------

// One limb's step in the crawl: `phase` 0..1 round the cycle (on the floor for the first 70%, swinging forward for the
// rest); its offset along the body from its mid place, and its lift.
function limb(phase: number): { off: number; up: number } {
  const p = ((phase % 1) + 1) % 1;
  if (p < 0.7) return { off: T.stride / 2 - (T.stride * p) / 0.7, up: 0 };
  const k = (p - 0.7) / 0.3;
  return { off: -T.stride / 2 + T.stride * smooth(k), up: T.lift * Math.sin(Math.PI * k) };
}

// On hands and knees at a point and heading, `dist` along its crawl (the limbs step with it). `lean` 0 is kneeling
// upright (the thighs and the back straight up, the hands at the sides), 1 is down on all fours.
export function onAllFours(g: Geo, p: { x: number; y: number }, heading: number, dist: number, t: number, lean = 1): Frame {
  const l = clamp01(lean);
  const body = calmBody(t);
  // Over the pad or the bag, the knees ride up on it: the hips with them.
  const probe = frame(p.x, p.y, heading, body);
  const knees = Math.max(underAt(g, toWorld(probe, [T.kneeSide, 0, 0]), 0.08), underAt(g, toWorld(probe, [-T.kneeSide, 0, 0]), 0.08));
  body.hips = [0, T.crawlHips + knees - 0.95, 0];
  body.joints.hips = [1.42 * l, 0, 0];
  nudge(body, "thigh.L", -1.42 * l);
  nudge(body, "thigh.R", -1.42 * l);
  nudge(body, "shin.L", 1.5);
  nudge(body, "shin.R", 1.5);
  nudge(body, "foot.L", 0.6);
  nudge(body, "foot.R", 0.6);
  nudge(body, "neck", -0.2 * l);
  nudge(body, "head", 0.3 * l);
  const f = frame(p.x, p.y, heading, body);
  const cycle = dist / T.stride;
  const hand = (side: "L" | "R", ph: number): Vec3 => {
    const s = limb(ph);
    const k = side === "L" ? 1 : -1;
    const at: Vec3 = [k * T.handSide, 0, T.shoulders + s.off];
    const ground = underAt(g, toWorld(f, at), 0.06);
    const down: Vec3 = [at[0], 0.03 + ground + s.up, at[2]];
    const up: Vec3 = [k * 0.24, 0.5, 0.06];
    // The hands come down in front of the knees on an arc, ahead of the shoulders, never further than the arm reaches.
    const q = smooth(clamp01((l - 0.25) / 0.75));
    const arc = 0.12 * Math.sin(Math.PI * q);
    const want = new THREE.Vector3(up[0] + (down[0] - up[0]) * q, up[1] + (down[1] - up[1]) * q + arc, up[2] + (down[2] - up[2]) * q);
    const r = reachable(body, side, want);
    return toWorld(f, [r.x, r.y, r.z]);
  };
  reachTo(f, "L", hand("L", cycle), 1, { elbow: [0.15, 0, -1], wrist: [-0.4 * l, 0, 0] });
  reachTo(f, "R", hand("R", cycle + 0.5), 1, { elbow: [-0.15, 0, -1], wrist: [-0.4 * l, 0, 0] });
  for (const [side, ph] of [
    ["L", cycle + 0.5],
    ["R", cycle],
  ] as const) {
    const s = limb(ph);
    const k = side === "L" ? 1 : -1;
    const foot: Vec3 = [k * T.kneeSide, 0, -0.4 + s.off];
    f.feet[side] = { p: [foot[0], T.ankle + underAt(g, toWorld(f, foot), 0.09) + s.up * 0.7, foot[2]], knee: [k * 0.1, -0.6, 1], toe: 0.6 };
  }
  return f;
}

// Sitting with the legs out toward `heading` (bent up by `knees`), hunched a little under the roof, the hands on what
// is beside the hips. On the bag's inner edge (the middle of the tent, where the roof is high enough to sit up under)
// facing the door, or, turning round on the bottom, anywhere along the middle.
export function longSit(g: Geo, t: number, knees: number, at: { x: number; y: number }, heading: number): Frame {
  const body = seatBody(g.surface, 0.05);
  nudge(body, "shin.L", -Math.PI / 2 + 0.25 + knees);
  nudge(body, "shin.R", -Math.PI / 2 + 0.25 + knees);
  nudge(body, "thigh.L", -0.12 + -knees * 0.5);
  nudge(body, "thigh.R", -0.12 + -knees * 0.5);
  // Hunched more with the knees drawn up (arms round them, the back rounded), so the head stays under the roof.
  const hunch = T.hunch + T.hug * clamp01(knees / T.kneesUp);
  nudge(body, "spine", hunch);
  nudge(body, "chest", hunch * 0.6 - 0.01 * Math.sin((t / T.breath) * Math.PI * 2));
  nudge(body, "neck", 0.2);
  const f = frame(at.x, at.y, heading, body);
  for (const [side, k] of [
    ["L", 1],
    ["R", -1],
  ] as const) {
    const local: Vec3 = [k * 0.27, 0, -0.08];
    const h = underAt(g, toWorld(f, local), 0.05);
    const r = reachable(body, side, new THREE.Vector3(local[0], h + 0.03, local[2]));
    reachTo(f, side, toWorld(f, [r.x, r.y, r.z]), 1, { elbow: [k * 0.6, -0.2, -1], wrist: [0, 0, 0] });
  }
  return f;
}

// Lying on the back in the bag, the head on the pillow at the back of the tent, the hands on the chest.
export function asleep(g: Geo, t: number, x = g.bagX + T.inward): Frame {
  // Lying, the body's place (its root) is the middle of the torso, not the hips, the body itself where it was.
  const p = g.at(x, T.hipsZ - T.lyingRoot);
  const f = lying(p.x, p.y, g.outward, g.surface, t);
  f.body.hips = [f.body.hips[0], f.body.hips[1], f.body.hips[2] + T.lyingRoot];
  const breath = Math.sin((t / T.breath) * Math.PI * 2);
  // The head up on the pillow.
  nudge(f.body, "neck", T.pillowNeck);
  nudge(f.body, "head", T.pillowHead);
  nudge(f.body, "chest", -0.012 * breath);
  // The back a little up toward the pillow, the legs level along the bag.
  nudge(f.body, "hips", T.pillowTilt);
  nudge(f.body, "thigh.L", -0.04 - T.pillowTilt, 0, 0.02);
  nudge(f.body, "thigh.R", -0.04 - T.pillowTilt, 0, -0.02);
  const y = g.surface + 0.13;
  for (const [side, k] of [
    ["L", 1],
    ["R", -1],
  ] as const)
    reachTo(f, side, toWorld(f, [k * 0.08, y + 0.12 + 0.004 * breath, -0.3 + T.lyingRoot]), 1, { elbow: [k * 0.4, -0.3, 0.5], wrist: [0, 0, 0] });
  f.lids = 1;
  return f;
}

// ---- the way in -----------------------------------------------------------------------------------------------------

const IN = TENT_IN;

type Path = { from: { x: number; y: number }; to: { x: number; y: number }; heading: number; length: number; at(d: number): { x: number; y: number } };

// The crawl's way: from the stand straight in through the middle of the door, just right of the pad, to the place
// inside; out, the same way back.
function crawlPath(g: Geo, inward: boolean): Path {
  const a = g.s.stand;
  const c = g.at(...T.inside);
  const from = inward ? a : c;
  const to = inward ? c : a;
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  return {
    from,
    to,
    length,
    heading: Math.atan2(to.x - from.x, to.y - from.y),
    at: (d) => ({ x: from.x + ((to.x - from.x) * d) / length, y: from.y + ((to.y - from.y) * d) / length }),
  };
}

function crawling(g: Geo, inward: boolean, k: number, t: number): Frame {
  const c = crawlPath(g, inward);
  const q = clamp01(k);
  // Eased in and out: a crawl sets off and stops softly.
  const d = c.length * (q < 0.15 ? (q * q) / 0.3 / 0.85 : q > 0.85 ? 1 - ((1 - q) * (1 - q)) / 0.3 / 0.85 : (q - 0.075) / 0.85);
  return onAllFours(g, c.at(d), c.heading, d, t);
}

// Standing at the stand facing the tent (or out) down to kneeling upright, then forward onto the hands: the head
// stays back from the door's poles and guy lines until it is low.
function kneeling(g: Geo, inward: boolean, k: number, t: number): Frame {
  const c = crawlPath(g, inward);
  const at = inward ? c.from : c.to;
  const d = inward ? 0 : c.length;
  const q = clamp01(k);
  if (q < T.upright) return blend(standing(at.x, at.y, c.heading, t), onAllFours(g, at, c.heading, d, t, 0), smooth(q / T.upright));
  return onAllFours(g, at, c.heading, d, t, smooth((q - T.upright) / (1 - T.upright)));
}

// The seat by the bag where it sits up and lies down, and the place it sits back to from all fours facing in.
const seatAt = (g: Geo) => g.at(T.sitX, T.hipsZ);
const backAt = (g: Geo) => g.at(T.inside[0], T.inside[1] + T.sitBack);

// Inside, from all fours facing in: sitting back onto the bottom, the knees up; then round on the bottom (the feet
// lifted off the floor, the head over the hips under the ridge) to face the door, shuffling back to the bag's edge.
function turning(g: Geo, k: number, t: number): Frame {
  const c = crawlPath(g, true);
  const q = clamp01(k);
  if (q < T.sitDown) {
    // Down and back onto the bottom with the back still bent over (the head low under the roof), then sitting up.
    const four = onAllFours(g, c.to, c.heading, c.length, t);
    const sit = longSit(g, t, T.kneesUp, backAt(g), c.heading);
    const mid = blend(four, sit, 0.55);
    nudge(mid.body, "spine", T.stoop);
    nudge(mid.body, "chest", T.stoop * 0.6);
    const k = q / T.sitDown;
    return k < 0.5 ? blend(four, mid, smooth(k / 0.5)) : blend(mid, sit, smooth((k - 0.5) / 0.5));
  }
  const u = smooth((q - T.sitDown) / (1 - T.sitDown));
  const knees = T.kneesUp + (T.knees - T.kneesUp) * smooth(clamp01((u - 0.7) / 0.3));
  // Round by the bag's side (the feet swing over the middle of the tent, not over the bag), about the head: the head
  // stays under the ridge while the hips go round it, from where it sat down to the bag's edge.
  const heading = c.heading - Math.PI * u;
  const head = (at: { x: number; y: number }, h: number, kn: number) => {
    const o = jointPoint(fk(longSit(g, t, kn, { x: 0, y: 0 }, 0).body), "head");
    return { x: at.x + o.x * Math.cos(h) + o.z * Math.sin(h), y: at.y - o.x * Math.sin(h) + o.z * Math.cos(h), o };
  };
  const h0 = head(backAt(g), c.heading, T.kneesUp);
  const h1 = head(seatAt(g), g.outward, T.knees);
  const hx = h0.x + (h1.x - h0.x) * u;
  const hy = h0.y + (h1.y - h0.y) * u;
  const o = head({ x: 0, y: 0 }, heading, knees);
  return longSit(g, t, knees, { x: hx - o.x, y: hy - o.y }, heading);
}

// From sitting by the bag with the knees up to lying back on its inner edge, rolling down the back (curled forward on
// the way, the pelvis going back first, so the head never rises up through the upright into the roof), the knees going
// down as the back does.
function lyingDown(g: Geo, k: number, t: number): Frame {
  const q = smooth(clamp01((k - 0.25) / 0.75));
  const knees = T.knees * (1 - smooth(clamp01((k - 0.25) / 0.5)));
  // Most curled where the back passes upright (late: about `curlPeak` of the way down).
  const curl = q < T.curlPeak ? Math.sin(((Math.PI / 2) * q) / T.curlPeak) : Math.cos(((Math.PI / 2) * (q - T.curlPeak)) / (1 - T.curlPeak));
  const f = blend(longSit(g, t, knees, seatAt(g), g.outward), asleep(g, t, T.sitX), q);
  nudge(f.body, "spine", T.curl * curl);
  nudge(f.body, "chest", T.curl * 0.6 * curl);
  nudge(f.body, "neck", T.curl * 0.5 * curl);
  f.lids = 0;
  return f;
}

// Lying, over onto the bag: low now, clear of the roof; the eyes close as it settles.
function shuffling(g: Geo, k: number, t: number): Frame {
  const f = asleep(g, t, T.sitX + (g.bagX + T.inward - T.sitX) * smooth(clamp01(k)));
  f.lids = smooth(clamp01((k - 0.5) / 0.5));
  return f;
}

function inFrame(g: Geo, s: number, t: number): Frame {
  if (s < T.kneel) return kneeling(g, true, s / T.kneel, t);
  if (s < T.kneel + T.crawl) return crawling(g, true, (s - T.kneel) / T.crawl, t);
  if (s < T.kneel + T.crawl + T.turn) return turning(g, (s - T.kneel - T.crawl) / T.turn, t);
  if (s < T.kneel + T.crawl + T.turn + T.lie) return lyingDown(g, (s - T.kneel - T.crawl - T.turn) / T.lie, t);
  if (s < IN) return shuffling(g, (s - T.kneel - T.crawl - T.turn - T.lie) / T.shuffle, t);
  return asleep(g, t);
}

// ---- the way out ----------------------------------------------------------------------------------------------------

// Out is the way in backwards: the bag opened and sitting up by it, round on the bottom to face the back, forward onto
// the hands and knees, backing out through the door on all fours (a small tent's way out), kneeling up and standing
// at the stand. A stop on the way in goes back out from wherever it got to.
function stoppedAt(stopped: { phase: Phase; t: number } | null): number {
  if (stopped?.phase === "enter") return Math.min(IN, stopped.t);
  return IN;
}

function sleepFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geoOf(spotOf(ctx));
  if (phase === "loop") return asleep(g, t);
  if (phase === "enter") return inFrame(g, Math.min(IN, t), t);
  const s = stoppedAt(info.stopped) - t;
  if (s > 0) return inFrame(g, s, t);
  const c = crawlPath(g, true);
  return standing(c.from.x, c.from.y, c.heading, t);
}

export const TENT_MOVES: MoveDef[] = [
  {
    id: SLEEP_MOVE,
    group: "activity",
    item: "kamp_tent",
    held: null,
    enter: IN,
    loop: T.loop,
    exit: IN + T.hold,
    walkOut: true,
    facing: "free",
    exitBlend: 0.15,
    frame: (ctx, phase, t, info) => {
      const f = sleepFrame(ctx, phase, t, info);
      const k = zzzAt(phase, t);
      if (k > 0) f.marks = [{ kind: "zzz", k }];
      return f;
    },
  },
];

export function zzzAt(phase: Phase | "idle", t: number): number {
  if (phase === "loop") return 1;
  if (phase === "enter") return smooth((t - (IN - 1.0)) / 1.0);
  if (phase === "exit") return 1 - smooth(t / 0.8);
  return 0;
}

// ---- the bag's top over the body -----------------------------------------------------------------------------------

// The bag's top as boxes along it: each at least as high as its resting top, and as high as the body under it plus a
// little, sloping back down beside the body. In the bag's own frame (its centre on its axis, z toward the door).
const BAG_SEGMENTS = 14;

export function bagTop(points: THREE.Vector3[] | null): (z: number) => number {
  const rest = B.h * 0.5;
  if (!points?.length) return () => rest;
  return (z: number) => {
    let y = rest;
    for (const p of points) y = Math.max(y, p.y + T.bagClear - T.bagEase * Math.max(0, Math.abs(z - p.z) - 0.08));
    return y;
  };
}

// Points of the body inside the bag's outline (its frame), sampled on each part's box (hammock.ts PARTS, the same
// measured rig boxes), from the hips down: what the bag's top must rise over.

export function bagPoints(solved: Pick<Solved, "x" | "y" | "heading" | "rootY" | "skeleton">, toBag: THREE.Matrix4): THREE.Vector3[] {
  const root = rootMatrix(solved.x, solved.y, solved.heading, solved.rootY);
  const out: THREE.Vector3[] = [];
  const len = B.len - 0.32;
  for (const j of ["hips", "spine", "thigh.L", "thigh.R", "shin.L", "shin.R", "foot.L", "foot.R"]) {
    const b = PARTS[j];
    const m = new THREE.Matrix4().multiplyMatrices(toBag, root).multiply(solved.skeleton[j as keyof Solved["skeleton"]]);
    for (const [u, v, w] of GRIDS) {
      const p = new THREE.Vector3(b[0] + (b[3] - b[0]) * u, b[1] + (b[4] - b[1]) * v, b[2] + (b[5] - b[2]) * w).applyMatrix4(m);
      if (Math.abs(p.x) <= B.w / 2 + 0.04 && p.z >= -len / 2 + 0.16 - 0.04 && p.z <= len / 2 + 0.16 + 0.04) out.push(p);
    }
  }
  return out;
}

// How much the play has the engram in the bag (the top follows its body), for the fx.
export function inBag(st: Pick<FxState, "move" | "phase" | "t">): boolean {
  if (st.move !== SLEEP_MOVE || st.phase === "idle") return false;
  if (st.phase === "loop") return true;
  if (st.phase === "enter") return st.t >= T.kneel + T.crawl;
  return st.t <= IN - (T.kneel + T.crawl);
}

// How far into the tent the play has the engram, as a stage of the way in (the way out is the way in backwards).
function stageOf(st: Pick<FxState, "move" | "phase" | "t" | "stopped">): number | null {
  if (st.move !== SLEEP_MOVE || st.phase === "idle") return null;
  if (st.phase === "loop") return IN;
  if (st.phase === "enter") return Math.min(IN, st.t);
  return Math.max(0, stoppedAt(st.stopped) - st.t);
}

// How much the tent's near flysheet is ghosted (0 solid, 1 at the house's ghost opacity): from when the head goes in
// through the door until the hips are in, and back as it comes out, so the engram inside is seen as the house sees a
// body behind its furniture.
export function ghostOf(st: Pick<FxState, "move" | "phase" | "t" | "stopped">): number {
  const s = stageOf(st);
  if (s === null) return 0;
  const a = TENT_AT.door(TENT_DOOR.head);
  const b = TENT_AT.door(TENT_DOOR.hips);
  return smooth(clamp01((s - a) / (b - a)));
}

// The tent's shell, as the house ghosts a wall: the flysheet and the gable that face the camera, and every line of the
// frame (the ridge, its cap, the poles and the guys), each with a material of its own so only this tent fades, and a
// setter that fades them together, whole pieces, toward the house's ghost opacity. The far flysheet and the far gable
// stay solid behind the engram; the groundsheet, the pad, the sleeping bag, the pillow, the pack and the lantern are
// never ghosted. The door flap on a ghosted front gable fades with it (station/kamp/flaps.ts tentGhost).
export const TENT_SHELL = { faced: ["tent.fly", "tent.wall"], lines: ["tent.ridge", "tent.ridge.cap", "tent.pole", "tent.guy"] };

export function shellPieces(live: Live): { ghosted: THREE.Mesh[]; solid: THREE.Mesh[]; front: boolean } {
  const P0 = KAMP_DIMS.tent;
  const hw = live.place.w / 2 - P0.inset;
  const up = new THREE.Vector3(0, 1, 0);
  const facing = (m: THREE.Mesh) => {
    if (m.name === "tent.fly") {
      const side = Math.sign(m.position.x) || 1;
      return new THREE.Vector3(side * P0.ridge, hw, 0).normalize().applyAxisAngle(up, live.place.yaw).dot(ISO);
    }
    return new THREE.Vector3(0, 0, Math.sign(m.position.z) || 1).applyAxisAngle(up, live.place.yaw).dot(ISO);
  };
  const ghosted: THREE.Mesh[] = [];
  const solid: THREE.Mesh[] = [];
  live.model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (TENT_SHELL.lines.includes(m.name)) ghosted.push(m);
    else if (TENT_SHELL.faced.includes(m.name)) (facing(m) > 0 ? ghosted : solid).push(m);
  });
  // Of the two flysheets only the one facing the camera most.
  const flies = ghosted.filter((m) => m.name === "tent.fly");
  if (flies.length > 1) {
    const best = flies.reduce((x, y) => (facing(y) > facing(x) ? y : x));
    for (const f of flies) if (f !== best) ghosted.splice(ghosted.indexOf(f), 1), solid.push(f);
  }
  const front = ghosted.some((m) => m.name === "tent.wall" && m.position.z > 0);
  return { ghosted, solid, front };
}

function shellGhost(live: Live): ((k: number) => void) | null {
  const { ghosted, front } = shellPieces(live);
  if (!ghosted.length) return null;
  const pieces = ghosted.map((m) => {
    const own = (m.material as THREE.MeshStandardMaterial).clone();
    m.material = own;
    return { m, own, shadow: m.castShadow };
  });
  let was = -1;
  return (k: number) => {
    if (k === was) return;
    const ghost = k > 0.001;
    const flip = ghost !== was > 0.001;
    was = k;
    for (const p of pieces) {
      if (flip) p.own.needsUpdate = true;
      p.own.transparent = ghost;
      p.own.opacity = 1 + (GHOST_OPACITY - 1) * k;
      p.own.depthWrite = !ghost;
      p.m.castShadow = p.shadow && !ghost;
    }
    tentGhost(live.id, front ? k : 0);
  };
}

// The tent's fx: while the engram is in it, the bag's resting top hands over to an identical top that rises over the
// body (boxes along the bag, laid over its points), and back when it has gone.
export function tentFx(live: Live) {
  const rest = live.part("kamp_tent.bag");
  if (!rest) return () => {};
  // Drawn with the resting top's and lining's own materials, so it looks the same.
  const tone = live.part("kamp_tent.bag.top") as THREE.Mesh | null;
  const liner = live.part("kamp_tent.bag.lining") as THREE.Mesh | null;
  const topMat = tone ? (tone.material as THREE.Material) : mat(KAMP_TONES.bag[0]);
  const linerMat = liner ? (liner.material as THREE.Material) : mat(KAMP_TONES.lining);
  const cover = new THREE.Group();
  cover.name = "fx.tent.bag";
  cover.position.copy(rest.position);
  rest.parent!.add(cover);
  const len = B.len - 0.32;
  const seg = len / BAG_SEGMENTS;
  const boxes = Array.from({ length: BAG_SEGMENTS }, (_, i) => put(cover, G.bev(B.w, 1, seg + 0.002, 0.008), topMat, [0, 0.5, 0.16 - len / 2 + (i + 0.5) * seg], { name: "fx.tent.bag.top" }));
  const lining = put(cover, G.box(B.w - 0.06, 0.012, 0.3), linerMat, [0, B.h * 0.5 + 0.004, -B.len / 2 + 0.47], { name: "fx.tent.bag.lining" });
  cover.visible = false;
  const near = shellGhost(live);
  return (st: FxState) => {
    near?.(ghostOf(st));
    const used = inBag(st) && !!st.actor;
    rest.visible = !used;
    cover.visible = used;
    if (!used || !st.actor) return;
    live.root.updateMatrixWorld(true);
    const toBag = cover.matrixWorld.clone().invert();
    const top = bagTop(bagPoints(st.actor, toBag));
    boxes.forEach((m, i) => {
      const z = 0.16 - len / 2 + (i + 0.5) * seg;
      const h = Math.max(top(z - seg / 2), top(z), top(z + seg / 2));
      m.scale.y = h;
      m.position.y = h / 2;
    });
    lining.position.y = Math.max(B.h * 0.5, top(-B.len / 2 + 0.47)) + 0.004;
  };
}

