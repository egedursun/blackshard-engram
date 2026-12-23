import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fxMat } from "../../../fx/glow";
import { SYNTH } from "../../../items/command/atolye";
import type { Frame } from "../../frame";
import { ANKLE } from "../../ik";
import { smooth } from "../../sequence";
import { leanBody, nudge } from "../../stance";
import { body, bump, clamp01, ramp, spotOf, vec } from "../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";
import { approach } from "./common";
import { rightOf } from "../../../layout";

const S = SYNTH;
const TOP = S.top + S.bodyH;

export const SY = {
  enter: 0.8,
  exit: 0.8,
  gap: 0.33,
  keyZ: 0.13,
  keyUp: 0.075,
  over: 0.2,
  press: 0.02,
  rest: { L: [0.2, 0.9, 0.06] as Vec3, R: [-0.2, 0.9, 0.06] as Vec3 },
  compose: { loop: 3.6, chords: [0.55, 0.85, 1.15, 1.45] as number[], sing: [1.95, 2.95] as [number, number], step: 0.3, bow: 0.45, lean: 0.35, chordL: -0.4, chordR: -0.05 },
  search: { loop: 2.8, grab: 0.5, turn: [0.6, 2.1] as [number, number], radius: 0.03, turns: 1.5, bow: 0.85, hold: 0.06 },
  list: { loop: 3.0, from: 0.45, to: 2.45, bow: 0.7 },
  open: { loop: 3.4, press: 0.55, tap: 0.5, bow: 0.7 },
  ledX: (k: number) => S.bodyX - S.bodyW / 2 + 0.1 + k * 0.035 + (k > 7 ? 0.36 : 0),
  ledZ: -0.065,
  dial: [S.bodyX + 0.03 + 0.2, TOP + 0.03, -0.12] as Vec3,
  button: [S.bodyX + 0.03 + 0.16, TOP + 0.03, -0.05] as Vec3,
  mic: [S.micX - 0.16, S.micTop + 0.12, 0.1 + 0.065] as Vec3,
};

function key(s: Spot, x: number, up: number): Vec3 {
  return s.model(x, TOP + 0.018 + up, SY.keyZ);
}

function rest(f: Frame): { L: Vec3; R: Vec3 } {
  return { L: body(f, SY.rest.L), R: body(f, SY.rest.R) };
}

function handAt(f: Frame, side: "L" | "R", p: Vec3, wrist: Vec3 = [0.35, 0, 0], w = 1): void {
  f.hands[side] = { p, w, elbow: side === "R" ? [-0.8, -1, -0.3] : [0.8, -1, -0.3], wrist };
}

function bow(f: Frame, a: number): void {
  const h = f.body.hips;
  f.body = leanBody(f.body, a);
  f.body.hips = [h[0], f.body.hips[1], h[2]];
}

function chordPress(t: number, beats: number[]): number {
  return beats.reduce((m, b) => Math.max(m, bump(t, b - 0.02, b + 0.22, 0.04)), 0);
}

function composeLoop(s: Spot, f: Frame, t: number): Frame {
  const C = SY.compose;
  const sing = bump(t, C.sing[0] + 0.1, C.sing[1] + 0.4, C.sing[1] - C.sing[0] - 0.3);
  const right = rightOf(s.poseLook);
  f.x += right.x * C.step * sing;
  f.y += right.y * C.step * sing;
  f.heading -= C.lean * sing;
  bow(f, C.bow * (1 - sing) * bump(t, 0, C.sing[0], 0.6) + C.bow * 0.6 * sing);
  nudge(f.body, "chest", 0, -0.12 * sing, 0);
  const r = rest(f);
  const press = chordPress(t, C.chords);
  const kl = key(s, C.chordL, SY.keyUp - SY.press * press);
  const kr = key(s, C.chordR, SY.keyUp - SY.press * press);
  const hi = (x: number): Vec3 => key(s, x, SY.over);
  const first = C.chords[0] - 0.15;
  const last = C.chords[C.chords.length - 1] + 0.25;
  const pathL = vec(t, [[0, r.L], [first - 0.15, hi(C.chordL)], [first, kl], [last, kl], [last + 0.15, hi(C.chordL)], [C.sing[0] + 0.15, r.L], [C.loop, r.L]]);
  const pathR = vec(t, [[0, r.R], [first - 0.15, hi(C.chordR)], [first, kr], [last, kr], [last + 0.2, hi(C.chordR)], [C.sing[0] + 0.35, body(f, [-0.16, 1.12, 0.2])], [C.sing[1], body(f, [-0.16, 1.12, 0.2])], [C.loop, r.R]]);
  handAt(f, "L", t >= first && t <= last ? kl : pathL, [0.45, 0, 0]);
  handAt(f, "R", t >= first && t <= last ? kr : pathR, [0.45, 0, 0]);
  f.look = { p: sing > 0.4 ? s.model(SY.mic[0], SY.mic[1], SY.mic[2]) : key(s, (C.chordL + C.chordR) / 2, 0), w: 0.85 };
  return f;
}

