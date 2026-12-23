import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fxMat } from "../../../fx/glow";
import { DRAFTING } from "../../../items/command/atolye";
import type { Frame } from "../../frame";
import { smooth } from "../../sequence";
import { leanBody } from "../../stance";
import { body, bump, clamp01, held, num, ramp, spotOf, vec, type Keyed } from "../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";
import { along, approach, ink, penUp, scribble, travel, type Seg } from "./common";

const D = DRAFTING;
const SIN = Math.sin(D.tilt);
const COS = Math.cos(D.tilt);

export const DT = {
  enter: 1.2,
  exit: 1.2,
  stool: { aside: 0.62, enter: [0, 0.42] as [number, number], exit: [0.62, 1.0] as [number, number] },
  gap: 0.36,
  tip: 0.07,
  lift: 0.03,
  pencil: [-0.6, 0, 0] as Vec3,
  draw: { loop: 3.6, lean: [0.05, 0.55] as [number, number], strokes: [0.75, 2.35] as [number, number], back: [2.45, 3.05] as [number, number], bow: 1.0, look: 0.25 },
  search: { loop: 4.0, reach: 0.8, out: 1.3, lift: [1.5, 2.35] as [number, number], close: 3.1, travel: 0.32, bow: 0.25, squat: 0.5, sit: 0.1, grip: 0.05, browse: 0.45, backOff: 0.26, stepUp: 0.05 },
  list: { loop: 3.2, pile: [0.4, 0.08] as [number, number], spots: [[0.2, 0.07], [0.02, 0.09], [-0.16, 0.07]] as [number, number][], each: 0.8, bow: 0.95 },
  view: { loop: 3.6, side: -0.22, pinR: 0.55, pinL: 1.0, lamp: [1.35, 2.25] as [number, number], text: [2.2, 3.1] as [number, number], swing: [-0.18, -0.45] as [number, number], bow: 0.8 },
  rest: { L: [0.2, 0.86, 0.02] as Vec3, R: [-0.2, 0.86, 0.02] as Vec3 },
  lampArm: 0.42,
  shadeGrip: 0.07,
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
  [-0.1, 0.16, 0.14, 0.16],
  [0.14, 0.16, 0.02, 0.31],
  [0.02, 0.31, -0.1, 0.16],
  [0.18, 0.18, 0.26, 0.27],
  [0.26, 0.27, 0.32, 0.18],
  ...scribble(-0.12, 0.1, 0.4, 3, 5),
]);
const PROMPT: Seg[] = travel(scribble(-0.42, 0.035, 0.7, 6, 41));

function rest(f: Frame): { L: Vec3; R: Vec3 } {
  return { L: body(f, DT.rest.L), R: body(f, DT.rest.R) };
}

function handAt(f: Frame, side: "L" | "R", p: Vec3, wrist: Vec3 = [0.3, 0, 0]): void {
  f.hands[side] = { p, w: 1, elbow: side === "R" ? [-0.8, -1, -0.3] : [0.8, -1, -0.3], wrist };
}

function bowed(f: Frame, amount: number, squat = 0): void {
  const h = f.body.hips;
  f.body = leanBody(f.body, amount);
  f.body.hips = [h[0], f.body.hips[1] - squat, f.body.hips[2] - squat * 0.5];
}

function drawLoop(s: Spot, f: Frame, t: number): Frame {
  const W = DT.draw;
  const lean = ramp(t, W.lean[0], W.lean[1]) * (1 - ramp(t, W.back[0], W.back[1]));
  bowed(f, W.bow * lean - W.look * bump(t, W.back[0], W.loop, 0.3));
  const k = clamp01((t - W.strokes[0]) / (W.strokes[1] - W.strokes[0]));
  const [x, u] = along(SKETCH, k);
  const tip = surf(s, x, u, DT.tip + DT.lift * penUp(SKETCH, k));
  const r = rest(f);
  const p = t < W.strokes[0] ? vec(t, [[0, r.R], [W.strokes[0], surf(s, SKETCH[0][0], SKETCH[0][1], DT.tip + 0.03)]]) : t <= W.strokes[1] ? tip : vec(t, [[W.strokes[1], tip], [W.back[1], r.R], [W.loop, r.R]]);
  handAt(f, "R", p);
  handAt(f, "L", vec(t, [[0, r.L], [W.lean[1], surf(s, -0.48, 0.18, 0.06)], [W.strokes[1], surf(s, -0.48, 0.18, 0.06)], [W.back[1], r.L], [W.loop, r.L]]), [0.6, 0, 0]);
  f.held = [held("pencil", "R", 1, { rot: DT.pencil })];
  f.look = { p: surf(s, t < W.strokes[1] ? x : -0.12, t < W.strokes[1] ? u : 0.3), w: 0.8 };
  return f;
}

