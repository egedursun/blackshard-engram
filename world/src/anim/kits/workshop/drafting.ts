import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fxMat } from "../../../fx/glow";
import { DRAFTING } from "../../../items/command/atolye";
import { restHands, type Frame } from "../../frame";
import { smooth } from "../../sequence";
import { nudge } from "../../stance";
import { body, bump, clamp01, held, pathOf, ramp, spotOf, standing, vec, walkAlong, type Keyed } from "../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";
import { along, approach, hinge, turn, ink, penUp, scribble, travel, type Seg } from "./common";
import * as Facet from "../../../items/facet";

const D = DRAFTING;
const SIN = Math.sin(D.tilt);
const COS = Math.cos(D.tilt);

export const DT = {
  enter: 1.2,
  exit: 1.2,
  stool: { aside: 0.62, enter: [0, 0.42] as [number, number], exit: [0.62, 1.0] as [number, number] },
  gap: 0.28,
  turn: 0.6,
  mirror: 0.35,
  west: 0,
  yaw: 0.1,
  tip: 0.07,
  lift: 0.03,
  pencil: [-0.6, 0, 0] as Vec3,
  draw: { loop: 3.6, lean: [0.05, 0.6] as [number, number], strokes: [0.75, 2.3] as [number, number], up: [2.3, 2.75] as [number, number], step: [2.45, 2.85] as [number, number], come: [3.1, 3.55] as [number, number], back: 0.35, bow: 0.68, palm: [-0.42, 0.1] as [number, number] },
  search: { loop: 4.0, reach: 0.7, out: 1.15, lift: [1.45, 2.55] as [number, number], close: 3.05, travel: 0.42, bow: [0.9, 0.35] as [number, number], turn: [0.5, 0.15] as [number, number], grip: 0.07, sheets: 3, gap: 0.14, x: 0.04, crouch: 0.4, back: 0, down: [0.0, 0.6] as [number, number], up: [3.35, 3.95] as [number, number], knee: [0.12, 0.62, 0.04] as Vec3, elbow: [0.6, -1, -0.6] as Vec3, spread: [0.3, 0.25, 0] as Vec3, prep: [-0.22, 0.9, 0.18] as Vec3 },
  list: { loop: 3.4, pile: [0.16, 0.12] as [number, number], spots: [[0.0, 0.27], [-0.14, 0.24], [-0.28, 0.27], [-0.42, 0.24]] as [number, number][], lift: 0.075, first: 0.55, each: 0.62, carry: 0.3, size: 0.2, bow: 0.85 },
  view: { loop: 3.8, lay: [0.4, 0.75] as [number, number], drop: [0.3, 1.1, 0.22] as Vec3, pinR: 1.05, pinL: 1.35, lamp: [1.85, 2.5] as [number, number], text: [2.5, 3.25] as [number, number], swing: -0.4, bow: 0.55, lean: 0.35, twist: 0.35, side: -0.5, step: 0.2, go: [1.5, 1.85] as [number, number], back: [3.2, 3.6] as [number, number], sheet: [-0.05, 0.22, 0.44, 0.3] as [number, number, number, number], pins: [[0.1, 0.08], [-0.16, 0.08]] as [number, number][] },
  lampArm: 0.42,
  shadeGrip: 0.03,
  armGrip: 0.85,
  lampX: -D.postX,
  lampZ: D.postZ,
  drawerZ: D.postZ + 0.31,
  drawerY: 0.63,
};

export function stoolAside(phase: Phase | "idle", k: number): number {
  const S = DT.stool;
  if (phase === "loop") return 1;
  if (phase === "enter") return smooth(clamp01((k - S.enter[0]) / (S.enter[1] - S.enter[0])));
  if (phase === "exit") return 1 - smooth(clamp01((k - S.exit[0]) / (S.exit[1] - S.exit[0])));
  return 0;
}

export function surf(s: Spot, sx: number, u: number, off = 0): Vec3 {
  return s.model(sx, D.frontY + u * SIN + off * COS, D.frontZ - u * COS + off * SIN);
}

