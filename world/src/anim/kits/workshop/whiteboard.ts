import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fxMat } from "../../../fx/glow";
import { palmWorld } from "../../../fx/held";
import { WHITEBOARD } from "../../../items/command/atolye";
import { forwardOf, rightOf } from "../../../layout";
import type { Frame } from "../../frame";
import { smooth } from "../../sequence";
import { spot } from "../../spots";
import { body, bump, clamp01, held, pathOf, ramp, spotOf, standing, vec, walkAlong, type Keyed } from "../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";
import { along, approachTo, arrow, hinge, ink, penUp, rect, scribble, travel, type Ink, type Seg } from "./common";
import * as Facet from "../../../items/facet";

const CY = (WHITEBOARD.bottom + WHITEBOARD.top) / 2;
const FACE = WHITEBOARD.thick / 2 + 0.003;
const HALF = (WHITEBOARD.top - WHITEBOARD.bottom) / 2;

export const WB = {
  enter: 0.8,
  exit: 0.8,
  gap: 0.28,
  turn: -0.4,
  pivot: 0.18,
  face: 1.5,
  shift: -0.1,
  write: 0.2,
  tip: 0.075,
  lift: 0.035,
  point: 0.12,
  arm: 0.56,
  anchor: [-0.5, 0.5] as [number, number],
  marker: [-Math.PI / 2, 0, 0] as Vec3,
  violet: "#8b6cff",
  cyan: "#22d3ee",
  lavender: "#c4b5fd",
  pink: "#f472b6",
  red: "#ff5f7e",
  amber: "#fbbf24",
  create: { loop: 3.4, look: 0.65, draw: [0.55, 2.8] as [number, number], fade: 0.4 },
  view: { loop: 3.6, look: 0.55, color: "#fbbf24", box: [0.42, 0.28] as [number, number], targets: [[-0.5, CY + 0.24], [0.02, CY + 0.24], [0.02, CY - 0.18], [0.52, CY - 0.18]] as [number, number][] },
  replace: { loop: 3.0, strike: [0.4, 0.95] as [number, number], veil: [0.95, 1.35] as [number, number], write: [1.3, 2.45] as [number, number], old: [0.12, CY + 0.12, 0.22] as [number, number, number], fresh: [-0.14, CY + 0.12] as [number, number] },
  insert: { loop: 3.6, look: 0.55, write: [0.45, 1.35] as [number, number], stick: 1.85, magnet: 2.45, back: 3.1, card: [-0.2, CY + 0.04] as [number, number], press: 0.05, hold: [-0.12, 1.3, 0.3] as Vec3 },
  list: { loop: 3.4, turn: -0.3, look: 0.5, gap: 0.05, elbow: [1, -0.3, -0.5] as Vec3, grab: 0.5, push: [0.55, 0.82] as [number, number], back: [0.82, 1.42] as [number, number], spin: [0.55, 2.2] as [number, number], come: [2.3, 2.9] as [number, number], follow: 0.1, step: 0.32, grip: 0.04, shoulder: [0.18, 1.43, 0] as Vec3, wait: [0.3, 1.32, 0.06] as Vec3, bow: 0.25, variants: 3 },
  export: { loop: 3.6, gap: 0.16, back: [0.15, 0.85] as [number, number], step: 0.36, raise: [0.85, 1.25] as [number, number], flash: 1.4, eject: [1.5, 2.15] as [number, number], lower: [2.3, 2.6] as [number, number], come: [2.55, 3.5] as [number, number], cam: [-0.08, 1.5, 0.26] as Vec3, star: 0.12 },
  restR: [-0.19, 0.92, 0.08] as Vec3,
  restL: [0.19, 0.92, 0.08] as Vec3,
};

function axes(s: Spot) {
  const o = s.model(0, 0, 0);
  const x = s.model(1, 0, 0);
  const z = s.model(0, 0, 1);
  return { o, ax: [x[0] - o[0], x[2] - o[2]] as [number, number], az: [z[0] - o[0], z[2] - o[2]] as [number, number] };
}

