import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { PAINT_HEX } from "../../../items/hobby/rules";
import { BENCH, EASEL, PUZZLE, TRAIN } from "../../../items/hobby/bench";
import { HOBBY_DIMS } from "../../../items/hobby/rules";
import { making } from "../../../hobby/state";
import { leanBody, leanFor } from "../greenhouse/common";
import { show } from "../salon/common";
import { spot } from "../../spots";
import { nudge } from "../../stance";
import { smooth } from "../../sequence";
import { clonePose, type Frame, type Held } from "../../frame";
import { clamp01, held, lerp3, spotOf } from "../kit";
import { standMove, type DeskOpts } from "../review/common";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase, Spot } from "../types";
import { active, builtIn, builtOf, deskHobby, faded, hobbyChair, local, outFade, wave } from "./common";

export const BENCH_MOVES = {
  model: { loop: 20, slot: 5, per: 4, parts: BENCH.parts, reach: 1.2, pick: 1.6, carry: 3.0, place: 3.8, at: 3.4 },
  carve: { loop: 18, stroke: 3, chips: BENCH.chips, cycles: 3, push: [0.4, 1.6] as [number, number], len: 0.05 },
  paint: { loop: 24, cycles: 4, inward: 0.18, inset: 0.05, travel: 0.18, release: 0.25, dips: [[6, 7.6], [18, 19.6]] as [number, number][], brush: 0.17, back: 0.05, span: 0.62, shift: -0.1, palette: [0.22, 1.0, 0.3] as Vec3 },
  train: { loop: 16, inward: 0.2, enter: 2.6, exit: 2.6, pick: [0.48, 0.76] as [number, number], put: [0.45, 0.8] as [number, number], hold: [0, 1.0, 0.36] as Vec3 },
  jigsaw: { loop: 16, slot: 4, per: 4, reach: 1, pick: 1.3, carry: 2.6, place: 3.2, at: 2.9 },
  blocks: { loop: 16, slot: 4, per: 4, reach: 1, pick: 1.3, carry: 2.6, place: 3.2, at: 2.9 },
  lift: 0.06,
  hover: 0.07,
  grip: 0.03,
  brickGrip: 0.042,
  bend: 0.72,
  lean: { base: 0.12, far: 0.65, from: 0.36, span: 0.3, spine: 0.45, head: 0.35 },
};

const DESK: DeskOpts = { workGap: 0.19, extraIn: 1.2, extraOut: 0.9 };

const ELBOW = { L: [0.8, -0.8, -0.2] as Vec3, R: [-0.8, -0.8, -0.2] as Vec3, reachR: [-1, -0.35, -0.15] as Vec3, restL: [1, -0.4, -0.1] as Vec3, wideL: [1, -0.55, -0.05] as Vec3, wideR: [-1, -0.3, 0.12] as Vec3 };

const SEAT_ALLOW = { body: /^(hips|thigh)/, part: /^(chair|stool)\.(cushion|seat)$/ };
const BENCH_ALLOW = [SEAT_ALLOW, { body: /^hand\.[LR]$/, part: /^(bench\.(top|seam)|model\.|tray\.|carve\.)/ }];
const PUZZLE_ALLOW = [SEAT_ALLOW, { body: /^hand\.[LR]$/, part: /^(puzzle\.|board\.|build\.|blocks\.|bin\.)/ }];

function arc(a: Vec3, b: Vec3, k: number, lift: number): Vec3 {
  const q = smooth(clamp01(k));
  const p = lerp3(a, b, q);
  return [p[0], p[1] + lift * Math.sin(Math.PI * q), p[2]];
}

function seg(t: number, a: number, b: number): number {
  return clamp01((t - a) / (b - a));
}

function up(p: Vec3, dy: number): Vec3 {
  return [p[0], p[1] + dy, p[2]];
}

function tipDir(heading: number, rot: Vec3): Vec3 {
  const v = new THREE.Vector3(0, -1, 0).applyEuler(new THREE.Euler(rot[0], heading + rot[1], rot[2], "YXZ"));
  return [v.x, v.y, v.z];
}

function palmFor(tip: Vec3, heading: number, rot: Vec3, len: number): Vec3 {
  const d = tipDir(heading, rot);
  return [tip[0] - d[0] * len, tip[1] - d[1] * len, tip[2] - d[2] * len];
}

function hex(id: string): string {
  return PAINT_HEX[id] ?? "#888888";
}

function shade(c: string, k: number): string {
  const col = new THREE.Color(c);
  return `#${col.lerp(new THREE.Color(k < 0 ? "#1d1e22" : "#fbf8f1"), Math.abs(k)).getHexString()}`;
}

function at(s: Spot, base: Vec3, x: number, y: number, z: number): Vec3 {
  return s.model(base[0] + x, base[1] + y, base[2] + z);
}

function own(m: THREE.Object3D): THREE.MeshStandardMaterial {
  const mesh = m as THREE.Mesh;
  if (!mesh.userData.own) {
    mesh.material = (mesh.material as THREE.Material).clone();
    mesh.userData.own = true;
  }
  return mesh.material as THREE.MeshStandardMaterial;
}

function list(live: Live, prefix: string, n: number): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  for (let k = 0; k < n; k++) {
    const p = live.part(`${prefix}${k}`) as THREE.Mesh | null;
    if (p) out.push(p);
  }
  return out;
}

type Box = { p: Vec3; s: Vec3; c: string };

function sized(m: THREE.Mesh, b: Box, base: Vec3, k = 1): void {
  m.position.set(b.p[0], b.p[1], b.p[2]);
  m.scale.set((b.s[0] / base[0]) * k, (b.s[1] / base[1]) * k, (b.s[2] / base[2]) * k);
  own(m).color.set(b.c);
}

type Slotted = { loop: number; slot: number; per: number; reach: number; pick: number; carry: number; place: number; at: number };

function placedBy(S: Slotted, cycle: number, t: number, total: number): number {
  let n = 0;
  for (let j = 0; j < S.per; j++) if (j * S.slot + S.at <= t) n++;
  return Math.min(total, cycle * S.per + n);
}

