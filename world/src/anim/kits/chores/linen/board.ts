import * as THREE from "three";
import type { Vec3 } from "../../../../character/pose";
import { BOARD, boardRestX } from "../../../../items/chores";
import { FLUSH, G, mat, put } from "../../../../items/kit";
import { toLocal } from "../../../../items/place";
import { TONES } from "../../../../scene/theme";
import { LINEN } from "../../../../fx/props/chores/linen";
import { blend, type Frame } from "../../../frame";
import { rightOf } from "../../../../layout";
import { spot } from "../../../spots";
import { spotOf, stepBetween } from "../../kit";
import type { Ctx, FxState, Info, Kit, Live, Phase, Spot } from "../../types";
import { bow } from "../../salon/common";
import { clamp01, fadeHeld, lookTo, pt, seg, smooth, stand } from "../../private/util";
import { glance, hump, local, mix, reachTo, seamed, shown } from "./common";

export const BOARD_WORK = {
  inward: 0.3,
  bow: 0.35,
  center: -0.04,
  shirt: { x: 0.4, z: 0.28, t: 0.006 },
  pile: { x: -0.27, n: 4, gap: 0.035 },
  stack: { x: 0.2, base: 1, max: 5 },
  hang: { y: 1.22, out: 0.34, spread: 0.2, shake: 0.03, rate: 3 },
  ready: { side: 0.17, y: 0.98, out: 0.24 },
  palm: 0.03,
  stage: { face: 1.2, upright: 1 },
};

export const FOLD = {
  enter: 1.2,
  loop: 6.4,
  exit: 1.1,
  marks: [0, 0.6, 1.2, 1.8, 2.6, 3.2, 3.8, 4.5, 5.4, 6.4],
};

export const IRON = {
  enter: 2.4,
  loop: 4.4,
  exit: 2.1,
  enterMarks: [0, 0.8, 1.3, 1.9, 2.4],
  exitMarks: [0, 0.5, 1.2, 1.4, 2.1],
  strokes: 2,
  center: 0.06,
  along: 0.12,
  inward: 0.3,
  from: 0.12,
  to: -0.02,
  wobble: 0.04,
  smooth: { x: -0.18, z: 0.08, sweep: 0.03 },
  lift: 0.07,
  look: [0.4, 0.62],
};

const W = BOARD_WORK;

type Geo = { s: Spot; work: { x: number; y: number }; top: number; restX: number; yaw: number; on: (x: number, z: number, up?: number) => Vec3 };

export function boardSide(s: Pick<Spot, "model" | "look">): number {
  const a = s.model(0, 0, 0);
  const b = s.model(1, 0, 0);
  const r = rightOf(s.look);
  return (b[0] - a[0]) * r.x + (b[2] - a[2]) * r.y >= 0 ? 1 : -1;
}

function geo(ctx: Ctx, along = 0, inward = W.inward): Geo {
  const s = spotOf(ctx);
  const p = s.front(along, 0, inward, s.stand, s.look);
  const top = BOARD.top;
  const r = boardSide(s);
  return { s, work: pt(p[0], p[2]), top, restX: boardRestX(s.place.w), yaw: s.place.yaw, on: (x, z, up = 0) => s.model(r * x, top + up, z) };
}

function working(g: Geo, t: number, k = 1): Frame {
  return bow(stand(g.work, g.s.look, t), W.bow * k);
}

function ready(f: Frame, side: "L" | "R"): Vec3 {
  const R = W.ready;
  return local(f, side === "R" ? R.side : -R.side, R.y, R.out);
}

function handOn(f: Frame, side: "L" | "R", p: Vec3, w = 1): Frame {
  return reachTo(f, side, [p[0], p[1] + W.palm, p[2]], w, { elbow: side === "L" ? [1, -0.7, -0.2] : [-1, -0.7, -0.2], wrist: [0.9, 0, 0] });
}

function stepIn(g: Geo, t: number, k: number): Frame {
  const a = stand(g.s.stand, g.s.look, t);
  return stepBetween(a, working(g, t), k);
}