function searchLoop(s: Spot, f: Frame, t: number): Frame {
  const Q = SY.search;
  bow(f, Q.bow * bump(t, 0, Q.loop, Q.loop - 0.9));
  const r = rest(f);
  const k = clamp01((t - Q.turn[0]) / (Q.turn[1] - Q.turn[0]));
  const a = smooth(k) * Math.PI * 2 * Q.turns;
  const d = SY.dial;
  const on: Vec3 = s.model(d[0] + Q.radius * Math.cos(a), d[1] + Q.hold, d[2] + Q.radius * Math.sin(a));
  const start: Vec3 = s.model(d[0] + Q.radius, d[1] + Q.hold, d[2]);
  handAt(f, "R", t < Q.turn[0] ? vec(t, [[0, r.R], [Q.grab * 0.5, key(s, d[0], SY.over)], [Q.grab, s.model(d[0] + Q.radius, d[1] + 0.07, d[2])], [Q.turn[0], start]]) : t <= Q.turn[1] ? on : vec(t, [[Q.turn[1], on], [Q.turn[1] + 0.2, s.model(d[0], d[1] + 0.08, d[2])], [Q.turn[1] + 0.4, key(s, d[0], SY.over)], [Q.loop, r.R]]), [0.6, 0, 0]);
  f.look = { p: s.model(S.bodyX + 0.03, TOP + 0.06, -0.13), w: 0.8 };
  return f;
}

export function listLed(t: number): number {
  const L = SY.list;
  return clamp01((t - L.from) / (L.to - L.from));
}

function ledPoint(s: Spot, k: number, up: number): Vec3 {
  const right = SY.ledX(15);
  const left = SY.ledX(8);
  return s.model(right + (left - right) * k, TOP + 0.01 + up, SY.ledZ + 0.03);
}

function listLoop(s: Spot, f: Frame, t: number): Frame {
  const L = SY.list;
  bow(f, L.bow * bump(t, 0, L.loop, L.loop - 0.8));
  const r = rest(f);
  const k = listLed(t);
  const p = t < L.from ? vec(t, [[0, r.R], [L.from * 0.5, key(s, SY.ledX(15), SY.over)], [L.from, ledPoint(s, 0, 0.06)]]) : t <= L.to ? ledPoint(s, k, 0.06) : vec(t, [[L.to, ledPoint(s, 1, 0.06)], [L.to + 0.2, key(s, SY.ledX(8), SY.over)], [L.loop, r.R]]);
  handAt(f, "R", p, [0.7, 0, 0]);
  f.look = { p: ledPoint(s, k, 0), w: 0.8 };
  return f;
}

function openLoop(s: Spot, f: Frame, t: number): Frame {
  const O = SY.open;
  bow(f, O.bow * bump(t, 0, O.press + 0.6, 0.3));
  const r = rest(f);
  const b = SY.button;
  handAt(f, "R", vec(t, [[0, r.R], [O.press * 0.5, key(s, b[0], SY.over)], [O.press - 0.15, s.model(b[0], b[1] + 0.06, b[2])], [O.press, s.model(b[0], b[1] + 0.035, b[2])], [O.press + 0.25, s.model(b[0], b[1] + 0.08, b[2])], [O.press + 0.45, key(s, b[0], SY.over)], [O.press + 0.8, r.R], [O.loop, r.R]]), [0.6, 0, 0]);
  const beat = Math.max(0, t - O.press - 0.5);
  const tap = beat > 0 ? bump(beat % O.tap, 0, O.tap * 0.8, 0.05) * (1 - ramp(t, O.loop - 0.4, O.loop)) : 0;
  const foot = f.feet.R;
  if (foot) f.feet.R = { ...foot, toe: -0.35 * tap, p: [foot.p[0], ANKLE + 0.025 * tap, foot.p[2] + 0.03] };
  nudge(f.body, "head", 0.06 * tap);
  f.look = { p: s.model(S.bodyX + 0.03, TOP + 0.06, -0.13), w: 0.8 };
  return f;
}

type LoopFn = (s: Spot, f: Frame, t: number) => Frame;

function synthMove(id: string, loop: number, fn: LoopFn): MoveDef {
  return {
    id,
    group: "tool",
    item: "synthesizer",
    held: null,
    enter: SY.enter,
    loop,
    exit: SY.exit,
    facing: id === "compose" ? "free" : "pose",
    frame(ctx: Ctx, phase: Phase, t: number, info: Info) {
      const s = spotOf(ctx);
      return approach(ctx, phase, t, info, { enter: SY.enter, exit: SY.exit }, SY.gap, (_c, f, lt) => fn(s, f, lt));
    },
  };
}