export function workSpot(s: Spot, gap = WB.gap, back = 0): { x: number; y: number; heading: number } {
  const f = forwardOf(s.poseLook);
  const { az } = axes(s);
  const n = Math.hypot(az[0], az[1]) || 1;
  return { x: s.pose.x + f.x * gap + (az[0] / n) * back, y: s.pose.y + f.y * gap + (az[1] / n) * back, heading: s.poseLook };
}

export function turned(x: number, y: number, h: number, turn: number, pivot: number): { x: number; y: number; heading: number } {
  const a = rightOf(h);
  const b = rightOf(h + turn);
  return { x: x + pivot * (a.x - b.x), y: y + pivot * (a.y - b.y), heading: h + turn };
}

export function anchorOf(s: Spot): number {
  const w = workSpot(s);
  const { o, ax, az } = axes(s);
  const f = forwardOf(w.heading);
  const dz = f.x * az[0] + f.y * az[1];
  const z0 = (w.x - o[0]) * az[0] + (w.y - o[2]) * az[1];
  const t = Math.abs(dz) > 1e-6 ? (FACE - z0) / dz : 0;
  const px = w.x + f.x * t - o[0];
  const py = w.y + f.y * t - o[2];
  return Math.min(WB.anchor[1], Math.max(WB.anchor[0], px * ax[0] + py * ax[1] + WB.shift));
}

function boardPt(s: Spot, x: number, y: number, off = 0): Vec3 {
  return s.model(x, y, FACE + off);
}

const DRAWN: Seg[] = travel([
  ...rect(-0.12, CY + 0.22, 0.2, 0.13),
  ...arrow(-0.01, CY + 0.22, 0.09, CY + 0.22, 0.03),
  ...rect(0.2, CY + 0.22, 0.2, 0.13),
  ...arrow(-0.12, CY + 0.15, -0.12, CY + 0.06, 0.03),
  ...scribble(-0.19, CY + 0.24, 0.15, 2, 4),
  ...scribble(-0.19, CY + 0.2, 0.11, 2, 7),
  ...scribble(0.13, CY + 0.24, 0.15, 2, 9),
  ...scribble(0.13, CY + 0.2, 0.12, 2, 11),
  ...scribble(-0.2, CY + 0.01, 0.17, 3, 13),
]);
const R0 = WB.replace;
const STRIKE: Seg[] = [[R0.old[0], R0.old[1], R0.old[0] + R0.old[2], R0.old[1]]];
const FRESH: Seg[] = travel([...scribble(R0.fresh[0], R0.fresh[1], 0.26, 4, 17), ...scribble(R0.fresh[0], R0.fresh[1] - 0.04, 0.2, 3, 19)]);
const CARDTEXT: Seg[] = travel(scribble(-0.045, 0.03, 0.1, 3, 23));

function handAt(f: Frame, side: "L" | "R", p: Vec3, extra: Partial<NonNullable<Frame["hands"]["R"]>> = {}): void {
  f.hands[side] = { p, w: 1, elbow: side === "R" ? [-0.8, -1, -0.3] : [0.8, -1, -0.3], wrist: [0.1, 0, 0], ...extra };
}

function restPaths(f: Frame): { L: Vec3; R: Vec3 } {
  return { L: body(f, WB.restL), R: body(f, WB.restR) };
}

function createLoop(s: Spot, f: Frame, t: number): Frame {
  const C = WB.create;
  const a = anchorOf(s);
  const k = clamp01((t - C.draw[0]) / (C.draw[1] - C.draw[0]));
  const [x, y] = along(DRAWN, k);
  const tip = boardPt(s, a + x, y, WB.tip + WB.lift * penUp(DRAWN, k));
  const rest = restPaths(f).R;
  const first = boardPt(s, a + DRAWN[0][0], DRAWN[0][1], WB.tip + 0.03);
  handAt(f, "R", t < C.draw[0] ? vec(t, [[0, rest], [C.draw[0], first]]) : t > C.draw[1] ? vec(t, [[C.draw[1], tip], [C.loop, rest]]) : tip);
  f.held = [held("marker", "R", 1, { rot: WB.marker })];
  hinge(f, WB.write * bump(t, 0, C.loop, C.loop - 0.8));
  f.look = { p: boardPt(s, a + x, y), w: C.look };
  return f;
}