export function foldShown(st: Pick<FxState, "move" | "phase" | "t" | "cycle">): { shirt: [number, number] | null; pile: number; stack: number } {
  if (st.move !== "fold" || st.phase === "idle") return { shirt: null, pile: 0, stack: 0 };
  const P = W.pile;
  const S = W.stack;
  const cycle = st.phase === "loop" ? st.cycle : st.phase === "exit" ? st.cycle + 1 : 0;
  if (st.phase !== "loop") return { shirt: null, pile: Math.max(1, P.n - cycle), stack: S.base + Math.min(cycle, S.max) };
  const m = FOLD.marks;
  const t = st.t;
  const taken = t >= m[1] ? 1 : 0;
  const placed = t >= m[8] ? 1 : 0;
  let shirt: [number, number] | null = null;
  if (t >= m[4] && t < m[7]) {
    const third = 1 / 3;
    const left = smooth(seg(t, [m[4], m[5]]).k);
    const right = smooth(seg(t, [m[5], m[6]]).k);
    const half = smooth(seg(t, [m[6], m[7]]).k);
    shirt = [1 - third * left - third * right, 1 - 0.5 * half];
  }
  return { shirt, pile: Math.max(1, P.n - cycle - taken), stack: S.base + Math.min(cycle + placed, S.max + 1) };
}

