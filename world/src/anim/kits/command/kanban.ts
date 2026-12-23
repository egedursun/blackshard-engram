import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fxMat } from "../../../fx/glow";
import { NOTE_COLORS } from "../../../fx/props/command";
import { BOARD } from "../../../items/command/komuta";
import { hash } from "../../../items/command/parts";
import type { Frame } from "../../frame";
import { smooth } from "../../sequence";
import { nudge } from "../../stance";
import { body, bump, clamp01, hand, held, lerp3, ramp, spotOf, vec } from "../kit";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase } from "../types";
import { overlayMesh, stepIn } from "./common";

export const KANBAN = {
  enter: 0.9,
  exit: 0.8,
  gap: 0.14,
  face: BOARD.thick / 2 + 0.004,
  palmOff: 0.055,
  note: 0.11,
  turns: { task_create: 2.7, task_update: 2.7, task_list: 3.3 } as Record<string, number>,
  create: { write: [0.1, 0.95], press: [1.25, 1.65], stick: 1.5, fade: 0.45 },
  update: { touch: 0.35, drag: [0.55, 1.75], leave: 2.1 },
  slot: { col0: { x: -0.5, y: 1.42 }, row: 1.37, upper: 1.61 },
};

export function columnX(w: number, c: number): number {
  const bw = w - 0.1;
  const cw = (bw - 0.08) / 4;
  return -bw / 2 + 0.04 + cw * (c + 0.5);
}

export function noteSpots(w: number): { x: number; y: number; color: number }[] {
  const B = BOARD;
  const bw = w - 0.1;
  const cw = (bw - 0.08) / 4;
  const out: { x: number; y: number; color: number }[] = [];
  for (let c = 0; c < 4; c++) {
    const x = columnX(w, c);
    const count = [6, 4, 3, 5][c];
    for (let k = 0; k < count; k++) {
      const col = Math.floor(hash(c * 11 + k * 5) * NOTE_COLORS.length);
      const cx = x + (k % 2 ? 0.07 : -0.07) * (cw > 0.3 ? 1 : 0.6);
      out.push({ x: cx, y: B.top - 0.25 - Math.floor(k / 2) * 0.24 - (k % 2) * 0.04, color: col });
    }
  }
  return out;
}

function M(ctx: Ctx, x: number, y: number, z: number): Vec3 {
  return spotOf(ctx).model(x, y, z);
}

function onBoard(ctx: Ctx, x: number, y: number, lift = 0): Vec3 {
  return M(ctx, x, y, KANBAN.face + KANBAN.palmOff + lift);
}

function pointing(side: "L" | "R"): { elbow: Vec3; wrist: Vec3 } {
  return { elbow: [side === "L" ? 0.7 : -0.7, -0.9, -0.3], wrist: [-0.5, 0, side === "L" ? -0.2 : 0.2] };
}

function create(ctx: Ctx, f: Frame, t: number): Frame {
  const K = KANBAN.create;
  const s = KANBAN.slot.col0;
  const pad = body(f, [0.06, 1.12, 0.28]);
  const scrib = Math.sin(t * 26) * 0.012;
  const writing = bump(t, K.write[0], K.write[1], 0.6);
  const pen = lerp3(body(f, [-0.16, 1.02, 0.18]), body(f, [0.0 + scrib, 1.15 + Math.cos(t * 19) * 0.008, 0.3]), writing);
  const press = bump(t, K.press[0] - 0.35, K.press[1] + 0.25, 0.3);
  const onIt = bump(t, K.press[0], K.press[1], 0.15);
  const board = onBoard(ctx, s.x, s.y, 0.02 - 0.02 * onIt);
  f.hands.L = hand(lerp3(pad, board, press), 1, { elbow: [0.8, -0.8, -0.3], wrist: [-0.6 * press, 0, -0.3] });
  f.hands.R = hand(pen, 1, { elbow: [-0.7, -1, -0.3], wrist: [0.3, 0, 0.2] });
  nudge(f.body, "head", 0.1 * writing);
  f.look = { p: press > 0.5 ? board : pad, w: 0.8 };
  const padRot: Vec3 = [-1.2 * (1 - press) - 1.57 * press, 0, 0];
  f.held = [held("note_pad", "L", 1, { rot: padRot }), held("pen", "R", 1, { rot: [-0.9, 0, 0.3] })];
  return f;
}

function update(ctx: Ctx, f: Frame, t: number, cycle: number): Frame {
  const U = KANBAN.update;
  const w = spotOf(ctx).place.w;
  const from = cycle % 2 === 0 ? 1 : 2;
  const to = 3 - from;
  const y = KANBAN.slot.row;
  const a = columnX(w, from) + 0.07;
  const b = columnX(w, to) - 0.07;
  const reach = bump(t, U.touch - 0.3, U.leave + 0.45, 0.3);
  const touch = bump(t, U.touch, U.leave, 0.15);
  const x = a + (b - a) * smooth(clamp01((t - U.drag[0]) / (U.drag[1] - U.drag[0])));
  const p = onBoard(ctx, x, y, 0.03 * (1 - touch));
  const rest = body(f, [-0.18, 0.92, 0.05]);
  f.hands.R = hand(lerp3(rest, p, reach), 1, pointing("R"));
  f.look = { p, w: 0.85 };
  return f;
}