function placedOf(S: Slotted, st: FxState, total: number): number {
  if (st.phase === "loop") return placedBy(S, st.cycle, st.t, total);
  if (st.phase === "exit") return st.stopped?.phase === "loop" ? placedBy(S, st.cycle, st.stopped.t, total) : st.stopped ? 0 : Math.min(total, (st.cycle + 1) * S.per);
  return 0;
}

type PickPlace = { hand: Vec3; carrying: boolean; index: number; place: number };

function pickPlace(S: Slotted, t: number, cycle: number, from: Vec3, to: (index: number) => Vec3, rest: Vec3, total: number, lift: number, hov = BENCH_MOVES.hover): PickPlace {
  const j = Math.min(S.per - 1, Math.floor(t / S.slot));
  const lt = t - j * S.slot;
  const index = Math.min(total - 1, cycle * S.per + j);
  const target = up(to(index), hov * 0.3);
  const hover = up(target, hov);
  const above = up(from, hov);
  let hand: Vec3;
  if (lt < S.reach) hand = arc(rest, above, lt / S.reach, lift);
  else if (lt < S.pick) hand = lerp3(above, from, Math.sin(Math.PI * seg(lt, S.reach, S.pick)));
  else if (lt < S.carry) hand = arc(above, hover, seg(lt, S.pick, S.carry), lift);
  else if (lt < S.place) hand = lerp3(hover, target, Math.sin(Math.PI * seg(lt, S.carry, S.place)));
  else hand = arc(hover, rest, seg(lt, S.place, S.slot), lift * 0.5);
  const carrying = lt > (S.reach + S.pick) / 2 && lt < S.at && cycle * S.per + j < total;
  return { hand, carrying, index, place: lt };
}

const MODELS: Record<string, [Vec3, Vec3, number][]> = {
  ship: [[[0, 0.024, 0], [0.22, 0.04, 0.07], 2], [[0, 0.05, 0], [0.2, 0.012, 0.06], 1], [[0.05, 0.07, 0], [0.06, 0.03, 0.045], 1], [[-0.05, 0.13, 0], [0.008, 0.14, 0.008], 3], [[0, 0.115, 0], [0.008, 0.11, 0.008], 3], [[-0.05, 0.13, 0.008], [0.06, 0.08, 0.004], 4], [[0, 0.115, 0.008], [0.05, 0.06, 0.004], 4], [[0.12, 0.034, 0], [0.04, 0.03, 0.05], 0]],
  airplane: [[[0, 0.005, 0], [0.08, 0.01, 0.06], 3], [[0, 0.035, 0], [0.01, 0.05, 0.01], 3], [[0, 0.075, 0], [0.2, 0.035, 0.035], 0], [[0.01, 0.075, 0], [0.06, 0.008, 0.22], 1], [[-0.085, 0.08, 0], [0.03, 0.006, 0.08], 1], [[-0.09, 0.1, 0], [0.03, 0.04, 0.006], 0], [[0.11, 0.075, 0], [0.025, 0.025, 0.025], 3], [[0.04, 0.097, 0], [0.04, 0.015, 0.02], 4]],
  car: [[[0, 0.03, 0], [0.2, 0.02, 0.09], 3], [[0, 0.052, 0], [0.2, 0.025, 0.09], 0], [[-0.01, 0.08, 0], [0.1, 0.03, 0.08], 1], [[0.04, 0.08, 0], [0.004, 0.025, 0.07], 4], [[0.065, 0.018, 0.05], [0.035, 0.035, 0.016], 3], [[0.065, 0.018, -0.05], [0.035, 0.035, 0.016], 3], [[-0.065, 0.018, 0.05], [0.035, 0.035, 0.016], 3], [[-0.065, 0.018, -0.05], [0.035, 0.035, 0.016], 3]],
  castle: [[[0, 0.025, 0], [0.2, 0.05, 0.1], 5], [[-0.1, 0.045, 0], [0.045, 0.09, 0.045], 5], [[0.1, 0.045, 0], [0.045, 0.09, 0.045], 5], [[0, 0.018, 0.052], [0.04, 0.035, 0.006], 3], [[0, 0.09, 0], [0.07, 0.08, 0.06], 5], [[-0.1, 0.105, 0], [0.05, 0.03, 0.05], 0], [[0.1, 0.105, 0], [0.05, 0.03, 0.05], 0], [[0, 0.142, 0], [0.075, 0.025, 0.065], 0]],
  lighthouse: [[[0, 0.0125, 0], [0.1, 0.025, 0.08], 5], [[0, 0.045, 0], [0.05, 0.04, 0.05], 0], [[0, 0.085, 0], [0.046, 0.04, 0.046], 4], [[0, 0.125, 0], [0.042, 0.04, 0.042], 0], [[0, 0.165, 0], [0.038, 0.04, 0.038], 4], [[0, 0.189, 0], [0.065, 0.008, 0.065], 3], [[0, 0.208, 0], [0.036, 0.03, 0.036], 6], [[0, 0.23, 0], [0.05, 0.015, 0.05], 3]],
};

function roleColour(role: number, main: string): string {
  return [main, shade(main, 0.35), shade(main, -0.35), "#2d2e33", "#f1ede4", "#c9c4ba", "#f2d77a"][role] ?? main;
}

function modelBoxes(work: string, colour: string): Box[] {
  const main = hex(colour);
  return (MODELS[work] ?? MODELS.ship).map(([p, s, r]) => ({ p: [p[0], p[1] + 0.004, p[2]], s, c: roleColour(r, main) }));
}

function benchRest(s: Spot): Vec3 {
  return at(s, BENCH.model, 0.1, 0.08, 0.0);
}

function reachLean(f: Frame, p: Vec3): void {
  const d = Math.hypot(p[0] - f.x, p[2] - f.y);
  const L = BENCH_MOVES.lean;
  const k = L.base + L.far * smooth(clamp01((d - L.from) / L.span));
  nudge(f.body, "spine", k * L.spine);
  nudge(f.body, "chest", k * (1 - L.spine));
  nudge(f.body, "head", -k * L.head);
}

function steady(f: Frame, p: Vec3): void {
  f.hands.L = { p, w: 1, elbow: ELBOW.L, wrist: [0.2, -0.3, 0.1] };
}

