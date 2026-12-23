import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fxMat } from "../../../fx/glow";
import { palmWorld } from "../../../fx/held";
import { WHITEBOARD } from "../../../items/command/atolye";
import type { Frame } from "../../frame";
import { smooth } from "../../sequence";
import { leanBody } from "../../stance";
import { body, bump, clamp01, held, num, ramp, spotOf, vec, type Keyed } from "../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";
import { along, approach, arrow, ink, penUp, rect, scribble, travel, type Ink, type Seg } from "./common";

const CY = (WHITEBOARD.bottom + WHITEBOARD.top) / 2;
const FACE = WHITEBOARD.thick / 2 + 0.003;

export const WB = {
  enter: 0.8,
  exit: 0.8,
  gap: 0.2,
  tip: 0.075,
  lift: 0.035,
  createSide: 0.4,
  point: 0.1,
  marker: [-Math.PI / 2, 0, 0] as Vec3,
  blue: "#3b6fd8",
  red: "#e0605e",
  green: "#2f9e6a",
  create: { loop: 3.4, erase: 0.3, draw: [0.6, 2.85] as [number, number] },
  stepRate: 2.2,
  view: { loop: 3.6, follow: 0.6, box: [0.42, 0.28] as [number, number], color: "#ffb347", targets: [[-0.5, CY + 0.24], [0.02, CY + 0.24], [0.02, CY - 0.18], [0.52, CY - 0.18]] as [number, number][] },
  replace: { loop: 3.0, strike: [0.35, 0.95] as [number, number], write: [1.35, 2.45] as [number, number], old: [-0.08, CY + 0.27, 0.13] as [number, number, number] },
  insert: { loop: 3.6, write: [0.45, 1.35] as [number, number], stick: 1.85, magnet: 2.45, back: 3.1, card: [0.27, CY + 0.04] as [number, number], press: 0.05, hold: [-0.2, 1.36, 0.3] as Vec3 },
  list: { loop: 3.4, grab: 0.55, push: [0.75, 1.9] as [number, number], release: 2.3, low: WHITEBOARD.bottom + 0.08, gap: 0.1, press: 0.065, bow: 0.35, squat: 0.16, high: WHITEBOARD.bottom + 0.5, hands: 0.32, lift: 0.3, variants: 3 },
  export: { loop: 3.0, step: -0.22, raise: 0.6, flash: 1.25, eject: [1.35, 2.1] as [number, number], lower: 2.5, cam: [-0.14, 1.52, 0.24] as Vec3, star: 0.12 },
  restR: [-0.19, 0.92, 0.08] as Vec3,
  restL: [0.19, 0.92, 0.08] as Vec3,
};

function boardPt(s: Spot, x: number, y: number, off = 0): Vec3 {
  return s.model(x, y, FACE + off);
}

const DRAWN: Seg[] = travel([...rect(0.56, CY + 0.31, 0.3, 0.16), ...arrow(0.2, CY + 0.24, 0.4, CY + 0.3), ...scribble(0.45, CY + 0.34, 0.22, 3, 4), ...scribble(0.45, CY + 0.28, 0.18, 2, 9)]);
const NEWLINE: Seg[] = travel(scribble(-0.1, CY + 0.41, 0.26, 4, 17));
const STRIKE: Seg[] = [[WB.replace.old[0] - 0.01, WB.replace.old[1], WB.replace.old[0] + WB.replace.old[2] + 0.12, WB.replace.old[1]]];
const CARDTEXT: Seg[] = travel(scribble(-0.04, 0.03, 0.1, 3, 23));

function handAt(f: Frame, side: "L" | "R", p: Vec3, extra: Partial<NonNullable<Frame["hands"]["R"]>> = {}): void {
  f.hands[side] = { p, w: 1, elbow: side === "R" ? [-0.8, -1, -0.3] : [0.8, -1, -0.3], wrist: [0.1, 0, 0], ...extra };
}

function restPaths(f: Frame): { L: Vec3; R: Vec3 } {
  return { L: body(f, WB.restL), R: body(f, WB.restR) };
}

