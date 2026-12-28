import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { BOOTH, LECTERN, MIC, SINGER, STAGE } from "../../../items/karaoke/dims";
import { micRest, micTip } from "../../../items/karaoke/models";
import { forwardOf, rightOf, type Point } from "../../../layout";
import { bodyRot, mixHold, toFace, type Aim, type Grip, type Hold } from "../../face";
import { toRoot, type Frame, type Held } from "../../frame";
import { ANKLE } from "../../ik";
import { smooth } from "../../sequence";
import { nudge } from "../../stance";
import { bump, clamp01, easedWalk, pathOf, standing, type Seat } from "../kit";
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
  tap: [4.85, 6.0] as [number, number],
  grab: [6.0, 7.5] as [number, number],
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

function downSteps(s: Spot, heading: number): { start: Feet; steps: Step[] } {
  const top = planAt(s, 0, SING.path[0][1], STAGE.h);
  const start: Feet = { L: side(top, heading, "L", STAGE.h), R: side(top, heading, "R", STAGE.h) };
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
  const g = SING.gesture;
  const lift = Math.max(...g.at.map((a) => bump(t % SING.loop, a - 0.5, a + 0.6, 0.3)));
  const fw = forwardOf(f.heading);
  const r = rightOf(f.heading);
  const y = (f.rootY ?? 0) + 1.05 + g.up * lift;
  const out = 0.32 + 0.18 * lift;
  reachTo(f, "L", [f.x + fw.x * out - r.x * (0.28 + 0.12 * lift), y, f.y + fw.y * out - r.y * (0.28 + 0.12 * lift)], 0.9 * lift, { elbow: SING.elbowL });
  lookTo(f, audience(s), 0.55);
  return f;
}

function enterTimes(s: Spot): { climb: number; walkAt: number; at: number } {
  const climb = upSteps(s, s.look).length * SING.step;
  const walkAt = SING.settle + climb;
  return { climb, walkAt, at: walkAt + SING.walk };
}

function enterFrame(s: Spot, t: number): Frame {
  const T = enterTimes(s);
  if (t < SING.settle) return standing(s.stand.x, s.stand.y, s.look, t);
  if (t < T.walkAt) return walkFeet(groundFeet(s, s.look), upSteps(s, s.look), s.look, t, (t - SING.settle) / T.climb);
  if (t < T.at) return lifted(easedWalk(pathOf(stagePath(s, false)), (t - T.walkAt) / SING.walk, SING.walk, t, s.poseLook), STAGE.h);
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
  const reach = smooth(clamp01(q / 0.35));
  const carry = smooth(clamp01((q - 0.4) / 0.6));
  const h = q < 0.4 ? rest : mixHold(rest, mouthHold(f), carry);
  holdMic(f, h, reach, 1);
  if (q < 0.4) f.held = [];
  lookTo(f, q < 0.4 ? rest.grip : audience(s), 0.6);
  return f;
}

function micHeldFromEnter(t: number): number {
  const q = (t - SING.grab[0]) / (SING.grab[1] - SING.grab[0]);
  return q >= 0.4 ? 1 : 0;
}

type From = { kind: "mic" | "stage" | "steps" | "ground"; at: Point; climbed: number };

function fromState(s: Spot, info: Info): From {
  const st = info.cut ? info.stopped : null;
  if (!st || st.phase !== "enter") return { kind: "mic", at: singerSpot(s), climbed: 0 };
  const T = enterTimes(s);
  const t = st.t;
  if (t < SING.settle) return { kind: "ground", at: s.stand, climbed: 0 };
  if (t < T.walkAt) return { kind: "steps", at: s.stand, climbed: Math.floor(((t - SING.settle) / T.climb) * upSteps(s, s.look).length) + 1 };
  if (t < T.at) {
    const path = pathOf(stagePath(s, false));
    const f = easedWalk(path, (t - T.walkAt) / SING.walk, SING.walk, t, s.poseLook);
    return { kind: "stage", at: { x: f.x, y: f.y }, climbed: 0 };
  }
  return { kind: micHeldFromEnter(t) > 0 ? "mic" : "stage", at: singerSpot(s), climbed: 0 };
}

