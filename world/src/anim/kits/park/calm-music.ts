import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { EAR } from "../../../character/rig";
import { PROPORTIONS } from "../../../character/outfit";
import { CUT as WEAR } from "../../../character/wear-rules";
import type { Frame, Held } from "../../frame";
import { headWorld } from "../../face";
import { fk, jointPoint } from "../../ik";
import { smooth } from "../../sequence";
import { nudge } from "../../stance";
import { add3, body, bump, clamp01, held, lerp3, spotOf } from "../kit";
import { grip, sm } from "../salon/common";
import type { Ctx, Info, MoveDef, Phase, Spot } from "../types";
import { GROUND } from "./calm-geo";
import { BENCH_REST, benchDown, cameraTurn, fromStop, gaze, LAWN_REST, lawnDown, lawnRoot, leaving } from "./calm-rest";
import { unfaded } from "./calm-trip";
import { grassSit, onBench } from "./calm-pose";
import { rotOf } from "./calm-sketch";
import { PHONES as PHONES_SIZE } from "../../../fx/props/park-calm";

const PHONES_CUP = PHONES_SIZE.cup;

// Music in the park on headphones: sitting on a bench or on the grass, the wardrobe's headphones (its cut and colours,
// sized to the house head: park_headphones) taken folded from the right trouser pocket, opened and put on, a track listened
// to with the head nodding and a foot tapping, then taken off, folded and pocketed again. The outfit never changes:
// the pair is a prop that lives in the pocket. The track is the server's pick from the music room's catalogue
// (AnimationStart.track); in the world it is silent, as headphones are.

export const MUSIC_MOVE = {
  phones: 3.4,
  off: 3.0,
  loop: 8,
  // The pair folded in the pocket is this much of its size; it opens to full size between the hands.
  folded: 0.45,
  // Nods per loop: a steady mid tempo (about 98 per minute) that closes on itself at the loop's seam.
  nods: 13,
  nod: 0.07,
};

const PHONES = "park_headphones";

// Where the pair sits on the head: the ears' midpoint in the head's frame (the house face's ear points).
function wornAt(f: Frame): { at: Vec3; q: THREE.Quaternion } {
  // Between the house's two heads, like the pair's own size (fx/props/park-calm PHONES).
  const heads = [PROPORTIONS.male.head, PROPORTIONS.female.head];
  const y = heads.reduce((a, h) => a + h.y, 0) / heads.length;
  const z = heads.reduce((a, h) => a + h.z, 0) / heads.length;
  const local = new THREE.Vector3(0, y + EAR.y, z + EAR.z);
  const m = headWorld(f);
  const at = local.applyMatrix4(m);
  const q = new THREE.Quaternion();
  m.decompose(new THREE.Vector3(), q, new THREE.Vector3());
  return { at: [at.x, at.y, at.z], q };
}

// The right trouser pocket: at the side of the right hip, a little in front of the hip joint.
function pocket(f: Frame): Vec3 {
  const sk = fk(f.body);
  const p = jointPoint(sk, "hips", [-0.16, 0.0, 0.06]);
  return body(f, [p.x, p.y, p.z]);
}

// The pair's cups, for the hands: half the band's span out from its middle.
function cups(at: Vec3, q: THREE.Quaternion, scale: number): [Vec3, Vec3] {
  const x = new THREE.Vector3(1, 0, 0).applyQuaternion(q).multiplyScalar(PHONES_CUP * scale);
  return [
    [at[0] + x.x, at[1] + x.y, at[2] + x.z],
    [at[0] - x.x, at[1] - x.y, at[2] - x.z],
  ];
}

function phones(f: Frame, at: Vec3, q: THREE.Quaternion, scale: number): Held {
  return held(PHONES, null, 1, { at, rot: rotOf(f, q), scale });
}

