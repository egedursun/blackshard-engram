import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { BOOTH, LECTERN, MIC, SINGER, STAGE } from "../../../items/karaoke/dims";
import { micRest, micTip } from "../../../items/karaoke/models";
import { forwardOf, rightOf, type Point } from "../../../layout";
import { bodyRot, mixHold, toFace, type Aim, type Grip, type Hold } from "../../face";
import { toRoot, type Frame, type Held } from "../../frame";
import { phaseMap, type Track } from "../../gait";
import { ANKLE } from "../../ik";
import { angleLerp } from "../../path";
import { smooth } from "../../sequence";
import { nudge } from "../../stance";
import { bump, clamp01, easedSpeed, footPlants, pathOf, pathTrack, standing, stepBetween, walkTrack, type Seat } from "../kit";
import { reachTo, lookTo } from "../private/util";
import { sitDown, standUp } from "../salon/common";
import { copiesOf } from "../../spots";
import type { Ctx, Info, MoveDef, Phase, Spot } from "../types";

export const SING = {
  enter: 9.0,
  loop: 8.0,
  exit: 7.0,
  settle: 0.6,
  step: 0.55,
  down: 0.5,
  walk: 1.75,
  turn: 0.5,
  fade: 0.8,
  lower: 0.5,
  about: 0.8,
  tap: [4.85, 6.0] as [number, number],
  grab: [6.0, 7.5] as [number, number],
  take: [0.35, 0.45] as [number, number],
  set: [0.75, 0.85] as [number, number],
  bow: 1.6,
  put: 1.4,
  back: 1.8,
  spread: 0.105,
  lift: 0.09,
  path: [
    [0, 0.66],
    [-0.46, 0.26],
    [-0.36, -0.42],
    [SINGER.x, SINGER.z],
  ] as [number, number][],
  sway: { chest: 0.045, hips: 0.025, head: 0.06 },
  gesture: { at: [1.2, 3.4, 5.2, 7.2], up: 0.5 },
  elbowR: [-0.9, -0.6, 0.35] as Vec3,
  elbowL: [0.9, -0.7, 0.2] as Vec3,
};

export const MIC_GRIP: Grip = { tip: micTip(), axis: [0, 1, 0], up: [0, 0, -1], grip: [0, MIC.len * 0.42, 0] };

export const MIC_AIM: Aim = { point: "mouth", axis: [0, 0.55, -0.83], up: [0, 0.83, 0.55], shift: [0, -0.012, 0.055] };

type Plant = { x: number; y: number; h: number };

function turnWalk(points: Point[], q: number, seconds: number, t: number, from: Frame, end?: number): Frame {
  const path = pathOf(points);
  const base = pathTrack(path, end, from.heading, footPlants(from));
  const track: Track = { ...base, at: (d) => {
    const a = base.at(d);
    return { ...a, heading: angleLerp(from.heading, a.heading, smooth(clamp01(d / SING.turn))) };
  } };
  return walkTrack(track, path.length * smooth(clamp01(q)), t, phaseMap(path.length, 0, easedSpeed(path.length, seconds)));
}

function plantsOf(f: Frame, h: number): Feet | null {
  const p = footPlants(f);
  return p.L && p.R ? { L: { x: p.L.x, y: p.L.y, h }, R: { x: p.R.x, y: p.R.y, h } } : null;
}
type Feet = { L: Plant; R: Plant };
type Step = { side: "L" | "R"; to: Plant };

function planAt(s: Spot, lx: number, lz: number, h = 0): Plant {
  const p = s.model(lx, h, lz);
  return { x: p[0], y: p[2], h };
}

function side(p: Point, heading: number, s: "L" | "R", h: number): Plant {
  const r = rightOf(heading);
  const k = s === "L" ? -SING.spread : SING.spread;
  return { x: p.x + r.x * k, y: p.y + r.y * k, h };
}

