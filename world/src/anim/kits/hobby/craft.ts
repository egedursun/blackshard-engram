import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { CRAFT, CRAFT_WORK } from "../../../items/hobby/craft";
import { PAINT_HEX } from "../../../items/hobby/rules";
import { making } from "../../../hobby/state";
import { spot } from "../../spots";
import { toRoot, toWorld, type Frame, type Held } from "../../frame";
import { nudge } from "../../stance";
import { smooth } from "../../sequence";
import { clamp01, spotOf, vec, type Keyed } from "../kit";
import { show } from "../salon/common";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase, Spot } from "../types";
import { active, builtIn, faded, hobbyChair, outFade, wave } from "./common";
import { deskMove, type DeskOpts, type Work } from "../review/common";

export const CRAFT_MOVES = {
  knitting: { loop: 9.6, stitch: 1.2, rows: [2, 8] as [number, number] },
  sewing: { loop: 12, stitch: 2 },
  jewellery: { loop: 12, places: [4.6, 10.4] },
  calligraphy: { loop: 14, stroke: 1.6, strokes: 6, dip: [10.2, 12.8] as [number, number] },
  origami: { loop: 12, place: 11.0 },
  palm: 0.06,
  brushBelow: 0.085,
  row: 0.017,
  lean: 0.16,
  hover: 0.12,
  desk: { workGap: 0.24, extraIn: 2.0, extraOut: 0.9 } as DeskOpts,
  flat: [0.12, 0, -0.1] as Vec3,
};

const FLAT_L = CRAFT_MOVES.flat;

const IDS = ["knitting", "sewing", "jewellery", "calligraphy", "origami"];

function hex(hobby: string): string {
  return PAINT_HEX[making(hobby)?.colour ?? ""] ?? "#c8453c";
}

function surf(s: Spot, p: Vec3, up = CRAFT_MOVES.palm): Vec3 {
  const w = s.model(p[0], p[1], p[2]);
  return [w[0], p[1] + up, w[2]];
}

function rootOf(f: Frame, p: Vec3): Vec3 {
  return toRoot(f, p);
}

function lp(f: Frame, keys: Keyed<Vec3>, t: number): Vec3 {
  return toWorld(f, vec(t, keys));
}

function settle(f: Frame, t: number, lean = CRAFT_MOVES.lean): void {
  nudge(f.body, "spine", lean);
  nudge(f.body, "chest", 0.03 + 0.01 * wave(t, 4.8));
  nudge(f.body, "head", 0.18);
}

function knitWork(f: Frame, t: number, info: Info, phase: Phase): Frame {
  const K = CRAFT_MOVES.knitting;
  settle(f, t, 0.04);
  const u = t / K.stitch - Math.floor(t / K.stitch);
  const dip = Math.sin(u * Math.PI);
  const wrap = Math.sin(u * Math.PI * 2);
  const L: Vec3 = [0.085, 0.94 + 0.004 * wave(t, K.stitch), 0.3];
  const R: Vec3 = [-0.09 + 0.03 * dip, 0.94 + 0.012 * wrap, 0.3 + 0.012 * dip];
  f.hands.L = { p: toWorld(f, L), w: 1, elbow: [0.8, -0.8, -0.3], wrist: [0.2, -0.4, -0.3] };
  f.hands.R = { p: toWorld(f, R), w: 1, elbow: [-0.8, -0.8, -0.3], wrist: [0.2, 0.4, 0.3 + 0.3 * wrap] };
  const col = hex("knitting");
  const p = builtIn(knitting, phase, t, info);
  const n = Math.round(K.rows[0] + (K.rows[1] - K.rows[0]) * p);
  const held: Held[] = [
    { kind: "knit_needle", hand: "L", opacity: 1, rot: [0, Math.PI - 0.55, 0.3] },
    { kind: "knit_needle", hand: "R", opacity: 1, rot: [0, 0.55, 0.3] },
  ];
  for (let k = 0; k < n; k++) held.push({ kind: "knit_row", hand: null, opacity: 1, tint: col, at: toWorld(f, [0.035, L[1] - 0.022 - k * CRAFT_MOVES.row, L[2] + 0.012]) });
  f.held = held;
  f.look = { p: toWorld(f, [0.0, 0.9, 0.3]), w: 1 };
  return f;
}