function shoulder(f: Frame, side: "L" | "R"): Vec3 {
  return body(f, [side === "L" ? 0.18 : -0.18, 1.38, 0.02]);
}

function pointAt(f: Frame, side: "L" | "R", target: Vec3): Vec3 {
  const sh = shoulder(f, side);
  const d: Vec3 = [target[0] - sh[0], target[1] - sh[1], target[2] - sh[2]];
  const n = Math.hypot(d[0], d[1], d[2]);
  const k = Math.min(1, WB.arm / Math.max(n, 1e-6));
  return [sh[0] + d[0] * k, sh[1] + d[1] * k, sh[2] + d[2] * k];
}

export function viewIndex(t: number): number {
  const V = WB.view;
  return Math.min(V.targets.length - 1, Math.max(0, Math.floor(t / (V.loop / V.targets.length))));
}

function viewLoop(s: Spot, f: Frame, t: number): Frame {
  const V = WB.view;
  const n = V.targets.length;
  const span = V.loop / n;
  const rest = restPaths(f).R;
  const keys: Keyed<Vec3> = [[0, rest]];
  V.targets.forEach(([x, y], i) => {
    const p = pointAt(f, "R", boardPt(s, x, y, WB.point));
    keys.push([i * span + span * 0.35, p]);
    keys.push([i * span + span * 0.8, p]);
  });
  keys.push([V.loop, rest]);
  handAt(f, "R", vec(t, keys), { wrist: [0.15, 0, 0] });
  f.held = [held("marker", "R", 1, { rot: WB.marker })];
  const [x, y] = V.targets[viewIndex(t)];
  f.look = { p: boardPt(s, x, y), w: V.look };
  return f;
}

function replaceLoop(s: Spot, f: Frame, t: number): Frame {
  const R = WB.replace;
  const a = anchorOf(s);
  const at = (x: number, y: number, off = 0) => boardPt(s, a + x, y, off);
  const rest = restPaths(f).R;
  const sk = clamp01((t - R.strike[0]) / (R.strike[1] - R.strike[0]));
  const wk = clamp01((t - R.write[0]) / (R.write[1] - R.write[0]));
  const [sx, sy] = along(STRIKE, sk);
  const [wx, wy] = along(FRESH, wk);
  const wl = WB.lift * penUp(FRESH, wk);
  let p: Vec3;
  if (t < R.strike[0]) p = vec(t, [[0, rest], [R.strike[0], at(STRIKE[0][0], STRIKE[0][1], WB.tip + 0.02)]]);
  else if (t <= R.strike[1]) p = at(sx, sy, WB.tip);
  else if (t < R.write[0]) p = vec(t, [[R.strike[1], at(sx, sy, WB.tip)], [R.write[0], at(FRESH[0][0], FRESH[0][1], WB.tip)]]);
  else if (t <= R.write[1]) p = at(wx, wy, WB.tip + wl);
  else p = vec(t, [[R.write[1], at(wx, wy, WB.tip)], [R.loop, rest]]);
  handAt(f, "R", p);
  f.held = [held("marker", "R", 1, { rot: WB.marker })];
  hinge(f, WB.write * bump(t, 0, R.loop, R.loop - 0.8));
  f.look = { p: at(t < R.write[0] ? sx : wx, t < R.write[0] ? sy : wy), w: 0.8 };
  return f;
}

