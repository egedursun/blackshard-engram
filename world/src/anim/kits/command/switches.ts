import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fxMat } from "../../../fx/glow";
import { text } from "../../../fx/glyph";
import { C } from "../../../items/kit";
import { SWITCH } from "../../../items/command/komuta";
import { BRAND } from "../../../scene/theme";
import type { Frame } from "../../frame";
import { smooth } from "../../sequence";
import { leanBody, nudge } from "../../stance";
import { body, bump, clamp01, hand, held, lerp3, ramp, spotOf, vec } from "../kit";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase } from "../types";
import { instanceNear, noise, overlayMesh, placeInstance, resetInstance, stepIn, type InstRef } from "./common";
import * as Facet from "../../../items/facet";
import { setGeometry } from "../../../scene/geometry";

export const PANEL = {
  enter: 0.9,
  exit: 0.8,
  gap: 0.16,
  gaps: { trigger_create: 0.1, trigger_list: 0.2 } as Record<string, number>,
  rows: [1.08, 0.82, 0.56],
  cols: 4,
  face: SWITCH.bodyZ + SWITCH.bodyD / 2,
  inner: SWITCH.bodyD / 2,
  back: SWITCH.bodyZ + SWITCH.bodyD / 2 - 0.019,
  palm: 0.05,
  socket: { col: 3, row: 2 },
  slot: { col: 0, row: 0 },
  plugs: { a: { col: 0, row: 0 }, b: { col: 1, row: 0 }, end: { col: 2, row: 1 } },
  del: { col: 1, row: 0 },
  turns: { trigger_create: 2.8, trigger_update: 3.4, trigger_list: 2.6, trigger_history: 3.0, trigger_delete: 3.0 } as Record<string, number>,
  create: { take: [0.05, 0.35], come: [0.35, 0.85], seat: [0.85, 1.1], twist: [1.1, 1.45], lit: 1.42, rise: [1.5, 2.2], clear: [0.0, 0.3], hinge: 0.2, out: 0.06, turn: -0.5, lead: 0.08, swap: 0.1 },
  update: { pull: [0.3, 0.65], move: [0.65, 1.35], push: [1.35, 1.6], back: [1.9, 2.25], move2: [2.25, 2.95], push2: [2.95, 3.2], lean: 0.25 },
  list: { reach: [0.15, 0.55], press: [0.55, 0.78], show: [0.7, 2.25], button: { x: 0.22, y: 1.42 } },
  history: { chin: [0.15, 0.6], swipe: [1.0, 1.7], speed: 0.07, bars: 13, step: 0.028, screen: { x: -0.2, y: 1.42, w: 0.36, h: 0.16 } },
  remove: { reach: [0.15, 0.5], lever: [0.5, 0.85], off: 0.78, grab: [0.9, 1.2], out: [1.2, 1.7], fade: [1.85, 2.2], free: [2.0, 2.45], back: [2.45, 2.85], pull: 0.15, lean: -0.08, reachLean: 0.4 },
  module: { w: 0.1475, h: 0.2, d: 0.024 },
  lamp: { dx: -0.045, dy: -0.055, z: 0.026 },
  jack: { dx: 0.045, dy: -0.055, z: 0.026 },
  lever: { dy: 0.018, z: 0.05, tilt: -0.55 },
  colors: { ok: BRAND.success, fail: BRAND.destructive, wait: BRAND.warning, lit: BRAND.cyan, halo: BRAND.cyan, digits: BRAND.warning },
};

export function moduleX(w: number, c: number): number {
  const inner = w - 0.04;
  const mw = (inner - 0.12) / PANEL.cols;
  return -inner / 2 + 0.06 + mw * (c + 0.5);
}

type Cell = { col: number; row: number };

function M(ctx: Ctx, x: number, y: number, z: number): Vec3 {
  return spotOf(ctx).model(x, y, z);
}

function W(ctx: Ctx): number {
  return spotOf(ctx).place.w;
}

function fz(): number {
  return PANEL.face;
}

function cellAt(w: number, c: Cell): { x: number; y: number } {
  return { x: moduleX(w, c.col), y: PANEL.rows[c.row] };
}

function jack(w: number, c: Cell): Vec3 {
  const p = cellAt(w, c);
  return [p.x + PANEL.jack.dx, p.y + PANEL.jack.dy, fz() + PANEL.jack.z];
}

function lampAt(w: number, c: Cell): Vec3 {
  const p = cellAt(w, c);
  return [p.x + PANEL.lamp.dx, p.y + PANEL.lamp.dy, fz() + PANEL.lamp.z];
}