export function stitchesDone(cycle: number, t: number): number {
  const S = CRAFT_MOVES.sewing;
  return Math.min(CRAFT.stitches, cycle * Math.round(S.loop / S.stitch) + Math.floor(t / S.stitch));
}

function sewWork(ctx: Ctx, f: Frame, t: number, info: Info): Frame {
  const S = CRAFT_MOVES.sewing;
  const s = spotOf(ctx);
  settle(f, t);
  const k = Math.min(CRAFT.stitches - 1, stitchesDone(info.cycle, t));
  const at = surf(s, CRAFT_WORK.stitch(k));
  const nx = surf(s, CRAFT_WORK.stitch(Math.min(CRAFT.stitches - 1, k + 1)));
  const u = t / S.stitch - Math.floor(t / S.stitch);
  const base = rootOf(f, at);
  const next = rootOf(f, nx);
  const arc: Keyed<Vec3> = [
    [0, [base[0], base[1] + 0.004, base[2]]],
    [0.25, [base[0], base[1] + 0.004, base[2]]],
    [0.55, [base[0] - 0.06, base[1] + 0.16, base[2] - 0.05]],
    [0.75, [base[0] - 0.04, base[1] + 0.12, base[2] - 0.02]],
    [1, [next[0], next[1] + 0.004, next[2]]],
  ];
  const r = vec(u, arc);
  const lAt = rootOf(f, surf(s, [CRAFT_WORK.cloth()[0] - 0.11, CRAFT_WORK.cloth()[1], CRAFT_WORK.cloth()[2]]));
  f.hands.L = { p: toWorld(f, [lAt[0], lAt[1], lAt[2]]), w: 1, elbow: [0.8, -0.8, -0.2], wrist: FLAT_L };
  f.hands.R = { p: toWorld(f, r), w: 1, elbow: [-0.8, -0.7, -0.2], wrist: [0.5, 0.2, 0.3] };
  f.held = [{ kind: "sew_needle", hand: "R", opacity: 1, rot: [0.9, 0.3, 0], tint: "#efe2c2" }];
  f.look = { p: at, w: 1 };
  return f;
}

export function beadsPlaced(cycle: number, t: number): number {
  const J = CRAFT_MOVES.jewellery;
  return Math.min(CRAFT.beadsOn, cycle * J.places.length + J.places.filter((x) => t >= x).length);
}

function jewelWork(ctx: Ctx, f: Frame, t: number, info: Info): Frame {
  const J = CRAFT_MOVES.jewellery;
  const s = spotOf(ctx);
  settle(f, t, 0.22);
  const dish = rootOf(f, surf(s, [CRAFT.dish[0], CRAFT.dish[1] + 0.022, CRAFT.dish[2]], CRAFT_MOVES.palm));
  const slot = (n: number) => rootOf(f, surf(s, CRAFT_WORK.bead(Math.min(CRAFT.beadsOn - 1, n)), CRAFT_MOVES.palm));
  const home: Vec3 = [-0.1, 0.84, 0.3];
  const a = slot(info.cycle * J.places.length);
  const b = slot(info.cycle * J.places.length + 1);
  const lift = (p: Vec3): Vec3 => [p[0], p[1] + 0.08, p[2]];
  const keys: Keyed<Vec3> = [
    [0, home],
    [1.4, lift(dish)],
    [2.2, dish],
    [3.2, lift(dish)],
    [4.2, lift(a)],
    [4.6, a],
    [5.4, lift(a)],
    [6.4, home],
    [7.2, lift(dish)],
    [8.0, dish],
    [9.0, lift(dish)],
    [10.0, lift(b)],
    [10.4, b],
    [11.0, lift(b)],
    [12, home],
  ];
  f.hands.R = { p: lp(f, keys, t), w: 1, elbow: [-0.8, -0.7, -0.2], wrist: [0.15, 0.1, 0.1] };
  const wireEnd = rootOf(f, surf(s, [CRAFT.work[0] - 0.15, CRAFT.work[1], CRAFT.work[2] + 0.05], CRAFT_MOVES.palm));
  f.hands.L = { p: toWorld(f, wireEnd), w: 1, elbow: [0.8, -0.8, -0.2], wrist: FLAT_L };
  const carry = (t >= 2.2 && t < J.places[0]) || (t >= 8.0 && t < J.places[1]);
  f.held = carry ? [{ kind: "bead", hand: "R", opacity: 1, at: undefined, tint: hex("jewellery") }] : [];
  f.look = { p: toWorld(f, vec(t, keys)), w: 0.8 };
  return f;
}