function createLoop(s: Spot, f: Frame, t: number): Frame {
  const C = WB.create;
  const k = clamp01((t - C.draw[0]) / (C.draw[1] - C.draw[0]));
  const [x, y] = along(DRAWN, k);
  const tip = boardPt(s, x, y, WB.tip + WB.lift * penUp(DRAWN, k));
  const rest = restPaths(f).R;
  const p = vec(t, [
    [0, rest],
    [C.draw[0], boardPt(s, DRAWN[0][0], DRAWN[0][1], WB.tip + 0.02)],
  ]);
  handAt(f, "R", t < C.draw[0] ? p : t > C.draw[1] ? vec(t, [[C.draw[1], tip], [C.loop, rest]]) : tip);
  f.held = [held("marker", "R", 1, { rot: WB.marker })];
  f.look = { p: boardPt(s, x, y), w: 0.8 };
  return f;
}

function viewLoop(s: Spot, f: Frame, t: number): Frame {
  const V = WB.view;
  const n = V.targets.length;
  const span = V.loop / n;
  const rest = restPaths(f).R;
  const keys: Keyed<Vec3> = [[0, rest]];
  V.targets.forEach(([x, y], i) => {
    keys.push([i * span + span * 0.35, boardPt(s, x, y, WB.point)]);
    keys.push([i * span + span * 0.75, boardPt(s, x, y, WB.point)]);
  });
  keys.push([V.loop, rest]);
  handAt(f, "R", vec(t, keys));
  f.held = [held("marker", "R", 1, { rot: WB.marker })];
  const i = Math.min(n - 1, Math.floor(t / span));
  f.look = { p: boardPt(s, V.targets[i][0], V.targets[i][1]), w: 0.8 };
  return f;
}

function replaceLoop(s: Spot, f: Frame, t: number): Frame {
  const R = WB.replace;
  const rest = restPaths(f).R;
  const sk = clamp01((t - R.strike[0]) / (R.strike[1] - R.strike[0]));
  const wk = clamp01((t - R.write[0]) / (R.write[1] - R.write[0]));
  const [sx, sy] = along(STRIKE, sk);
  const [wx, wy] = along(NEWLINE, wk);
  const wl = WB.lift * penUp(NEWLINE, wk);
  const keys: Keyed<Vec3> = [
    [0, rest],
    [R.strike[0], boardPt(s, STRIKE[0][0], STRIKE[0][1], WB.tip)],
  ];
  let p: Vec3;
  if (t < R.strike[0]) p = vec(t, keys);
  else if (t <= R.strike[1]) p = boardPt(s, sx, sy, WB.tip);
  else if (t < R.write[0]) p = vec(t, [[R.strike[1], boardPt(s, sx, sy, WB.tip)], [R.write[0], boardPt(s, NEWLINE[0][0], NEWLINE[0][1], WB.tip)]]);
  else if (t <= R.write[1]) p = boardPt(s, wx, wy, WB.tip + wl);
  else p = vec(t, [[R.write[1], boardPt(s, wx, wy, WB.tip)], [R.loop, rest]]);
  handAt(f, "R", p);
  f.held = [held("marker", "R", 1, { rot: WB.marker })];
  f.look = { p: boardPt(s, t < R.write[0] ? sx : wx, t < R.write[0] ? sy : wy), w: 0.8 };
  return f;
}

function cardAt(f: Frame): Vec3 {
  return body(f, WB.insert.hold);
}