function foldLoop(g: Geo, t: number): Frame {
  const m = FOLD.marks;
  const f = working(g, t);
  const P = W.pile;
  const S = W.shirt;
  const H = W.hang;
  const pileTop = g.on(P.x, 0, P.gap * 2);
  const center = g.on(W.center, 0, S.t);
  const rL = ready(f, "L");
  const rR = ready(f, "R");
  const seg9 = seg(t, m);
  const i = seg9.i;
  const k = seg9.k;
  const hangAt = local(f, 0, H.y, H.out);
  const shake = Math.sin(seg(t, [m[2], m[3]]).k * Math.PI * 2 * H.rate) * H.shake * hump(seg(t, [m[2], m[3]]).k, 0, 1);
  const hangL = local(f, -H.spread, H.y + shake, H.out);
  const hangR = local(f, H.spread, H.y + shake, H.out);
  const sx = (S.x / 2) * 0.92;
  const edge = (x: number, z: number) => g.on(W.center + x, z, S.t + 0.01);
  lookTo(f, center, 0.6);
  if (i === 0) {
    handOn(f, "L", mix(rL, [pileTop[0] - 0.05, pileTop[1], pileTop[2]], k, 0.06));
    handOn(f, "R", mix(rR, [pileTop[0] + 0.05, pileTop[1], pileTop[2]], k, 0.06));
    lookTo(f, pileTop, 0.6);
    return f;
  }
  if (i === 1) {
    const mid = mix(pileTop, hangAt, k, 0.05);
    reachTo(f, "L", mix([pileTop[0] - 0.05, pileTop[1] + W.palm, pileTop[2]], hangL, k, 0.05), 1, { elbow: [1, -0.6, -0.2] });
    reachTo(f, "R", mix([pileTop[0] + 0.05, pileTop[1] + W.palm, pileTop[2]], hangR, k, 0.05), 1, { elbow: [-1, -0.6, -0.2] });
    const swap = smooth(clamp01((k - 0.15) / 0.7));
    f.held = [shown("shirt_crumpled", mid, [0, g.yaw - f.heading, 0], 1 - swap), shown("shirt_hang", [mid[0], mid[1] + 0.02, mid[2]], [0, 0, 0], swap)].filter((h) => h.opacity > 0.001);
    return f;
  }
  if (i === 2) {
    reachTo(f, "L", hangL, 1, { elbow: [1, -0.6, -0.2] });
    reachTo(f, "R", hangR, 1, { elbow: [-1, -0.6, -0.2] });
    f.held = [shown("shirt_hang", [hangAt[0], hangAt[1] + shake, hangAt[2]], [0, 0, 0])];
    lookTo(f, hangAt, 0.5);
    return f;
  }
  if (i === 3) {
    const farL = edge(-sx, -S.z / 2 + 0.02);
    const farR = edge(sx, -S.z / 2 + 0.02);
    reachTo(f, "L", mix(hangL, farL, k, 0.05), 1, { elbow: [1, -0.6, -0.2] });
    reachTo(f, "R", mix(hangR, farR, k, 0.05), 1, { elbow: [-1, -0.6, -0.2] });
    const top = mix(hangAt, [center[0], center[1] + S.z, center[2] - S.z / 2], k);
    const fade = 1 - smooth(clamp01((k - 0.5) / 0.5));
    if (fade > 0.001) f.held = [shown("shirt_hang", top, [-1.2 * smooth(k), 0, 0], fade)];
    return f;
  }
  if (i === 4) {
    const from = edge(sx, 0);
    const to = edge(sx / 3, 0);
    handOn(f, "R", mix(from, to, k, 0.08));
    handOn(f, "L", mix(edge(-sx, -S.z / 2 + 0.02), [rL[0], rL[1] - W.palm, rL[2]], smooth(clamp01(k * 2)), 0.03));
    return f;
  }
  if (i === 5) {
    const from = edge(-sx, 0);
    const to = edge(-sx / 3 + (S.x / 3) * 0.5, 0);
    handOn(f, "L", mix(from, to, k, 0.08));
    handOn(f, "R", mix(edge(sx / 3, 0), [rR[0], rR[1] - W.palm, rR[2]], smooth(clamp01(k * 2)), 0.03));
    return f;
  }
  const narrow = S.x / 6;
  const lx = W.center - narrow + 0.02;
  const rx = W.center + narrow - 0.02;
  if (i === 6) {
    const lift = hump(k, 0, 1) * 0.1;
    const z0 = S.z / 2 - 0.02;
    const z1 = -S.z / 2 + S.z / 2;
    const zl = z0 + (z1 - z0) * smooth(k);
    handOn(f, "L", [g.on(lx, zl)[0], g.on(lx, zl)[1] + lift + S.t, g.on(lx, zl)[2]]);
    handOn(f, "R", [g.on(rx, zl)[0], g.on(rx, zl)[1] + lift + S.t, g.on(rx, zl)[2]]);
    return f;
  }
  const folded = g.on(W.center, -S.z / 4, S.t);
  const stackTop = g.on(W.stack.x, 0, LINEN.folded.h * W.stack.base);
  if (i === 7) {
    const at = mix(folded, stackTop, k, 0.08);
    handOn(f, "L", [at[0] - 0.08, at[1] + LINEN.folded.h * 0.5, at[2]]);
    handOn(f, "R", [at[0] + 0.08, at[1] + LINEN.folded.h * 0.5, at[2]]);
    f.held = [shown("shirt_folded", [at[0], at[1] + LINEN.folded.h / 2, at[2]], [0, g.yaw - f.heading, 0])];
    return f;
  }
  handOn(f, "L", mix([stackTop[0] - 0.08, stackTop[1] + LINEN.folded.h * 0.5, stackTop[2]], [rL[0], rL[1] - W.palm, rL[2]], k, 0.03));
  handOn(f, "R", mix([stackTop[0] + 0.08, stackTop[1] + LINEN.folded.h * 0.5, stackTop[2]], [rR[0], rR[1] - W.palm, rR[2]], k, 0.03));
  return glance(f, hump(k, 0.15, 1));
}

function readyFrame(g: Geo, t: number, k: number): Frame {
  const f = stepIn(g, t, k);
  const w = smooth(clamp01((k - 0.4) / 0.6));
  handOn(f, "L", [ready(f, "L")[0], ready(f, "L")[1] - W.palm, ready(f, "L")[2]], w);
  handOn(f, "R", [ready(f, "R")[0], ready(f, "R")[1] - W.palm, ready(f, "R")[2]], w);
  return f;
}

function cutHome(g: Geo, t: number): Frame {
  return stand(g.s.stand, g.s.look, t);
}

function foldFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geo(ctx);
  if (phase === "loop") return seamed((u) => foldLoop(g, u), FOLD.marks)(t);
  if (phase === "enter") return blend(readyFrame(g, t, t / FOLD.enter), foldLoop(g, 0), smooth(clamp01((t / FOLD.enter - 0.8) / 0.2)));
  if (info.cut) return cutHome(g, t);
  const k = t / FOLD.exit;
  const f = stepBetween(working(g, t), stand(g.s.stand, g.s.look, t), k);
  const w = 1 - smooth(clamp01(k / 0.6));
  if (w > 0.001) {
    handOn(f, "L", [ready(f, "L")[0], ready(f, "L")[1] - W.palm, ready(f, "L")[2]], w);
    handOn(f, "R", [ready(f, "R")[0], ready(f, "R")[1] - W.palm, ready(f, "R")[2]], w);
  }
  return f;
}

function ironOn(g: Geo, x: number, z: number, up = 0): Vec3 {
  return g.on(x, z, W.shirt.t + up);
}

function ironHeld(g: Geo, f: Frame, at: Vec3, opacity = 1): Frame["held"][number] {
  return shown("iron", at, [0, g.yaw - f.heading, 0], opacity);
}

function ironPalm(g: Geo, f: Frame, at: Vec3): Vec3 {
  const grip = LINEN.iron.grip;
  const turn = g.yaw - f.heading;
  const c = Math.cos(f.heading + turn);
  const s = Math.sin(f.heading + turn);
  return [at[0] + grip[0] * c + grip[2] * s, at[1] + grip[1], at[2] - grip[0] * s + grip[2] * c];
}

function holdIron(g: Geo, f: Frame, at: Vec3, w = 1, opacity = 1): Frame {
  reachTo(f, "R", ironPalm(g, f, at), w, { elbow: [-1, -0.6, -0.3], wrist: [0.9, 0, 0] });
  if (opacity > 0.001) f.held = [ironHeld(g, f, at, opacity)];
  return f;
}

function strokeX(t: number): number {
  const q = (t / IRON.loop) * IRON.strokes;
  const u = q - Math.floor(q);
  const k = u < 0.5 ? smooth(u * 2) : 1 - smooth((u - 0.5) * 2);
  return IRON.from + (IRON.to - IRON.from) * k;
}

function ironLoop(g: Geo, t: number): Frame {
  const f = working(g, t);
  const x = IRON.center + strokeX(t);
  const z = Math.sin((t / IRON.loop) * Math.PI * 2 * IRON.strokes * 0.5) * IRON.wobble;
  const at = ironOn(g, x, z);
  holdIron(g, f, at);
  const sm = IRON.smooth;
  const sweep = Math.sin((t / IRON.loop) * Math.PI * 2 * IRON.strokes) * sm.sweep;
  handOn(f, "L", ironOn(g, IRON.center + sm.x + sweep, sm.z));
  lookTo(f, at, 0.7);
  return glance(f, hump(t / IRON.loop, IRON.look[0], IRON.look[1]));
}

function restAt(g: Geo): Vec3 {
  return g.s.model(g.restX, g.top + FLUSH, 0);
}

function ironEnter(g: Geo, t: number): Frame {
  const m = IRON.enterMarks;
  const { i, k } = seg(t, m);
  const rest = restAt(g);
  const start = ironOn(g, IRON.center + IRON.from, 0);
  if (i === 0) {
    const f = readyFrame(g, t, k);
    return f;
  }
  const f = working(g, t);
  const rL = ready(f, "L");
  if (i === 1) {
    const r = ready(f, "R");
    reachTo(f, "R", mix(r, ironPalm(g, f, rest), k, 0.05), 1, { elbow: [-1, -0.6, -0.3], wrist: [0.9, 0, 0] });
    handOn(f, "L", [rL[0], rL[1] - W.palm, rL[2]]);
    lookTo(f, rest, 0.6);
    return f;
  }
  if (i === 2) {
    holdIron(g, f, mix(rest, start, k, IRON.lift * 1.5));
    handOn(f, "L", mix([rL[0], rL[1] - W.palm, rL[2]], ironOn(g, IRON.center + IRON.smooth.x, IRON.smooth.z), k, 0.04));
    lookTo(f, start, 0.6);
    return f;
  }
  return blend(holdIron(g, handOn(f, "L", ironOn(g, IRON.center + IRON.smooth.x, IRON.smooth.z)), start), ironLoop(g, 0), smooth(k));
}

