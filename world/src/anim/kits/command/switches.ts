import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fxMat } from "../../../fx/glow";
import { text } from "../../../fx/glyph";
import { C } from "../../../items/kit";
import { SWITCH } from "../../../items/command/komuta";
import type { Frame } from "../../frame";
import { smooth } from "../../sequence";
import { crouchBody, leanBody, nudge } from "../../stance";
import { body, bump, hand, held, lerp3, ramp, spotOf, vec } from "../kit";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase } from "../types";
import { instanceNear, noise, overlayMesh, placeInstance, resetInstance, stepIn, type InstRef } from "./common";

export const PANEL = {
  enter: 0.9,
  exit: 0.8,
  gap: 0.14,
  rows: [1.08, 0.82, 0.56],
  cols: 4,
  face: SWITCH.bodyZ + SWITCH.bodyD / 2,
  palm: 0.06,
  socket: { col: 3, row: 2 },
  crouch: { depth: 1.1, lean: 0.5, enter: 1.3, exit: 1.1, gap: 0.04 },
  lean: 0.2,
  see: 0.32,
  delLean: 0.32,
  lookUp: 0.2,
  leanGap: 0.1,
  turns: { trigger_create: 2.3, trigger_update: 3.6, trigger_list: 2.3, trigger_history: 3.0, trigger_delete: 2.6 } as Record<string, number>,
  create: { come: [0.0, 0.55], seat: [0.55, 0.95], twist: [0.95, 1.3], lit: 1.25, leave: [1.35, 1.85], fade: [1.9, 2.25] },
  update: { pull: [0.3, 0.65], move: [0.65, 1.35], push: [1.35, 1.6], back: [1.9, 2.25], move2: [2.25, 2.95], push2: [2.95, 3.2] },
  list: { press: [0.35, 0.65], show: [0.6, 2.0] },
  del: { lever: [0.25, 0.75], off: 0.6, grab: [0.85, 1.15], out: [1.15, 1.65], hold: 1.95, back: [1.95, 2.45] },
  history: { tap: [1.0, 1.4], speed: 0.07, bars: 14, step: 0.028 },
  module: { w: 0.1475, h: 0.2, d: 0.03 },
  pullOut: 0.13,
  plugOut: 0.06,
  near: 0.01,
};

export function moduleX(w: number, c: number): number {
  const inner = w - 0.04;
  const mw = (inner - 0.12) / PANEL.cols;
  return -inner / 2 + 0.06 + mw * (c + 0.5);
}

function M(ctx: Ctx, x: number, y: number, z: number): Vec3 {
  return spotOf(ctx).model(x, y, z);
}

function W(ctx: Ctx): number {
  return spotOf(ctx).place.w;
}

function fz(): number {
  return PANEL.face;
}

function jack(w: number, c: number, r: number): Vec3 {
  return [moduleX(w, c) + 0.045, PANEL.rows[r] - 0.065, fz() + 0.034];
}

const OPTS = {
  L: { elbow: [0.8, -0.8, -0.3] as Vec3, wrist: [-0.5, 0, -0.2] as Vec3 },
  R: { elbow: [-0.8, -0.8, -0.3] as Vec3, wrist: [-0.5, 0, 0.2] as Vec3 },
};

function restHand(f: Frame, side: "L" | "R"): Vec3 {
  return body(f, [side === "L" ? 0.19 : -0.19, 0.9, 0.06]);
}

function create(ctx: Ctx, f: Frame, t: number): Frame {
  const C2 = PANEL.create;
  const w = W(ctx);
  const sx = moduleX(w, PANEL.socket.col);
  const sy = PANEL.rows[PANEL.socket.row];
  const ready = body(f, [-0.16, 0.74, 0.3]);
  const at = M(ctx, sx, sy, fz() + PANEL.palm + 0.02);
  const into = M(ctx, sx, sy, fz() + PANEL.palm - 0.005);
  const p = vec(t, [
    [0, ready],
    [C2.come[1], at],
    [C2.seat[1], into],
    [C2.leave[0], into],
    [C2.leave[1], ready],
  ]);
  const twist = bump(t, C2.twist[0], C2.twist[1] + 0.05, 0.15);
  f.hands.R = hand(p, 1, { elbow: [-0.8, -0.6, -0.3], wrist: [-0.4, 0, 0.2], twist: 1.2 * twist });
  f.hands.L = hand(body(f, [0.2, 0.74, 0.22]), 1, { elbow: [0.8, -0.8, -0.2] });
  const inHand = ramp(t, 0, 0.25) * (1 - ramp(t, C2.seat[1] - 0.05, C2.seat[1] + 0.05));
  if (inHand > 0.01) f.held = [held("switch_module", "R", inHand, { rot: [-Math.PI / 2, 0, 0] })];
  f.look = { p: M(ctx, sx, sy, fz()), w: 0.85 };
  return f;
}