const SKETCH: Seg[] = travel([
  [-0.16, 0.13, 0.05, 0.13],
  [0.05, 0.13, -0.05, 0.26],
  [-0.05, 0.26, -0.16, 0.13],
  [0.09, 0.15, 0.13, 0.23],
  [0.13, 0.23, 0.17, 0.15],
  ...scribble(-0.16, 0.09, 0.32, 3, 5),
]);
const PROMPT: Seg[] = travel(scribble(-0.36, 0.04, 0.62, 6, 41));

function rest(f: Frame): { L: Vec3; R: Vec3 } {
  const r = restHands(f);
  return { L: r.L.p, R: r.R.p };
}

function handAt(f: Frame, side: "L" | "R", p: Vec3, wrist: Vec3 = [0.3, 0, 0], w = 1, lift = 0): void {
  const e: Vec3 = side === "R" ? [-0.8, -1, -0.3] : [0.8, -1, -0.3];
  const o: Vec3 = side === "R" ? [-1, 0.08, -0.2] : [1, 0.08, -0.2];
  f.hands[side] = { p, w, elbow: [e[0] + (o[0] - e[0]) * lift, e[1] + (o[1] - e[1]) * lift, e[2] + (o[2] - e[2]) * lift], wrist };
}


function drawLoop(s: Spot, f: Frame, t: number): Frame {
  const W = DT.draw;
  const lean = ramp(t, W.lean[0], W.lean[1]) * (1 - ramp(t, W.up[0], W.up[1]));
  const away = bump(t, W.step[0], W.come[1], W.come[0] - W.step[1]);
  hinge(f, W.bow * lean - W.back * away);
  turn(f, DT.turn * lean);
  f.body.hips = [f.body.hips[0], f.body.hips[1], f.body.hips[2] - 0.05 * away];
  const k = clamp01((t - W.strokes[0]) / (W.strokes[1] - W.strokes[0]));
  const [x, u] = along(SKETCH, k);
  const tip = surf(s, x, u, DT.tip + DT.lift * penUp(SKETCH, k));
  const r = rest(f);
  const p = t < W.strokes[0] ? vec(t, [[0, r.R], [W.strokes[0], surf(s, SKETCH[0][0], SKETCH[0][1], DT.tip + 0.03)]]) : t <= W.strokes[1] ? tip : vec(t, [[W.strokes[1], tip], [W.up[1], r.R], [W.loop, r.R]]);
  handAt(f, "R", p, [0.3, 0, 0]);
  const palm = surf(s, W.palm[0], W.palm[1], 0.05);
  handAt(f, "L", vec(t, [[0, r.L], [W.lean[1], palm], [W.strokes[1], palm], [W.up[1], r.L], [W.loop, r.L]]), [0.6, 0, 0]);
  f.held = [held("pencil", "R", 1, { rot: DT.pencil })];
  f.look = { p: surf(s, t < W.strokes[1] ? x : 0.06, t < W.strokes[1] ? u : 0.2), w: 0.85 };
  return f;
}

function drawer(s: Spot, out: number, up = 0, x = DT.search.x): Vec3 {
  return s.model(x, DT.drawerY + up, DT.drawerZ + DT.search.travel * out + DT.search.grip);
}

export function drawerOut(t: number): number {
  const S = DT.search;
  return smooth(clamp01((t - S.reach) / (S.out - S.reach))) * (1 - smooth(clamp01((t - S.lift[1]) / (S.close - S.lift[1]))));
}

export function cornerLift(t: number, k: number): number {
  const S = DT.search;
  const span = (S.lift[1] - S.lift[0]) / S.sheets;
  const a = S.lift[0] + k * span;
  return bump(t, a, a + span * 1.1, span * 0.25);
}

export const SHEETS = { w: 0.34, d: 0.26, x0: -0.44, dx: 0.12, front: 0.26, y: 0.703, tilt: 0.75, grip: 0.13 };