function insertLoop(s: Spot, f: Frame, t: number): Frame {
  const I = WB.insert;
  const rest = restPaths(f);
  const card = cardAt(f);
  const onBoard = boardPt(s, I.card[0], I.card[1], I.press);
  const magnet = boardPt(s, I.card[0] - 0.01, I.card[1] + 0.07, I.press);
  const wk = clamp01((t - I.write[0]) / (I.write[1] - I.write[0]));
  const [cx, cy] = along(CARDTEXT, wk);
  const h = I.hold;
  const writeTip = body(f, [h[0] - cx, h[1] + cy + 0.02, h[2] - 0.05]);
  handAt(f, "R", vec(t, [[0, rest.R], [I.write[0] - 0.1, card], [I.write[1] + 0.1, card], [I.stick, onBoard], [I.stick + 0.25, onBoard], [I.magnet - 0.2, boardPt(s, I.card[0], I.card[1] + 0.07, I.press + 0.06)], [I.magnet, magnet], [I.back, rest.R], [I.loop, rest.R]]), { wrist: [0.2, 0, 0] });
  let p: Vec3;
  if (t < I.write[0]) p = vec(t, [[0, rest.L], [I.write[0], body(f, [h[0] - CARDTEXT[0][0], h[1] + CARDTEXT[0][1] + 0.02, h[2] - 0.1])]]);
  else if (t <= I.write[1]) p = writeTip;
  else p = vec(t, [[I.write[1], writeTip], [I.stick, rest.L], [I.loop, rest.L]]);
  handAt(f, "L", p);
  const holdCard = bump(t, I.write[0] - 0.15, I.stick + 0.1, I.stick - I.write[0] - 0.1);
  const rp = f.hands.R!.p;
  f.held = [held("marker", "L", 1, { rot: WB.marker })];
  if (holdCard > 0.001) f.held.push(held("card", null, holdCard, { at: [rp[0], rp[1] - 0.02, rp[2]] }));
  f.look = { p: t < I.write[1] + 0.2 ? card : onBoard, w: 0.8 };
  return f;
}

export function listScroll(cycle: number, t: number): number {
  const L = WB.list;
  return cycle + smooth(clamp01((t - L.push[0]) / (L.push[1] - L.push[0])));
}

function listLoop(s: Spot, f: Frame, t: number): Frame {
  const L = WB.list;
  const rest = restPaths(f);
  const k = smooth(clamp01((t - L.push[0]) / (L.push[1] - L.push[0])));
  const y = L.low + (L.high - L.low) * k;
  const on = (x: number): Vec3 => boardPt(s, x, y, L.press);
  const bow = bump(t, 0.1, L.push[0] + 0.6, 0.4);
  f.body = leanBody(f.body, L.bow * bow);
  f.body.hips = [f.body.hips[0], f.body.hips[1] - L.squat * bow, f.body.hips[2] - L.squat * 0.4 * bow];
  const keysFor = (x: number, r: Vec3): Keyed<Vec3> => [
    [0, r],
    [L.grab, boardPt(s, x, L.low, 0.09)],
    [L.push[0], on(x)],
  ];
  for (const [side, x, r] of [["L", -L.hands, rest.L], ["R", L.hands, rest.R]] as const) {
    const p = t < L.push[0] ? vec(t, keysFor(x, r)) : t <= L.push[1] ? on(x) : vec(t, [[L.push[1], on(x)], [L.release, boardPt(s, x, L.high, 0.1)], [L.loop, r]]);
    handAt(f, side, p, { wrist: [-0.4, 0, 0] });
  }
  f.look = { p: boardPt(s, 0, CY), w: 0.7 };
  return f;
}

function exportLoop(s: Spot, f: Frame, t: number): Frame {
  const E = WB.export;
  const up = bump(t, 0.2, E.lower + 0.4, E.lower - E.raise - 0.2);
  const rest = restPaths(f);
  const camR = body(f, [E.cam[0] - 0.08, E.cam[1], E.cam[2]]);
  const camL = body(f, [E.cam[0] + 0.08, E.cam[1], E.cam[2]]);
  handAt(f, "R", vec(t, [[0, rest.R], [E.raise, camR], [E.lower, camR], [E.loop, rest.R]]), { wrist: [0.4, 0, 0] });
  handAt(f, "L", vec(t, [[0, rest.L], [E.raise, camL], [E.lower, camL], [E.loop, rest.L]]), { wrist: [0.4, 0, 0] });
  const c: Vec3 = [(camR[0] + camL[0]) / 2, E.cam[1], (camR[2] + camL[2]) / 2];
  const r = f.hands.R!.p;
  const l = f.hands.L!.p;
  const at: Vec3 = up > 0.5 ? c : [(r[0] + l[0]) / 2, (r[1] + l[1]) / 2, (r[2] + l[2]) / 2];
  f.held = [held("camera", null, 1, { at: [at[0], at[1] - 0.04, at[2]] })];
  const ej = clamp01((t - E.eject[0]) / (E.eject[1] - E.eject[0]));
  if (t > E.eject[0] && t < E.loop - 0.05) f.held.push(held("photo", null, bump(t, E.eject[0], E.loop - 0.05, E.loop - E.eject[0] - 0.4), { at: [at[0], at[1] + 0.03 + 0.06 * smooth(ej), at[2]] }));
  f.look = { p: s.model(0, CY, FACE), w: 0.8 };
  return f;
}