export function strokesDone(cycle: number, t: number, lead = 0.35): number {
  const C = CRAFT_MOVES.calligraphy;
  const now = Math.min(C.strokes, Math.floor(t / C.stroke + lead));
  return Math.min(CRAFT.strokes.rows * CRAFT.strokes.cols, cycle * C.strokes + (t < C.strokes * C.stroke ? now : C.strokes));
}

function calliWork(ctx: Ctx, f: Frame, t: number, info: Info): Frame {
  const C = CRAFT_MOVES.calligraphy;
  const s = spotOf(ctx);
  settle(f, t, 0.12);
  const done = strokesDone(info.cycle, t, 0);
  const k = Math.min(CRAFT.strokes.rows * CRAFT.strokes.cols - 1, done);
  const above = CRAFT_MOVES.brushBelow + 0.004;
  const st = rootOf(f, surf(s, CRAFT_WORK.stroke(k), above));
  const pot = rootOf(f, surf(s, [CRAFT.ink[0], CRAFT.ink[1] + 0.05, CRAFT.ink[2]], above + 0.015));
  const home = rootOf(f, surf(s, CRAFT_WORK.stroke(0), above + 0.06));
  let r: Vec3;
  if (t < C.strokes * C.stroke) {
    const u = t / C.stroke - Math.floor(t / C.stroke);
    const down: Vec3 = [st[0], st[1] + 0.05 * (1 - smooth(clamp01(u / 0.35))), st[2] - 0.02];
    if (u < 0.35) r = down;
    else if (u < 0.75) {
      const q = smooth((u - 0.35) / 0.4);
      r = [st[0], st[1] + 0.004 * q, st[2] - 0.02 + 0.04 * q];
    } else if (Math.floor(t / C.stroke) === C.strokes - 1) {
      const q = smooth((u - 0.75) / 0.25);
      r = [st[0], st[1] + 0.004 + 0.086 * q, st[2] + 0.02];
    } else {
      const q = smooth((u - 0.75) / 0.25);
      const nx = rootOf(f, surf(s, CRAFT_WORK.stroke(Math.min(k + 1, CRAFT.strokes.rows * CRAFT.strokes.cols - 1)), above));
      r = [st[0] + (nx[0] - st[0]) * q, st[1] + 0.05 * Math.sin(q * Math.PI) + 0.05 * q, st[2] + 0.02 + (nx[2] - 0.02 - st[2] - 0.02) * q];
    }
  } else {
    const lift = (p: Vec3): Vec3 => [p[0], p[1] + 0.08, p[2]];
    const start = t - C.strokes * C.stroke;
    const span = C.loop - C.strokes * C.stroke;
    const first = rootOf(f, surf(s, CRAFT_WORK.stroke(Math.min(done, CRAFT.strokes.rows * CRAFT.strokes.cols - 1) % (CRAFT.strokes.rows * CRAFT.strokes.cols)), above));
    const begin: Vec3 = [first[0], first[1] + 0.05, first[2] - 0.02];
    const last = rootOf(f, surf(s, CRAFT_WORK.stroke(Math.min(CRAFT.strokes.rows * CRAFT.strokes.cols - 1, info.cycle * C.strokes + C.strokes - 1)), above));
    const keys: Keyed<Vec3> = [
      [0, [last[0], last[1] + 0.09, last[2] + 0.02]],
      [span * 0.12, lift(home)],
      [span * 0.3, lift(pot)],
      [span * 0.45, pot],
      [span * 0.6, lift(pot)],
      [span, begin],
    ];
    r = vec(start, keys);
  }
  f.hands.R = { p: toWorld(f, r), w: 1, elbow: [-1, -0.5, -0.2], wrist: [0.9, 0.1, 0.1] };
  const lAt = rootOf(f, surf(s, [CRAFT_WORK.sheet()[0] - CRAFT.sheet[0] / 2 - 0.02, CRAFT_WORK.sheet()[1], CRAFT_WORK.sheet()[2] + 0.06], CRAFT_MOVES.palm));
  f.hands.L = { p: toWorld(f, lAt), w: 1, elbow: [0.8, -0.8, -0.2], wrist: FLAT_L };
  f.held = [{ kind: "calli_brush", hand: "R", opacity: 1, rot: [0, 0, 0] }];
  f.look = { p: surf(s, CRAFT_WORK.stroke(k), 0), w: 0.6 };
  return f;
}