function insertLoop(s: Spot, f: Frame, t: number): Frame {
  const I = WB.insert;
  const a = anchorOf(s);
  const rest = restPaths(f);
  const card = body(f, I.hold);
  const onBoard = boardPt(s, a + I.card[0], I.card[1], I.press);
  const magnet = boardPt(s, a + I.card[0] - 0.01, I.card[1] + 0.035, I.press);
  const wk = clamp01((t - I.write[0]) / (I.write[1] - I.write[0]));
  const [cx, cy] = along(CARDTEXT, wk);
  const h = I.hold;
  const writeTip = body(f, [h[0] - cx, h[1] + cy + 0.02, h[2] - 0.05]);
  handAt(f, "R", vec(t, [[0, rest.R], [I.write[0] - 0.1, card], [I.write[1] + 0.1, card], [I.stick, onBoard], [I.stick + 0.25, onBoard], [I.magnet - 0.2, boardPt(s, a + I.card[0], I.card[1] + 0.035, I.press + 0.06)], [I.magnet, magnet], [I.back, rest.R], [I.loop, rest.R]]), { wrist: [0.2, 0, 0] });
  let p: Vec3;
  if (t < I.write[0]) p = vec(t, [[0, rest.L], [I.write[0], body(f, [h[0] - CARDTEXT[0][0], h[1] + CARDTEXT[0][1] + 0.02, h[2] - 0.1])]]);
  else if (t <= I.write[1]) p = writeTip;
  else p = vec(t, [[I.write[1], writeTip], [I.stick, rest.L], [I.loop, rest.L]]);
  handAt(f, "L", p);
  const holdCard = bump(t, I.write[0] - 0.15, I.stick + 0.1, I.stick - I.write[0] - 0.1);
  const rp = f.hands.R!.p;
  f.held = [held("marker", "L", 1, { rot: WB.marker })];
  if (holdCard > 0.001) f.held.push(held("card", null, holdCard, { at: [rp[0], rp[1] - 0.02, rp[2]] }));
  f.look = { p: t < I.write[1] + 0.2 ? card : onBoard, w: I.look };
  return f;
}

export function spin(t: number): number {
  const L = WB.list;
  return smooth(clamp01((t - L.spin[0]) / (L.spin[1] - L.spin[0])));
}

function topRim(s: Spot, x: number, angle: number, off = 0): Vec3 {
  return s.model(x, CY + (HALF + off) * Math.cos(angle), FACE - (HALF + off) * Math.sin(angle) + WB.list.grip);
}

export function listBack(t: number): number {
  const L = WB.list;
  return t < L.come[0] ? ramp(t, L.back[0], L.back[1]) : 1 - ramp(t, L.come[0], L.come[1]);
}

function listSpot(s: Spot, back = 0): { x: number; y: number; heading: number } {
  const w = workSpot(s, WB.list.gap, back);
  return turned(w.x, w.y, w.heading, WB.list.turn, -WB.pivot);
}

function listBase(s: Spot, t: number, back = 0): Frame {
  const L = WB.list;
  const o = s.model(0, 0, 0);
  const z = s.model(0, 0, 1);
  const p = listSpot(s, back);
  const here = { x: p.x, y: p.y };
  const away = { x: here.x + (z[0] - o[0]) * L.step, y: here.y + (z[2] - o[2]) * L.step };
  const h = p.heading;
  if (t > L.back[0] && t < L.back[1]) return walkAlong(pathOf([here, away]), L.step * smooth((t - L.back[0]) / (L.back[1] - L.back[0])), t, h, h, h);
  if (t > L.come[0] && t < L.come[1]) return walkAlong(pathOf([away, here]), L.step * smooth((t - L.come[0]) / (L.come[1] - L.come[0])), t, h, h, h);
  const out = t >= L.back[1] && t <= L.come[0];
  return standing(out ? away.x : here.x, out ? away.y : here.y, h, t);
}