function restHand(f: Frame, side: "L" | "R"): Vec3 {
  return body(f, [side === "L" ? 0.19 : -0.19, 0.88, 0.07]);
}

function hinge(f: Frame, a: number): void {
  nudge(f.body, "hips", a);
  nudge(f.body, "spine", 0.12 * a);
  nudge(f.body, "head", -0.45 * a);
  f.body.hips = [f.body.hips[0], f.body.hips[1] - 0.05 * a, f.body.hips[2] - 0.12 * a];
}

function modulePath(ctx: Ctx, f: Frame, t: number): Vec3 {
  const C2 = PANEL.create;
  const w = W(ctx);
  const s = cellAt(w, PANEL.slot);
  const z = fz() + PANEL.module.d / 2;
  const chest = body(f, [0.04, 1.02, 0.3]);
  const front = M(ctx, s.x, s.y, z + C2.out);
  const seat = M(ctx, s.x, s.y, z);
  return vec(t, [
    [C2.take[1], chest],
    [C2.come[1], front],
    [C2.seat[1], seat],
  ]);
}

function create(ctx: Ctx, f: Frame, t: number): Frame {
  const C2 = PANEL.create;
  const L = PANEL.turns.trigger_create;
  const w = W(ctx);
  const s = cellAt(w, PANEL.slot);
  const yaw = spotOf(ctx).place.yaw;
  const bend = PANEL.create.hinge * bump(t, C2.take[1], C2.rise[1], 0.75);
  hinge(f, bend);
  const p = modulePath(ctx, f, t);
  const grip = ramp(t, C2.take[0], C2.take[1]) * (1 - ramp(t, C2.rise[0], C2.rise[1] - 0.1));
  const twist = C2.turn * (1 - ramp(t, C2.twist[0], C2.twist[1])) * ramp(t, C2.come[0], C2.come[1]);
  const across: Vec3 = [M(ctx, 1, 0, 0)[0] - M(ctx, 0, 0, 0)[0], 0, M(ctx, 1, 0, 0)[2] - M(ctx, 0, 0, 0)[2]];
  const into: Vec3 = [M(ctx, 0, 0, -1)[0] - M(ctx, 0, 0, 0)[0], 0, M(ctx, 0, 0, -1)[2] - M(ctx, 0, 0, 0)[2]];
  const lead = PANEL.create.lead;
  const side = (k: number, d: number): Vec3 => [p[0] + across[0] * k * Math.cos(twist) + into[0] * d, p[1] + k * Math.sin(twist), p[2] + across[2] * k * Math.cos(twist) + into[2] * d];
  const pl = side(-0.085, lead);
  const pr = side(0.07, 0);
  f.hands.L = hand(lerp3(restHand(f, "L"), pl, grip), 1, { elbow: [0.8, -0.9, -0.2], wrist: [0, 0, -0.9] });
  const help = ramp(t, C2.take[0], C2.take[0] + 0.3) * (1 - ramp(t, C2.come[0] + 0.1, C2.come[1] + 0.1));
  f.hands.R = hand(lerp3(restHand(f, "R"), pr, help), 1, { elbow: [-0.8, -0.9, -0.2], wrist: [0, 0, 0.9] });
  const inHand = ramp(t, C2.take[0], C2.take[1]) * (1 - ramp(t, C2.seat[1] - C2.swap, C2.seat[1] + C2.swap));
  if (inHand > 0.01) f.held = [held("switch_module", null, inHand, { at: [p[0], p[1] - PANEL.module.h / 2, p[2]], rot: [0, yaw - f.heading, twist] })];
  const lamp = lampAt(w, PANEL.slot);
  const at = t < C2.come[0] ? p : t < C2.rise[0] ? M(ctx, s.x, s.y, fz()) : M(ctx, lamp[0], lamp[1], lamp[2]);
  const back = M(ctx, s.x, PANEL.rows[0] + 0.15, fz());
  f.look = { p: lerp3(back, at, bump(t, 0.1, L - 0.25, 0.4)), w: 0.85 };
  return f;
}

function plugAt(w: number, t: number): { p: Vec3; out: number; on: number } {
  const U = PANEL.update;
  const a = jack(w, PANEL.plugs.a);
  const b = jack(w, PANEL.plugs.b);
  const pull = ramp(t, U.pull[0], U.pull[1]) * (1 - ramp(t, U.push[0], U.push[1])) + ramp(t, U.back[0], U.back[1]) * (1 - ramp(t, U.push2[0], U.push2[1]));
  const k = ramp(t, U.move[0], U.move[1]) * (1 - ramp(t, U.move2[0], U.move2[1]));
  const base = lerp3(a, b, smooth(k));
  const arc = Math.sin(Math.PI * k) * 0.03;
  return { p: [base[0], base[1] + arc, base[2] + 0.06 * smooth(pull)], out: pull, on: k };
}