function sheetCorner(s: Spot, k: number, lift: number): Vec3 {
  const H = SHEETS;
  const a = H.tilt * lift;
  const back = H.front - 0.02 * k - H.d;
  return s.model(H.x0 + H.dx * k + H.grip, H.y + 0.003 * k + H.d * Math.sin(a) + 0.05, back + H.d * Math.cos(a) + DT.search.travel);
}

function searchLoop(s: Spot, f: Frame, t: number): Frame {
  const S = DT.search;
  const down = ramp(t, S.down[0], S.down[1]) * (1 - ramp(t, S.up[0], S.up[1]));
  const out = drawerOut(t);
  hinge(f, down * (S.bow[0] + (S.bow[1] - S.bow[0]) * out));
  turn(f, down * (S.turn[0] + (S.turn[1] - S.turn[0]) * out));
  const low = S.crouch * down;
  f.body.hips = [f.body.hips[0], f.body.hips[1] - low, f.body.hips[2] - S.back * low];
  const [kx, ky, kz] = S.spread;
  if (f.feet.L) f.feet.L = { ...f.feet.L, knee: [0.12 + kx * down, ky * down, 1 + kz] };
  if (f.feet.R) f.feet.R = { ...f.feet.R, knee: [-0.12 - kx * down, ky * down, 1 + kz] };
  const r = rest(f);
  const span = (S.lift[1] - S.lift[0]) / S.sheets;
  const corner = (k: number) => sheetCorner(s, k, cornerLift(t, k));
  let pR: Vec3;
  if (t < S.lift[0]) pR = vec(t, [[0, r.R], [S.reach * 0.35, body(f, S.prep)], [S.reach - 0.14, drawer(s, 0, 0.08)], [S.reach, drawer(s, 0)], [S.out, drawer(s, 1)], [S.out + 0.13, drawer(s, 1, 0.22)], [S.lift[0], corner(0)]]);
  else if (t < S.lift[1]) {
    const i = Math.min(S.sheets - 1, Math.floor((t - S.lift[0]) / span));
    const c = corner(i);
    const n0 = i < S.sheets - 1 ? sheetCorner(s, i + 1, 0) : drawer(s, 1);
    const next: Vec3 = [n0[0], n0[1] + 0.12, n0[2]];
    const loc = (t - S.lift[0]) / span - i;
    pR = loc < 0.42 ? c : vec(loc, [[0.42, c], [1, next]]);
  } else pR = vec(t, [[S.lift[1], drawer(s, 1)], [S.close, drawer(s, 0)], [S.close + 0.25, drawer(s, 0, 0.1)], [S.up[0] + 0.3, r.R], [S.loop, r.R]]);
  handAt(f, "R", pR, [0.4, 0, 0], 1, bump(t, S.reach, S.close + 0.3, S.close - S.out - 0.4));
  const brace = body(f, [S.knee[0], S.knee[1] + S.crouch - low, S.knee[2]]);
  handAt(f, "L", vec(t, [[0, r.L], [S.reach + 0.25, brace], [S.close + 0.2, brace], [S.loop, r.L]]), [0.4, 0, 0]);
  f.hands.L = { ...f.hands.L!, elbow: S.elbow };
  f.look = { p: drawer(s, out, 0.05, 0.05), w: 0.85 };
  return f;
}

export function placed(t: number, i: number): number {
  const L = DT.list;
  const t0 = L.first + i * L.each;
  return smooth(clamp01((t - t0) / L.carry));
}

function listLoop(s: Spot, f: Frame, t: number): Frame {
  const L = DT.list;
  hinge(f, L.bow * bump(t, 0, L.loop, L.loop - 0.8));
  turn(f, -DT.mirror * bump(t, 0, L.loop, L.loop - 0.8));
  const r = rest(f);
  const pile = (up: number) => surf(s, L.pile[0], L.pile[1], up);
  const keys: Keyed<Vec3> = [[0, r.L], [L.first - 0.15, pile(0.14)]];
  L.spots.forEach(([x, u], i) => {
    const t0 = L.first + i * L.each;
    keys.push([t0, pile(L.lift)]);
    keys.push([t0 + L.carry, surf(s, x, u, L.lift)]);
    if (i < L.spots.length - 1) keys.push([t0 + L.each - 0.1, pile(0.14)]);
  });
  const done = L.first + (L.spots.length - 1) * L.each + L.carry;
  keys.push([done + 0.25, surf(s, L.spots[L.spots.length - 1][0], 0.02, 0.18)]);
  keys.push([L.loop, r.L]);
  handAt(f, "L", vec(t, keys), [0.5, 0, 0]);
  const i = Math.min(L.spots.length - 1, Math.max(0, Math.floor((t - L.first) / L.each)));
  f.look = { p: surf(s, L.spots[i][0], L.spots[i][1]), w: 0.8 };
  return f;
}

