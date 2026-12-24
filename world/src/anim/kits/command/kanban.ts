import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fxMat } from "../../../fx/glow";
import { NOTE_COLORS } from "../../../fx/props/command";
import { toLocal } from "../../../items/place";
import { BOARD } from "../../../items/command/komuta";
import { hash } from "../../../items/command/parts";
import { TONES } from "../../../scene/theme";
import { forwardOf } from "../../../layout";
import { spot } from "../../spots";
import type { Frame } from "../../frame";
import { smooth } from "../../sequence";
import { leanBody, nudge } from "../../stance";
import { body, bump, clamp01, hand, held, lerp3, ramp, spotOf, vec } from "../kit";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase, Spot } from "../types";
import { instanceNear, overlayMesh, placeInstance, resetInstance, stepIn, type InstRef } from "./common";

export const KANBAN = {
  enter: 0.9,
  exit: 0.8,
  gap: 0.3,
  face: BOARD.thick / 2 + 0.004,
  palmOff: 0.05,
  note: 0.11,
  counts: [6, 4, 3, 5],
  turns: { task_create: 3.2, task_update: 2.8, task_list: 3.2 } as Record<string, number>,
  create: { write: [0.1, 1.15], tear: [1.2, 1.5], stick: [1.5, 2.0], press: 2.0, swap: 0.12, back: [2.1, 2.7], clear: [0.0, 0.35], lean: 0.45 },
  update: { reach: [0.1, 0.45], touch: 0.45, drag: [0.6, 1.75], leave: 2.0, back: [2.0, 2.5], lean: 0.25 },
  list: { reach: [0.1, 0.5], path: [0.45, 2.55], back: [2.55, 3.0], lean: 0.2 },
  colors: { pick: "#ffffff" },
};

export function columnX(w: number, c: number): number {
  const bw = w - 0.1;
  const cw = (bw - 0.08) / 4;
  return -bw / 2 + 0.04 + cw * (c + 0.5);
}

function spotAt(w: number, c: number, k: number): { x: number; y: number } {
  const bw = w - 0.1;
  const cw = (bw - 0.08) / 4;
  return { x: columnX(w, c) + (k % 2 ? 0.07 : -0.07) * (cw > 0.3 ? 1 : 0.6), y: BOARD.top - 0.25 - Math.floor(k / 2) * 0.24 - (k % 2) * 0.04 };
}

export function noteSpots(w: number): { x: number; y: number; color: number; c: number; k: number }[] {
  const out: { x: number; y: number; color: number; c: number; k: number }[] = [];
  for (let c = 0; c < 4; c++)
    for (let k = 0; k < KANBAN.counts[c]; k++) out.push({ ...spotAt(w, c, k), color: Math.floor(hash(c * 11 + k * 5) * TONES.komuta.notes.length), c, k });
  return out;
}

export type Sides = { near: number; next: number };

export function sidesOf(s: Spot): Sides {
  const f = forwardOf(s.poseLook);
  const [lx] = toLocal(s.place, s.pose.x + f.x * KANBAN.gap, s.pose.y + f.y * KANBAN.gap);
  return lx > 0 ? { near: 3, next: 2 } : { near: 0, next: 1 };
}

export function stickSpot(w: number, near: number): { x: number; y: number } {
  return { x: columnX(w, near), y: near === 3 ? 1.08 : 1.47 };
}

export function dragSpots(w: number, sd: Sides): { a: { x: number; y: number }; b: { x: number; y: number }; from: number; to: number } {
  const a = spotAt(w, sd.near, KANBAN.counts[sd.near] - 1);
  const b = spotAt(w, sd.next, KANBAN.counts[sd.next]);
  const from = Math.floor(hash(sd.near * 11 + (KANBAN.counts[sd.near] - 1) * 5) * TONES.komuta.notes.length);
  return { a, b, from, to: (from + 2) % TONES.komuta.notes.length };
}