function scaleWork(ctx: Ctx, f: Frame, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const S = BENCH_MOVES.model;
  const m = making("scale_model");
  const boxes = modelBoxes(m?.work ?? "ship", m?.colour ?? "blue");
  const pick = at(s, BENCH.tray, 0, 0.04, 0);
  const pp = pickPlace(S, t, info.cycle, pick, (k) => at(s, BENCH.model, boxes[k].p[0], boxes[k].p[1] + boxes[k].s[1] / 2, boxes[k].p[2]), benchRest(s), S.parts, BENCH_MOVES.lift * 0.5, BENCH_MOVES.hover * 0.6);
  const rot: Vec3 = [-1.15, 0.25, 0];
  f.hands.R = { p: palmFor(pp.hand, f.heading, rot, 0.06), w: 1, elbow: ELBOW.R, wrist: [0.3, 0.3, -0.1] };
  steady(f, at(s, BENCH.model, -0.13, 0.04, 0.08));
  nudge(f.body, "spine", 0.18);
  nudge(f.body, "head", -0.06);
  f.look = { p: lerp3(at(s, BENCH.model, 0, 0.12, -0.04), pp.hand, 0.2), w: 0.85 };
  const h: Held[] = [held("tweezers", "R", 1, { rot })];
  if (pp.carrying) h.push(held("model_part", null, 1, { at: pp.hand, rot: [0, 0, 0], tint: boxes[pp.index].c }));
  f.held = h;
  return f;
}

export const scaleModel: MoveDef = faded(deskHobby("scale_model", "workbench", BENCH_MOVES.model.loop, scaleWork, DESK, {
  held: "tweezers",
  allow: BENCH_ALLOW,
}));

const ANIMALS: Record<string, [Vec3, Vec3][]> = {
  bird: [[[0, 0.025, 0], [0.09, 0.05, 0.05]], [[0.05, 0.065, 0], [0.04, 0.04, 0.04]], [[0.078, 0.062, 0], [0.02, 0.012, 0.012]], [[-0.055, 0.04, 0], [0.04, 0.012, 0.03]]],
  fish: [[[0, 0.03, 0], [0.1, 0.05, 0.03]], [[-0.063, 0.03, 0], [0.03, 0.05, 0.012]], [[0, 0.062, 0], [0.03, 0.016, 0.008]], [[0.052, 0.028, 0], [0.012, 0.016, 0.02]]],
  bear: [[[0, 0.03, 0], [0.08, 0.06, 0.05]], [[0, 0.083, 0], [0.05, 0.045, 0.045]], [[0, 0.112, 0], [0.05, 0.012, 0.012]], [[0, 0.078, 0.029], [0.02, 0.02, 0.014]]],
  owl: [[[0, 0.04, 0], [0.06, 0.08, 0.05]], [[0, 0.1, 0], [0.065, 0.04, 0.052]], [[0, 0.126, 0], [0.05, 0.012, 0.012]], [[0, 0.092, 0.029], [0.01, 0.014, 0.008]]],
  cat: [[[0, 0.0225, 0], [0.1, 0.045, 0.04]], [[0.055, 0.06, 0], [0.045, 0.045, 0.042]], [[0.055, 0.09, 0], [0.012, 0.015, 0.04]], [[-0.056, 0.06, 0], [0.012, 0.07, 0.012]]],
};

const BLANK: Vec3 = [0.11, 0.07, 0.07];

function carveBoxes(work: string, k: number, colour: string): Box[] {
  const c = hex(colour);
  const a = ANIMALS[work] ?? ANIMALS.bird;
  const q = smooth(clamp01(k));
  return a.map(([p, s], i) => {
    if (i === 0) {
      const ps: Vec3 = [0, BLANK[1] / 2, 0];
      return { p: up(lerp3(ps, p, q), 0.004), s: lerp3(BLANK, s, q), c };
    }
    const g = smooth(clamp01((k - 0.25 - i * 0.1) / 0.45));
    return { p: up(p, 0.004), s: [Math.max(0.004, s[0] * g), Math.max(0.004, s[1] * g), Math.max(0.004, s[2] * g)], c: shade(c, -0.08 * i) };
  });
}

function carveWork(ctx: Ctx, f: Frame, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const C = BENCH_MOVES.carve;
  const lt = t % C.stroke;
  const k = builtIn(woodCarving, "loop", t, info, C.cycles);
  const box = carveBoxes(making("wood_carving")?.work ?? "bird", k, "light")[0];
  const topY = box.p[1] + box.s[1] / 2;
  const start = at(s, BENCH.carve, -0.005, topY + 0.006, 0.0);
  const end = at(s, BENCH.carve, C.len, topY - 0.004, 0.0);
  const back = at(s, BENCH.carve, 0.02, topY + 0.05, 0.03);
  let tip: Vec3;
  if (lt < C.push[0]) tip = arc(back, start, lt / C.push[0], 0.01);
  else if (lt < C.push[1]) tip = lerp3(start, end, smooth(seg(lt, C.push[0], C.push[1])));
  else tip = arc(end, back, seg(lt, C.push[1], C.stroke), 0.03);
  const rot: Vec3 = [-1.3, -0.9, 0];
  f.hands.R = { p: palmFor(tip, f.heading, rot, 0.05), w: 1, elbow: ELBOW.R, wrist: [0.2, 0.4, -0.2] };
  steady(f, at(s, BENCH.carve, -box.s[0] / 2 - 0.025, box.p[1] + 0.012, 0.03));
  nudge(f.body, "spine", 0.16);
  nudge(f.body, "head", 0.2);
  nudge(f.body, "chest", 0.01 * wave(t, C.stroke));
  f.look = { p: at(s, BENCH.carve, 0.01, topY, 0), w: 1 };
  f.held = [held("carving_knife", "R", 1, { rot })];
  return f;
}

export const woodCarving: MoveDef = deskHobby("wood_carving", "workbench", BENCH_MOVES.carve.loop, carveWork, DESK, {
  held: "carving_knife",
  allow: BENCH_ALLOW,
});