function climbPlants(s: Spot): Plant[] {
  return [...STAGE.treads.map((t) => planAt(s, 0, (t.z[0] + t.z[1]) / 2, t.h)), planAt(s, 0, SING.path[0][1], STAGE.h)];
}

function upSteps(s: Spot, heading: number): Step[] {
  const plants = climbPlants(s);
  const steps: Step[] = plants.map((p, i) => {
    const sd: "L" | "R" = i % 2 === 0 ? "R" : "L";
    return { side: sd, to: side(p, heading, sd, p.h) };
  });
  const last = plants[plants.length - 1];
  const other: "L" | "R" = steps[steps.length - 1].side === "L" ? "R" : "L";
  steps.push({ side: other, to: side(last, heading, other, last.h) });
  return steps;
}

function downSteps(s: Spot, heading: number, from: Feet | null = null): { start: Feet; steps: Step[] } {
  const top = planAt(s, 0, SING.path[0][1], STAGE.h);
  const start: Feet = from ?? { L: side(top, heading, "L", STAGE.h), R: side(top, heading, "R", STAGE.h) };
  const plants = [...STAGE.treads].reverse().map((t) => planAt(s, 0, (t.z[0] + t.z[1]) / 2, t.h));
  plants.push({ ...s.stand, h: 0 });
  const steps: Step[] = plants.map((p, i) => {
    const sd: "L" | "R" = i % 2 === 0 ? "L" : "R";
    return { side: sd, to: side(p, heading, sd, p.h) };
  });
  const other: "L" | "R" = steps[steps.length - 1].side === "L" ? "R" : "L";
  steps.push({ side: other, to: side(s.stand, heading, other, 0) });
  return { start, steps };
}

function footAt(f: Frame, p: Plant, rootY: number, s: "L" | "R"): void {
  f.feet[s] = { p: toRoot(f, [p.x, ANKLE + p.h - rootY, p.y]), knee: s === "L" ? [0.12, 0, 1] : [-0.12, 0, 1] };
}

function lerpP(a: Plant, b: Plant, k: number): Plant {
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, h: a.h + (b.h - a.h) * k };
}

function walkFeet(start: Feet, steps: Step[], heading: number, t: number, q: number): Frame {
  const n = steps.length;
  const x = clamp01(q) * n;
  const j = Math.min(n - 1, Math.floor(x));
  const u = Math.min(1, x - j);
  const before: Feet = { L: start.L, R: start.R };
  for (let i = 0; i < j; i++) before[steps[i].side] = steps[i].to;
  const st = steps[j];
  const after: Feet = { ...before, [st.side]: st.to };
  const k = smooth(u);
  const minB = Math.min(before.L.h, before.R.h);
  const minA = Math.min(after.L.h, after.R.h);
  const rootY = minB + (minA - minB) * k;
  const mb = { x: (before.L.x + before.R.x) / 2, y: (before.L.y + before.R.y) / 2 };
  const ma = { x: (after.L.x + after.R.x) / 2, y: (after.L.y + after.R.y) / 2 };
  const f = standing(mb.x + (ma.x - mb.x) * k, mb.y + (ma.y - mb.y) * k, heading, t);
  f.rootY = rootY;
  const other = st.side === "L" ? "R" : "L";
  footAt(f, before[other], rootY, other);
  const from = before[st.side];
  const up = st.to.h >= from.h;
  const qh = up ? smooth(Math.min(1, u * 1.6)) : smooth(clamp01((u - 0.4) / 0.6));
  footAt(f, { ...lerpP(from, st.to, k), h: from.h + (st.to.h - from.h) * qh + SING.lift * Math.sin(Math.PI * u) }, rootY, st.side);
  nudge(f.body, "spine", 0.05 * Math.sin(Math.PI * u));
  return f;
}

function groundFeet(s: Spot, heading: number): Feet {
  return { L: side(s.stand, heading, "L", 0), R: side(s.stand, heading, "R", 0) };
}

function lifted(f: Frame, y: number): Frame {
  f.rootY = y;
  return f;
}