function drawer(s: Spot, out: number, up = 0): Vec3 {
  return s.model(0.1, DT.drawerY + up, DT.drawerZ + DT.search.travel * out + DT.search.grip);
}

export function drawerOut(t: number): number {
  const S = DT.search;
  return smooth(clamp01((t - S.reach) / (S.out - S.reach))) * (1 - smooth(clamp01((t - S.lift[1]) / (S.close - S.lift[1]))));
}

function searchLoop(s: Spot, f: Frame, t: number): Frame {
  const S = DT.search;
  const sq = bump(t, 0, S.loop, S.loop - 1.4);
  const deep = sq * num(t, [[S.out, 1], [S.lift[0], S.browse], [S.lift[1] + 0.3, S.browse], [S.lift[1] + 0.5, 1]]);
  const h = f.body.hips;
  f.body = leanBody(f.body, S.bow * sq);
  f.body.hips = [h[0], h[1] - S.squat * deep, h[2] - S.sit * deep];
  const out = drawerOut(t);
  f.x -= Math.sin(s.poseLook) * S.backOff * out;
  f.y -= Math.cos(s.poseLook) * S.backOff * out;
  const stepOut = Math.sin(Math.PI * clamp01((t - S.reach) / (S.out - S.reach)));
  const stepIn = Math.sin(Math.PI * clamp01((t - S.lift[1]) / (S.close - S.lift[1])));
  for (const [side, k] of [["R", stepOut], ["L", stepIn]] as const) {
    const ft = f.feet[side];
    if (ft && k > 0) f.feet[side] = { ...ft, p: [ft.p[0], ft.p[1] + S.stepUp * k, ft.p[2]] };
  }
  const r = { L: body(f, [0.2, 0.86 - S.squat * deep, 0.06]), R: body(f, [-0.2, 0.86 - S.squat * deep, 0.06]) };
  const under = s.model(0.1, 0.6, DT.drawerZ + 0.28);
  const inside = (k: number): Vec3 => s.model(0.1 - 0.3 * k, 0.88 + 0.02 * Math.sin(k * Math.PI * 3), DT.drawerZ + S.travel + 0.01);
  const lk = clamp01((t - S.lift[0]) / (S.lift[1] - S.lift[0]));
  const pR = vec(t, [
    [0, r.R],
    [S.reach * 0.8, under],
    [S.reach, drawer(s, 0)],
    [S.out, drawer(s, 1)],
    [S.out + 0.1, drawer(s, 1, 0.16)],
    [S.lift[0], inside(0)],
    [S.lift[1], inside(1)],
    [S.lift[1] + 0.3, drawer(s, 1, 0.16)],
    [S.lift[1] + 0.5, drawer(s, 1)],
    [S.close, drawer(s, 0)],
    [S.close + 0.35, under],
    [S.loop, r.R],
  ]);
  handAt(f, "R", t > S.lift[0] && t < S.lift[1] ? inside(lk) : pR, [0.4, 0, 0]);
  f.hands.R!.elbow = vec(t, [[S.out, [-1, -0.6, 0]], [S.lift[0], [-1, 0.4, -0.3]], [S.lift[1] + 0.3, [-1, 0.4, -0.3]], [S.lift[1] + 0.5, [-1, -0.6, 0]]]);
  f.hands.R!.w = clamp01(sq * 1.6);
  handAt(f, "L", r.L, [0.2, 0, 0]);
  f.hands.L!.w = clamp01(sq * 1.6);
  f.look = { p: drawer(s, out), w: 0.8 };
  return f;
}

function listLoop(s: Spot, f: Frame, t: number): Frame {
  const L = DT.list;
  bowed(f, L.bow * bump(t, 0, L.loop, L.loop - 0.8));
  const r = rest(f);
  const keys: Keyed<Vec3> = [[0, r.R], [0.18, surf(s, L.pile[0], -0.02, 0.2)]];
  L.spots.forEach(([x, u], i) => {
    const t0 = 0.3 + i * L.each;
    if (i > 0) keys.push([t0 - 0.12, surf(s, (x + L.pile[0]) / 2, u, 0.14)]);
    keys.push([t0, surf(s, L.pile[0], L.pile[1], 0.06)]);
    keys.push([t0 + L.each * 0.75, surf(s, x, u, 0.06)]);
  });
  const last = L.spots[L.spots.length - 1];
  keys.push([0.3 + (L.spots.length - 1) * L.each + L.each * 0.75 + 0.15, surf(s, last[0], -0.02, 0.2)]);
  keys.push([L.loop, r.R]);
  handAt(f, "R", vec(t, keys), [0.5, 0, 0]);
  handAt(f, "L", body(f, [0.2, 0.9, 0.18]));
  f.look = { p: surf(s, 0.1, 0.22), w: 0.8 };
  return f;
}