type LoopFn = (s: Spot, f: Frame, t: number, cycle: number) => Frame;

function boardMove(id: string, loop: number, fn: LoopFn, held0: string | null, gap = WB.gap): MoveDef {
  return {
    id,
    group: "tool",
    item: "whiteboard",
    held: held0,
    enter: WB.enter,
    loop,
    exit: WB.exit,
    facing: "pose",
    allow: [],
    frame(ctx: Ctx, phase: Phase, t: number, info: Info) {
      const s = spotOf(ctx);
      if (id === "artifact_export.whiteboard" || id === "artifact_view.whiteboard") return movingLoop(ctx, s, phase, t, info, fn, gap);
      return approach(ctx, phase, t, info, { enter: WB.enter, exit: WB.exit }, gap, (_c, f, lt, inf) => fn(s, f, lt, inf.cycle), id === "artifact_create.whiteboard" ? WB.createSide : 0);
    },
  };
}

function movingLoop(ctx: Ctx, s: Spot, phase: Phase, t: number, info: Info, fn: LoopFn, gap: number, side = 0): Frame {
  return approach(
    ctx,
    phase,
    t,
    info,
    { enter: WB.enter, exit: WB.exit },
    gap,
    (_c, f, lt, inf) => {
      const fwd = ctx.move === "artifact_export.whiteboard" ? exportOffset(lt) : 0;
      const lat = ctx.move === "artifact_view.whiteboard" ? viewSide(lt) : 0;
      const fw = Math.sin(s.poseLook);
      const fz = Math.cos(s.poseLook);
      const moved = { ...f, x: f.x + fw * fwd - fz * lat, y: f.y + fz * fwd + fw * lat };
      const speed = Math.abs(fwd - (ctx.move === "artifact_export.whiteboard" ? exportOffset(lt - 0.05) : 0)) + Math.abs(lat - (ctx.move === "artifact_view.whiteboard" ? viewSide(lt - 0.05) : 0));
      const step = Math.min(1, speed / 0.03) * Math.abs(Math.sin(lt * Math.PI * 2 * WB.stepRate));
      const foot = Math.sin(lt * Math.PI * 2 * WB.stepRate) > 0 ? "R" : "L";
      const ft = moved.feet[foot];
      if (ft) moved.feet[foot] = { ...ft, p: [ft.p[0], ft.p[1] + 0.05 * step, ft.p[2]] };
      return fn(s, moved, lt, inf.cycle);
    },
    side,
  );
}

function viewSide(t: number): number {
  const V = WB.view;
  const span = V.loop / V.targets.length;
  const keys: [number, number][] = [[0, 0]];
  V.targets.forEach(([x], i) => {
    keys.push([i * span + span * 0.3, V.follow * x]);
    keys.push([i * span + span * 0.8, V.follow * x]);
  });
  keys.push([V.loop, 0]);
  return num(Math.min(Math.max(t, 0), V.loop), keys);
}

function exportOffset(t: number): number {
  const E = WB.export;
  return E.step * (ramp(t, 0, E.raise) - ramp(t, E.lower, E.loop));
}


export const WHITEBOARD_MOVES: MoveDef[] = [
  boardMove("artifact_create.whiteboard", WB.create.loop, (s, f, t) => createLoop(s, f, t), "marker"),
  boardMove("artifact_view.whiteboard", WB.view.loop, (s, f, t) => viewLoop(s, f, t), "marker"),
  boardMove("artifact_str_replace.whiteboard", WB.replace.loop, (s, f, t) => replaceLoop(s, f, t), "marker"),
  boardMove("artifact_insert.whiteboard", WB.insert.loop, (s, f, t) => insertLoop(s, f, t), "card"),
  boardMove("artifact_list.whiteboard", WB.list.loop, (s, f, t) => listLoop(s, f, t), null, WB.list.gap),
  boardMove("artifact_export.whiteboard", WB.export.loop, (s, f, t) => exportLoop(s, f, t), "camera"),
];