function update(ctx: Ctx, f: Frame, t: number): Frame {
  const U = PANEL.update;
  const w = W(ctx);
  const plug = plugAt(w, t);
  f.body = leanBody(f.body, U.lean * bump(t, U.pull[0] - 0.25, U.push2[1] + 0.2, 0.5));
  const grip = bump(t, U.pull[0] - 0.25, U.push2[1] + 0.25, 0.4);
  const p = M(ctx, plug.p[0] - 0.01, plug.p[1] - 0.012, plug.p[2] + PANEL.palm);
  f.hands.L = hand(lerp3(restHand(f, "L"), p, grip), 1, { elbow: [0.8, -0.8, -0.3], wrist: [-0.4 * grip, 0, -0.3] });
  const end = jack(w, PANEL.plugs.end);
  const mid = lerp3(plug.p, end, 0.5);
  const guide = M(ctx, mid[0], mid[1] - 0.14, mid[2] + 0.1 + PANEL.palm);
  const steady = bump(t, U.move[0] - 0.2, U.move2[1] + 0.2, 0.5);
  f.hands.R = hand(lerp3(restHand(f, "R"), guide, 0.15 * steady), 1, { elbow: [-0.7, -1, -0.3] });
  f.look = { p: M(ctx, plug.p[0], plug.p[1] + 0.05, plug.p[2]), w: 0.85 * bump(t, 0.1, PANEL.turns.trigger_update - 0.1, 0.4) };
  return f;
}

function list(ctx: Ctx, f: Frame, t: number): Frame {
  const P = PANEL.list;
  const L = PANEL.turns.trigger_list;
  const w = W(ctx);
  const press = bump(t, P.reach[0], P.press[1] + 0.35, P.press[1] - P.reach[1] + 0.05);
  const tap = bump(t, P.press[0], P.press[1], 0.06);
  const p = M(ctx, P.button.x, P.button.y - 0.015, fz() + 0.044 + PANEL.palm - 0.03 * tap);
  f.hands.R = hand(lerp3(restHand(f, "R"), p, press), 1, { elbow: [-0.6, -0.9, -0.3], wrist: [-0.3 * press, 0, 0.2] });
  const cell = (r: number, c: number): Vec3 => M(ctx, moduleX(w, c), PANEL.rows[r] + 0.13, fz());
  const centre = M(ctx, 0, 1.2, fz());
  const button = M(ctx, P.button.x, P.button.y, fz());
  f.look = {
    p: vec(t, [
      [0, centre],
      [0.4, button],
      [0.85, button],
      [1.15, cell(0, 0)],
      [1.6, cell(0, 3)],
      [2.0, cell(2, 0)],
      [2.35, centre],
      [L, centre],
    ]),
    w: 0.85,
  };
  nudge(f.body, "spine", -0.05 * bump(t, P.show[0], P.show[1] + 0.3, 0.6));
  return f;
}

function history(ctx: Ctx, f: Frame, t: number): Frame {
  const H = PANEL.history;
  const L = PANEL.turns.trigger_history;
  const sc = H.screen;
  const chin = bump(t, H.chin[0], L - 0.15, L - 0.15 - H.chin[0] - 0.9);
  f.hands.R = hand(lerp3(restHand(f, "R"), body(f, [-0.02, 1.43, 0.17]), chin), 1, { elbow: [-0.45, -1, -0.1], wrist: [0.5 * chin, 0, 0.6 * chin] });
  const swipe = bump(t, H.swipe[0] - 0.3, H.swipe[1] + 0.3, H.swipe[1] - H.swipe[0]);
  const along = ramp(t, H.swipe[0], H.swipe[1]);
  const p = M(ctx, sc.x - 0.12 + 0.24 * smooth(along), sc.y - 0.03, fz() + 0.021 + PANEL.palm);
  f.hands.L = hand(lerp3(restHand(f, "L"), p, swipe), 1, { elbow: [0.8, -0.8, -0.3], wrist: [-0.5 * swipe, 0, -0.2] });
  nudge(f.body, "head", 0.04 * Math.sin((t / L) * Math.PI * 4), 0.05 * Math.sin((t / L) * Math.PI * 2));
  f.look = { p: M(ctx, sc.x, sc.y, fz()), w: 0.9 };
  return f;
}