export function lampSwing(t: number): number {
  const V = DT.view;
  const k = smooth(clamp01((t - V.lamp[0]) / (V.lamp[1] - V.lamp[0])));
  const back = smooth(clamp01((t - V.text[1]) / (V.loop - V.text[1])));
  return (V.swing[0] + (V.swing[1] - V.swing[0]) * k) * smooth(clamp01((t - (V.lamp[0] - 0.35)) / 0.35)) * (1 - back);
}

function shade(s: Spot, phi: number): Vec3 {
  return s.model(DT.lampX + DT.lampArm * Math.cos(phi), 1.48, DT.lampZ - DT.lampArm * Math.sin(phi));
}

function shadeGrip(s: Spot, phi: number): Vec3 {
  const p = shade(s, phi);
  return [p[0], p[1] - DT.shadeGrip, p[2] + DT.shadeGrip];
}

function viewLoop(s: Spot, f: Frame, t: number): Frame {
  const V = DT.view;
  bowed(f, V.bow * bump(t, 0, V.loop, V.loop - 0.9));
  const r = rest(f);
  const pinR = surf(s, 0.25, 0.14, 0.05);
  const pinL = surf(s, -0.3, 0.14, 0.05);
  handAt(f, "R", vec(t, [[0, r.R], [V.pinR - 0.1, pinR], [V.pinR + 0.15, pinR], [V.pinL + 0.3, r.R], [V.loop, r.R]]), [0.5, 0, 0]);
  const grab = shadeGrip(s, V.swing[0]);
  const pulled = shadeGrip(s, V.swing[1]);
  handAt(f, "L", vec(t, [[0, r.L], [V.pinL - 0.1, pinL], [V.pinL + 0.1, pinL], [V.lamp[0], grab], [V.lamp[1], pulled], [V.text[1], r.L], [V.loop, r.L]]), [0.2, 0, 0]);
  f.look = { p: t < V.lamp[0] ? surf(s, 0, 0.3) : t < V.lamp[1] ? pulled : surf(s, 0, 0.05), w: 0.8 };
  return f;
}

type LoopFn = (s: Spot, f: Frame, t: number) => Frame;

function draftMove(id: string, loop: number, fn: LoopFn, heldKind: string | null, side = 0): MoveDef {
  return {
    id,
    group: "tool",
    item: "drawing_table",
    held: heldKind,
    enter: DT.enter,
    loop,
    exit: DT.exit,
    facing: "pose",
    allow: id === "drawing_view" ? [{ body: /^hand\.L$/, part: /^lamp\.(shade|cap)$/ }] : id === "drawing_search" ? [{ body: /^hand\.R$/, part: /^drafting\.pull$/ }] : [],
    frame(ctx: Ctx, phase: Phase, t: number, info: Info) {
      const s = spotOf(ctx);
      return approach(ctx, phase, t, info, { enter: DT.enter, exit: DT.exit }, DT.gap, (_c, f, lt) => fn(s, f, lt), side);
    },
  };
}

export const DRAFTING_MOVES: MoveDef[] = [
  draftMove("draw", DT.draw.loop, drawLoop, "pencil"),
  draftMove("drawing_search", DT.search.loop, searchLoop, null),
  draftMove("drawing_list", DT.list.loop, listLoop, null),
  draftMove("drawing_view", DT.view.loop, viewLoop, null, DT.view.side),
];