function stagePath(s: Spot, reverse: boolean): Point[] {
  const pts = SING.path.map(([x, z]) => {
    const p = s.model(x, STAGE.h, z);
    return { x: p[0], y: p[2] };
  });
  return reverse ? pts.reverse() : pts;
}

function singerSpot(s: Spot): Point {
  const p = s.model(SINGER.x, STAGE.h, SINGER.z);
  return { x: p[0], y: p[2] };
}

function onStage(s: Spot, t: number): Frame {
  const p = singerSpot(s);
  return lifted(standing(p.x, p.y, s.poseLook, t), STAGE.h);
}

function audience(s: Spot): Vec3 {
  const p = singerSpot(s);
  const fw = forwardOf(s.poseLook);
  return [p.x + fw.x * 3.5, 1.25, p.y + fw.y * 3.5];
}

function restHold(s: Spot): Hold {
  const r = micRest();
  const at = s.model(r.at[0], r.at[1], r.at[2]);
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(r.rot[0], s.place.yaw + r.rot[1], r.rot[2], "YXZ"));
  const g = new THREE.Vector3(...MIC_GRIP.grip).applyQuaternion(quat);
  return { at, quat, grip: [at[0] + g.x, at[1] + g.y, at[2] + g.z] };
}

function chestHold(f: Frame): Hold {
  const fw = forwardOf(f.heading);
  const r = rightOf(f.heading);
  const y = (f.rootY ?? 0) + 1.12;
  const grip: Vec3 = [f.x + fw.x * 0.26 + r.x * 0.12, y, f.y + fw.y * 0.26 + r.y * 0.12];
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.25, f.heading, 0, "YXZ"));
  const g = new THREE.Vector3(...MIC_GRIP.grip).applyQuaternion(quat);
  return { at: [grip[0] - g.x, grip[1] - g.y, grip[2] - g.z], quat, grip };
}

function mouthHold(f: Frame): Hold {
  return toFace(f, MIC_GRIP, MIC_AIM);
}

function holdMic(f: Frame, h: Hold, w: number, opacity = 1): Frame {
  reachTo(f, "R", h.grip, w, { elbow: SING.elbowR });
  const held: Held = { kind: "karaoke_mic", hand: "R", opacity, at: h.at, rot: bodyRot(h, f.heading) };
  f.held = [held];
  return f;
}

function tablet(s: Spot): Vec3 {
  return s.model(LECTERN.x, STAGE.h + LECTERN.h + 0.04, LECTERN.z);
}

function singing(s: Spot, t: number): Frame {
  const f = onStage(s, t);
  const S = SING.sway;
  const k = (t % SING.loop) / SING.loop;
  const beat = Math.sin(k * Math.PI * 2 * 4);
  nudge(f.body, "chest", 0.02, S.chest * Math.sin(k * Math.PI * 2 * 2), 0);
  nudge(f.body, "head", -0.04 + S.head * 0.4 * beat, S.head * Math.sin(k * Math.PI * 2 * 2 + 0.6), 0);
  f.body.hips = [S.hips * Math.sin(k * Math.PI * 2 * 2), 0.004 * beat, 0];
  holdMic(f, mouthHold(f), 1);
  gesture(f, liftAt(t), 1);
  lookTo(f, audience(s), 0.55);
  return f;
}

function liftAt(t: number): number {
  return Math.max(...SING.gesture.at.map((a) => bump(t % SING.loop, a - 0.5, a + 0.6, 0.3)));
}

function gesture(f: Frame, lift: number, w: number): void {
  const fw = forwardOf(f.heading);
  const r = rightOf(f.heading);
  const y = (f.rootY ?? 0) + 1.05 + SING.gesture.up * lift;
  const out = 0.32 + 0.18 * lift;
  reachTo(f, "L", [f.x + fw.x * out - r.x * (0.28 + 0.12 * lift), y, f.y + fw.y * out - r.y * (0.28 + 0.12 * lift)], 0.9 * lift * w, { elbow: SING.elbowL });
}