export function listPath(w: number, sd: Sides): [number, Vec3][] {
  const P = KANBAN.list.path;
  const n = (k: number) => spotAt(w, sd.near, k);
  const kc = Math.abs(spotAt(w, sd.next, 0).x - columnX(w, sd.near)) < Math.abs(spotAt(w, sd.next, 1).x - columnX(w, sd.near)) ? 0 : 1;
  const m = spotAt(w, sd.next, kc);
  const span = P[1] - P[0];
  const at = (q: number, p: { x: number; y: number }): [number, Vec3] => [P[0] + span * q, [p.x, p.y, 0]];
  return [at(0, n(0)), at(0.18, n(1)), at(0.36, n(3)), at(0.54, n(2)), at(0.76, m), at(1, n(0))];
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

function restOf(f: Frame, side: "L" | "R"): Vec3 {
  return body(f, [side === "L" ? 0.18 : -0.18, 0.9, 0.06]);
}

function W(ctx: Ctx): number {
  return spotOf(ctx).place.w;
}

type Hands = { main: "L" | "R"; off: "L" | "R"; m: number };

function handsOf(sd: Sides): Hands {
  return sd.near === 3 ? { main: "R", off: "L", m: 1 } : { main: "L", off: "R", m: -1 };
}

function flip(o: { elbow: Vec3; wrist: Vec3 }, m: number): { elbow: Vec3; wrist: Vec3 } {
  return m > 0 ? o : { elbow: [-o.elbow[0], o.elbow[1], o.elbow[2]], wrist: [o.wrist[0], o.wrist[1], -o.wrist[2]] };
}

function create(ctx: Ctx, f: Frame, t: number): Frame {
  const K = KANBAN.create;
  const L = KANBAN.turns.task_create;
  const sd = sidesOf(spotOf(ctx));
  const s = stickSpot(W(ctx), sd.near);
  const h = handsOf(sd);
  const m = h.m;
  const pad = body(f, [0.07 * m, 1.1, 0.27]);
  const scrib = Math.sin(t * 26) * 0.012;
  const writing = bump(t, K.write[0], K.write[1], 0.6);
  const ready = body(f, [-0.06 * m, 1.12, 0.26]);
  const nib = body(f, [(0.05 + scrib) * m, 1.14 + Math.cos(t * 19) * 0.008, 0.28]);
  const tearAt = body(f, [0.04 * m, 1.2, 0.3]);
  const board = onBoard(ctx, s.x, s.y - 0.03, 0.03 * (1 - bump(t, K.stick[1] - 0.15, K.back[0] + 0.1, 0.1)));
  let pr = lerp3(ready, nib, writing);
  pr = lerp3(pr, tearAt, bump(t, K.tear[0] - 0.05, K.stick[0] + 0.1, 0.2));
  const going = ramp(t, K.stick[0], K.stick[1]) * (1 - ramp(t, K.back[0], K.back[1]));
  pr = lerp3(pr, board, going);
  f.hands[h.main] = hand(pr, 1, flip({ elbow: [-0.7, -1, -0.3], wrist: [0.3 - 0.8 * going, 0, 0.2] }, m));
  f.hands[h.off] = hand(pad, 1, flip({ elbow: [0.8, -0.9, -0.3], wrist: [0, 0, -0.3] }, m));
  f.body = leanBody(f.body, K.lean * going);
  nudge(f.body, "head", 0.08 * writing);
  f.look = { p: lerp3(lerp3(pad, tearAt, ramp(t, K.tear[0], K.tear[1])), onBoard(ctx, s.x, s.y, 0), ramp(t, K.tear[1], K.stick[0] + 0.2) * (1 - ramp(t, K.back[0] + 0.2, L - 0.1))), w: 0.8 };
  const H: Frame["held"] = [held("note_pad", h.off, 1, { rot: [-1.2, 0, 0] }), held("pen", h.main, 1, { rot: [-0.9, 0, 0.3 * m] })];
  const torn = ramp(t, K.tear[0], K.tear[0] + 0.12) * (1 - ramp(t, K.press - K.swap, K.press + K.swap));
  if (torn > 0.01) {
    const lift = ramp(t, K.tear[0], K.tear[1]);
    const padTop: Vec3 = [pad[0], pad[1] + 0.03, pad[2]];
    const flat = M(ctx, s.x, s.y - KANBAN.note / 2, KANBAN.face + 0.006);
    const p = lerp3(lerp3(padTop, pr, lift), flat, going);
    const yaw = spotOf(ctx).place.yaw;
    H.push(held("sticky_note", null, torn, { at: p, rot: [-1.2 * (1 - going) + (Math.PI / 2) * going, (yaw - f.heading) * going, 0] }));
  }
  f.held = H;
  return f;
}

function update(ctx: Ctx, f: Frame, t: number, cycle: number): Frame {
  const U = KANBAN.update;
  const L = KANBAN.turns.task_update;
  const sd = sidesOf(spotOf(ctx));
  const h = handsOf(sd);
  const d = dragSpots(W(ctx), sd);
  const there = cycle % 2 === 0;
  const a = there ? d.a : d.b;
  const b = there ? d.b : d.a;
  const reach = ramp(t, U.reach[0], U.reach[1]) * (1 - ramp(t, U.back[0], U.back[1]));
  const touch = bump(t, U.touch, U.leave, 0.2);
  const k = smooth(clamp01((t - U.drag[0]) / (U.drag[1] - U.drag[0])));
  const p = onBoard(ctx, a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k + Math.sin(Math.PI * k) * 0.04, 0.03 * (1 - touch));
  f.hands[h.main] = hand(lerp3(restOf(f, h.main), p, reach), 1, pointing(h.main));
  f.body = leanBody(f.body, U.lean * reach);
  const idle = onBoard(ctx, (d.a.x + d.b.x) / 2, 1.3, -KANBAN.palmOff);
  f.look = { p: lerp3(idle, p, bump(t, 0.05, L - 0.1, 0.6)), w: 0.85 };
  return f;
}

function list(ctx: Ctx, f: Frame, t: number): Frame {
  const P = KANBAN.list;
  const L = KANBAN.turns.task_list;
  const sd = sidesOf(spotOf(ctx));
  const h = handsOf(sd);
  const path = listPath(W(ctx), sd);
  const q = vec(t, path);
  const p = onBoard(ctx, q[0], q[1], 0.01);
  const reach = ramp(t, P.reach[0], P.reach[1]) * (1 - ramp(t, P.back[0], P.back[1]));
  f.hands[h.main] = hand(lerp3(restOf(f, h.main), p, reach), 1, pointing(h.main));
  f.body = leanBody(f.body, P.lean * reach);
  const first = path[0][1];
  const idle = onBoard(ctx, first[0], first[1] - 0.1, -KANBAN.palmOff);
  f.look = { p: lerp3(idle, p, bump(t, 0.05, L - 0.05, 0.8)), w: 0.85 };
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
    allow: [{ body: /^hand/, part: /^(face\.(note|text|label|header|divider)|panel\.board|fx\.note.*)$/ }],
    frame(ctx: Ctx, phase: Phase, t: number, info: Info) {
      return stepIn(ctx, phase, t, KANBAN.enter, KANBAN.exit, (f, lt) => WORK[id](ctx, f, lt, phase === "loop" ? info.cycle : 0), KANBAN.gap, info);
    },
  };
}