function ironExit(g: Geo, t: number, info: Info): Frame {
  if (info.cut) return cutHome(g, t);
  const m = IRON.exitMarks;
  const { i, k } = seg(t, m);
  const rest = restAt(g);
  const from = ironOn(g, IRON.center + strokeX(0), 0);
  const f = working(g, t);
  const rL = ready(f, "L");
  if (i === 0) {
    holdIron(g, f, mix(from, [from[0], from[1] + IRON.lift, from[2]], k));
    handOn(f, "L", mix(ironOn(g, IRON.center + IRON.smooth.x, IRON.smooth.z), [rL[0], rL[1] - W.palm, rL[2]], k, 0.03));
    return f;
  }
  if (i === 1) {
    holdIron(g, f, mix([from[0], from[1] + IRON.lift, from[2]], rest, k, IRON.lift));
    handOn(f, "L", [rL[0], rL[1] - W.palm, rL[2]]);
    return f;
  }
  if (i === 2) {
    reachTo(f, "R", mix(ironPalm(g, f, rest), ready(f, "R"), k, 0.04), 1, { elbow: [-1, -0.6, -0.3], wrist: [0.9, 0, 0] });
    handOn(f, "L", [rL[0], rL[1] - W.palm, rL[2]]);
    return f;
  }
  const g2 = stepBetween(working(g, t), stand(g.s.stand, g.s.look, t), k);
  const w = 1 - smooth(k);
  if (w > 0.001) {
    handOn(g2, "L", [ready(g2, "L")[0], ready(g2, "L")[1] - W.palm, ready(g2, "L")[2]], w);
    reachTo(g2, "R", ready(g2, "R"), w, { elbow: [-1, -0.6, -0.3] });
  }
  return g2;
}

function ironFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geo(ctx, IRON.along, IRON.inward);
  if (phase === "loop") return ironLoop(g, t);
  if (phase === "enter") return seamed((u) => ironEnter(g, u), IRON.enterMarks)(t);
  if (info.cut) return ironExit(g, t, info);
  return seamed((u) => ironExit(g, u, info), IRON.exitMarks)(t);
}

export function ironHeldNow(st: Pick<FxState, "move" | "phase" | "t" | "cut" | "k" | "stopped">): boolean {
  if (st.move !== "iron" || st.phase === "idle") return false;
  if (st.phase === "enter") return st.t >= IRON.enterMarks[2];
  if (st.phase === "loop") return true;
  if (st.cut) {
    const was = st.stopped?.phase === "enter" ? st.stopped.t >= IRON.enterMarks[2] : true;
    return was && st.k < 0.6;
  }
  return st.t < IRON.exitMarks[2];
}

export function shirtFlat(st: Pick<FxState, "move" | "phase">): boolean {
  return st.move === "iron" && st.phase !== "idle";
}

export const FLAT = { body: 0.24, sleeve: { len: 0.11, w: 0.085, tilt: 0.55 }, collar: { w: 0.09, d: 0.035, h: 0.004 }, placket: 0.012 };