function workbenchFx(live: Live) {
  const s = spot(live.id);
  const parts = list(live, "model.part.", BENCH.parts);
  const carveParts = list(live, "carve.part.", BENCH.carveParts);
  const chips = list(live, "carve.chip.", BENCH.chips);
  const blank = live.part("carve.blank");
  const chipAt: Vec3[] = chips.map((_, i) => [Math.cos(i * 2.4) * (0.06 + (i % 3) * 0.012), 0, Math.sin(i * 2.4) * 0.06]);
  const base: Vec3 = [0.05, 0.03, 0.05];
  const carveBase: Vec3 = [0.07, 0.05, 0.05];
  return (st: FxState) => {
    hobbyChair(live, st, s, DESK);
    const fade = outFade(st);
    const modelOn = active(st, ["scale_model"]);
    if (modelOn) {
      const m = making("scale_model");
      const boxes = modelBoxes(m?.work ?? "ship", m?.colour ?? "blue");
      const n = placedOf(BENCH_MOVES.model, st, BENCH.parts);
      parts.forEach((p, i) => {
        if (i < n) sized(p, boxes[i], base);
        show(p, i < n, fade);
      });
    } else parts.forEach((p) => show(p, false));
    const carveOn = active(st, ["wood_carving"]);
    if (carveOn) {
      const C = BENCH_MOVES.carve;
      const done = builtOf(woodCarving, st, C.cycles);
      const m = making("wood_carving");
      const boxes = carveBoxes(m?.work ?? "bird", done, m?.colour ?? "light");
      carveParts.forEach((p, i) => {
        sized(p, boxes[i], carveBase);
        show(p, true, fade);
      });
      if (blank) show(blank, st.phase === "exit", 1 - fade);
      const n = Math.round(done * chips.length);
      chips.forEach((c, i) => {
        c.position.set(chipAt[i][0], 0.0055 + i * 0.0006, chipAt[i][2]);
        c.rotation.y = i * 1.3;
        show(c, i < n, fade);
      });
    } else {
      carveParts.forEach((p) => show(p, false));
      chips.forEach((c) => show(c, false));
      if (blank) show(blank, true);
    }
  };
}

type Rect = [number, number, number, number, string];

export function strokes(work: string, colour: string): Rect[] {
  const c = hex(colour);
  const sky = shade("#9cc4e4", 0.2);
  switch (work) {
    case "seascape":
      return [[-0.5, 0, 0.5, 0.5, sky], [-0.5, -0.5, 0.5, 0, shade("#3f6fa8", -0.1)], [0.2, 0.25, 0.32, 0.37, "#f2c14e"], [-0.4, -0.2, 0.1, -0.16, shade("#3f6fa8", 0.35)], [-0.1, -0.35, 0.4, -0.31, shade("#3f6fa8", 0.35)], [-0.25, -0.02, 0.1, 0.03, shade(c, -0.1)], [-0.12, 0.03, -0.1, 0.25, "#3a3a3e"], [-0.1, 0.05, 0.02, 0.22, "#f4f2ee"], [0.25, -0.1, 0.45, -0.06, shade("#3f6fa8", 0.3)]];
    case "still_life":
      return [[-0.5, -0.5, 0.5, 0.5, shade(c, 0.55)], [-0.5, -0.5, 0.5, -0.2, "#8a6a4e"], [-0.12, -0.22, 0.12, 0.12, shade(c, -0.2)], [-0.06, 0.12, 0.06, 0.2, shade(c, -0.35)], [-0.2, 0.2, -0.1, 0.3, "#d9534a"], [-0.05, 0.24, 0.05, 0.34, "#f0d35a"], [0.1, 0.2, 0.2, 0.3, "#d9809b"], [-0.38, -0.22, -0.24, -0.1, "#e0823a"], [0.22, -0.22, 0.36, -0.12, "#c8453c"]];
    case "portrait":
      return [[-0.5, -0.5, 0.5, 0.5, shade(c, 0.45)], [-0.32, -0.5, 0.32, -0.18, shade(c, -0.3)], [-0.16, -0.16, 0.16, 0.24, "#e2b894"], [-0.2, 0.18, 0.2, 0.34, "#4a3426"], [-0.1, 0.0, -0.05, 0.04, "#2d2e33"], [0.05, 0.0, 0.1, 0.04, "#2d2e33"], [-0.05, -0.08, 0.05, -0.06, "#b4594b"]];
    case "abstract":
      return [[-0.5, -0.5, 0.5, 0.5, shade(c, 0.6)], [-0.4, 0.1, 0.1, 0.4, c], [0.0, -0.3, 0.42, 0.05, shade(c, -0.35)], [-0.35, -0.42, -0.05, -0.1, "#e9c548"], [0.15, 0.2, 0.4, 0.42, "#2d2e33"], [-0.1, -0.05, 0.12, 0.12, "#f1ede4"], [0.2, -0.45, 0.35, -0.35, shade(c, 0.3)]];
    case "cityscape":
      return [[-0.5, -0.15, 0.5, 0.5, shade(sky, -0.05)], [-0.5, -0.5, 0.5, -0.15, shade(c, -0.45)], [-0.46, -0.5, -0.3, 0.1, shade(c, -0.2)], [-0.28, -0.5, -0.14, 0.28, shade(c, 0.1)], [-0.12, -0.5, 0.04, -0.02, shade(c, -0.35)], [0.06, -0.5, 0.2, 0.36, shade(c, 0.25)], [0.22, -0.5, 0.36, 0.05, shade(c, -0.1)], [0.38, -0.5, 0.48, 0.18, shade(c, 0.05)], [-0.24, 0.0, -0.18, 0.06, "#f2d77a"], [0.1, 0.1, 0.16, 0.16, "#f2d77a"]];
    default:
      return [[-0.5, -0.05, 0.5, 0.5, sky], [0.18, 0.22, 0.32, 0.36, "#f2c14e"], [-0.5, -0.2, 0.05, 0.15, shade(c, -0.25)], [-0.1, -0.2, 0.5, 0.05, shade(c, 0.1)], [-0.5, -0.5, 0.5, -0.18, shade("#5b9a5f", -0.15)], [-0.35, -0.42, -0.1, -0.32, shade(c, 0.35)], [0.12, -0.38, 0.22, -0.24, "#6e4a30"], [0.08, -0.26, 0.26, -0.1, shade("#5b9a5f", -0.35)]];
  }
}