export function foldsPlaced(cycle: number, t: number): number {
  return Math.min(CRAFT.folds, cycle + (t >= CRAFT_MOVES.origami.place ? 1 : 0));
}

function foldWork(ctx: Ctx, f: Frame, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  settle(f, t, 0.06);
  const stack = rootOf(f, surf(s, [CRAFT.papers[0], CRAFT.papers[1] + 0.03, CRAFT.papers[2]], CRAFT_MOVES.palm));
  const slot = rootOf(f, surf(s, CRAFT_WORK.fold(Math.min(CRAFT.folds - 1, info.cycle)), 0.05));
  const lift = (p: Vec3, h = 0.1): Vec3 => [p[0], p[1] + h, p[2]];
  const cl: Vec3 = [0.07, 0.92, 0.340];
  const cr: Vec3 = [-0.07, 0.92, 0.340];
  const mid: Vec3 = [0, 0.93, 0.30];
  const L: Keyed<Vec3> = [
    [0, stack],
    [0.8, lift(stack, 0.06)],
    [2.0, cl],
    [3.0, cl],
    [3.6, [0.05, 0.925, 0.340]],
    [6.4, [0.045, 0.925, 0.340]],
    [7.0, [0.03, 0.93, 0.29]],
    [9.4, [0.03, 0.93, 0.29]],
    [10.0, [0.02, 0.93, 0.340]],
    [10.8, [0.04, 0.9, 0.350]],
    [11.4, lift(stack, 0.08)],
    [12, stack],
  ];
  const R: Keyed<Vec3> = [
    [0, [-0.12, 0.84, 0.380]],
    [1.6, [-0.12, 0.86, 0.360]],
    [2.0, cr],
    [2.6, cr],
    [3.0, [0.0, 0.96, 0.340]],
    [3.4, [0.04, 0.93, 0.345]],
    [4.4, [-0.04, 0.925, 0.340]],
    [6.0, [-0.04, 0.925, 0.340]],
    [6.5, [0.01, 0.94, 0.340]],
    [7.0, [-0.03, 0.93, 0.29]],
    [9.0, [-0.03, 0.93, 0.29]],
    [9.6, [-0.02, 0.95, 0.340]],
    [10.0, [-0.03, 0.93, 0.340]],
    [10.5, lift(slot, 0.06)],
    [11.0, slot],
    [11.5, lift(slot, 0.06)],
    [12, [-0.12, 0.84, 0.380]],
  ];
  f.hands.L = { p: lp(f, L, t), w: 1, elbow: [1, -0.6, -0.3], wrist: [0.15, -0.1, -0.1] };
  f.hands.R = { p: lp(f, R, t), w: 1, elbow: [-1, -0.6, -0.3], wrist: [0.15, 0.1, 0.1] };
  const col = hex("origami");
  const sheetAt = (p: Vec3): Vec3 => toWorld(f, [p[0], p[1] + 0.015, p[2] + 0.02]);
  const held: Held[] = [];
  const tilt: Vec3 = [-0.7, 0, 0];
  if (t >= 0.4 && t < 2.0) held.push({ kind: "fold_square", hand: "L", opacity: 1, tint: col, rot: [-0.3, 0, 0] });
  else if (t >= 2.0 && t < 3.3) held.push({ kind: "fold_square", hand: null, opacity: 1, tint: col, at: sheetAt(mid), rot: tilt });
  else if (t >= 3.3 && t < 6.6) held.push({ kind: "fold_tri", hand: null, opacity: 1, tint: col, at: sheetAt(mid), rot: tilt });
  else if (t >= 6.6 && t < 9.8) held.push({ kind: "fold_kite", hand: null, opacity: 1, tint: col, at: sheetAt(mid), rot: tilt });
  else if (t >= 9.8 && t < 10.3) held.push({ kind: "fold_bird", hand: null, opacity: 1, tint: col, at: sheetAt(mid), rot: tilt });
  else if (t >= 10.3 && t < CRAFT_MOVES.origami.place) held.push({ kind: "fold_bird", hand: "R", opacity: 1, tint: col, rot: [-0.2, 0, 0] });
  f.held = held;
  const lookAt = t < 1.6 ? toWorld(f, stack) : t > 10.3 && t < 11.6 ? toWorld(f, slot) : toWorld(f, mid);
  f.look = { p: lookAt, w: 1 };
  return f;
}