function descend(s: Spot, t: number, q: number, climbed: number): Frame {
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
  const d = downSteps(s, north);
  return walkFeet(d.start, d.steps, north, t, q);
}

function exitFrame(s: Spot, t: number, info: Info): Frame {
  const from = fromState(s, info);
  const north = s.poseLook;
  if (from.kind === "ground") return standing(s.stand.x, s.stand.y, s.look, t);
  let at = 0;
  if (from.kind === "steps") {
    const dt = from.climbed * SING.down;
    if (t < dt) return descend(s, t, t / dt, from.climbed);
    return standing(s.stand.x, s.stand.y, s.look, t);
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
      const start = info.cut ? mouthHold(f) : chestHold(f);
      const h = mixHold(start, restHold(s), smooth(clamp01(q / 0.75)));
      holdMic(f, h, 1 - smooth(clamp01((q - 0.8) / 0.2)), 1);
      if (q > 0.8) f.held = [];
      lookTo(f, restHold(s).grip, 0.5);
      return f;
    }
    at += SING.put;
  }
  const path = from.kind === "stage" ? [from.at, ...stagePath(s, true).slice(1)] : stagePath(s, true);
  const walk = Math.max(0.6, SING.back * (pathOf(path).length / Math.max(0.01, pathOf(stagePath(s, true)).length)));
  if (t < at + walk) return lifted(easedWalk(pathOf(path), (t - at) / walk, walk, t, north), STAGE.h);
  at += walk;
  const down = downSteps(s, north);
  const dt = down.steps.length * SING.down;
  if (t < at + dt) return descend(s, t, (t - at) / dt, 0);
  return standing(s.stand.x, s.stand.y, north, t);
}

function singFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = ctx.spot!;
  if (phase === "enter") return enterFrame(s, t);
  if (phase === "loop") return singing(s, t);
  return exitFrame(s, t, info);
}

export function singHeld(phase: Phase | "idle", t: number, cut: boolean, stopped: Info["stopped"]): number {
  if (phase === "loop") return 1;
  if (phase === "enter") return t >= SING.grab[0] ? micHeldFromEnter(t) : 0;
  if (phase !== "exit") return 0;
  if (cut && stopped?.phase === "enter" && micHeldFromEnter(stopped.t) === 0) return 0;
  const at = cut ? 0 : SING.bow;
  return t < at + SING.put * 0.8 ? 1 : 0;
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
  const pre = { x: s.pose.x + fw.x * LISTEN.front, y: s.pose.y + fw.y * LISTEN.front };
  const mid = { x: s.stand.x + (pre.x - s.stand.x) * 0.25, y: pre.y };
  return [s.stand, mid, pre];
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
  if (t < LISTEN.walk) return easedWalk(pathOf(lane), t / LISTEN.walk, LISTEN.walk, t);
  const pre = lane[lane.length - 1];
  const k = clamp01((t - LISTEN.walk) / LISTEN.sit);
  const from = standing(pre.x, pre.y, Math.atan2(pre.x - lane[1].x, pre.y - lane[1].y), t);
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
    const f = easedWalk(pathOf(lane), st.t / LISTEN.walk, LISTEN.walk, st.t);
    const back = [{ x: f.x, y: f.y }, s.stand];
    const dt = Math.max(0.4, (pathOf(back).length / Math.max(0.1, pathOf(lane).length)) * LISTEN.walk);
    return easedWalk(pathOf(back), t / dt, dt, t);
  }
  if (!info.cut) {
    if (t < LISTEN.clap) return clapping(s, t);
    at = LISTEN.clap;
  }
  const lane = laneTo(s).reverse();
  const pre = lane[0];
  if (t < at + LISTEN.rise) return standUp(standing(pre.x, pre.y, s.poseLook, t), boothSeat(s), (t - at) / LISTEN.rise, t, LISTEN.front);
  at += LISTEN.rise;
  if (t < at + LISTEN.walk) return easedWalk(pathOf(lane), (t - at) / LISTEN.walk, LISTEN.walk, t);
  return standing(s.stand.x, s.stand.y, s.look, t);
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