function paintedSoFar(t: number): number {
  const P = BENCH_MOVES.paint;
  let off = 0;
  for (const [a, b] of P.dips) off += clamp01((t - a) / (b - a)) * (b - a);
  return t - off;
}

function paintTotal(): number {
  const P = BENCH_MOVES.paint;
  return P.cycles * paintedSoFar(P.loop);
}

function paintProgress(cycle: number, t: number): number {
  return clamp01((cycle * paintedSoFar(BENCH_MOVES.paint.loop) + paintedSoFar(t)) / paintTotal());
}

function canvasPoint(s: Spot, u: number, v: number, off = 0): Vec3 {
  const [cw, ch] = EASEL.canvas;
  const lean = EASEL.tilt;
  const xb = u * cw;
  const yb = ch / 2 + v * ch;
  const zb = 0.002 + off;
  return s.model(xb, EASEL.ledge + 0.02 + yb * Math.cos(lean) + zb * Math.sin(lean), 0.06 - yb * Math.sin(lean) + zb * Math.cos(lean));
}

function strokePath(r: Rect, q: number, t: number): [number, number] {
  const [x0, y0, x1, y1] = r;
  const rows = Math.max(1, Math.min(4, Math.round((y1 - y0) / 0.1)));
  const row = Math.min(rows - 1, Math.floor(q * rows));
  const along = clamp01(q * rows - row);
  const dir = row % 2 ? 1 - along : along;
  const inset = BENCH_MOVES.paint.inset;
  return [x0 + inset + (x1 - x0 - 2 * inset) * dir, y0 + inset + (y1 - y0 - 2 * inset) * ((row + 0.5) / rows) + 0.006 * Math.sin(t * 9)];
}

function strokeFrac(p: number, n: number): { j: number; travel: number; paint: number } {
  const x = p * n;
  const j = Math.min(n - 1, Math.floor(x));
  const sub = x - j;
  const T = BENCH_MOVES.paint.travel;
  return { j, travel: clamp01(sub / T), paint: clamp01((sub - T) / (1 - T)) };
}

function brushOn(work: string, colour: string, p: number, t: number): { u: number; v: number; c: string; off: number } {
  const rs = strokes(work, colour);
  const { j, travel, paint } = strokeFrac(p, rs.length);
  const c = rs[j][4];
  if (travel < 1) {
    const [u0, v0] = j > 0 ? strokePath(rs[j - 1], 1, t) : [0, 0];
    const [u1, v1] = strokePath(rs[j], 0, t);
    const q = smooth(travel);
    return { u: u0 + (u1 - u0) * q, v: v0 + (v1 - v0) * q, c, off: 0.05 * Math.sin(Math.PI * q) };
  }
  const [u, v] = strokePath(rs[j], paint, t);
  return { u, v, c, off: 0 };
}

function paintWork(ctx: Ctx, f: Frame, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const P = BENCH_MOVES.paint;
  const m = making("painting");
  const work = m?.work ?? "landscape";
  const colour = m?.colour ?? "blue";
  const prog = paintProgress(info.cycle, t);
  const b = brushOn(work, colour, prog, t);
  let pause = 0;
  for (const [a, e] of P.dips) {
    if (t >= a && t < e) pause = smooth(clamp01(Math.sin(Math.PI * ((t - a) / (e - a))) * 1.6));
  }
  const span = P.span * (1 - pause * 0.3);
  const tip = canvasPoint(s, b.u * span + P.shift, b.v * span - pause * 0.08, 0.004 + b.off + pause * P.back);
  const rot: Vec3 = [-1.45, 0.1, 0];
  const w = 1;
  const target = tip;
  const palette = local(f, P.palette[0], P.palette[1], P.palette[2]);
  const hand = palmFor(target, f.heading, rot, P.brush);
  const lean = leanFor(f, [{ side: "R", p: hand, w }]);
  if (lean > 0) f.body = leanBody(f, lean).body;
  f.hands.R = { p: hand, w, elbow: [-1, 0.2, -0.1], wrist: [0.1, 0.2, -0.1] };
  f.hands.L = { p: palette, w: 1, elbow: [1, -0.6, 0.1], wrist: [0.4, -0.6, 0] };
  nudge(f.body, "chest", 0.02 * wave(t, 6) - 0.06 * pause);
  nudge(f.body, "head", 0, 0.25, -0.12);
  f.look = { p: canvasPoint(s, (b.u * 0.25 - 0.05) * (1 - pause), b.v * 0.3 * (1 - pause)), w: 0.85 };
  f.held = [held("paintbrush", "R", 1, { rot, tint: b.c }), held("palette", "L", 1, { rot: [0.1, 0.4, 0], tint: hex(colour) })];
  return f;
}

const paintBase: MoveDef = standMove("painting", "easel", BENCH_MOVES.paint.loop, BENCH_MOVES.paint.inward, paintWork, { group: "idle_time", held: "paintbrush", enter: 1.4, exit: 1.4 });

function paintFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const f = paintBase.frame(ctx, phase, t, info);
  if (phase !== "exit") return f;
  const st = info.stopped;
  if (info.cut && st?.phase === "enter") return f;
  const lt = st?.phase === "loop" ? st.t : 0;
  const g = paintWork(ctx, { ...f, hands: {}, held: [], body: clonePose(f.body) }, lt, info);
  const k = smooth(clamp01(t / paintBase.exit / BENCH_MOVES.paint.release));
  for (const side of ["L", "R"] as const) {
    const h = g.hands[side];
    if (h) f.hands[side] = { ...h, w: h.w * (1 - k) };
  }
  f.held = g.held.map((h) => ({ ...h, opacity: h.opacity * (1 - k) })).filter((h) => h.opacity > 0.001);
  if (g.look) f.look = { p: g.look.p, w: g.look.w * (1 - k) };
  return f;
}

export const painting: MoveDef = { ...paintBase, frame: paintFrame };