type Scroll = { parts: { o: THREE.Object3D; y: number; mats: THREE.MeshStandardMaterial[] }[] };

function makeScroll(live: Live): Scroll {
  const parts = ["face.ink", "face.ink.red", "face.text"].flatMap((n) => live.parts(n)).map((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
    return { o, y: o.position.y, mats: m ? [m] : [] };
  });
  return { parts };
}

export function whiteboardFx(live: Live) {
  const layer = new THREE.Group();
  layer.position.z = FACE + 0.001;
  live.overlay.add(layer);
  const drawn = ink(DRAWN, WB.green, 0.011);
  const strike = ink(STRIKE, WB.red, 0.012);
  const fresh = ink(NEWLINE, WB.blue, 0.011);
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(WB.replace.old[2] + 0.16, 0.05), fxMat("#ffffff", 0.2, 0.999));
  veil.name = "fx.veil";
  veil.position.set(WB.replace.old[0] + WB.replace.old[2] / 2 + 0.05, WB.replace.old[1], 0.0015);
  const pointers = WB.view.targets.map(([x, y]) => ink(rect(x, y, WB.view.box[0], WB.view.box[1]), WB.view.color, 0.016, 0.003, 0.8));
  const card = new THREE.Group();
  card.name = "fx.card";
  const cardFace = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.003), new THREE.MeshStandardMaterial({ color: "#ffe07a", roughness: 0.8 }));
  cardFace.name = "fx.card.face";
  const cardInk = ink(CARDTEXT, WB.blue, 0.006);
  cardInk.group.position.z = 0.002;
  const magnet = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 16), fxMat(WB.red, 0.4));
  magnet.rotation.x = Math.PI / 2;
  magnet.position.set(-0.01, 0.035, 0.008);
  magnet.name = "fx.magnet";
  card.add(cardFace, cardInk.group, magnet);
  card.position.set(WB.insert.card[0], WB.insert.card[1], 0.003);
  const flash = new THREE.Group();
  flash.name = "fx.flash";
  const flashMat = fxMat("#fff3c4", 3, 0.95);
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 10), flashMat);
  core.name = "fx.flash.core";
  flash.add(core);
  for (let i = 0; i < 8; i++) {
    const ray = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.012, 0.012), flashMat);
    ray.name = "fx.flash.ray";
    ray.rotation.z = (i / 8) * Math.PI;
    flash.add(ray);
  }
  const brackets = ink([...[-1, 1].flatMap((sx) => [-1, 1].flatMap((sy): Seg[] => [[sx * 0.78, sy * 0.47 + CY, sx * 0.62, sy * 0.47 + CY], [sx * 0.78, sy * 0.47 + CY, sx * 0.78, sy * 0.33 + CY]]))], "#ffb347", 0.02, 0.003, 1);
  const tmp = new THREE.Vector3();
  layer.add(drawn.group, strike.group, fresh.group, veil, card, brackets.group, ...pointers.map((p) => p.group));
  live.root.add(flash);
  const L = WB.list;
  const scroll = makeScroll(live);
  const pages: Ink[] = [1, 2].map((k) => ink([...scribble(-0.55, CY + 0.3, 0.7, 5, 31 + k * 7), ...rect(0.3, CY, 0.36, 0.22), ...arrow(-0.2, CY - 0.05, 0.08, CY), ...scribble(-0.5, CY - 0.25, 0.6, 5, 61 + k * 5)], k % 2 ? WB.red : WB.blue, 0.012));
  for (const pg of pages) layer.add(pg.group);
  const showPage = (index: number, dy: number, opacity: number) => {
    const v = ((index % L.variants) + L.variants) % L.variants;
    if (v === 0) {
      for (const p of scroll.parts) {
        p.o.position.y = p.y + dy;
        p.o.visible = opacity > 0.01;
        for (const m of p.mats) {
          m.transparent = opacity < 0.999;
          m.opacity = opacity;
        }
      }
    } else {
      const pg = pages[v - 1];
      pg.group.position.y = dy;
      pg.show(1, opacity);
    }
  };
  return (st: FxState) => {
    const id = st.move;
    const loop = st.phase === "loop";
    const t = st.t;
    const C = WB.create;
    if (id === "artifact_create.whiteboard" && loop) drawn.show(clamp01((t - C.draw[0]) / (C.draw[1] - C.draw[0])), 1 - ramp(t, C.loop - C.erase, C.loop));
    else drawn.show(0, 0);
    const R = WB.replace;
    if (id === "artifact_str_replace.whiteboard" && loop) {
      const fade = 1 - ramp(t, R.loop - 0.3, R.loop);
      strike.show(clamp01((t - R.strike[0]) / (R.strike[1] - R.strike[0])), fade);
      fresh.show(clamp01((t - R.write[0]) / (R.write[1] - R.write[0])), fade);
      veil.visible = true;
      (veil.material as THREE.MeshStandardMaterial).opacity = 0.85 * ramp(t, R.strike[1], R.write[0]) * fade;
      (veil.material as THREE.MeshStandardMaterial).transparent = true;
    } else {
      strike.show(0, 0);
      fresh.show(0, 0);
      veil.visible = false;
    }
    if (id === "artifact_view.whiteboard" && loop) {
      const V = WB.view;
      const span = V.loop / V.targets.length;
      const i = Math.min(V.targets.length - 1, Math.floor(t / span));
      pointers.forEach((p, j) => p.show(1, j === i ? bump(t - i * span, span * 0.2, span * 0.95, span * 0.4) : 0));
    } else pointers.forEach((p) => p.show(0, 0));
    const I = WB.insert;
    if (id === "artifact_insert.whiteboard" && loop) {
      card.visible = t > I.stick - 0.05 && t < I.loop - 0.02;
      card.scale.setScalar(1 - ramp(t, I.loop - 0.3, I.loop) * 0.999);
      cardInk.show(1);
      magnet.visible = t > I.magnet;
    } else card.visible = false;
    const E = WB.export;
    if (id === "artifact_export.whiteboard" && loop) {
      const k = bump(t, E.flash - 0.04, E.flash + 0.3, 0.04);
      brackets.show(1, bump(t, E.flash - 0.05, E.flash + 0.8, 0.5));
      flash.visible = k > 0.01 && !!st.actor;
      if (st.actor) {
        const a = palmWorld(st.actor, "L").add(palmWorld(st.actor, "R")).multiplyScalar(0.5);
        const fwd = tmp.set(Math.sin(st.actor.heading), 0, Math.cos(st.actor.heading));
        flash.position.copy(a).addScaledVector(fwd, E.star).add(new THREE.Vector3(0, 0.02, 0));
        flash.lookAt(a.clone().addScaledVector(fwd, -1));
      }
      flash.scale.setScalar(0.3 + 1.1 * k);
      flashMat.opacity = 0.95 * k;
    } else {
      flash.visible = false;
      brackets.show(0, 0);
    }
    for (const p of scroll.parts) {
      p.o.position.y = p.y;
      p.o.visible = true;
      for (const m of p.mats) {
        m.opacity = 1;
        m.transparent = false;
      }
    }
    for (const pg of pages) pg.show(0, 0);
    if (id === "artifact_list.whiteboard" && st.phase !== "idle") {
      const at = st.phase === "loop" ? listScroll(st.cycle, t) : st.phase === "exit" ? Math.round(listScroll(st.cycle, WB.list.loop)) : 0;
      const back = st.phase === "exit" ? smooth(st.k) : 0;
      const i = Math.floor(at + 1e-6);
      const frac = at - i;
      if (back > 0) {
        if (((i % L.variants) + L.variants) % L.variants !== 0) {
          showPage(i, 0, 1 - back);
          showPage(0, 0, back);
        }
      } else {
        showPage(i, L.lift * frac, 1 - frac);
        if (frac > 0.001) showPage(i + 1, -L.lift * (1 - frac), frac);
      }
    }
  };
}