function hover(f: Frame, k: number): Frame {
  const up = CRAFT_MOVES.hover * (1 - smooth(clamp01(k)));
  for (const side of ["L", "R"] as const) {
    const h = f.hands[side];
    if (h) f.hands[side] = { ...h, p: [h.p[0], h.p[1] + up, h.p[2]] };
  }
  return f;
}

function deskHobby(id: string, item: string, loop: number, work: Work, _opts: unknown, extra: Partial<MoveDef>): MoveDef {
  return deskMove(id, item, loop, CRAFT_MOVES.desk, work, { in: (_c, f, k) => hover(f, k), out: (_c, f, k) => hover(f, 1 - k) }, { group: "idle_time", ...extra });
}

const knitting: MoveDef = deskHobby("knitting", "craft_table", CRAFT_MOVES.knitting.loop, (_c, f, t, info) => knitWork(f, t, info, "loop"), undefined, { held: "knit_needle" });
const sewing: MoveDef = deskHobby("sewing", "craft_table", CRAFT_MOVES.sewing.loop, (c, f, t, info) => sewWork(c, f, t, info), undefined, {
  held: "sew_needle",
  allow: [
    { body: /^(hips|thigh)/, part: /^chair\.(cushion|seat)$/ },
    { body: /^hand\.[LR]$/, part: /^craft\.(cloth|mat|stitch)/ },
  ],
});
const jewellery: MoveDef = faded(deskHobby("jewellery", "craft_table", CRAFT_MOVES.jewellery.loop, (c, f, t, info) => jewelWork(c, f, t, info), undefined, {
  held: "bead",
  allow: [
    { body: /^(hips|thigh)/, part: /^chair\.(cushion|seat)$/ },
    { body: /^hand\.[LR]$/, part: /^(craft\.(mat|wire|bead)|dish\.)/ },
  ],
}));
const calligraphy: MoveDef = deskHobby("calligraphy", "craft_table", CRAFT_MOVES.calligraphy.loop, (c, f, t, info) => calliWork(c, f, t, info), undefined, {
  held: "calli_brush",
  allow: [
    { body: /^(hips|thigh)/, part: /^chair\.(cushion|seat)$/ },
    { body: /^hand\.[LR]$/, part: /^craft\.(mat|sheet|stroke)/ },
  ],
});
const origami: MoveDef = faded(deskHobby("origami", "craft_table", CRAFT_MOVES.origami.loop, (c, f, t, info) => foldWork(c, f, t, info), undefined, {
  held: "fold_square",
  allow: [
    { body: /^(hips|thigh)/, part: /^chair\.(cushion|seat)$/ },
    { body: /^hand\.[LR]$/, part: /^(craft\.(mat|fold)|papers\.|fold\.)/ },
  ],
}));