function sheet(w: number, h: number, color: string): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.002, h), new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
  m.name = "fx.sheet";
  m.castShadow = false;
  return m;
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
  const sketch = ink(SKETCH, "#2a3142", 0.005, 0.001, 0);
  const prompt = ink(PROMPT, "#59d6e8", 0.006, 0.001, 1.6);
  flat.add(sketch.group, prompt.group);
  const spread = DT.list.spots.map(() => {
    const m = sheet(0.2, 0.17, "#f4efe2");
    top.add(m);
    return m;
  });
  const pins = [0.25, -0.3].map((x) => {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.012, 12), fxMat("#ff5f7e", 0.3));
    p.name = "fx.pin";
    p.position.set(x, 0.008, -0.14);
    top.add(p);
    return p;
  });
  const pinned = sheet(0.62, 0.34, "#fbfaf4");
  pinned.position.set(-0.03, 0.003, -0.3);
  top.add(pinned);
  const drawerParts = ["drafting.drawer", "drafting.pull", "glow.drawer"].flatMap((n) => live.parts(n));
  const drawerBase = drawerParts.map((o) => o.position.z);
  const inDrawer = [0, 1, 2].map((k) => {
    const m = sheet(0.4, 0.3, k % 2 ? "#eef2f7" : "#f4efe2");
    m.position.set(-0.3 + k * 0.32, 0.712, DT.drawerZ - 0.22);
    live.overlay.add(m);
    return m;
  });
  const stool = live.extras[0] ?? null;
  const stoolBase = stool ? stool.position.clone() : null;
  const yaw = live.place.yaw;
  const lampPivot = live.part("lamp.shade")?.parent ?? null;
  const lampBase = lampPivot ? lampPivot.rotation.y : 0;
  const poolMat = fxMat("#fbbf24", 0.9, 0.35);
  const pool = new THREE.Mesh(new THREE.CircleGeometry(0.5, 40), poolMat);
  pool.name = "fx.pool";
  pool.position.set(-0.15, 0.005, -0.32);
  pool.rotation.x = -Math.PI / 2;
  pool.scale.set(0.8, 0.55, 1);
  top.add(pool);
  return (st: FxState) => {
    const id = st.move;
    const loop = st.phase === "loop";
    const t = st.t;
    if (stool && stoolBase) {
      const a = id ? stoolAside(st.phase, st.phase === "enter" ? t / DT.enter : st.phase === "exit" ? t / DT.exit : 0) : 0;
      stool.position.set(stoolBase.x + Math.cos(yaw) * DT.stool.aside * a, 0, stoolBase.z - Math.sin(yaw) * DT.stool.aside * a);
    }
    const W = DT.draw;
    if (id === "draw" && loop) sketch.show(clamp01((t - W.strokes[0]) / (W.strokes[1] - W.strokes[0])), 1 - ramp(t, W.loop - 0.35, W.loop));
    else sketch.show(0, 0);
    const L = DT.list;
    spread.forEach((m, i) => {
      const t0 = 0.3 + i * L.each;
      const k = id === "drawing_list" && loop ? smooth(clamp01((t - t0) / (L.each * 0.75))) : 0;
      const fade = id === "drawing_list" && loop ? 1 - ramp(t, L.loop - 0.3, L.loop) : 0;
      m.visible = k > 0.01 && fade > 0.01;
      m.position.set(L.pile[0] + (L.spots[i][0] - L.pile[0]) * k, 0.003 + i * 0.001, -(L.pile[1] + (L.spots[i][1] - L.pile[1]) * k));
      m.rotation.y = 0.12 * (i - 1) * k;
      m.scale.setScalar(Math.max(0.01, fade));
    });
    const S = DT.search;
    const out = id === "drawing_search" && loop ? drawerOut(t) : 0;
    drawerParts.forEach((o, i) => (o.position.z = drawerBase[i] + S.travel * out));
    inDrawer.forEach((m, k) => {
      m.visible = out > 0.05;
      m.position.z = DT.drawerZ - 0.22 + S.travel * out;
      const lk = id === "drawing_search" && loop ? clamp01((t - S.lift[0]) / (S.lift[1] - S.lift[0])) : 0;
      m.rotation.x = -0.5 * Math.max(0, Math.sin((lk * 3 - k) * Math.PI)) * (lk * 3 > k && lk * 3 < k + 1 ? 1 : 0);
    });
    const V = DT.view;
    const viewing = id === "drawing_view" && loop;
    pinned.visible = viewing;
    pins[0].visible = viewing && t > V.pinR;
    pins[1].visible = viewing && t > V.pinL;
    if (lampPivot) lampPivot.rotation.y = lampBase + (viewing ? lampSwing(t) : 0);
    const glow = viewing ? smooth(clamp01((t - V.lamp[0]) / (V.lamp[1] - V.lamp[0]))) * (1 - ramp(t, V.text[1], V.loop)) : 0;
    pool.visible = glow > 0.01;
    poolMat.opacity = 0.4 * glow;
    if (viewing) prompt.show(clamp01((t - V.text[0]) / (V.text[1] - V.text[0])), 1 - ramp(t, V.loop - 0.3, V.loop));
    else prompt.show(0, 0);
  };
}