function noteMat(color: string): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.7, emissive: new THREE.Color(color), emissiveIntensity: 0, transparent: true });
}

function kanbanFx(live: Live) {
  const w = live.place.w;
  const spots = noteSpots(w);
  const tones = TONES.komuta.notes;
  const geo = new THREE.BoxGeometry(KANBAN.note, KANBAN.note, 0.005);
  const z = KANBAN.face + 0.004;
  const moveMat = noteMat(tones[0]);
  const moving = overlayMesh(live.overlay, geo, moveMat, "fx.note");
  const homeMat = noteMat(tones[0]);
  const home = overlayMesh(live.overlay, geo, homeMat, "fx.note");
  const stuckMat = noteMat(NOTE_COLORS[0]);
  const stuck = overlayMesh(live.overlay, geo, stuckMat, "fx.note");
  const inkMat = new THREE.MeshStandardMaterial({ color: "#2a2f38", transparent: true });
  const ink = [0, 1].map((i) => overlayMesh(live.overlay, new THREE.BoxGeometry(0.07 - i * 0.02, 0.008, 0.002), inkMat, "fx.note.ink"));
  const glowMat = fxMat(KANBAN.colors.pick, 1.8, 0.6);
  const glows = spots.map(() => {
    const m = overlayMesh(live.overlay, new THREE.BoxGeometry(KANBAN.note + 0.024, KANBAN.note + 0.024, 0.002), glowMat.clone(), "fx.note.glow");
    return m;
  });
  const refs = new Map<string, InstRef | null>();
  const refAt = (x: number, y: number): InstRef | null => {
    const key = `${x.toFixed(3)}:${y.toFixed(3)}`;
    if (!refs.has(key)) refs.set(key, instanceNear(live, "face.note", [x, y, BOARD.thick / 2 + 0.004], 0.02));
    return refs.get(key) ?? null;
  };
  let sides: Sides | null = null;
  return (st: FxState) => {
    const id = st.move;
    const phase = st.phase;
    const loop = phase === "loop";
    const t = st.t;
    moving.visible = false;
    home.visible = false;
    stuck.visible = false;
    for (const m of ink) m.visible = false;
    for (const g of glows) g.visible = false;
    for (const r of refs.values()) resetInstance(r);
    if (phase === "idle" || !id) return;
    if (!sides) sides = sidesOf(spot(live.id));
    if (id === "task_create") {
      const C = KANBAN.create;
      const s = stickSpot(w, sides.near);
      let k = 0;
      if (loop) k = t >= C.press - C.swap ? ramp(t, C.press - C.swap, C.press + C.swap) : st.cycle > 0 ? 1 - ramp(t, C.clear[0], C.clear[1]) : 0;
      else if (phase === "exit" && st.stopped && st.stopped.phase === "loop" && st.stopped.t >= C.press - C.swap) k = ramp(st.stopped.t, C.press - C.swap, C.press + C.swap) * (1 - smooth(st.k));
      else if (phase === "exit" && st.stopped && st.stopped.phase === "loop" && st.cycle > 0) k = 1 - smooth(st.k);
      stuck.visible = k > 0.01;
      stuckMat.opacity = k;
      stuck.position.set(s.x, s.y, z);
      stuckMat.emissiveIntensity = 0.5 * (loop ? bump(t, C.press, C.press + 0.6, 0.1) : 0);
      inkMat.opacity = k;
      ink.forEach((m, i) => {
        m.visible = stuck.visible;
        m.position.set(s.x - 0.005 - i * 0.01, s.y + 0.02 - i * 0.022, z + 0.003);
      });
    }
    if (id === "task_update") {
      const U = KANBAN.update;
      const d = dragSpots(w, sides);
      const src = refAt(d.a.x, d.a.y);
      placeInstance(src, null, 0);
      const there = st.cycle % 2 === 0;
      if (loop) {
        const a = there ? d.a : d.b;
        const b = there ? d.b : d.a;
        const k = smooth(clamp01((t - U.drag[0]) / (U.drag[1] - U.drag[0])));
        moving.visible = true;
        moveMat.opacity = 1;
        moving.position.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k + Math.sin(Math.PI * k) * 0.04, z + 0.003 + 0.01 * Math.sin(Math.PI * k));
        const change = ramp(t, U.drag[1] - 0.15, U.drag[1] + 0.15);
        const c0 = new THREE.Color(tones[there ? d.from : d.to]);
        const c1 = new THREE.Color(tones[there ? d.to : d.from]);
        moveMat.color.copy(c0).lerp(c1, change);
        moveMat.emissive.copy(moveMat.color);
        moveMat.emissiveIntensity = 0.55 * bump(t, U.drag[1] - 0.15, U.drag[1] + 0.6, 0.1);
      } else {
        const away = phase === "exit" && st.stopped && st.stopped.phase === "loop" ? (st.cycle % 2 === 0 ? st.stopped.t > U.drag[1] : st.stopped.t <= U.drag[1]) : false;
        const k = away ? smooth(st.k) : 1;
        home.visible = true;
        homeMat.opacity = k;
        homeMat.color.set(tones[d.from]);
        home.position.set(d.a.x, d.a.y, z + 0.003);
        if (away) {
          moving.visible = true;
          moveMat.opacity = 1 - k;
          moveMat.color.set(tones[d.to]);
          moveMat.emissiveIntensity = 0;
          moving.position.set(d.b.x, d.b.y, z + 0.003);
        }
      }
    }
    if (id === "task_list" && loop) {
      const L = KANBAN.turns.task_list;
      const path = listPath(w, sides);
      const f = vec(t, path);
      const on = bump(t, KANBAN.list.path[0] - 0.1, L - 0.4, 0.4);
      spots.forEach((n, i) => {
        const dd = Math.hypot(n.x - f[0], n.y - f[1]);
        const g = glows[i];
        const k = on * clamp01(1.4 - dd / 0.09);
        g.visible = k > 0.02;
        g.position.set(n.x, n.y, z - 0.0015);
        const m = g.material as THREE.MeshStandardMaterial;
        m.opacity = 0.75 * Math.min(1, k);
        m.color.set(tones[n.color]);
        m.emissive.set(tones[n.color]);
        m.emissiveIntensity = 1.8 * Math.min(1, k);
      });
    }
  };
}

export const KANBAN_KIT: Kit = { kind: "kanban", face: 2, open: 1, moves: Object.keys(KANBAN.turns).map(kanbanMove), fx: kanbanFx };