function delPose(t: number): { lever: number; out: number; off: number; gone: number; back: number } {
  const D = PANEL.remove;
  const lever = ramp(t, D.lever[0], D.lever[1]) * (1 - ramp(t, D.back[0], D.back[1]));
  const out = ramp(t, D.out[0], D.out[1]);
  const off = ramp(t, D.off, D.off + 0.08) * (1 - ramp(t, D.back[1] - 0.15, D.back[1]));
  const gone = ramp(t, D.fade[0], D.fade[1]) * (1 - ramp(t, D.back[0], D.back[1]));
  return { lever, out, off, gone, back: ramp(t, D.back[0], D.back[1]) };
}

function leverTip(w: number, c: Cell, k: number): Vec3 {
  const p = cellAt(w, c);
  const a = PANEL.lever.tilt + 1.1 * k;
  return [p.x, p.y + PANEL.lever.dy - 0.03 * k + 0.04 * Math.cos(a), fz() + PANEL.lever.z - 0.04 * Math.sin(a)];
}

function remove(ctx: Ctx, f: Frame, t: number): Frame {
  const D = PANEL.remove;
  const w = W(ctx);
  const c = cellAt(w, PANEL.del);
  const d = delPose(t);
  const tip = leverTip(w, PANEL.del, d.lever);
  const onLever = bump(t, D.reach[0], D.lever[1] + 0.1, D.lever[1] - D.reach[1] + 0.1);
  const grab = bump(t, D.grab[0] - 0.15, D.free[1], D.free[0] - D.grab[1]);
  const z = fz() + PANEL.module.d / 2 + D.pull * smooth(d.out);
  const pl = M(ctx, c.x - PANEL.module.w / 2 - 0.045, c.y - 0.02, z);
  const pr = M(ctx, c.x + 0.03, c.y - PANEL.module.h / 2 - 0.04, z + 0.01);
  f.body = leanBody(f.body, D.reachLean * bump(t, D.grab[0] - 0.25, D.out[0] + 0.25, 0.3) + D.lean * bump(t, D.out[1], D.free[1] + 0.2, 0.15));
  let hl = lerp3(restHand(f, "L"), M(ctx, tip[0], tip[1] + 0.02, tip[2] + PANEL.palm * 0.6), onLever);
  hl = lerp3(hl, pl, grab);
  f.hands.L = hand(hl, 1, { elbow: [0.8, -0.8, -0.3], wrist: [-0.5 * onLever, 0, -0.3 - 0.9 * grab] });
  const support = 0.6 * ramp(t, D.out[1] - 0.15, D.out[1] + 0.15) * (1 - ramp(t, D.free[0], D.free[1]));
  f.hands.R = hand(lerp3(restHand(f, "R"), pr, support), 1, { elbow: [-0.6, -1, -0.2], wrist: [0, 0, 0.3 + 0.9 * support] });
  const L = PANEL.turns.trigger_delete;
  f.look = { p: M(ctx, c.x, c.y + 0.1 * (1 - d.out), z), w: 0.85 * bump(t, 0.05, L - 0.1, 0.4) };
  return f;
}

type Work = (ctx: Ctx, f: Frame, t: number) => Frame;

const WORK: Record<string, Work> = { trigger_create: create, trigger_update: update, trigger_list: list, trigger_history: history, trigger_delete: remove };

const GRIP = /^(switch\.(toggle|module|jack|cable|main|main\.cap|main\.grip|main\.plate|socket|bezel|label|toggle\.base|lamp\.off)|glow\.(lamp|main|history|history\.fail)|screen\.history|panel\.(front|side)|fx\.(pulled|module|plug|cable)(\.(body|lever|lamp))?)$/;

function panelMove(id: string): MoveDef {
  return {
    id,
    group: "tool",
    item: "switch_panel",
    held: id === "trigger_create" ? "switch_module" : null,
    enter: PANEL.enter,
    loop: PANEL.turns[id],
    exit: PANEL.exit,
    facing: "pose",
    allow: [{ body: /^(hand|forearm)/, part: GRIP }],
    frame(ctx: Ctx, phase: Phase, t: number, info: Info) {
      return stepIn(ctx, phase, t, PANEL.enter, PANEL.exit, (f, lt) => WORK[id](ctx, f, lt), PANEL.gaps[id] ?? PANEL.gap, info);
    },
  };
}

const NUMS = ["12", "05", "30", "08", "45", "02", "17", "24", "09", "60", "03"];

type Refs = { module: InstRef | null; toggle: InstRef | null; base: InstRef | null; label: InstRef | null; lamp: InstRef | null; jack: InstRef | null };