function enterTimes(s: Spot): { climb: number; walkAt: number; at: number } {
  const climb = upSteps(s, s.look).length * SING.step;
  const walkAt = SING.settle + climb;
  return { climb, walkAt, at: walkAt + SING.walk };
}

function climbed(s: Spot, t: number): Frame {
  return walkFeet(groundFeet(s, s.look), upSteps(s, s.look), s.look, t, 1);
}

function walkUp(s: Spot, t: number): Frame {
  const T = enterTimes(s);
  return lifted(turnWalk(stagePath(s, false), (t - T.walkAt) / SING.walk, SING.walk, t, climbed(s, T.walkAt), s.poseLook), STAGE.h);
}

function micShown(t: number): number {
  const q = (t - SING.grab[0]) / (SING.grab[1] - SING.grab[0]);
  return smooth(clamp01((q - SING.take[0]) / (SING.take[1] - SING.take[0])));
}

function grabHold(s: Spot, f: Frame, t: number): Hold {
  const q = (t - SING.grab[0]) / (SING.grab[1] - SING.grab[0]);
  return mixHold(restHold(s), mouthHold(f), smooth(clamp01((q - SING.take[1]) / (1 - SING.take[1]))));
}

function enterFrame(s: Spot, t: number): Frame {
  const T = enterTimes(s);
  if (t < SING.settle) return standing(s.stand.x, s.stand.y, s.look, t);
  if (t < T.walkAt) return walkFeet(groundFeet(s, s.look), upSteps(s, s.look), s.look, t, (t - SING.settle) / T.climb);
  if (t < T.at) return walkUp(s, t);
  const f = onStage(s, t);
  const rest = restHold(s);
  const [t0, t1] = SING.tap;
  if (t < SING.grab[0]) {
    if (t >= t0) {
      const q = (t - t0) / (t1 - t0);
      const tap = 0.012 * Math.max(0, Math.sin(q * Math.PI * 6));
      const p = tablet(s);
      reachTo(f, "L", [p[0], p[1] + 0.03 - tap, p[2]], bump(q, 0, 1, 0.6), { elbow: SING.elbowL });
      lookTo(f, p, bump(q, 0, 1, 0.5) * 0.8);
      nudge(f.body, "spine", 0.08 * bump(q, 0, 1, 0.5));
    }
    return f;
  }
  const [g0, g1] = SING.grab;
  const q = (t - g0) / (g1 - g0);
  const shown = micShown(t);
  holdMic(f, grabHold(s, f, t), smooth(clamp01(q / SING.take[0])), shown);
  if (shown <= 0) f.held = [];
  lookTo(f, q < 0.4 ? rest.grip : audience(s), 0.6);
  return f;
}

function stagePoints(s: Spot, upTo: number): Point[] {
  const pts = stagePath(s, false);
  const out: Point[] = [];
  let run = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) run += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (run < upTo - 1e-6) out.push(pts[i]);
  }
  return out.reverse();
}

type From = { kind: "mic" | "stage" | "steps" | "ground"; at: Point; climbed: number; t: number };

function fromState(s: Spot, info: Info): From {
  const st = info.cut ? info.stopped : null;
  if (!st || st.phase !== "enter") return { kind: "mic", at: singerSpot(s), climbed: 0, t: SING.enter };
  const T = enterTimes(s);
  const t = st.t;
  if (t < SING.settle) return { kind: "ground", at: s.stand, climbed: 0, t };
  if (t < T.walkAt) return { kind: "steps", at: s.stand, climbed: Math.floor(((t - SING.settle) / T.climb) * upSteps(s, s.look).length) + 1, t };
  if (t < T.at) {
    const f = walkUp(s, t);
    return { kind: "stage", at: { x: f.x, y: f.y }, climbed: 0, t };
  }
  return { kind: micShown(t) > 0 ? "mic" : "stage", at: singerSpot(s), climbed: 0, t };
}