export function lampSwing(t: number): number {
  const V = DT.view;
  const k = smooth(clamp01((t - V.lamp[0]) / (V.lamp[1] - V.lamp[0])));
  const back = smooth(clamp01((t - V.text[1]) / (V.loop - V.text[1])));
  return V.swing * k * (1 - back);
}

function shadeGrip(s: Spot, phi: number): Vec3 {
  const a = DT.lampArm * DT.armGrip;
  return s.model(DT.lampX + a * Math.cos(phi), 1.48 - DT.shadeGrip, DT.lampZ - a * Math.sin(phi));
}

function sideStep(s: Spot, f0: Frame, t: number): Frame {
  const V = DT.view;
  const o = s.model(0, 0, 0);
  const a = s.model(1, 0, 0);
  const here = { x: f0.x, y: f0.y };
  const there = { x: f0.x - (a[0] - o[0]) * V.step, y: f0.y - (a[2] - o[2]) * V.step };
  const h = f0.heading;
  if (t > V.go[0] && t < V.go[1]) return walkAlong(pathOf([here, there]), V.step * smooth((t - V.go[0]) / (V.go[1] - V.go[0])), t, h, h, h);
  if (t > V.back[0] && t < V.back[1]) return walkAlong(pathOf([there, here]), V.step * smooth((t - V.back[0]) / (V.back[1] - V.back[0])), t, h, h, h);
  const away = t >= V.go[1] && t <= V.back[0];
  return away ? standing(there.x, there.y, h, t) : f0;
}

function viewLoop(s: Spot, f0: Frame, t: number): Frame {
  const V = DT.view;
  const f = sideStep(s, f0, t);
  const reach0 = bump(t, V.pinR + 0.2, V.text[1] + 0.2, V.text[1] - V.pinR - 0.5);
  hinge(f, V.bow * bump(t, 0, V.lamp[0] + 0.1, V.lamp[0] - 0.5) + V.lean * bump(t, V.pinL, V.lamp[1] + 0.1, V.lamp[1] - V.pinL - 0.4));
  const reach = reach0;
  turn(f, DT.turn * bump(t, 0, V.pinR + 0.3, V.pinR - 0.2) - V.twist * reach);
  nudge(f.body, "spine", 0, 0, V.side * 0.6 * reach);
  nudge(f.body, "chest", 0, 0, V.side * 0.4 * reach);
  const r = rest(f);
  const [[rx, ru], [lx, lu]] = V.pins;
  const pinR = surf(s, rx, ru, 0.04);
  const pinL = surf(s, lx, lu, 0.04);
  const lay = surf(s, V.sheet[0], V.sheet[1] - 0.06, 0.075);
  handAt(f, "R", vec(t, [[0, r.R], [V.lay[0], surf(s, V.sheet[0], V.sheet[1], 0.1)], [V.lay[1], lay], [V.pinR - 0.15, surf(s, rx, ru, 0.09)], [V.pinR, pinR], [V.pinR + 0.08, pinR], [V.pinR + 0.3, surf(s, rx, ru, 0.16)], [V.pinL + 0.65, r.R], [V.loop, r.R]]), [0.5, 0, 0]);
  const grab = shadeGrip(s, 0);
  const pulled = shadeGrip(s, V.swing);
  handAt(f, "L", vec(t, [[0, r.L], [V.pinL - 0.2, surf(s, lx, lu, 0.09)], [V.pinL, pinL], [V.pinL + 0.1, pinL], [V.lamp[0], grab], [V.lamp[1], pulled], [V.lamp[1] + 0.25, pulled], [V.lamp[1] + 0.55, body(f, V.drop)], [V.text[1] + 0.15, r.L], [V.loop, r.L]]), [0.2, 0, 0]);
  f.look = { p: t < V.lamp[0] ? surf(s, 0, 0.18) : t < V.lamp[1] ? pulled : surf(s, -0.05, 0.05), w: 0.8 };
  return f;
}