// Putting the pair on (k 0..1; taking it off runs it back): the right hand to the pocket (..0.2), out with the folded
// pair (..0.35), both hands open it in front of the chest (..0.6), up and over the head onto the ears (..0.85), the
// hands come away (..1).
function putOn(f: Frame, k: number): Frame {
  const worn = wornAt(f);
  const pk = pocket(f);
  // Opened in front of the chest, a forearm's length out.
  const chest = body(f, [-0.04, 0.95 + f.body.hips[1] + 0.3, 0.38]);
  const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.3, f.heading, 0, "YXZ"));
  const M = MUSIC_MOVE;
  let at: Vec3 = pk;
  let q = flat;
  let scale = M.folded;
  if (k >= 0.2) {
    const out = sm(k, 0.2, 0.35);
    const open = sm(k, 0.35, 0.6);
    const up = sm(k, 0.6, 0.85);
    at = up > 0 ? lerp3(chest, worn.at, up) : lerp3(pk, chest, out);
    at = [at[0], at[1] + 0.12 * Math.sin(Math.PI * up), at[2]];
    q = flat.clone().slerp(worn.q, up);
    scale = M.folded + (1 - M.folded) * open;
  }
  const [cl, cr] = cups(at, q, scale);
  const reachR = sm(k, 0, 0.2);
  const both = sm(k, 0.36, 0.46) * (1 - sm(k, 0.85, 1));
  const restR = f.hands.R?.p ?? pk;
  const restL = f.hands.L?.p ?? chest;
  // At the head the hands hold the cups from below with the elbows out to the sides.
  const high = sm(k, 0.55, 0.8) * (1 - sm(k, 0.86, 1));
  const elbowR: Vec3 = lerp3([-0.8, -0.6, -0.4], [-1, 0.1, -0.3], high);
  const elbowL: Vec3 = [-elbowR[0], elbowR[1], elbowR[2]];
  const low: Vec3 = [0, 0.09 * high, 0];
  const cR: Vec3 = [cr[0] + low[0], cr[1] + low[1], cr[2] + low[2]];
  const cL: Vec3 = [cl[0] + low[0], cl[1] + low[1], cl[2] + low[2]];
  f.hands.R = grip(k < 0.3 ? lerp3(restR, at, reachR) : lerp3(at, cR, both), { elbow: elbowR, wrist: [0, 0, 0.3] });
  // Coming away from the head the hands swing out in front, never folding the arm past the shoulder.
  const away = sm(k, 0.85, 1);
  const swing = body(f, [0, 0, 0.18 * Math.sin(Math.PI * away)]);
  const ahead: Vec3 = [swing[0] - f.x, 0, swing[2] - f.y];
  if (k >= 0.85) f.hands.R = grip(add3(lerp3(cR, restR, away), ahead), { elbow: elbowR, wrist: [0, 0, 0.3] });
  f.hands.L = grip(lerp3(restL, cL, both), { elbow: elbowL, wrist: [0, 0, -0.3] });
  if (k >= 0.85) f.hands.L = grip(add3(lerp3(cL, restL, away), ahead), { elbow: elbowL, wrist: [0, 0, -0.3] });
  // In the pocket the pair is out of sight: it is in hand from the moment the fingers are in the pocket.
  f.held = k >= 0.16 ? [{ ...phones(f, at, q, scale), opacity: sm(k, 0.16, 0.2) }] : [];
  f.look = { p: at, w: 0.5 * sm(k, 0.25, 0.4) * (1 - sm(k, 0.6, 0.8)) };
  return f;
}

function wearing(f: Frame): Frame {
  const w = wornAt(f);
  f.held = [phones(f, w.at, w.q, 1)];
  return f;
}

// Listening: the head nods to the beat and the shoulders sway with it, a look round now and then.
function listen(f: Frame, t: number): Frame {
  const M = MUSIC_MOVE;
  const beat = Math.max(0, Math.sin((t / M.loop) * M.nods * Math.PI * 2));
  nudge(f.body, "neck", M.nod * beat * 0.5);
  nudge(f.body, "head", M.nod * beat * 0.5);
  nudge(f.body, "chest", 0, 0.03 * Math.sin((t / M.loop) * (M.nods / 2 - 0.5) * Math.PI * 2), 0);
  const look = bump(t, 2.0, 5.2, 1.6);
  f.look = { p: gaze(f, cameraTurn(f.heading) * 0.6 * look, 5, 1.3), w: 0.5 * look };
  return wearing(f);
}