function descend(s: Spot, t: number, q: number, climbed: number, from: Feet | null = null): Frame {
  const north = s.poseLook;
  if (climbed > 0) {
    const up = upSteps(s, s.look).slice(0, climbed);
    const states: Feet[] = [groundFeet(s, s.look)];
    for (const st of up) states.push({ ...states[states.length - 1], [st.side]: st.to });
    const steps: Step[] = [];
    for (let i = up.length - 1; i >= 0; i--) {
      const below = up.slice(0, i).reverse().find((x) => x.side === up[i].side);
      steps.push({ side: up[i].side, to: below?.to ?? groundFeet(s, s.look)[up[i].side] });
    }
    return walkFeet(states[states.length - 1], steps, s.look, t, q);
  }
  const d = downSteps(s, north, from);
  return walkFeet(d.start, d.steps, north, t, q);
}

function exitFrame(s: Spot, t: number, info: Info): Frame {
  const from = fromState(s, info);
  const north = s.poseLook;
  const about = (u: number) => stepBetween(standing(s.stand.x, s.stand.y, s.look, t), standing(s.stand.x, s.stand.y, north, t), u / SING.about);
  if (from.kind === "ground") return about(t);
  let at = 0;
  if (from.kind === "steps") {
    const dt = from.climbed * SING.down;
    if (t < dt) return descend(s, t, t / dt, from.climbed);
    return about(t - dt);
  }
  if (from.kind === "mic") {
    if (!info.cut) {
      if (t < SING.bow) {
        const f = onStage(s, t);
        const q = t / SING.bow;
        const b = bump(q, 0.05, 0.95, 0.3);
        nudge(f.body, "spine", 0.42 * b);
        nudge(f.body, "chest", 0.16 * b);
        nudge(f.body, "head", 0.12 * b);
        holdMic(f, mixHold(mouthHold(f), chestHold(f), smooth(clamp01(q / 0.3))), 1);
        reachTo(f, "L", [f.x + forwardOf(f.heading).x * 0.18, (f.rootY ?? 0) + 1.0, f.y + forwardOf(f.heading).y * 0.18], 0.8 * b, { elbow: SING.elbowL });
        return f;
      }
      at = SING.bow;
    }
    if (t < at + SING.put) {
      const f = onStage(s, t);
      const q = (t - at) / SING.put;
      const early = info.cut && info.stopped?.phase === "enter";
      const start = early ? grabHold(s, f, from.t) : info.cut ? mouthHold(f) : chestHold(f);
      const h = mixHold(start, restHold(s), smooth(clamp01(q / SING.set[0])));
      const shown = (early ? micShown(from.t) : 1) * micSet(q);
      holdMic(f, h, 1 - smooth(clamp01((q - 0.8) / 0.2)), shown);
      if (shown <= 0) f.held = [];
      if (info.cut && info.stopped?.phase === "loop") gesture(f, liftAt(info.stopped.t), 1 - smooth(clamp01((t - at) / SING.lower)));
      lookTo(f, restHold(s).grip, 0.5);
      return f;
    }
    at += SING.put;
  }
  const full = pathOf(stagePath(s, true)).length;
  const path = from.kind === "stage" ? [from.at, ...stagePoints(s, full * smooth(clamp01((from.t - enterTimes(s).walkAt) / SING.walk)))] : stagePath(s, true);
  const walk = Math.max(0.6, SING.back * (pathOf(path).length / Math.max(0.01, full)));
  const start = from.kind === "stage" ? walkUp(s, from.t) : onStage(s, at);
  const back = (k: number, tt: number) => lifted(turnWalk(path, k, walk, tt, start, north), STAGE.h);
  if (t < at + walk) return back((t - at) / walk, t);
  at += walk;
  const feet = plantsOf(back(1, at), STAGE.h);
  const down = downSteps(s, north, feet);
  const dt = down.steps.length * SING.down;
  if (t < at + dt) return descend(s, t, (t - at) / dt, 0, feet);
  return standing(s.stand.x, s.stand.y, north, t);
}

function micSet(q: number): number {
  return 1 - smooth(clamp01((q - SING.set[0]) / (SING.set[1] - SING.set[0])));
}

function singFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = ctx.spot!;
  if (phase === "enter") return enterFrame(s, t);
  if (phase === "loop") return singing(s, t);
  return exitFrame(s, t, info);
}

export function singHeld(phase: Phase | "idle", t: number, cut: boolean, stopped: Info["stopped"]): number {
  if (phase === "loop") return 1;
  if (phase === "enter") return micShown(t);
  if (phase !== "exit") return 0;
  const was = cut && stopped?.phase === "enter" ? micShown(stopped.t) : 1;
  const at = cut ? 0 : SING.bow;
  return was * micSet((t - at) / SING.put);
}

export const sing: MoveDef = {
  id: "karaoke",
  group: "idle_time",
  item: "karaoke_stage",
  held: "karaoke_mic",
  enter: SING.enter,
  loop: SING.loop,
  exit: SING.exit,
  facing: "free",
  walkOut: true,
  exitBlend: 0.05,
  allow: [
    { body: /^(foot|shin)\.[LR]$/, part: /^karaoke\.stage\.(step\d\.)?(riser|top)$/ },
    { body: /^(hand|forearm)\.[LR]$/, part: /^(karaoke\.mic\.|karaoke\.lectern\.|mic\.)/ },
  ],
  frame: singFrame,
};

export const LISTEN = {
  enter: 5.2,
  loop: 6.0,
  exit: 6.6,
  walk: 2.2,
  turn: 0.6,
  sit: 2.4,
  clap: 2.4,
  rise: 2.0,
  front: 0.5,
  bob: 0.05,
};

function boothSeat(s: Spot): Seat {
  return { x: s.pose.x, y: s.pose.y, heading: s.poseLook, height: BOOTH.seat };
}

function laneTo(s: Spot): Point[] {
  const fw = forwardOf(s.poseLook);
  return [s.stand, { x: s.pose.x + fw.x * LISTEN.front, y: s.pose.y + fw.y * LISTEN.front }];
}

function atStandOf(s: Spot, t: number): Frame {
  return standing(s.stand.x, s.stand.y, s.look, t);
}

function seatedAt(s: Spot, t: number): Frame {
  return sitDown(standing(s.pose.x, s.pose.y, s.poseLook, t), boothSeat(s), 1, t, LISTEN.front);
}

function stageLook(s: Spot): Vec3 {
  const stage = copiesOf("karaoke_stage")[0];
  if (stage) return stage.model(SINGER.x, STAGE.h + 1.5, SINGER.z);
  const fw = forwardOf(s.poseLook);
  return [s.pose.x + fw.x * 4, 1.55, s.pose.y + fw.y * 4];
}

function listening(s: Spot, t: number): Frame {
  const f = seatedAt(s, t);
  const k = (t % LISTEN.loop) / LISTEN.loop;
  const bob = Math.max(0, Math.sin(k * Math.PI * 2 * 6));
  nudge(f.body, "head", LISTEN.bob * bob, 0.05 * Math.sin(k * Math.PI * 2), 0);
  nudge(f.body, "chest", 0.01 * bob, 0.025 * Math.sin(k * Math.PI * 2 * 3), 0);
  lookTo(f, stageLook(s), 0.7);
  return f;
}

function listenEnter(s: Spot, t: number): Frame {
  const lane = laneTo(s);
  if (t < LISTEN.walk) return turnWalk(lane, t / LISTEN.walk, LISTEN.walk, t, atStandOf(s, 0));
  const k = clamp01((t - LISTEN.walk) / LISTEN.sit);
  const from = turnWalk(lane, 1, LISTEN.walk, t, atStandOf(s, 0));
  const f = sitDown(from, boothSeat(s), k, t, LISTEN.front);
  if (k >= 1) lookTo(f, stageLook(s), 0.7 * smooth(clamp01((t - LISTEN.walk - LISTEN.sit) / 0.4)));
  return f;
}