function listLoop(s: Spot, f: Frame, t: number): Frame {
  const L = WB.list;
  const { o, ax } = axes(s);
  const sh = body(f, L.shoulder);
  const x = (sh[0] - o[0]) * ax[0] + (sh[2] - o[2]) * ax[1];
  const rest = restPaths(f);
  hinge(f, L.bow * bump(t, 0, L.push[1] + 0.3, L.push[1] - 0.2));
  const angle = Math.min(Math.PI * spin(t), L.follow);
  const p = t < L.push[0] ? vec(t, [[0, rest.L], [L.grab * 0.9, topRim(s, x, 0, -0.05)], [L.push[0], topRim(s, x, 0)]]) : t < L.push[1] ? topRim(s, x, angle) : vec(t, [[L.push[1], topRim(s, x, L.follow)], [L.push[1] + 0.12, topRim(s, x, L.follow, -0.1)], [L.push[1] + 0.4, body(f, L.wait)], [L.spin[1] - 0.6, body(f, L.wait)], [L.spin[1] - 0.1, rest.L], [L.loop, rest.L]]);
  handAt(f, "L", p, { wrist: [-0.3, 0, 0], elbow: L.elbow });
  f.look = { p: boardPt(s, x, CY + 0.2), w: L.look };
  return f;
}

function exportBase(s: Spot, t: number, by = 0): Frame {
  const E = WB.export;
  const w = workSpot(s, E.gap, by);
  const f = forwardOf(w.heading);
  const p = turned(w.x, w.y, w.heading, WB.turn, WB.pivot);
  const back = { x: p.x - f.x * E.step, y: p.y - f.y * E.step };
  const here = { x: p.x, y: p.y };
  const h = p.heading;
  if (t > E.back[0] && t < E.back[1]) return walkAlong(pathOf([here, back]), E.step * smooth((t - E.back[0]) / (E.back[1] - E.back[0])), t, h, h, h);
  if (t > E.come[0] && t < E.come[1]) return walkAlong(pathOf([back, here]), E.step * smooth((t - E.come[0]) / (E.come[1] - E.come[0])), t, h, h, h);
  const away = t >= E.back[1] && t <= E.come[0];
  return standing(away ? back.x : p.x, away ? back.y : p.y, h, t);
}

function exportLoop(s: Spot, f: Frame, t: number): Frame {
  const E = WB.export;
  const up = bump(t, E.raise[0], E.lower[1], E.lower[0] - E.raise[1]);
  const rest = restPaths(f);
  const camR = body(f, [E.cam[0] - 0.08, E.cam[1], E.cam[2]]);
  const camL = body(f, [E.cam[0] + 0.08, E.cam[1], E.cam[2]]);
  handAt(f, "R", vec(t, [[0, rest.R], [E.raise[0], rest.R], [E.raise[1], camR], [E.lower[0], camR], [E.lower[1], rest.R], [E.loop, rest.R]]), { wrist: [0.4, 0, 0] });
  handAt(f, "L", vec(t, [[0, rest.L], [E.raise[0], rest.L], [E.raise[1], camL], [E.lower[0], camL], [E.lower[1], rest.L], [E.loop, rest.L]]), { wrist: [0.4, 0, 0] });
  const r = f.hands.R!.p;
  const l = f.hands.L!.p;
  const at: Vec3 = [(r[0] + l[0]) / 2, (r[1] + l[1]) / 2, (r[2] + l[2]) / 2];
  f.held = [held("camera", null, 1, { at: [at[0], at[1] - 0.04, at[2]] })];
  const ej = clamp01((t - E.eject[0]) / (E.eject[1] - E.eject[0]));
  if (t > E.eject[0] && t < E.lower[1]) f.held.push(held("photo", null, bump(t, E.eject[0], E.lower[1], E.lower[1] - E.eject[0] - 0.3), { at: [at[0], at[1] + 0.03 + 0.07 * smooth(ej), at[2]] }));
  f.look = { p: up > 0.3 ? s.model(0, CY, FACE) : s.model(anchorOf(s) * 0.5, CY, FACE), w: 0.8 };
  return f;
}

type LoopFn = (s: Spot, f: Frame, t: number) => Frame;