export const SYNTH_MOVES: MoveDef[] = [
  synthMove("compose", SY.compose.loop, composeLoop),
  synthMove("song_search", SY.search.loop, searchLoop),
  synthMove("song_list", SY.list.loop, listLoop),
  synthMove("song_open", SY.open.loop, openLoop),
];

export function synthFx(live: Live) {
  const leds = Array.from({ length: 16 }, (_, k) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.006, 0.012), fxMat(k % 3 === 0 ? "#ff9b73" : "#59d6e8", 0));
    m.name = "fx.led";
    m.position.set(SY.ledX(k), TOP + 0.008, SY.ledZ);
    live.overlay.add(m);
    return m;
  });
  const screen = new THREE.Group();
  screen.position.set(S.bodyX + 0.03, TOP + 0.004, -0.13);
  screen.rotation.x = -0.75;
  live.overlay.add(screen);
  const face = new THREE.Group();
  face.position.set(0, 0.055, 0.013);
  screen.add(face);
  const bars = Array.from({ length: 12 }, (_, i) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.012, 1, 0.002), fxMat("#9be07a", 1.4));
    m.name = "fx.wave";
    m.position.set(-0.095 + i * 0.0172, 0, 0);
    face.add(m);
    return m;
  });
  const lines = Array.from({ length: 4 }, (_, i) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.12 + 0.05 * ((i * 7) % 3), 0.008, 0.002), fxMat("#ffffff", 1.2));
    m.name = "fx.lyric";
    face.add(m);
    return m;
  });
  const tempo = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 8), fxMat("#ff9b73", 0));
  tempo.name = "fx.tempo";
  tempo.position.set(SY.button[0], SY.button[1] - 0.01, SY.button[2] - 0.06);
  live.overlay.add(tempo);
  const dial = live.part("synth.dial");
  const dialBase = dial ? dial.rotation.y : 0;
  return (st: FxState) => {
    const id = st.move;
    const loop = st.phase === "loop";
    const t = st.t;
    let waveOn = 0;
    let wave: (i: number) => number = () => 0.01;
    leds.forEach((m) => ((m.material as THREE.MeshStandardMaterial).emissiveIntensity = 0));
    if (id === "compose" && loop) {
      const C = SY.compose;
      const p = chordPress(t, C.chords);
      const singing = bump(t, C.sing[0], C.sing[1], C.sing[1] - C.sing[0] - 0.3);
      leds.forEach((m, k) => ((m.material as THREE.MeshStandardMaterial).emissiveIntensity = 2.4 * Math.max(p * (k % 2 ? 1 : 0.6), singing * Math.max(0, Math.sin(t * 9 - k * 0.6)))));
      waveOn = Math.max(p, singing);
      wave = (i) => 0.012 + 0.05 * Math.abs(Math.sin(t * 11 + i * 1.3)) * waveOn;
    }
    if (id === "song_search" && loop) {
      const Q = SY.search;
      const k = clamp01((t - Q.turn[0]) / (Q.turn[1] - Q.turn[0]));
      if (dial) dial.rotation.y = dialBase - smooth(k) * Math.PI * 2 * Q.turns;
      const scrolling = k > 0 && k < 1;
      waveOn = 1;
      const shift = scrolling ? t * 40 : Q.turn[1] * 40;
      wave = (i) => 0.012 + 0.045 * Math.abs(Math.sin(shift + i * 0.9)) * (scrolling ? 1 : 0.7);
    } else if (dial) dial.rotation.y = dialBase;
    if (id === "song_list" && loop) {
      const k = listLed(t);
      const order = [15, 14, 13, 12, 11, 10, 9, 8];
      order.forEach((idx, j) => {
        const a = clamp01(k * order.length - j);
        (leds[idx].material as THREE.MeshStandardMaterial).emissiveIntensity = 2.6 * bump(a, 0, 1.6, 0.4) + 0.4 * a;
      });
    }
    const O = SY.open;
    const opening = id === "song_open" && loop;
    const beat = opening ? Math.max(0, t - O.press - 0.5) : 0;
    (tempo.material as THREE.MeshStandardMaterial).emissiveIntensity = opening && beat > 0 ? 2.5 * bump(beat % O.tap, 0, O.tap * 0.6, 0.05) : 0;
    lines.forEach((m, i) => {
      const y = opening ? ((t * 0.03 + i * 0.022) % 0.088) - 0.044 : 0;
      m.visible = opening && t > O.press;
      m.position.set(-0.03, y, 0);
    });
    bars.forEach((m, i) => {
      const h = wave(i);
      m.visible = waveOn > 0.01 && !opening;
      m.scale.y = h;
    });
  };
}