// ---- on a bench --------------------------------------------------------------------------------------------------

function benchListen(s: Spot, t: number): Frame {
  return listen(onBench(s, t), t);
}

function benchFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const B = BENCH_REST;
  const M = MUSIC_MOVE;
  const sat = (lt: number) => onBench(s, lt);
  if (phase === "loop") return benchListen(s, t);
  const enter = B.enter + M.phones;
  if (phase === "enter") {
    if (t < B.enter) return benchDown(s, t / B.enter, t, sat);
    const f = putOn(sat(t), (t - B.enter) / M.phones);
    return (t - B.enter) / M.phones >= 1 ? benchListen(s, 0) : f;
  }
  const exit = M.off + B.exit;
  const k = leaving(info, enter, exit, t, true);
  // Off: the phones come off and go back in the pocket (k from 1 down to the sitting point), then up off the bench.
  const sitK = B.enter / enter;
  if (k > sitK) return cutHeld(fromStop(putOn(sat(t), (k - sitK) / (1 - sitK)), info, exit, t), info, exit, t);
  return benchDown(s, k / sitK, t, sat);
}

// ---- on the grass ------------------------------------------------------------------------------------------------

// Sitting up on the grass, knees up, the hands on the knees: the lawn's way down stopped at sitting.
function grassUp(s: Spot, t: number): Frame {
  const r = lawnRoot(s);
  return grassSit(r.x, r.y, r.heading, GROUND.lawn, t);
}

const LAWN_SIT = 3.6;

function lawnFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const M = MUSIC_MOVE;
  const sat = (lt: number) => grassUp(s, lt);
  const down = (k: number, lt: number) => lawnDown(s, k * LAWN_REST.in.sit, lt, sat);
  if (phase === "loop") return listen(sat(t), t);
  const enter = LAWN_SIT + M.phones;
  if (phase === "enter") {
    if (t < LAWN_SIT) return down(t / LAWN_SIT, t);
    const q = (t - LAWN_SIT) / M.phones;
    if (q >= 1) return listen(sat(0), 0);
    return putOn(sat(t), q);
  }
  const exit = M.off + 3.0;
  const k = leaving(info, enter, exit, t, true);
  const sitK = LAWN_SIT / enter;
  if (k > sitK) return cutHeld(fromStop(putOn(sat(t), (k - sitK) / (1 - sitK)), info, exit, t), info, exit, t);
  return down(k / sitK, t);
}

// A cut runs the whole exit (walkOut), and the pair is pocketed before the screen's held fade would take it (play.ts
// HELD_FADE), so it stays solid in hand until the pocket has it.
function cutHeld(f: Frame, info: Info, exit: number, t: number): Frame {
  return info.cut ? unfaded(f, clamp01(t / exit)) : f;
}

void smooth;
void WEAR;

export const musicBench: MoveDef = {
  id: "park_music.park_bench",
  group: "idle_time",
  item: "park_bench",
  held: PHONES,
  enter: BENCH_REST.enter + MUSIC_MOVE.phones,
  loop: MUSIC_MOVE.loop,
  exit: MUSIC_MOVE.off + BENCH_REST.exit,
  facing: "item",
  walkOut: true,
  exitBlend: 0.02,
  allow: [{ body: /^(hips|thigh\.[LR]|spine)$/, part: /^bench\.(seat|slat)/ }],
  frame: benchFrame,
};

export const musicLawn: MoveDef = {
  id: "park_music.park_lawn",
  group: "idle_time",
  item: "park_lawn",
  held: PHONES,
  enter: LAWN_SIT + MUSIC_MOVE.phones,
  loop: MUSIC_MOVE.loop,
  exit: MUSIC_MOVE.off + 3.0,
  facing: "free",
  walkOut: true,
  exitBlend: 0.02,
  frame: lawnFrame,
};

export const MUSIC_MOVES: MoveDef[] = [musicBench, musicLawn];