function clapping(s: Spot, t: number): Frame {
  const f = seatedAt(s, t);
  const fw = forwardOf(f.heading);
  const r = rightOf(f.heading);
  const beat = Math.abs(Math.sin((t / LISTEN.clap) * Math.PI * 7));
  const open = 0.03 + 0.07 * beat;
  const y = BOOTH.seat + 0.62;
  const q = t / LISTEN.clap;
  const w = smooth(clamp01(q / 0.15)) * (1 - smooth(clamp01((q - 0.78) / 0.2)));
  for (const [sd, k] of [
    ["L", -1],
    ["R", 1],
  ] as const) {
    const clap: Vec3 = [f.x + fw.x * 0.3 + r.x * k * open, y, f.y + fw.y * 0.3 + r.y * k * open];
    const lap = f.hands[sd];
    const p: Vec3 = lap ? [lap.p[0] + (clap[0] - lap.p[0]) * w, lap.p[1] + (clap[1] - lap.p[1]) * w, lap.p[2] + (clap[2] - lap.p[2]) * w] : clap;
    reachTo(f, sd, p, lap ? 1 : w, lap ? { elbow: lap.elbow, wrist: lap.wrist } : { elbow: sd === "L" ? [0.8, -0.7, 0.1] : [-0.8, -0.7, 0.1] });
  }
  lookTo(f, stageLook(s), 0.7);
  return f;
}

function listenExit(s: Spot, t: number, info: Info): Frame {
  let at = 0;
  const st = info.cut ? info.stopped : null;
  if (st && st.phase === "enter" && st.t < LISTEN.walk) {
    const lane = laneTo(s);
    const f = turnWalk(lane, st.t / LISTEN.walk, LISTEN.walk, st.t, atStandOf(s, 0));
    const back = [{ x: f.x, y: f.y }, s.stand];
    const face = (tt: number) => standing(f.x, f.y, Math.atan2(s.stand.x - f.x, s.stand.y - f.y), tt);
    if (t < LISTEN.turn) return stepBetween(f, face(t), t / LISTEN.turn);
    const dt = Math.max(0.4, (pathOf(back).length / Math.max(0.1, pathOf(lane).length)) * (LISTEN.walk - LISTEN.turn));
    return homeAt(s, back, t - LISTEN.turn, dt, face(LISTEN.turn), t);
  }
  if (!info.cut) {
    if (t < LISTEN.clap) return clapping(s, t);
    at = LISTEN.clap;
  }
  const lane = laneTo(s).reverse();
  const pre = lane[0];
  const up = (tt: number) => standing(pre.x, pre.y, s.poseLook, tt);
  if (t < at + LISTEN.rise) return standUp(up(t), boothSeat(s), (t - at) / LISTEN.rise, t, LISTEN.front);
  at += LISTEN.rise;
  return homeAt(s, lane, t - at, LISTEN.walk - LISTEN.turn, up(at), t);
}

function homeAt(s: Spot, path: Point[], u: number, dt: number, from: Frame, t: number): Frame {
  if (u < dt) return turnWalk(path, u / dt, dt, t, from);
  return stepBetween(turnWalk(path, 1, dt, t, from), atStandOf(s, t), (u - dt) / LISTEN.turn);
}

function listenFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = ctx.spot!;
  if (phase === "enter") return listenEnter(s, t);
  if (phase === "loop") return listening(s, t);
  return listenExit(s, t, info);
}

export const listen: MoveDef = {
  id: "karaoke.robot",
  group: "robot",
  item: "karaoke_booth",
  held: null,
  enter: LISTEN.enter,
  loop: LISTEN.loop,
  exit: LISTEN.exit,
  facing: "free",
  walkOut: true,
  exitBlend: 0.05,
  allow: [
    { body: /^(hips|thigh\.[LR]|spine|chest)$/, part: /^karaoke\.booth\.(seat|back)$/ },
    { body: /^(shin|foot)\.[LR]$/, part: /^karaoke\.booth\.(foot|stem)$/ },
  ],
  frame: listenFrame,
};