function easelFx(live: Live) {
  const parts = list(live, "easel.paint.", HOBBY_DIMS.easel.strokes);
  const [cw, ch] = EASEL.canvas;
  return (st: FxState) => {
    const on = active(st, ["painting"]);
    if (!on) {
      parts.forEach((p) => show(p, false));
      return;
    }
    const m = making("painting");
    const rs = strokes(m?.work ?? "landscape", m?.colour ?? "blue");
    let prog = 0;
    if (st.phase === "loop") prog = paintProgress(st.cycle, st.t);
    else if (st.phase === "exit") prog = st.stopped?.phase === "loop" ? paintProgress(st.cycle, st.stopped.t) : st.stopped ? 0 : 1;
    const fr = strokeFrac(prog, rs.length);
    const fade = outFade(st);
    parts.forEach((p, i) => {
      const r = rs[i];
      const k = i < fr.j ? 1 : i === fr.j ? fr.paint : 0;
      if (!r || k <= 0.001) {
        show(p, false);
        return;
      }
      const [x0, y0, x1, y1, c] = r;
      const wv = (x1 - x0) * (cw - 0.02);
      const hv = (y1 - y0) * (ch - 0.02);
      p.position.set(((x0 + (x1 - x0) * k * 0.5) * (cw - 0.02)), ((y0 + y1) / 2) * (ch - 0.02), i * 0.0008);
      p.scale.set(Math.max(0.01, (wv * k) / 0.1), hv / 0.06, 1);
      own(p).color.set(c);
      show(p, true, fade);
    });
  };
}

function trainU(phase: Phase | "idle", t: number, k: number, stopped: { phase: Phase; t: number } | null): number {
  const L = BENCH_MOVES.train.loop;
  if (phase === "loop") return t / L;
  if (phase === "exit") {
    const us = stopped?.phase === "loop" ? stopped.t / L : 0;
    if (us <= 0) return 0;
    return us + (1 - us) * (1 - (1 - clamp01(k)) * (1 - clamp01(k)));
  }
  return 0;
}

function holdPoint(f: Frame): Vec3 {
  const H = BENCH_MOVES.train.hold;
  return local(f, H[0], H[1], H[2]);
}

function trainHands(f: Frame, box: Vec3, t: number, rot: Vec3): void {
  const twist = 0.12 * Math.sin((t / 4) * Math.PI * 2);
  const right = local(f, -0.1, 0, 0);
  const left = local(f, 0.1, 0, 0);
  const rx = right[0] - f.x;
  const rz = right[2] - f.y;
  const lx = left[0] - f.x;
  const lz = left[2] - f.y;
  f.hands.R = { p: [box[0] + rx, box[1] + 0.03, box[2] + rz], w: 1, elbow: ELBOW.wideR, wrist: [0.1, twist, 0] };
  f.hands.L = { p: [box[0] + lx, box[1] + 0.035, box[2] + lz], w: 1, elbow: ELBOW.wideL, wrist: [0.1, 0, 0] };
  void rot;
}

function trainLook(s: Spot, u: number): Vec3 {
  const a = TRAIN.carAt(u, 0, s.place.w, s.place.d);
  return s.model(a.x, HOBBY_DIMS.train.h + 0.05, a.z);
}

const CTL_ROT: Vec3 = [0.3, 0, 0];

function trainWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const box = holdPoint(f);
  trainHands(f, box, t, CTL_ROT);
  f.look = { p: trainLook(s, trainU("loop", t, 0, null)), w: 1 };
  f.held = [held("train_controller", null, 1, { at: box, rot: CTL_ROT })];
  nudge(f.body, "head", 0.12);
  return f;
}

const trainBase: MoveDef = standMove("run_model_train", "train_table", BENCH_MOVES.train.loop, BENCH_MOVES.train.inward, (ctx, f, t) => trainWork(ctx, f, t), {
  group: "idle_time",
  held: "train_controller",
  allow: [{ body: /^hand\.[LR]$/, part: /^controller\./ }],
  enter: BENCH_MOVES.train.enter,
  exit: BENCH_MOVES.train.exit,
});

function tableController(s: Spot): Vec3 {
  return s.model(TRAIN.controller[0], HOBBY_DIMS.train.h + 0.03, s.place.d / 2 - TRAIN.controller[2]);
}

function heldFrac(phase: Phase | "idle", k: number, cut: boolean, stopped: { phase: Phase; t: number } | null): number {
  const T = BENCH_MOVES.train;
  if (phase === "loop") return 1;
  if (phase === "enter") return k >= T.pick[1] ? 1 : 0;
  if (phase === "exit") {
    if (cut) return stopped && stopped.phase === "enter" && stopped.t / T.enter < T.pick[1] ? 0 : 1;
    return k < T.put[0] ? 1 : 0;
  }
  return 0;
}

function trainFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const f = trainBase.frame(ctx, phase, t, info);
  if (phase === "loop") return f;
  const s = spotOf(ctx);
  const T = BENCH_MOVES.train;
  const table = tableController(s);
  const box = holdPoint(f);
  if (phase === "enter") {
    const k = t / T.enter;
    const reach = smooth(seg(k, T.pick[0], T.pick[1]));
    const lift = smooth(seg(k, T.pick[1], 1));
    const p = k < T.pick[1] ? table : lerp3(table, box, lift);
    nudge(f.body, "spine", BENCH_MOVES.bend * Math.sin(Math.PI * seg(k, T.pick[0] - 0.12, 1)));
    if (k > T.pick[0]) {
      const hand = { ...f };
      trainHands(hand, p, 0, CTL_ROT);
      for (const side of ["L", "R"] as const) {
        const h = hand.hands[side]!;
        f.hands[side] = { ...h, w: k < T.pick[1] ? reach : 1 };
      }
    } else {
      delete f.hands.L;
      delete f.hands.R;
    }
    f.held = k >= T.pick[1] ? [held("train_controller", null, 1, { at: p, rot: CTL_ROT })] : [];
    f.look = { p: lerp3(table, trainLook(s, 0), lift), w: smooth(seg(k, T.pick[0], 1)) };
    return f;
  }
  const k = t / T.exit;
  if (info.cut) return f;
  const down = smooth(seg(k, 0, T.put[0]));
  const away = smooth(seg(k, T.put[0], T.put[1]));
  const p = lerp3(box, table, down);
  nudge(f.body, "spine", BENCH_MOVES.bend * Math.sin(Math.PI * seg(k, 0, T.put[1])));
  const hand = { ...f };
  trainHands(hand, p, 0, CTL_ROT);
  for (const side of ["L", "R"] as const) f.hands[side] = { ...hand.hands[side]!, w: 1 - away };
  f.held = k < T.put[0] ? [held("train_controller", null, 1, { at: p, rot: CTL_ROT })] : [];
  f.look = { p: trainLook(s, trainU("exit", t, k, info.stopped)), w: 1 - away };
  return f;
}