function crouchWork(ctx: Ctx, phase: Phase, t: number, info: Info, loop: (f: Frame, t: number) => Frame): Frame {
  const C2 = PANEL.crouch;
  return stepIn(ctx, phase, t, C2.enter, C2.exit, (f, lt) => {
    f.body = crouchBody(C2.depth, C2.lean);
    return loop(f, lt);
  }, C2.gap, info);
}

function plugAt(w: number, cycle: number, t: number): { p: Vec3; out: number; on: number } {
  const U = PANEL.update;
  const a = jack(w, 0, 0);
  const b = jack(w, 1, 0);
  const pull = ramp(t, U.pull[0], U.pull[1]) * (1 - ramp(t, U.push[0], U.push[1])) + ramp(t, U.back[0], U.back[1]) * (1 - ramp(t, U.push2[0], U.push2[1]));
  const k = ramp(t, U.move[0], U.move[1]) * (1 - ramp(t, U.move2[0], U.move2[1]));
  void cycle;
  const base = lerp3(a, b, k);
  return { p: [base[0], base[1], base[2] + PANEL.plugOut * smooth(pull)], out: pull, on: k };
}

function update(ctx: Ctx, f: Frame, t: number, cycle: number): Frame {
  const U = PANEL.update;
  const plug = plugAt(W(ctx), cycle, t);
  f.body = leanBody(f.body, PANEL.lean);
  const grip = bump(t, U.pull[0] - 0.25, U.push2[1] + 0.25, 0.4);
  const p = M(ctx, plug.p[0], plug.p[1], plug.p[2] + PANEL.palm);
  f.hands.L = hand(lerp3(restHand(f, "L"), p, grip), 1, OPTS.L);
  f.hands.R = hand(restHand(f, "R"), 1, { elbow: [-0.6, -1, -0.3] });
  f.look = { p: M(ctx, plug.p[0], plug.p[1] + PANEL.lookUp, plug.p[2]), w: 0.85 };
  return f;
}

function list(ctx: Ctx, f: Frame, t: number): Frame {
  const P = PANEL.list;
  const press = bump(t, P.press[0] - 0.25, P.press[1] + 0.3, 0.2);
  const tap = bump(t, P.press[0] + 0.05, P.press[1], 0.05);
  const p = M(ctx, 0.22, 1.42, fz() + 0.034 + PANEL.palm - 0.02 * tap);
  f.hands.R = hand(lerp3(restHand(f, "R"), p, press), 1, OPTS.R);
  f.look = { p: M(ctx, 0, 1.15, fz()), w: 0.8 };
  nudge(f.body, "head", 0.06 * ramp(t, P.show[0], P.show[0] + 0.3));
  return f;
}

function history(ctx: Ctx, f: Frame, t: number): Frame {
  const H = PANEL.history;
  const tap = bump(t, H.tap[0] - 0.3, H.tap[1] + 0.3, 0.3);
  const p = M(ctx, -0.2 + 0.2, 1.42 - 0.09, fz() + 0.02 + PANEL.palm);
  f.hands.L = hand(lerp3(restHand(f, "L"), p, tap), 1, OPTS.L);
  f.hands.R = hand(body(f, [-0.2, 1.0, 0.0]), 1, { elbow: [-1, -0.2, -0.2], wrist: [0, 0, 0.6] });
  nudge(f.body, "head", 0.05 * Math.sin(t * 2.1), 0.05 * Math.sin(t * 1.3));
  f.look = { p: M(ctx, -0.2, 1.42, fz()), w: 0.9 };
  return f;
}

function delPose(w: number, t: number): { lever: number; out: number; drop: number } {
  const D = PANEL.del;
  const lever = ramp(t, D.lever[0] + 0.15, D.lever[1]) * (1 - ramp(t, D.back[0] + 0.25, D.back[1]));
  const out = ramp(t, D.out[0], D.out[1]) * (1 - ramp(t, D.back[0], D.back[1] - 0.1));
  void w;
  return { lever, out, drop: 0.02 * out };
}