type LoopFn = (s: Spot, f: Frame, t: number) => Frame;

function draftMove(id: string, loop: number, fn: LoopFn, heldKind: string | null, side = -DT.west * Math.SQRT1_2): MoveDef {
  return {
    id,
    group: "tool",
    item: "drawing_table",
    held: heldKind,
    enter: DT.enter,
    loop,
    exit: DT.exit,
    facing: "pose",
    allow: id === "drawing_view" ? [{ body: /^hand\.L$/, part: /^lamp\.(shade|cap|arm)$/ }] : id === "drawing_search" ? [{ body: /^hand\.R$/, part: /^drafting\.pull$/ }] : [],
    frame(ctx: Ctx, phase: Phase, t: number, info: Info) {
      const s = spotOf(ctx);
      return approach(ctx, phase, t, info, { enter: DT.enter, exit: DT.exit }, (id === "drawing_search" ? DT.search.gap : DT.gap) - DT.west * Math.SQRT1_2, (_c, f, lt) => fn(s, f, lt), side, id === "drawing_search" ? 0 : DT.yaw);
    },
  };
}

export const DRAFTING_MOVES: MoveDef[] = [
  draftMove("draw", DT.draw.loop, drawLoop, "pencil"),
  draftMove("drawing_search", DT.search.loop, searchLoop, null),
  draftMove("drawing_list", DT.list.loop, listLoop, null),
  draftMove("drawing_view", DT.view.loop, viewLoop, null),
];

function sheet(w: number, h: number, color: string): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.002, h), new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
  m.name = "fx.sheet";
  m.castShadow = false;
  return m;
}

const INKS = ["#8b6cff", "#22d3ee", "#f472b6", "#8b6cff"];

function square(i: number): { group: THREE.Group; mats: THREE.MeshStandardMaterial[] } {
  const L = DT.list;
  const group = new THREE.Group();
  group.name = "fx.square";
  const paper = sheet(L.size, L.size, i % 2 ? "#f4efe2" : "#fbfaf4");
  const line = new THREE.Mesh(new THREE.BoxGeometry(L.size * 0.6, 0.002, 0.008), new THREE.MeshStandardMaterial({ color: INKS[i % INKS.length], roughness: 0.6 }));
  line.position.set(-0.01, 0.0015, 0.02);
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.002, 0.04), new THREE.MeshStandardMaterial({ color: INKS[(i + 1) % INKS.length], roughness: 0.6 }));
  box.position.set(0.03, 0.0015, -0.03);
  for (const m of [line, box]) {
    m.name = "fx.ink.square";
    m.castShadow = false;
  }
  group.add(paper, line, box);
  return { group, mats: [paper, line, box].map((m) => m.material as THREE.MeshStandardMaterial) };
}

function fadeMats(mats: THREE.MeshStandardMaterial[], k: number): void {
  for (const m of mats) {
    m.transparent = k < 0.999;
    m.opacity = k;
  }
}