export const modelTrain: MoveDef = faded({ ...trainBase, frame: trainFrame });

function trainFx(live: Live) {
  const cars = list(live, "train.car.", HOBBY_DIMS.train.cars) as THREE.Object3D[];
  const ctl = live.part("train.controller");
  const w = live.place.w;
  const d = live.place.d;
  const place = (u: number) =>
    cars.forEach((c, k) => {
      const a = TRAIN.carAt(u, k, w, d);
      c.position.set(a.x, 0, a.z);
      c.rotation.y = a.yaw - Math.PI / 2;
    });
  return (st: FxState) => {
    const on = active(st, ["run_model_train"]);
    if (!on) {
      place(0);
      if (ctl) show(ctl, true);
      return;
    }
    place(trainU(st.phase, st.t, st.k, st.stopped));
    if (ctl) {
      const h = heldFrac(st.phase, st.phase === "enter" ? st.t / BENCH_MOVES.train.enter : st.k, st.cut, st.stopped);
      const back = st.phase === "exit" && st.cut && h > 0 ? smooth(clamp01(st.k / 0.8)) : 0;
      show(ctl, h < 0.5 || back > 0.01, h < 0.5 ? 1 : back);
    }
  };
}

const P = HOBBY_DIMS.puzzle;
const PIECES = P.cols * P.rows;
const ORDER: number[] = (() => {
  const edge: number[] = [];
  const inner: number[] = [];
  for (let k = 0; k < PIECES; k++) {
    const i = k % P.cols;
    const j = Math.floor(k / P.cols);
    (i === 0 || j === 0 || i === P.cols - 1 || j === P.rows - 1 ? edge : inner).push(k);
  }
  return [...edge, ...inner];
})();

export function pieceColour(work: string, colour: string, i: number, j: number): string {
  const c = hex(colour);
  const u = (i + 0.5) / P.cols;
  const v = 1 - (j + 0.5) / P.rows;
  const sky = shade("#9cc4e4", 0.15);
  switch (work) {
    case "harbour":
      return v > 0.55 ? sky : v > 0.35 ? shade(c, (i % 3) * 0.2 - 0.2) : shade("#3f6fa8", (i + j) % 2 ? -0.1 : 0.15);
    case "flowers":
      return (i * 7 + j * 3) % 4 === 0 ? ["#d9534a", "#f0d35a", "#d9809b"][(i + j) % 3] : shade("#5b9a5f", ((i + j) % 2) * 0.15 - 0.1);
    case "space":
      return u > 0.55 && u < 0.85 && v > 0.4 && v < 0.75 ? shade(c, 0) : (i * 5 + j) % 6 === 0 ? "#f4f2ee" : "#1b2340";
    case "city":
      return v > 0.6 ? sky : shade(c, ((i * 3 + j) % 4) * 0.15 - 0.3);
    default:
      return v > 0.75 ? sky : v > 0.5 ? (Math.abs(u - 0.35) < 0.18 || Math.abs(u - 0.75) < 0.12 ? "#f4f2ee" : shade(c, -0.1)) : shade("#5b9a5f", v > 0.25 ? 0 : -0.15);
  }
}

function pieceAt(s: Spot, k: number): Vec3 {
  const [bw, bd] = PUZZLE.size;
  const i = k % P.cols;
  const j = Math.floor(k / P.cols);
  return at(s, PUZZLE.board, -bw / 2 + (i + 0.5) * (bw / P.cols), 0.012, -bd / 2 + (j + 0.5) * (bd / P.rows));
}

function puzzleRest(s: Spot): Vec3 {
  return at(s, PUZZLE.board, 0.24, 0.12, 0.1);
}

function jigsawWork(ctx: Ctx, f: Frame, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const S = BENCH_MOVES.jigsaw;
  const m = making("jigsaw");
  const from = at(s, PUZZLE.loose, 0, 0.075, 0);
  const pp = pickPlace(S, t, info.cycle, from, (k) => up(pieceAt(s, ORDER[k]), BENCH_MOVES.grip - BENCH_MOVES.hover * 0.3), puzzleRest(s), PIECES, BENCH_MOVES.lift);
  f.hands.R = { p: pp.hand, w: 1, elbow: ELBOW.reachR, wrist: [0.5, 0.2, -0.1] };
  steady(f, at(s, PUZZLE.board, -PUZZLE.size[0] / 2 - 0.05, 0.035, 0.08));
  reachLean(f, pp.hand);
  f.look = { p: lerp3(at(s, PUZZLE.board, 0, 0.1, -0.04), pp.hand, 0.25), w: 0.85 };
  const slot = ORDER[pp.index];
  const tint = pieceColour(m?.work ?? "mountains", m?.colour ?? "blue", slot % P.cols, Math.floor(slot / P.cols));
  f.held = pp.carrying ? [held("jigsaw_piece", null, 1, { at: up(pp.hand, -BENCH_MOVES.grip), rot: [0, 0, 0], tint })] : [];
  return f;
}

export const jigsaw: MoveDef = faded(deskHobby("jigsaw", "puzzle_table", BENCH_MOVES.jigsaw.loop, jigsawWork, DESK, { held: null, allow: PUZZLE_ALLOW }));

const BRICK = 0.032;