function remove(ctx: Ctx, f: Frame, t: number): Frame {
  const D = PANEL.del;
  const w = W(ctx);
  const x = moduleX(w, 1);
  const y = PANEL.rows[0];
  const d = delPose(w, t);
  const leverTip = M(ctx, x, y + 0.035 + 0.05 * Math.cos(-0.55 + 1.1 * d.lever) - 0.01, fz() + 0.05 + 0.05 * Math.sin(-0.55 + 1.1 * d.lever) + PANEL.palm * 0.7);
  const onLever = bump(t, D.lever[0], D.lever[1] + 0.12, 0.3);
  const grab = bump(t, D.grab[0] - 0.15, D.back[1] + 0.05, 0.9);
  const zOut = fz() + PANEL.module.d + PANEL.pullOut * d.out;
  const sideL = M(ctx, x - PANEL.module.w / 2 - 0.02, y - d.drop, zOut - 0.01);
  const sideR = M(ctx, x + PANEL.module.w / 2 + 0.02, y - d.drop - 0.04, zOut - 0.01);
  f.body = leanBody(f.body, PANEL.delLean);
  let pl = lerp3(restHand(f, "L"), leverTip, onLever);
  pl = lerp3(pl, sideL, grab);
  f.hands.L = hand(pl, 1, { elbow: [0.8, -0.8, -0.3], wrist: [-0.5 * onLever, 0, -0.3 - 0.9 * grab] });
  f.hands.R = hand(lerp3(restHand(f, "R"), sideR, grab), 1, { elbow: [-0.4, -1, -0.2], wrist: [0, 0, 0.3 + 0.9 * grab] });
  f.look = { p: M(ctx, x, y + PANEL.lookUp, fz()), w: 0.85 };
  return f;
}

type Work = (ctx: Ctx, f: Frame, t: number, cycle: number) => Frame;

const WORK: Record<string, Work> = { trigger_create: create, trigger_update: update, trigger_list: list, trigger_history: history, trigger_delete: remove };

const GRIP = /^(switch\.(toggle|module|jack|cable|main|main\.cap|socket)|panel\.front)$/;

function panelMove(id: string): MoveDef {
  const crouched = id === "trigger_create";
  const C2 = PANEL.crouch;
  return {
    id,
    group: "tool",
    item: "switch_panel",
    held: crouched ? "switch_module" : null,
    enter: crouched ? C2.enter : PANEL.enter,
    loop: PANEL.turns[id],
    exit: crouched ? C2.exit : PANEL.exit,
    facing: "pose",
    allow: [{ body: /^hand/, part: GRIP }],
    frame(ctx: Ctx, phase: Phase, t: number, info: Info) {
      const work = (f: Frame, lt: number) => WORK[id](ctx, f, lt, phase === "loop" ? info.cycle : 0);
      if (crouched) return crouchWork(ctx, phase, t, info, work);
      return stepIn(ctx, phase, t, PANEL.enter, PANEL.exit, work, id === "trigger_update" || id === "trigger_delete" ? PANEL.leanGap : PANEL.gap, info);
    },
  };
}

const NUMS = ["12", "05", "30", "08", "45", "02", "17", "24", "09", "60", "03"];

type Module = { module: InstRef | null; toggle: InstRef | null; lamp: InstRef | null; jack: InstRef | null };