function partsOf(live: Live, prefix: string, n: number): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  for (let k = 0; k < n; k++) {
    const p = live.part(`${prefix}${k}`);
    if (p) out.push(p);
  }
  return out;
}

function tintable(objs: (THREE.Object3D | null)[], base: string): THREE.MeshStandardMaterial[] {
  const out = new Set<THREE.MeshStandardMaterial>();
  const want = new THREE.Color(base);
  for (const o of objs)
    o?.traverse((c) => {
      const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m && (c as THREE.Mesh).isMesh && m.color && m.color.equals(want)) out.add(m);
    });
  return [...out];
}

function stopT(st: FxState): { cycle: number; t: number } {
  if (st.phase === "loop") return { cycle: st.cycle, t: st.t };
  if (st.phase === "exit" && st.stopped?.phase === "loop") return { cycle: st.cycle, t: st.stopped.t };
  if (st.phase === "exit" && (!st.stopped || st.stopped.phase === "exit")) return { cycle: st.cycle + 1, t: 0 };
  return { cycle: 0, t: 0 };
}

export function craftFx(live: Live) {
  const s = spot(live.id);
  const sheet = live.part("craft.sheet");
  const strokes = partsOf(live, "craft.stroke.", CRAFT.strokes.rows * CRAFT.strokes.cols);
  const cloth = live.part("craft.cloth");
  const stitches = partsOf(live, "craft.stitch.", CRAFT.stitches);
  const wire = live.part("craft.wire");
  const beads = partsOf(live, "craft.bead.", CRAFT.beadsOn);
  const folds = partsOf(live, "craft.fold.", CRAFT.folds);
  const work = tintable([cloth, ...beads, ...folds], CRAFT.tint.work);
  const accent = tintable([...stitches, ...beads, ...folds], CRAFT.tint.accent);
  const all = [sheet, ...strokes, cloth, ...stitches, wire, ...beads, ...folds].filter((x): x is THREE.Object3D => !!x);
  let shownFor = "";
  return (st: FxState) => {
    hobbyChair(live, st, s);
    const on = active(st, IDS) && (st.phase !== "enter" || st.k > 0.85);
    if (!on) {
      if (shownFor) for (const o of all) o.visible = false;
      shownFor = "";
      return;
    }
    const id = st.move!;
    const fade = outFade(st);
    const colour = PAINT_HEX[making(id)?.colour ?? ""] ?? "#c8453c";
    for (const m of work) m.color.set(colour);
    for (const m of accent) m.color.set(id === "origami" ? new THREE.Color(colour).lerp(new THREE.Color("#ffffff"), 0.35) : id === "jewellery" ? "#3f8f8a" : "#efe2c2");
    shownFor = id;
    for (const o of all) o.visible = false;
    const { cycle, t } = stopT(st);
    if (id === "sewing") {
      const n = st.phase === "enter" ? 0 : stitchesDone(cycle, t);
      if (cloth) show(cloth, true, fade);
      stitches.forEach((m, k) => show(m, k < n, fade));
    } else if (id === "jewellery") {
      const n = st.phase === "enter" ? 0 : beadsPlaced(cycle, t);
      if (wire) show(wire, true, fade);
      beads.forEach((m, k) => show(m, k < n, fade));
    } else if (id === "calligraphy") {
      const n = st.phase === "enter" ? 0 : strokesDone(cycle, t);
      if (sheet) show(sheet, true, fade);
      strokes.forEach((m, k) => show(m, k < n, fade));
    } else if (id === "origami") {
      const n = st.phase === "enter" ? 0 : foldsPlaced(cycle, t);
      folds.forEach((m, k) => show(m, k < n, fade));
    }
  };
}

export const CRAFT_KITS: Kit[] = [{ kind: "craft_table", face: 1, moves: [knitting, sewing, jewellery, calligraphy, origami], fx: craftFx }];