function boardMove(id: string, loop: number, fn: LoopFn, held0: string | null): MoveDef {
  return {
    id,
    group: "tool",
    item: "whiteboard",
    held: held0,
    enter: WB.enter,
    loop,
    exit: WB.exit,
    facing: "item",
    allow: [],
    face: WB.face,
    frame(ctx: Ctx, phase: Phase, t: number, info: Info) {
      const s = spotOf(ctx);
      const back = ctx.back ?? 0;
      const w = workSpot(s, id === "artifact_export.whiteboard" ? WB.export.gap : WB.gap, back);
      const listing = id === "artifact_list.whiteboard";
      const p = listing ? listSpot(s, back) : turned(w.x, w.y, w.heading, WB.turn, id === "artifact_insert.whiteboard" ? 0 : WB.pivot);
      const at = (time: number) => (id === "artifact_export.whiteboard" && phase === "loop" ? exportBase(s, time, back) : listing && phase === "loop" ? listBase(s, time, back) : standing(p.x, p.y, p.heading, time));
      return approachTo(ctx, phase, t, info, { enter: WB.enter, exit: WB.exit }, at, (_c, f, lt) => fn(s, f, lt));
    },
  };
}

export const WHITEBOARD_MOVES: MoveDef[] = [
  boardMove("artifact_create.whiteboard", WB.create.loop, createLoop, "marker"),
  boardMove("artifact_view.whiteboard", WB.view.loop, viewLoop, "marker"),
  boardMove("artifact_str_replace.whiteboard", WB.replace.loop, replaceLoop, "marker"),
  boardMove("artifact_insert.whiteboard", WB.insert.loop, insertLoop, "card"),
  boardMove("artifact_list.whiteboard", WB.list.loop, listLoop, null),
  boardMove("artifact_export.whiteboard", WB.export.loop, exportLoop, "camera"),
];

function page(k: number): Ink {
  const colors = [WB.violet, WB.cyan, WB.lavender];
  return ink([...scribble(-0.6, CY + 0.36, 0.6, 5, 31 + k * 7), ...rect(0.36 - 0.1 * k, CY + 0.12, 0.34, 0.22), ...arrow(-0.18, CY + 0.05, 0.12 - 0.1 * k, CY + 0.1), ...rect(-0.42, CY - 0.06, 0.28, 0.18), ...scribble(-0.6, CY - 0.3, 0.7, 5, 61 + k * 5), ...scribble(0.2, CY - 0.22, 0.4, 3, 71 + k)], colors[k % colors.length], 0.012);
}

function stopped(st: FxState): number | null {
  return st.phase === "exit" && st.stopped && st.stopped.phase === "loop" ? st.stopped.t : null;
}