function refsAt(live: Live, w: number, c: Cell): Refs {
  const p = cellAt(w, c);
  const z = PANEL.inner;
  const near = 0.02;
  return {
    module: instanceNear(live, "switch.module", [p.x, p.y, z + 0.012], near),
    toggle: instanceNear(live, "switch.toggle", [p.x, p.y + PANEL.lever.dy, z + PANEL.lever.z], near),
    base: instanceNear(live, "switch.toggle.base", [p.x, p.y + 0.01, z + 0.027], near),
    label: instanceNear(live, "switch.label", [p.x, p.y + 0.08, z + 0.0255], near),
    lamp: instanceNear(live, "glow.lamp", [p.x + PANEL.lamp.dx, p.y + PANEL.lamp.dy, z + PANEL.lamp.z], near) ?? instanceNear(live, "switch.lamp.off", [p.x + PANEL.lamp.dx, p.y + PANEL.lamp.dy, z + PANEL.lamp.z], near),
    jack: instanceNear(live, "switch.jack", [p.x + PANEL.jack.dx, p.y + PANEL.jack.dy, z + PANEL.jack.z], near),
  };
}

function hideRefs(r: Refs): void {
  for (const ref of Object.values(r)) placeInstance(ref, null, 0);
}

function showRefs(r: Refs): void {
  for (const ref of Object.values(r)) resetInstance(ref);
}

type Unit = { group: THREE.Group; mats: THREE.MeshStandardMaterial[]; lever: THREE.Mesh; lamp: THREE.Mesh; lampMat: THREE.MeshStandardMaterial };

function unit(parent: THREE.Object3D, name: string, tone: string): Unit {
  const group = new THREE.Group();
  group.name = name;
  group.visible = false;
  parent.add(group);
  const bodyMat = new THREE.MeshStandardMaterial({ color: C.dark, roughness: 0.5, transparent: true });
  const chrome = new THREE.MeshStandardMaterial({ color: C.chrome, roughness: 0.25, metalness: 0.8, transparent: true });
  const trim = new THREE.MeshStandardMaterial({ color: C.trim, roughness: 0.5, transparent: true });
  const ink = new THREE.MeshStandardMaterial({ color: C.ink, roughness: 0.5, transparent: true });
  const box = new THREE.Mesh(new THREE.BoxGeometry(PANEL.module.w, PANEL.module.h, PANEL.module.d), bodyMat);
  box.name = `${name}.body`;
  const label = new THREE.Mesh(new THREE.BoxGeometry(PANEL.module.w - 0.04, 0.016, 0.003), trim);
  label.position.set(0, 0.08, PANEL.module.d / 2 + 0.0015);
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.006), ink);
  base.position.set(0, 0.01, PANEL.module.d / 2 + 0.003);
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.08, 0.024), chrome);
  lever.name = `${name}.lever`;
  const jackM = new THREE.Mesh(Facet.cylinder(0.013, 0.013, 0.004, 16), ink);
  jackM.rotation.x = Math.PI / 2;
  jackM.position.set(PANEL.jack.dx, PANEL.jack.dy, PANEL.module.d / 2 + 0.002);
  const lampMat = fxMat(tone || C.trim, tone ? 1.6 : 0, 1);
  lampMat.transparent = true;
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.014, 0.006), lampMat);
  lamp.name = `${name}.lamp`;
  lamp.position.set(PANEL.lamp.dx, PANEL.lamp.dy, PANEL.module.d / 2 + 0.003);
  for (const m of [box, label, base, lever, jackM, lamp]) {
    m.castShadow = false;
    group.add(m);
  }
  return { group, mats: [bodyMat, chrome, trim, ink, lampMat], lever, lamp, lampMat };
}

function setLever(u: Unit, k: number): void {
  u.lever.position.set(0, PANEL.lever.dy - 0.03 * k, PANEL.lever.z - PANEL.module.d / 2 - 0.012);
  u.lever.rotation.x = PANEL.lever.tilt + 1.1 * k;
}

function fade(u: Unit, k: number): void {
  u.group.visible = k > 0.01;
  for (const m of u.mats) m.opacity = k;
}

function toneOf(r: number, c: number): string {
  const s = Math.sin((r * 5 + c) * 127.1 + 311.7) * 43758.5453;
  return [C.glow, C.violet, C.rose, ""][Math.floor((s - Math.floor(s)) * 4)];
}

function backGlow(parent: THREE.Object3D, w: number, h: number, color: string, name: string): THREE.Mesh {
  const m = overlayMesh(parent, new THREE.BoxGeometry(w, h, 0.003), fxMat(color, 2.2, 1), name);
  (m.material as THREE.MeshStandardMaterial).transparent = true;
  return m;
}