function panelFx(live: Live) {
  const w = live.place.w;
  const z = fz();
  const x1 = moduleX(w, 1);
  const y0 = PANEL.rows[0];
  const del: Module = {
    module: instanceNear(live, "switch.module", [x1, y0, z + 0.015]),
    toggle: instanceNear(live, "switch.toggle", [x1, y0 + 0.035, z + 0.05]),
    lamp: instanceNear(live, "glow.lamp", [x1 - 0.045, y0 - 0.065, z + 0.034], PANEL.near) ?? instanceNear(live, "switch.lamp.off", [x1 - 0.045, y0 - 0.065, z + 0.034], PANEL.near),
    jack: instanceNear(live, "switch.jack", [x1 + 0.045, y0 - 0.065, z + 0.034]),
  };
  const offLamp = overlayMesh(live.overlay, new THREE.SphereGeometry(0.017, 12, 8), new THREE.MeshStandardMaterial({ color: C.trim, roughness: 0.5 }), "fx.lamp.off");
  const sx = moduleX(w, PANEL.socket.col);
  const sy = PANEL.rows[PANEL.socket.row];
  const newModule = new THREE.Group();
  newModule.name = "fx.module";
  live.overlay.add(newModule);
  const body1 = new THREE.Mesh(new THREE.BoxGeometry(PANEL.module.w, PANEL.module.h, PANEL.module.d), new THREE.MeshStandardMaterial({ color: C.dark, roughness: 0.5, transparent: true }));
  body1.name = "fx.module.body";
  const lever1 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.09, 0.03), new THREE.MeshStandardMaterial({ color: C.chrome, roughness: 0.25, metalness: 0.8, transparent: true }));
  lever1.position.set(0, 0.035, 0.035);
  lever1.name = "fx.module.lever";
  const lamp1 = new THREE.Mesh(new THREE.SphereGeometry(0.017, 12, 8), fxMat(C.green, 0.1));
  lamp1.position.set(-0.045, -0.065, 0.02);
  lamp1.name = "fx.module.lamp";
  newModule.add(body1, lever1, lamp1);
  newModule.position.set(sx, sy, z + PANEL.module.d / 2);
  newModule.visible = false;
  const cable = live.part("switch.cable");
  const cableMat = new THREE.MeshStandardMaterial({ color: C.coral, roughness: 0.6 });
  const dynamic = new THREE.Mesh(new THREE.BufferGeometry(), cableMat);
  dynamic.name = "fx.cable";
  dynamic.visible = false;
  live.overlay.add(dynamic);
  const plug = overlayMesh(live.overlay, new THREE.CylinderGeometry(0.014, 0.014, 0.04, 12), new THREE.MeshStandardMaterial({ color: C.dark, roughness: 0.4 }), "fx.plug");
  plug.rotation.x = Math.PI / 2;
  const plugLamp = overlayMesh(live.overlay, new THREE.SphereGeometry(0.018, 12, 8), fxMat(C.amber, 1.6), "fx.lamp.plug");
  plugLamp.position.set(moduleX(w, 0) - 0.045, y0 - 0.065, z + 0.036);
  const plugLamp2 = overlayMesh(live.overlay, new THREE.SphereGeometry(0.018, 12, 8), fxMat(C.green, 1.6), "fx.lamp.plug");
  plugLamp2.position.set(moduleX(w, 1) - 0.045, y0 - 0.065, z + 0.036);
  const digitMat = fxMat("#fbbf24", 2.0, 1);
  const digits: THREE.Group[] = [];
  let n = 0;
  PANEL.rows.forEach((y, r) => {
    for (let c = 0; c < PANEL.cols; c++) {
      if (r === PANEL.socket.row && c === PANEL.socket.col) continue;
      const g = text(NUMS[n++ % NUMS.length], 0.045, digitMat, 0.22);
      g.position.set(moduleX(w, c), y + 0.125, z + 0.04);
      g.visible = false;
      live.overlay.add(g);
      digits.push(g);
    }
  });
  const bars: THREE.Mesh[] = [];
  for (let i = 0; i < PANEL.history.bars; i++) bars.push(overlayMesh(live.overlay, new THREE.BoxGeometry(0.016, 1, 0.003), fxMat(C.green, 1.6), "fx.history"));
  const cover = overlayMesh(live.overlay, new THREE.PlaneGeometry(0.36, 0.16), new THREE.MeshStandardMaterial({ color: "#14263a", emissive: new THREE.Color("#1d4466"), emissiveIntensity: 0.55, roughness: 0.22 }), "fx.history.cover");
  cover.position.set(-0.2, 1.42, z + 0.022);
  const see: { mat: THREE.Material & { opacity: number }; base: number }[] = [];
  if (live.place.glass) {
    const seen = new Set<string>();
    live.model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !/^(switch\.|screen\.|glow\.(lamp|history|main|strip))/.test(m.name)) return;
      const mat = m.material as THREE.Material & { opacity: number };
      if (seen.has(mat.uuid)) return;
      seen.add(mat.uuid);
      mat.transparent = true;
      see.push({ mat, base: mat.opacity });
    });
  }
  const rotQ = new THREE.Quaternion();
  const axis = new THREE.Vector3(1, 0, 0);
  return (st: FxState) => {
    const loop = st.phase === "loop";
    const id = st.move;
    const t = st.t;
    const clear = 1 - (1 - PANEL.see) * Math.min(1, st.lit);
    for (const s of see) {
      s.mat.opacity = s.base * clear;
      s.mat.depthWrite = clear > 0.99;
    }
    newModule.visible = false;
    offLamp.visible = false;
    plug.visible = false;
    plugLamp.visible = false;
    plugLamp2.visible = false;
    dynamic.visible = false;
    if (cable) cable.visible = true;
    for (const g of digits) g.visible = false;
    for (const b of bars) b.visible = false;
    cover.visible = false;
    for (const ref of [del.module, del.toggle, del.lamp, del.jack]) resetInstance(ref);
    if (!loop) return;
    if (id === "trigger_create") {
      const C2 = PANEL.create;
      const show = ramp(t, C2.seat[1] - 0.05, C2.seat[1] + 0.05) * (1 - ramp(t, C2.fade[0], C2.fade[1]));
      newModule.visible = show > 0.01;
      const seat = 1 - ramp(t, C2.seat[0], C2.seat[1]);
      newModule.position.set(sx, sy, z + PANEL.module.d / 2 + 0.025 * seat);
      newModule.rotation.z = -1.2 * (1 - ramp(t, C2.twist[0], C2.twist[1])) * ramp(t, C2.seat[1] - 0.05, C2.seat[1]);
      for (const m of [body1, lever1]) (m.material as THREE.MeshStandardMaterial).opacity = show;
      (lamp1.material as THREE.MeshStandardMaterial).emissiveIntensity = 2.2 * ramp(t, C2.lit, C2.lit + 0.1) * show;
    }
    if (id === "trigger_update") {
      const p = plugAt(w, st.cycle, t);
      if (cable) cable.visible = false;
      const end = jack(w, 2, 1);
      const a = new THREE.Vector3(p.p[0], p.p[1], p.p[2] + 0.02);
      const b = new THREE.Vector3(end[0], end[1], end[2] + 0.01);
      const mid = a.clone().lerp(b, 0.5);
      const curve = new THREE.CatmullRomCurve3([a, new THREE.Vector3(a.x + 0.02, a.y - 0.12, a.z + 0.05), new THREE.Vector3(mid.x, Math.min(a.y, b.y) - 0.16, mid.z + 0.08), new THREE.Vector3(b.x, b.y - 0.06, b.z + 0.04), b]);
      dynamic.geometry.dispose();
      dynamic.geometry = new THREE.TubeGeometry(curve, 32, 0.008, 8, false);
      dynamic.visible = true;
      plug.visible = true;
      plug.position.set(p.p[0], p.p[1], p.p[2] + 0.01);
      plugLamp.visible = p.on < 0.5;
      plugLamp2.visible = p.on >= 0.5;
    }
    if (id === "trigger_list") {
      const P = PANEL.list;
      const k = ramp(t, P.show[0], P.show[0] + 0.25) * (1 - ramp(t, P.show[1], P.show[1] + 0.25));
      digits.forEach((g, i) => {
        g.visible = k > 0.02;
        g.scale.set((live.place.glass ? -1 : 1) * (0.4 + 0.6 * k), 0.4 + 0.6 * k, 0.4 + 0.6 * k);
        g.position.y = PANEL.rows[Math.floor(i / PANEL.cols)] + 0.125 + 0.0 * noise(i);
      });
    }
    if (id === "trigger_history") {
      const H = PANEL.history;
      cover.visible = true;
      for (let i = 0; i < H.bars; i++) {
        const off = (t * H.speed + st.cycle * 0.2) / H.step;
        const slot = i - (off % 1);
        const x = -0.36 + slot * H.step;
        const b = bars[i];
        if (x < -0.37 || x > -0.03) continue;
        const idx = i + Math.floor(off);
        const h = 0.02 + noise(idx * 3.3) * 0.1;
        const bad = noise(idx * 7.1) > 0.78;
        b.visible = true;
        b.position.set(x, 1.355 + h / 2, z + 0.025);
        b.scale.set(1, h, 1);
        const m = b.material as THREE.MeshStandardMaterial;
        m.color.set(bad ? C.red : C.green);
        m.emissive.set(bad ? C.red : C.green);
      }
    }
    if (id === "trigger_delete") {
      const d = delPose(w, t);
      const move = (ref: InstRef | null, extra: THREE.Quaternion | null = null) => {
        if (!ref) return;
        const p = new THREE.Vector3().setFromMatrixPosition(ref.base);
        placeInstance(ref, [p.x, p.y - d.drop, p.z + PANEL.pullOut * d.out], 1, extra);
      };
      move(del.module);
      move(del.jack);
      move(del.toggle, rotQ.setFromAxisAngle(axis, 1.1 * d.lever));
      const off = ramp(t, PANEL.del.off, PANEL.del.off + 0.08) * (1 - ramp(t, PANEL.del.back[1] - 0.05, PANEL.del.back[1]));
      if (del.lamp) {
        const p = new THREE.Vector3().setFromMatrixPosition(del.lamp.base);
        placeInstance(del.lamp, [p.x, p.y - d.drop, p.z + PANEL.pullOut * d.out], 1 - off);
        offLamp.visible = off > 0.01;
        offLamp.position.set(p.x, p.y - d.drop, p.z + PANEL.pullOut * d.out);
      }
    }
  };
}

export const SWITCH_KIT: Kit = { kind: "switch_panel", moves: Object.keys(PANEL.turns).map(panelMove), fx: panelFx };