export function whiteboardFx(live: Live) {
  const a = anchorOf(spot(live.id));
  const pivot = new THREE.Group();
  pivot.name = "fx.board.pivot";
  pivot.position.y = CY;
  const host = live.part("panel.board")?.parent ?? live.model;
  host.add(pivot);
  const spun = ["panel.board", "board.rim", "face."].flatMap((n) => live.parts(n)).filter((o) => o.parent === host);
  for (const o of spun) {
    o.position.y -= CY;
    pivot.add(o);
  }
  const layer = new THREE.Group();
  layer.name = "fx.board.front";
  layer.position.set(0, -CY, FACE + 0.001);
  pivot.add(layer);
  const backLayer = new THREE.Group();
  backLayer.name = "fx.board.back";
  backLayer.rotation.x = Math.PI;
  backLayer.position.set(0, 0, -FACE - 0.001);
  pivot.add(backLayer);
  const backInner = new THREE.Group();
  backInner.position.y = -CY;
  backLayer.add(backInner);
  const drawn = ink(DRAWN, WB.violet, 0.011, 0.002, 0.3);
  drawn.group.position.x = a;
  drawn.group.name = "fx.drawn";
  const strike = ink(STRIKE, WB.red, 0.014, 0.003, 0.5);
  const fresh = ink(FRESH, WB.violet, 0.011, 0.002, 0.3);
  strike.group.name = "fx.strike";
  fresh.group.name = "fx.fresh";
  strike.group.position.x = a;
  fresh.group.position.x = a;
  const R = WB.replace;
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(R.old[2] + 0.04, 0.1), fxMat("#ffffff", 0.2, 0.999));
  veil.name = "fx.veil";
  veil.position.set(a + R.old[0] + R.old[2] / 2, R.old[1] - 0.025, 0.0015);
  const pointers = WB.view.targets.map(([x, y]) => ink(rect(x, y, WB.view.box[0], WB.view.box[1]), WB.view.color, 0.018, 0.003, 0.9));
  pointers.forEach((p) => (p.group.name = "fx.pointer"));
  const card = new THREE.Group();
  card.name = "fx.card";
  const cardFace = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.003), new THREE.MeshStandardMaterial({ color: WB.amber, roughness: 0.8 }));
  cardFace.name = "fx.card.face";
  const cardInk = ink(CARDTEXT, WB.violet, 0.006);
  cardInk.group.position.set(0, -0.03, 0.002);
  const magnet = new THREE.Mesh(Facet.cylinder(0.016, 0.016, 0.014, 16), fxMat(WB.pink, 0.5));
  magnet.rotation.x = Math.PI / 2;
  magnet.position.set(-0.01, 0.035, 0.009);
  magnet.name = "fx.magnet";
  card.add(cardFace, cardInk.group, magnet);
  const I = WB.insert;
  card.position.set(a + I.card[0], I.card[1], 0.003);
  const flash = new THREE.Group();
  flash.name = "fx.flash";
  const flashMat = fxMat("#fff3c4", 3, 0.95);
  const core = new THREE.Mesh(Facet.ball(0.06), flashMat);
  core.name = "fx.flash.core";
  flash.add(core);
  for (let i = 0; i < 8; i++) {
    const ray = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.014, 0.014), flashMat);
    ray.name = "fx.flash.ray";
    ray.rotation.z = (i / 8) * Math.PI;
    flash.add(ray);
  }
  const brackets = ink([...[-1, 1].flatMap((sx) => [-1, 1].flatMap((sy): Seg[] => [[sx * 0.78, sy * 0.47 + CY, sx * 0.62, sy * 0.47 + CY], [sx * 0.78, sy * 0.47 + CY, sx * 0.78, sy * 0.33 + CY]]))], WB.amber, 0.02, 0.003, 1);
  const tmp = new THREE.Vector3();
  const frame = new THREE.Group();
  frame.name = "fx.board.frame";
  frame.position.z = FACE + 0.002;
  frame.add(brackets.group);
  live.overlay.add(frame);
  layer.add(drawn.group, strike.group, fresh.group, veil, card, ...pointers.map((p) => p.group));
  live.root.add(flash);
  const L = WB.list;
  const fronts = Array.from({ length: L.variants }, (_, k) => page(k));
  const backs = Array.from({ length: L.variants }, (_, k) => page(k));
  for (const pg of [...fronts, ...backs]) pg.group.name = "fx.page";
  for (const pg of fronts) layer.add(pg.group);
  for (const pg of backs) backInner.add(pg.group);
  const statics = spun.filter((o) => o.name.startsWith("face."));
  const staticMats = statics.flatMap((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    return m ? [m] : [];
  });
  const showStatic = (k: number) => {
    for (const o of statics) o.visible = k > 0.01;
    for (const m of staticMats) {
      m.transparent = k < 0.999;
      m.opacity = k;
    }
  };
  const showSide = (pages: Ink[], v: number, k: number) => pages.forEach((pg, i) => pg.show(1, i === v ? k : 0));
  return (st: FxState) => {
    const id = st.move;
    const loop = st.phase === "loop";
    const t = st.t;
    const out = st.phase === "exit" ? 1 - ramp(st.t, 0, WB.exit) : 1;
    const C = WB.create;
    const cs = id === "artifact_create.whiteboard" ? (loop ? t : stopped(st)) : null;
    if (cs !== null) drawn.show(clamp01((cs - C.draw[0]) / (C.draw[1] - C.draw[0])), (1 - ramp(cs, C.loop - C.fade, C.loop + 1e-3)) * (loop ? 1 : out));
    else drawn.show(0, 0);
    const rs = id === "artifact_str_replace.whiteboard" ? (loop ? t : stopped(st)) : null;
    if (rs !== null) {
      const fade = (1 - ramp(rs, R.loop - 0.35, R.loop + 1e-3)) * (loop ? 1 : out);
      strike.show(clamp01((rs - R.strike[0]) / (R.strike[1] - R.strike[0])), fade);
      fresh.show(clamp01((rs - R.write[0]) / (R.write[1] - R.write[0])), fade);
      veil.visible = true;
      (veil.material as THREE.MeshStandardMaterial).opacity = 0.88 * ramp(rs, R.veil[0], R.veil[1]) * fade;
      (veil.material as THREE.MeshStandardMaterial).transparent = true;
    } else {
      strike.show(0, 0);
      fresh.show(0, 0);
      veil.visible = false;
    }
    if (id === "artifact_view.whiteboard" && loop) {
      const V = WB.view;
      const span = V.loop / V.targets.length;
      const i = viewIndex(t);
      pointers.forEach((p, j) => p.show(1, j === i ? bump(t - i * span, span * 0.2, span * 0.95, span * 0.4) : 0));
    } else pointers.forEach((p) => p.show(0, 0));
    const ins = id === "artifact_insert.whiteboard" ? (loop ? t : stopped(st)) : null;
    if (ins !== null) {
      card.visible = ins > I.stick - 0.05;
      const k = (1 - ramp(ins, I.loop - 0.3, I.loop + 1e-3)) * (loop ? 1 : out);
      card.visible = card.visible && k > 0.01;
      card.scale.setScalar(Math.max(0.01, k));
      cardInk.show(1);
      magnet.visible = ins > I.magnet;
    } else card.visible = false;
    const E = WB.export;
    if (id === "artifact_export.whiteboard" && loop) {
      const k = bump(t, E.flash - 0.03, E.flash + 0.4, 0.06);
      brackets.show(1, bump(t, E.flash - 0.05, E.flash + 0.9, 0.5));
      flash.visible = k > 0.01 && !!st.actor;
      if (st.actor) {
        const c = palmWorld(st.actor, "L").add(palmWorld(st.actor, "R")).multiplyScalar(0.5);
        const fwd = tmp.set(Math.sin(st.actor.heading), 0, Math.cos(st.actor.heading));
        flash.position.copy(c).addScaledVector(fwd, E.star).add(new THREE.Vector3(0, 0.05, 0));
        flash.lookAt(c.clone().addScaledVector(fwd, -1));
      }
      flash.scale.setScalar(0.4 + 1.2 * k);
      flashMat.opacity = 0.95 * k;
    } else {
      flash.visible = false;
      brackets.show(0, 0);
    }
    const listing = id === "artifact_list.whiteboard" && st.phase !== "idle";
    if (listing && loop) {
      const v = st.cycle % L.variants;
      const next = (st.cycle + 1) % L.variants;
      pivot.rotation.x = -Math.PI * spin(t);
      showStatic(st.cycle === 0 ? 1 : 0);
      showSide(fronts, v, st.cycle === 0 ? 0 : 1);
      showSide(backs, next, 1);
    } else if (listing && st.phase === "exit") {
      const c = st.cycle;
      const a0 = Math.PI * spin(stopped(st) ?? 0);
      const sign = -1;
      const flip = a0 > Math.PI / 2;
      const half = WB.exit * 0.5;
      if (st.t < half) {
        pivot.rotation.x = sign * (a0 + ((flip ? Math.PI : 0) - a0) * ramp(st.t, 0, half));
        showStatic(c === 0 ? 1 : 0);
        showSide(fronts, c % L.variants, c === 0 ? 0 : 1);
        showSide(backs, (c + 1) % L.variants, 1);
      } else {
        const plain = !flip && c === 0;
        const k = ramp(st.t, half, WB.exit);
        pivot.rotation.x = 0;
        showStatic(plain ? 1 : k);
        showSide(fronts, flip ? (c + 1) % L.variants : c % L.variants, plain ? 0 : 1 - k);
        showSide(backs, 0, 0);
      }
    } else {
      pivot.rotation.x = 0;
      showStatic(1);
      showSide(fronts, 0, 0);
      showSide(backs, 0, 0);
    }
  };
}