function panelFx(live: Live) {
  const w = live.place.w;
  const glass = live.place.glass;
  const z = fz();
  const bz = PANEL.back - 0.004;
  const slot = cellAt(w, PANEL.slot);
  const del = cellAt(w, PANEL.del);
  const slotRefs = refsAt(live, w, PANEL.slot);
  const delRefs = refsAt(live, w, PANEL.del);
  const socket = overlayMesh(live.overlay, new THREE.BoxGeometry(PANEL.module.w + 0.01, PANEL.module.h, 0.006), new THREE.MeshStandardMaterial({ color: C.trim, roughness: 0.5 }), "fx.socket");
  socket.position.set(slot.x, slot.y, z + 0.003);
  const delSocket = overlayMesh(live.overlay, new THREE.BoxGeometry(PANEL.module.w + 0.01, PANEL.module.h, 0.006), new THREE.MeshStandardMaterial({ color: C.trim, roughness: 0.5 }), "fx.socket");
  delSocket.position.set(del.x, del.y, z + 0.003);
  const fresh = unit(live.overlay, "fx.module", toneOf(PANEL.slot.row, PANEL.slot.col));
  fresh.group.position.set(slot.x, slot.y, z + PANEL.module.d / 2);
  setLever(fresh, 0);
  const pulled = unit(live.overlay, "fx.pulled", toneOf(PANEL.del.row, PANEL.del.col));
  setLever(pulled, 0);
  const slotBack = backGlow(live.overlay, 0.07, 0.034, toneOf(PANEL.slot.row, PANEL.slot.col) || PANEL.colors.lit, "fx.lamp.back");
  const sl = lampAt(w, PANEL.slot);
  slotBack.position.set(sl[0], sl[1], bz);
  const delBack = backGlow(live.overlay, 0.07, 0.034, toneOf(PANEL.del.row, PANEL.del.col) || PANEL.colors.lit, "fx.lamp.back");
  const dl = lampAt(w, PANEL.del);
  delBack.position.set(dl[0], dl[1], bz);
  const cable = live.part("switch.cable");
  const dynamic = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: C.rose, roughness: 0.6 }));
  dynamic.name = "fx.cable";
  dynamic.visible = false;
  dynamic.castShadow = false;
  live.overlay.add(dynamic);
  const plug = overlayMesh(live.overlay, Facet.cylinder(0.014, 0.014, 0.04, 12), new THREE.MeshStandardMaterial({ color: C.dark, roughness: 0.4 }), "fx.plug");
  plug.rotation.x = Math.PI / 2;
  const la = lampAt(w, PANEL.plugs.a);
  const lb = lampAt(w, PANEL.plugs.b);
  const plugLamp = overlayMesh(live.overlay, new THREE.BoxGeometry(0.036, 0.018, 0.008), fxMat(PANEL.colors.wait, 2.2), "fx.lamp.plug");
  plugLamp.position.set(la[0], la[1], la[2] + 0.002);
  const plugLamp2 = overlayMesh(live.overlay, new THREE.BoxGeometry(0.036, 0.018, 0.008), fxMat(PANEL.colors.ok, 2.2), "fx.lamp.plug");
  plugLamp2.position.set(lb[0], lb[1], lb[2] + 0.002);
  const backA = backGlow(live.overlay, 0.07, 0.034, PANEL.colors.wait, "fx.lamp.plug.back");
  backA.position.set(la[0], la[1], bz);
  const backB = backGlow(live.overlay, 0.07, 0.034, PANEL.colors.ok, "fx.lamp.plug.back");
  backB.position.set(lb[0], lb[1], bz);
  const digitMat = fxMat(PANEL.colors.digits, 2.6, 1);
  digitMat.transparent = true;
  const digits: THREE.Group[] = [];
  let n = 0;
  PANEL.rows.forEach((y, r) => {
    for (let c = 0; c < PANEL.cols; c++) {
      if (r === PANEL.socket.row && c === PANEL.socket.col) continue;
      const g = text(NUMS[n++ % NUMS.length], 0.06, digitMat, 0.3);
      g.position.set(moduleX(w, c), y + 0.125, z + 0.04);
      g.visible = false;
      live.overlay.add(g);
      digits.push(g);
    }
  });
  const btn = PANEL.list.button;
  const haloMat = fxMat(PANEL.colors.halo, 2.4, 1);
  haloMat.transparent = true;
  haloMat.side = THREE.DoubleSide;
  const halo = overlayMesh(live.overlay, Facet.band(0.12, 0.008, 40), haloMat, "fx.main.halo");
  halo.position.set(btn.x, btn.y, z + 0.03);
  const haloBack = overlayMesh(live.overlay, Facet.band(0.12, 0.008, 40), haloMat, "fx.main.halo");
  haloBack.position.set(btn.x, btn.y, bz);
  const H = PANEL.history;
  const sc = H.screen;
  const screenMat = new THREE.MeshStandardMaterial({ color: "#0b1622", emissive: new THREE.Color("#12324d"), emissiveIntensity: 0.6, roughness: 0.25 });
  const cover = overlayMesh(live.overlay, new THREE.PlaneGeometry(sc.w + 0.02, sc.h + 0.004), screenMat, "fx.history.cover");
  cover.position.set(sc.x, sc.y, z + 0.022);
  const coverBack = overlayMesh(live.overlay, new THREE.PlaneGeometry(sc.w + 0.02, sc.h + 0.004), screenMat, "fx.history.cover");
  coverBack.position.set(sc.x, sc.y, bz);
  coverBack.rotation.y = Math.PI;
  const barGeo = new THREE.BoxGeometry(0.016, 1, 0.003);
  const bars: THREE.Mesh[][] = [z + 0.024, bz - 0.002].map(() => {
    const row: THREE.Mesh[] = [];
    for (let i = 0; i < H.bars; i++) row.push(overlayMesh(live.overlay, barGeo, fxMat(PANEL.colors.ok, 1.8), "fx.history"));
    return row;
  });
  const barZ = [z + 0.024, bz - 0.002];
  return (st: FxState) => {
    const id = st.move;
    const phase = st.phase;
    const loop = phase === "loop";
    const active = phase === "enter" || phase === "loop" || phase === "exit";
    const t = st.t;
    socket.visible = false;
    delSocket.visible = false;
    fade(fresh, 0);
    fade(pulled, 0);
    slotBack.visible = false;
    delBack.visible = false;
    plug.visible = false;
    plugLamp.visible = false;
    plugLamp2.visible = false;
    backA.visible = false;
    backB.visible = false;
    dynamic.visible = false;
    halo.visible = false;
    haloBack.visible = false;
    if (cable) cable.visible = true;
    for (const g of digits) g.visible = false;
    for (const row of bars) for (const b of row) b.visible = false;
    cover.visible = false;
    coverBack.visible = false;
    showRefs(slotRefs);
    showRefs(delRefs);
    if (!active) return;
    if (id === "trigger_create") {
      const C2 = PANEL.create;
      hideRefs(slotRefs);
      socket.visible = true;
      let k = 1;
      let lit = 1;
      let turn = 0;
      const base = toneOf(PANEL.slot.row, PANEL.slot.col) ? 1 : 0;
      if (phase === "enter") {
        k = 1 - smooth(st.k);
        lit = base;
      } else if (loop) {
        const seated = ramp(t, C2.seat[1] - C2.swap, C2.seat[1] + C2.swap);
        const old = st.cycle > 0 ? 1 - ramp(t, C2.clear[0], C2.clear[1]) : 0;
        k = Math.max(seated, old);
        if (t >= C2.seat[1] - C2.swap) {
          turn = C2.turn * (1 - ramp(t, C2.twist[0], C2.twist[1]));
          lit = ramp(t, C2.lit, C2.lit + 0.12);
        }
      } else if (st.stopped && st.stopped.phase === "loop" && st.stopped.t < C2.seat[1]) {
        k = smooth(clamp01(st.k * 1.6 - 0.3));
        lit = base;
      } else if (st.stopped && st.stopped.phase === "enter") {
        k = smooth(st.k);
        lit = base;
      } else lit = base ? 1 : 1 - smooth(st.k);
      fade(fresh, k);
      fresh.group.position.set(slot.x, slot.y, z + PANEL.module.d / 2);
      fresh.group.rotation.z = turn;
      fresh.lampMat.emissiveIntensity = 1.8 * lit;
      fresh.lampMat.color.set(lit > 0.02 ? toneOf(PANEL.slot.row, PANEL.slot.col) || PANEL.colors.lit : C.trim);
      if (glass) {
        slotBack.visible = k * lit > 0.02;
        (slotBack.material as THREE.MeshStandardMaterial).opacity = k * lit;
      }
    }
    if (id === "trigger_update" && loop) {
      const p = plugAt(w, t);
      if (cable) cable.visible = false;
      const end = jack(w, PANEL.plugs.end);
      const a = new THREE.Vector3(p.p[0], p.p[1], p.p[2] + 0.02);
      const b = new THREE.Vector3(end[0], end[1], end[2] + 0.004);
      const mid = a.clone().lerp(b, 0.5);
      const curve = new THREE.CatmullRomCurve3([a, new THREE.Vector3(a.x + 0.02, a.y - 0.12, a.z + 0.05), new THREE.Vector3(mid.x, Math.min(a.y, b.y) - 0.16, mid.z + 0.08), new THREE.Vector3(b.x, b.y - 0.06, b.z + 0.04), b]);
      dynamic.geometry.dispose();
      setGeometry(dynamic, Facet.tube(curve, 32, 0.008, 8, false));
      dynamic.visible = true;
      plug.visible = true;
      plug.position.set(p.p[0], p.p[1], p.p[2] + 0.01);
      const inB = p.on >= 0.5;
      const seated = p.out < 0.15;
      plugLamp.visible = !inB && seated;
      plugLamp2.visible = inB && seated;
      if (glass) {
        backA.visible = plugLamp.visible;
        backB.visible = plugLamp2.visible;
      }
    }
    if (id === "trigger_list" && loop) {
      const P = PANEL.list;
      const k = ramp(t, P.show[0], P.show[0] + 0.25) * (1 - ramp(t, P.show[1], P.show[1] + 0.25));
      digitMat.opacity = k;
      digits.forEach((g, i) => {
        const r = Math.floor(i / PANEL.cols);
        const pop = ramp(t, P.show[0] + i * 0.03, P.show[0] + 0.2 + i * 0.03);
        const s = (0.5 + 0.5 * pop) * (k > 0 ? 1 : 0);
        g.visible = k * pop > 0.02;
        g.scale.set(s, s, s);
        g.rotation.y = glass ? Math.PI : 0;
        g.position.y = PANEL.rows[r] + 0.125;
      });
      const flash = bump(t, P.press[0], P.press[1] + 0.35, 0.1);
      halo.visible = flash > 0.02;
      haloBack.visible = glass && halo.visible;
      haloMat.opacity = flash;
      halo.scale.setScalar(0.85 + 0.3 * flash);
      haloBack.scale.copy(halo.scale);
    }
    if (id === "trigger_history") {
      const k = phase === "loop" ? 1 : phase === "enter" ? smooth(st.k) : 1 - smooth(st.k);
      cover.visible = true;
      coverBack.visible = glass;
      screenMat.emissiveIntensity = 0.3 + 0.3 * k;
      const off = ((loop ? t : 0) * H.speed + (loop ? st.cycle : 0) * H.speed * PANEL.turns.trigger_history) / H.step;
      bars.forEach((row, side) => {
        if (side === 1 && !glass) return;
        for (let i = 0; i < H.bars; i++) {
          const slotX = i - (off % 1);
          const x = sc.x - sc.w / 2 + 0.01 + slotX * H.step;
          const b = row[i];
          if (x < sc.x - sc.w / 2 + 0.005 || x > sc.x + sc.w / 2 - 0.005) continue;
          const idx = i + Math.floor(off);
          const h = 0.025 + noise(idx * 3.3) * 0.1;
          const bad = noise(idx * 7.1) > 0.72;
          b.visible = k > 0.02;
          b.position.set(x, sc.y - sc.h / 2 + 0.01 + h / 2, barZ[side]);
          b.scale.set(1, h, 1);
          const m = b.material as THREE.MeshStandardMaterial;
          const color = bad ? PANEL.colors.fail : PANEL.colors.ok;
          m.color.set(color);
          m.emissive.set(color);
          m.emissiveIntensity = 1.8 * k;
        }
      });
    }
    if (id === "trigger_delete") {
      const D = PANEL.remove;
      hideRefs(delRefs);
      const d = loop ? delPose(t) : { lever: 0, out: 0, off: 0, gone: 0, back: 0 };
      const returning = loop && t >= D.back[0];
      const k = returning ? smooth(d.back) : 1 - d.gone;
      fade(pulled, k);
      const out = returning ? 0 : D.pull * smooth(d.out);
      delSocket.visible = loop && (out > 0.02 || d.gone > 0 || returning);
      pulled.group.position.set(del.x, del.y, z + PANEL.module.d / 2 + out);
      setLever(pulled, d.lever);
      const on = 1 - d.off;
      pulled.lampMat.emissiveIntensity = 1.6 * on;
      pulled.lampMat.color.set(on > 0.5 ? toneOf(PANEL.del.row, PANEL.del.col) || PANEL.colors.lit : C.trim);
      if (glass) {
        delBack.visible = on * k > 0.02 && out < 0.02;
        (delBack.material as THREE.MeshStandardMaterial).opacity = on * k;
      }
    }
  };
}

export const SWITCH_KIT: Kit = { kind: "switch_panel", face: 2, upright: 1, moves: Object.keys(PANEL.turns).map(panelMove), fx: panelFx };