function flatShirt(parent: THREE.Object3D, cloth: (k: number) => THREE.Material, far: number): THREE.Group {
  const S = W.shirt;
  const F = FLAT;
  const g = new THREE.Group();
  g.name = "fx.board.shirt";
  parent.add(g);
  put(g, G.box(F.body, S.t, S.z), cloth(0), [0, S.t / 2, 0], { name: "fx.board.shirt.body" });
  for (const sx of [-1, 1])
    put(g, G.box(F.sleeve.len, S.t, F.sleeve.w), cloth(0), [sx * (F.body / 2 + F.sleeve.len * 0.4), S.t / 2, far * (S.z / 2 - F.sleeve.w * 0.7)], { rot: [0, sx * far * F.sleeve.tilt, 0], name: "fx.board.shirt.sleeve" });
  put(g, G.box(F.collar.w, S.t + F.collar.h, F.collar.d), cloth(2), [0, (S.t + F.collar.h) / 2, far * (S.z / 2 - F.collar.d / 2)], { name: "fx.board.shirt.collar" });
  put(g, G.box(F.placket, S.t + F.collar.h / 2, S.z - F.collar.d), cloth(1), [0, (S.t + F.collar.h / 2) / 2, -far * F.collar.d / 2], { name: "fx.board.shirt.placket" });
  return g;
}

function boardFx(live: Live) {
  const S = W.shirt;
  const top = BOARD.top;
  const iron = live.part("board.iron");
  const tones = TONES.chores.laundry;
  const cloth = (k: number) => mat(tones[k % tones.length], { rough: 0.95 });
  const s = spot(live.id);
  const r = boardSide(s);
  const far = toLocal(live.place, s.stand.x, s.stand.y)[1] > 0 ? -1 : 1;
  const shirt = flatShirt(live.overlay, cloth, far);
  shirt.position.set(r * W.center, top, 0);
  shirt.visible = false;
  const piles: THREE.Mesh[] = [];
  for (let n = 0; n < W.pile.n; n++) {
    const m = put(live.overlay, G.bev(LINEN.crumpled.r * 2.6, LINEN.crumpled.r, LINEN.crumpled.r * 2), cloth(n + 1), [r * (W.pile.x + (n % 2) * 0.03), top + 0.03 + n * W.pile.gap, (n % 2 ? -1 : 1) * 0.03], { rot: [0, n * 0.6, 0], name: "fx.board.pile" });
    m.visible = false;
    piles.push(m);
  }
  const F = LINEN.folded;
  const stack: THREE.Mesh[] = [];
  for (let n = 0; n < W.stack.base + W.stack.max + 1; n++) {
    const m = put(live.overlay, G.bev(F.w, F.h, F.d, 0.008), cloth(n + 2), [r * W.stack.x, top + F.h / 2 + n * F.h, 0], { name: "fx.board.stack" });
    m.visible = false;
    stack.push(m);
  }
  return (st: FxState) => {
    const fold = foldShown(st);
    const flat = shirtFlat(st);
    const v = fold.shirt ?? (flat ? ([1, 1] as [number, number]) : null);
    shirt.visible = !!v;
    if (v) {
      shirt.scale.set(v[0], 1 + (1 - v[0]) * 3 + (1 - v[1]) * 2, v[1]);
      const c = fold.shirt ? W.center : IRON.center;
      shirt.position.set(r * (c - (S.x * (1 - v[0])) / 2), top, -(S.z * (1 - v[1])) / 2);
    }
    piles.forEach((m, n) => (m.visible = n < fold.pile));
    stack.forEach((m, n) => (m.visible = n < fold.stack));
    if (iron) iron.visible = !ironHeldNow(st);
  };
}

const allow = [{ body: /^hand\./, part: /^board\.(top|pattern|rest|iron(\..*)?)$/ }];

export const BOARD_KITS: Kit[] = [
  {
    kind: "ironing_board",
    moves: [
      { id: "fold", group: "chore", item: "ironing_board", held: "shirt_folded", enter: FOLD.enter, loop: FOLD.loop, exit: FOLD.exit, facing: "pose", ...W.stage, allow, frame: fadeHeld(foldFrame) },
      { id: "iron", group: "chore", item: "ironing_board", held: "iron", enter: IRON.enter, loop: IRON.loop, exit: IRON.exit, facing: "pose", ...W.stage, allow, frame: fadeHeld(ironFrame) },
    ],
    fx: boardFx,
  },
];