export function listPath(w: number): [number, Vec3][] {
  const upper = KANBAN.slot.upper;
  const row = KANBAN.slot.row;
  return [
    [0.35, [columnX(w, 0) + 0.07, upper, 0]],
    [1.1, [columnX(w, 1) + 0.07, upper, 0]],
    [1.5, [columnX(w, 1) + 0.07, row, 0]],
    [2.4, [columnX(w, 0) + 0.07, row, 0]],
  ];
}

function list(ctx: Ctx, f: Frame, t: number): Frame {
  const L = KANBAN.turns.task_list;
  const q = vec(t, listPath(spotOf(ctx).place.w));
  const p = onBoard(ctx, q[0], q[1], 0.01);
  const reach = bump(t, 0.05, L - 0.15, 0.6);
  const rest = body(f, [0.18, 0.92, 0.05]);
  f.hands.L = hand(lerp3(rest, p, reach), 1, pointing("L"));
  f.look = { p, w: 0.85 };
  return f;
}

type Work = (ctx: Ctx, f: Frame, t: number, cycle: number) => Frame;

const WORK: Record<string, Work> = { task_create: create, task_update: update, task_list: list };

function kanbanMove(id: string): MoveDef {
  return {
    id,
    group: "tool",
    item: "kanban",
    held: id === "task_create" ? "note_pad" : null,
    enter: KANBAN.enter,
    loop: KANBAN.turns[id],
    exit: KANBAN.exit,
    facing: "pose",
    allow: [{ body: /^hand/, part: /^(face\.note|panel\.board)$/ }],
    frame(ctx: Ctx, phase: Phase, t: number, info: Info) {
      return stepIn(ctx, phase, t, KANBAN.enter, KANBAN.exit, (f, lt) => WORK[id](ctx, f, lt, phase === "loop" ? info.cycle : 0), KANBAN.gap, info);
    },
  };
}

function kanbanFx(live: Live) {
  const w = live.place.w;
  const spots = noteSpots(w);
  const geo = new THREE.BoxGeometry(KANBAN.note, KANBAN.note, 0.005);
  const mats = NOTE_COLORS.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, emissive: new THREE.Color(c), emissiveIntensity: 0 }));
  const moving = overlayMesh(live.overlay, geo, mats[0], "fx.note");
  const stuck = overlayMesh(live.overlay, geo, new THREE.MeshStandardMaterial({ color: NOTE_COLORS[0], roughness: 0.7, transparent: true }), "fx.note");
  const ink = overlayMesh(live.overlay, new THREE.BoxGeometry(0.07, 0.008, 0.002), new THREE.MeshStandardMaterial({ color: "#2a2f38" }), "fx.note.ink");
  const glows = spots.map(() => overlayMesh(live.overlay, new THREE.BoxGeometry(KANBAN.note + 0.02, KANBAN.note + 0.02, 0.002), fxMat("#ffffff", 1.6, 0.55), "fx.note.glow"));
  const z = KANBAN.face + 0.004;
  return (st: FxState) => {
    const loop = st.phase === "loop";
    const id = st.move;
    const t = st.t;
    moving.visible = false;
    stuck.visible = false;
    ink.visible = false;
    for (const g of glows) g.visible = false;
    if (!loop) return;
    if (id === "task_create") {
      const C = KANBAN.create;
      const L = KANBAN.turns.task_create;
      const show = t >= C.stick ? 1 - ramp(t, L - C.fade, L) : 0;
      stuck.visible = show > 0.01;
      (stuck.material as THREE.MeshStandardMaterial).opacity = show;
      stuck.position.set(KANBAN.slot.col0.x, KANBAN.slot.col0.y, z);
      ink.visible = stuck.visible;
      ink.position.set(KANBAN.slot.col0.x, KANBAN.slot.col0.y + 0.015, z + 0.003);
    }
    if (id === "task_update") {
      const U = KANBAN.update;
      const from = st.cycle % 2 === 0 ? 1 : 2;
      const to = 3 - from;
      const a = columnX(w, from) + 0.07;
      const b = columnX(w, to) - 0.07;
      const k = smooth(clamp01((t - U.drag[0]) / (U.drag[1] - U.drag[0])));
      moving.visible = true;
      moving.position.set(a + (b - a) * k, KANBAN.slot.row, z + 0.003);
      const arrived = ramp(t, U.drag[1] - 0.1, U.drag[1] + 0.2);
      const tone = to === 2 ? 3 : 1;
      const start = to === 2 ? 1 : 3;
      moving.material = arrived > 0.5 ? mats[tone] : mats[start];
      (moving.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.5 * bump(t, U.drag[1] - 0.1, U.drag[1] + 0.5);
    }
    if (id === "task_list") {
      const L = KANBAN.turns.task_list;
      const path = listPath(w);
      const f = vec(t, path);
      const on = bump(t, 0.3, L - 0.6, 0.3);
      spots.forEach((n, i) => {
        const d = Math.hypot(n.x - f[0], n.y - f[1]);
        const g = glows[i];
        const k = on * clamp01(1 - d / 0.12);
        g.visible = k > 0.02;
        g.position.set(n.x, n.y, z - 0.001);
        (g.material as THREE.MeshStandardMaterial).opacity = 0.7 * k;
      });
    }
  };
}

export const KANBAN_KIT: Kit = { kind: "kanban", moves: Object.keys(KANBAN.turns).map(kanbanMove), fx: kanbanFx };