function brickLayout(work: string, colour: string): Box[] {
  const c = hex(colour);
  const white = "#f2efe8";
  const red = "#c8443c";
  const grey = "#8d9196";
  const out: Box[] = [];
  const add = (x: number, row: number, z: number, turned: boolean, col: string) => out.push({ p: [x, 0.006 + BRICK / 2 + row * BRICK, z], s: turned ? [BRICK, BRICK, 2 * BRICK] : [2 * BRICK, BRICK, BRICK], c: col });
  if (work === "tower") for (let r = 0; r < 7; r++) for (const o of [-0.5, 0.5]) add(r % 2 ? o * BRICK : 0, r, r % 2 ? 0 : o * BRICK, r % 2 === 1, r % 2 ? white : c);
  else if (work === "bridge") {
    for (let r = 0; r < 4; r++) for (const x of [-2, 2]) add(x * BRICK, r, 0, false, c);
    for (const x of [-2, 0, 2]) add(x * BRICK, 4, 0, false, white);
    for (const x of [-2, 0, 2]) add(x * BRICK, 5, 0, false, c);
  } else if (work === "robot") {
    for (let r = 0; r < 2; r++) for (const x of [-0.5, 0.5]) add(x * BRICK, r, 0, true, grey);
    for (let r = 2; r < 5; r++) for (const x of [-1, 1]) add(x * BRICK, r, 0, false, c);
    for (const x of [-3, 3]) add(x * BRICK, 4, 0, true, grey);
    for (const x of [-0.5, 0.5]) add(x * BRICK, 5, 0, true, white);
  } else if (work === "rocket") {
    for (const x of [-1.5, 1.5]) add(x * BRICK, 0, 0, true, red);
    for (let r = 1; r < 6; r++) for (const x of [-0.5, 0.5]) add(0, r, x * BRICK, false, r % 2 ? white : c);
    add(0, 6, 0, false, red);
    add(0, 7, 0, true, red);
  } else {
    const rows = [3, 3, 3, 2, 2, 1];
    rows.forEach((n, r) => {
      for (let i = 0; i < n; i++) add((i - (n - 1) / 2) * 2 * BRICK + (r < 3 && r % 2 ? BRICK * 0.5 : 0), r, 0, false, r < 3 ? (r === 1 ? white : c) : red);
    });
  }
  return out.slice(0, P.bricks);
}

function blocksWork(ctx: Ctx, f: Frame, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const S = BENCH_MOVES.blocks;
  const m = making("block_building");
  const layout = brickLayout(m?.work ?? "house", m?.colour ?? "blue");
  const from = at(s, PUZZLE.bin, 0, 0.09, 0);
  const pp = pickPlace(S, t, info.cycle, from, (k) => at(s, PUZZLE.build, layout[k].p[0], layout[k].p[1] + BENCH_MOVES.brickGrip - BENCH_MOVES.hover * 0.3, layout[k].p[2]), at(s, PUZZLE.build, 0.0, 0.18, 0.1), layout.length, BENCH_MOVES.lift + 0.03);
  f.hands.R = { p: pp.hand, w: 1, elbow: ELBOW.reachR, wrist: [0.5, 0.2, -0.1] };
  f.hands.L = { p: at(s, PUZZLE.board, -0.12, 0.05, 0.07), w: 1, elbow: ELBOW.restL, wrist: [0.3, -0.3, 0.1] };
  reachLean(f, pp.hand);
  f.look = { p: lerp3(at(s, PUZZLE.build, -0.06, 0.12, -0.04), pp.hand, 0.25), w: 0.85 };
  const b = layout[pp.index];
  f.held = pp.carrying && b ? [held("brick", null, 1, { at: up(pp.hand, -BENCH_MOVES.brickGrip), rot: [0, b.s[2] > b.s[0] ? Math.PI / 2 : 0, 0], tint: b.c })] : [];
  return f;
}

export const blockBuilding: MoveDef = faded(deskHobby("block_building", "puzzle_table", BENCH_MOVES.blocks.loop, blocksWork, DESK, { held: null, allow: PUZZLE_ALLOW }));

function puzzleFx(live: Live) {
  const s = spot(live.id);
  const pieces = list(live, "puzzle.piece.", PIECES);
  const loose = list(live, "puzzle.loose.", PUZZLE.loosePieces);
  const bricks = list(live, "blocks.brick.", P.bricks);
  const brickBase: Vec3 = [0.064, 0.032, 0.032];
  return (st: FxState) => {
    hobbyChair(live, st, s, DESK);
    const fade = outFade(st);
    if (active(st, ["jigsaw"])) {
      const m = making("jigsaw");
      const n = placedOf(BENCH_MOVES.jigsaw, st, PIECES);
      const placed = new Set(ORDER.slice(0, n));
      pieces.forEach((p, k) => {
        if (placed.has(k)) own(p).color.set(pieceColour(m?.work ?? "mountains", m?.colour ?? "blue", k % P.cols, Math.floor(k / P.cols)));
        show(p, placed.has(k), fade);
      });
      const left = Math.ceil(loose.length * (1 - n / PIECES));
      loose.forEach((l, k) => show(l, k < left || (st.phase === "exit" && k >= left), k < left ? 1 : 1 - fade));
    } else {
      pieces.forEach((p) => show(p, false));
      loose.forEach((l) => show(l, true));
    }
    if (active(st, ["block_building"])) {
      const m = making("block_building");
      const layout = brickLayout(m?.work ?? "house", m?.colour ?? "blue");
      const n = placedOf(BENCH_MOVES.blocks, st, layout.length);
      bricks.forEach((b, k) => {
        if (k < n && layout[k]) sized(b, layout[k], brickBase);
        show(b, k < n && !!layout[k], fade);
      });
    } else bricks.forEach((b) => show(b, false));
  };
}

export const BENCH_KITS: Kit[] = [
  { kind: "workbench", face: 1, moves: [scaleModel, woodCarving], fx: workbenchFx },
  { kind: "easel", face: 1.6, open: 1, moves: [painting], fx: easelFx },
  { kind: "train_table", face: 1.3, moves: [modelTrain], fx: trainFx },
  { kind: "puzzle_table", face: 2, open: 1, moves: [jigsaw, blockBuilding], fx: puzzleFx },
];