export function draftingFx(live: Live) {
  const top = new THREE.Group();
  top.position.set(0, D.frontY, D.frontZ);
  top.rotation.x = D.tilt;
  live.overlay.add(top);
  const flat = new THREE.Group();
  flat.rotation.x = -Math.PI / 2;
  flat.position.y = 0.004;
  top.add(flat);
  const sketch = ink(SKETCH, "#8b6cff", 0.01, 0.0015, 0.3);
  sketch.group.name = "fx.sketch";
  const promptCard = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.075, 0.002), fxMat("#c4b5fd", 0.7, 0.9));
  promptCard.name = "fx.prompt.card";
  promptCard.position.set(-0.05, 0.045, -0.001);
  const prompt = ink(PROMPT, "#07070b", 0.012, 0.003, 0);
  prompt.group.name = "fx.prompt";
  flat.add(sketch.group, promptCard, prompt.group);
  const L = DT.list;
  const squares = L.spots.map((_, i) => {
    const q = square(i);
    top.add(q.group);
    return q;
  });
  const pile = L.spots.map((_, i) => {
    const q = square(L.spots.length - 1 - i);
    q.group.name = "fx.pile";
    q.group.position.set(L.pile[0], 0.003 + i * 0.003, -L.pile[1]);
    top.add(q.group);
    return q;
  });
  const V = DT.view;
  const pins = V.pins.map(([x, u]) => {
    const p = new THREE.Mesh(Facet.cylinder(0.014, 0.014, 0.014, 12), fxMat("#f472b6", 0.5));
    p.name = "fx.pin";
    p.position.set(x, 0.009, -u);
    top.add(p);
    return p;
  });
  const pinned = sheet(V.sheet[2], V.sheet[3], "#fbfaf4");
  pinned.name = "fx.pinned";
  pinned.position.set(V.sheet[0], 0.004, -V.sheet[1]);
  const pinnedInk = ink(travel([[-0.15, 0.06, 0.1, 0.06], [0.1, 0.06, -0.02, 0.24], [-0.02, 0.24, -0.15, 0.06], ...scribble(-0.16, 0.0, 0.3, 3, 13)]), "#8b6cff", 0.006, 0.001, 0.2);
  pinnedInk.group.rotation.x = -Math.PI / 2;
  pinnedInk.group.position.set(0, 0.0015, V.sheet[3] / 2 - 0.02);
  pinned.add(pinnedInk.group);
  top.add(pinned);
  const S = DT.search;
  const drawerParts = ["drafting.drawer", "drafting.pull", "glow.drawer"].flatMap((n) => live.parts(n));
  const drawerBase = drawerParts.map((o) => o.position.z);
  const H = SHEETS;
  const inDrawer = [0, 1, 2].map((k) => {
    const pivot = new THREE.Group();
    pivot.name = "fx.drawer.sheet";
    pivot.position.set(H.x0 + H.dx * k, H.y + 0.003 * k, H.front - 0.02 * k - H.d);
    const m = sheet(H.w, H.d, k % 2 ? "#eef2f7" : "#f4efe2");
    m.position.z = H.d / 2;
    const mark = new THREE.Mesh(new THREE.BoxGeometry(H.w * 0.5, 0.002, 0.01), new THREE.MeshStandardMaterial({ color: INKS[k], roughness: 0.6 }));
    mark.position.set(0, 0.002, H.d * 0.7);
    pivot.add(m, mark);
    live.overlay.add(pivot);
    return { pivot, z: pivot.position.z };
  });
  const pencils = live.parts("drafting.pencil");
  const stool = live.extras[0] ?? null;
  const stoolBase = stool ? stool.position.clone() : null;
  const yaw = live.place.yaw;
  const lampPivot = live.part("lamp.shade")?.parent ?? null;
  const lampBase = lampPivot ? lampPivot.rotation.y : 0;
  const bulb = live.part("glow.lamp") as THREE.Mesh | null;
  const bulbMat = bulb ? (bulb.material as THREE.MeshStandardMaterial) : null;
  const poolMat = fxMat("#fbbf24", 0.9, 0.35);
  const pool = new THREE.Mesh(Facet.disc(0.5, 40), poolMat);
  pool.name = "fx.pool";
  pool.position.set(-0.08, 0.005, -0.3);
  pool.rotation.x = -Math.PI / 2;
  pool.scale.set(0.75, 0.55, 1);
  top.add(pool);
  return (st: FxState) => {
    const id = st.move;
    const loop = st.phase === "loop";
    const t = st.t;
    if (stool && stoolBase) {
      const a = id ? stoolAside(st.phase, st.phase === "enter" ? t / DT.enter : st.phase === "exit" ? t / DT.exit : 0) : 0;
      stool.position.set(stoolBase.x + Math.cos(yaw) * DT.stool.aside * a, 0, stoolBase.z - Math.sin(yaw) * DT.stool.aside * a);
    }
    if (pencils[0]) pencils[0].visible = !(id === "draw" && st.phase !== "idle");
    const W = DT.draw;
    if (id === "draw" && loop) sketch.show(clamp01((t - W.strokes[0]) / (W.strokes[1] - W.strokes[0])), 1 - ramp(t, W.loop - 0.35, W.loop));
    else sketch.show(0, 0);
    const listing = id === "drawing_list" && loop;
    const fade = listing ? 1 - ramp(t, L.loop - 0.35, L.loop) : 0;
    squares.forEach((q, i) => {
      const k = listing ? placed(t, i) : 0;
      const [x, u] = L.spots[i];
      q.group.visible = listing && k > 0.001 && fade > 0.01;
      q.group.position.set(L.pile[0] + (x - L.pile[0]) * k, 0.004 + i * 0.0012 + 0.03 * Math.sin(Math.PI * k), -(L.pile[1] + (u - L.pile[1]) * k));
      q.group.rotation.y = (0.1 * (i % 2 ? -1 : 1)) * k;
      fadeMats(q.mats, fade);
    });
    const refill = listing ? ramp(t, L.loop - 0.35, L.loop) : 1;
    pile.forEach((q, j) => {
      const i = L.spots.length - 1 - j;
      const gone = listing ? placed(t, i) > 0.001 : false;
      q.group.visible = !gone || refill > 0.01;
      fadeMats(q.mats, gone ? refill : 1);
    });
    const out = id === "drawing_search" && loop ? drawerOut(t) : 0;
    drawerParts.forEach((o, i) => (o.position.z = drawerBase[i] + S.travel * out));
    inDrawer.forEach((d, k) => {
      d.pivot.visible = out > 0.05;
      d.pivot.position.z = d.z + S.travel * out;
      d.pivot.rotation.x = id === "drawing_search" && loop ? -H.tilt * cornerLift(t, k) : 0;
    });
    const viewing = id === "drawing_view" && loop;
    const shown = viewing ? ramp(t, V.lay[0], V.lay[1]) * (1 - ramp(t, V.loop - 0.35, V.loop)) : 0;
    pinned.visible = shown > 0.01;
    fadeMats([pinned.material as THREE.MeshStandardMaterial], shown);
    pinnedInk.show(1, shown);
    pinned.position.z = -V.sheet[1] - 0.06 * (1 - ramp(t, V.lay[0], V.lay[1]));
    [V.pinR, V.pinL].forEach((at, i) => {
      const k = viewing ? ramp(t, at - 0.05, at + 0.1) * (1 - ramp(t, V.loop - 0.35, V.loop)) : 0;
      pins[i].visible = k > 0.01;
      pins[i].scale.setScalar(Math.max(0.01, k));
    });
    if (lampPivot) lampPivot.rotation.y = lampBase + (viewing ? lampSwing(t) : 0);
    const glow = viewing ? ramp(t, V.lamp[0] + 0.2, V.lamp[1]) * (1 - ramp(t, V.text[1], V.loop)) : 0;
    pool.visible = glow > 0.01;
    poolMat.opacity = 0.45 * glow;
    if (bulbMat && glow > 0) bulbMat.emissiveIntensity = Math.max(bulbMat.emissiveIntensity, 0.4 + 2.6 * glow);
    const text = viewing ? clamp01((t - V.text[0]) / (V.text[1] - V.text[0])) : 0;
    const textFade = viewing ? 1 - ramp(t, V.loop - 0.3, V.loop) : 0;
    prompt.show(text, textFade);
    promptCard.visible = viewing && text > 0;
    (promptCard.material as THREE.MeshStandardMaterial).opacity = 0.85 * textFade * ramp(t, V.text[0] - 0.1, V.text[0] + 0.2);
  };
}
