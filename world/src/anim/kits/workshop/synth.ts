import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fxMat } from "../../../fx/glow";
import { SYNTH } from "../../../items/command/atolye";
import { restHands, type Frame } from "../../frame";
import { smooth } from "../../sequence";
import { nudge } from "../../stance";
import { body, bump, clamp01, pathOf, ramp, spotOf, standing, vec, walkAlong, type Keyed } from "../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";
import { approach, hinge, turn } from "./common";
import { angleLerp } from "../../path";
import * as Facet from "../../../items/facet";

const S = SYNTH;
const TOP = S.top + S.bodyH;

export const SY = {
  enter: 0.8,
  exit: 0.8,
  gap: 0.28,
  turn: 0.6,
  mirror: 0.12,
  heel: [-0.061, -0.06] as [number, number],
  lift: [0.22, 1.05, 0.06] as Vec3,
  west: 0,
  yaw: 0.1,
  keyZ: 0.13,
  keyUp: 0.075,
  over: 0.2,
  press: 0.02,
  compose: { loop: 3.6, chords: [0.5, 0.85, 1.2, 1.55] as number[], step: [1.7, 2.05] as [number, number], sing: [2.05, 2.95] as [number, number], back: [2.95, 3.3] as [number, number], side: 0.26, turn: 0.6, bow: 0.35, lean: 0.4, clear: [0.24, 0.98, 0.06] as Vec3, chordL: -0.13, chordR: 0.13, pulse: 0.35 },
  search: { loop: 2.8, grab: 0.5, turn: [0.6, 2.1] as [number, number], radius: 0.035, turns: 1.5, bow: 0.9, hold: 0.06, tunes: 6 },
  list: { loop: 3.0, from: 0.7, to: 2.25, bow: 0.75, turn: 0.34, dx: 0.018, touch: 0.05 },
  open: { loop: 3.4, press: 0.55, tap: 0.5, bow: 0.8, pad: 3, toe: 0.55 },
  ledX: (k: number) => S.bodyX - S.bodyW / 2 + 0.1 + k * 0.035 + (k > 7 ? 0.36 : 0),
  ledZ: -0.065,
  pads: { n: 6, x: 0.185, pitch: 0.075, z: -0.135, row: 0.07, w: 0.064, d: 0.054, h: 0.02 },
  tempo: [0.36, S.top + 0.045, S.bodyD / 2 + 0.006] as Vec3,
  dial: [S.bodyX + 0.03 + 0.2, TOP + 0.03, -0.12] as Vec3,
  mic: [S.micX - 0.16, S.micTop + 0.12, 0.1] as Vec3,
};

function key(s: Spot, x: number, up: number): Vec3 {
  return s.model(x, TOP + 0.018 + up, SY.keyZ);
}

function mid3(a: Vec3, b: Vec3): Vec3 {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
}

export function padAt(i: number): [number, number] {
  const P = SY.pads;
  return [P.x + P.pitch * (i % 3), P.z + P.row * Math.floor(i / 3)];
}

function pad(s: Spot, i: number, up: number, dx = 0): Vec3 {
  const [x, z] = padAt(i);
  return s.model(x + dx, TOP + SY.pads.h + up, z);
}

function rest(f: Frame): { L: Vec3; R: Vec3 } {
  const r = restHands(f);
  return { L: r.L.p, R: r.R.p };
}


function handAt(f: Frame, side: "L" | "R", p: Vec3, wrist: Vec3 = [0.35, 0, 0], w = 1): void {
  f.hands[side] = { p, w, elbow: side === "R" ? [-0.8, -1, -0.3] : [0.8, -1, -0.3], wrist };
}

export function chordPress(t: number, beats: number[]): number {
  return beats.reduce((m, b) => Math.max(m, bump(t, b - 0.02, b + 0.22, 0.04)), 0);
}

export function singing(t: number): number {
  const C = SY.compose;
  return bump(t, C.sing[0] - 0.1, C.sing[1] + 0.1, C.sing[1] - C.sing[0] - 0.1);
}

function composeLoop(s: Spot, base: Frame, t: number): Frame {
  const C = SY.compose;
  const o = s.model(0, 0, 0);
  const ax = s.model(1, 0, 0);
  const m = s.model(SY.mic[0], 0, SY.mic[2]);
  const sx = base.x + (ax[0] - o[0]) * C.side;
  const sy = base.y + (ax[2] - o[2]) * C.side;
  const side = standing(sx, sy, angleLerp(base.heading, Math.atan2(m[0] - sx, m[2] - sy), C.turn), t, base.body);
  const going = t < C.back[0];
  const k = going ? clamp01((t - C.step[0]) / (C.step[1] - C.step[0])) : 1 - clamp01((t - C.back[0]) / (C.back[1] - C.back[0]));
  const q = smooth(k);
  const route = pathOf([{ x: base.x, y: base.y }, { x: sx, y: sy }]);
  const f = k <= 0.001 ? base : k >= 0.999 ? side : walkAlong(route, route.length * q, t, side.heading, base.heading, angleLerp(base.heading, side.heading, q));
  const sing = singing(t);
  const play = bump(t, 0, C.step[0] + 0.4, C.step[0] - 0.4);
  hinge(f, C.bow * play * (1 - k) + C.lean * sing);
  turn(f, SY.turn * play * (1 - k));
  nudge(f.body, "neck", -0.08 * sing);
  const r = rest(f);
  const press = chordPress(t, C.chords);
  const kl = key(s, C.chordL, SY.keyUp - SY.press * press);
  const kr = key(s, C.chordR, SY.keyUp - SY.press * press);
  const first = C.chords[0] - 0.12;
  const last = C.chords[C.chords.length - 1] + 0.25;
  const pathL = vec(t, [[0, r.L], [first - 0.18, key(s, C.chordL, SY.over)], [first, kl], [last, kl], [last + 0.12, key(s, C.chordL, SY.over)], [C.step[1], r.L], [C.back[0], r.L], [C.back[0] + 0.15, body(f, C.clear)], [C.loop, r.L]]);
  const mic = s.model(SY.mic[0], SY.mic[1] - 0.05, SY.mic[2] - 0.02);
  const pathR = vec(t, [[0, r.R], [first - 0.18, key(s, C.chordR, SY.over)], [first, kr], [last, kr], [last + 0.12, key(s, C.chordR, SY.over)], [C.step[1] + 0.25, mic], [C.sing[1], mic], [C.back[1], r.R], [C.loop, r.R]]);
  handAt(f, "L", t >= first && t <= last ? kl : pathL, [0.45, 0, 0]);
  handAt(f, "R", t >= first && t <= last ? kr : pathR, [0.45, 0, 0]);
  f.look = { p: t > C.step[0] && t < C.back[1] ? s.model(SY.mic[0], SY.mic[1], SY.mic[2]) : key(s, (C.chordL + C.chordR) / 2, 0), w: 0.85 };
  return f;
}

export function dialTurn(t: number): number {
  const Q = SY.search;
  return smooth(clamp01((t - Q.turn[0]) / (Q.turn[1] - Q.turn[0])));
}

function searchLoop(s: Spot, f: Frame, t: number): Frame {
  const Q = SY.search;
  hinge(f, Q.bow * bump(t, 0, Q.loop, Q.loop - 0.9));
  turn(f, -SY.mirror * bump(t, 0, Q.loop, Q.loop - 0.9));
  const r = rest(f);
  const a = dialTurn(t) * Math.PI * 2 * Q.turns;
  const d = SY.dial;
  const on: Vec3 = s.model(d[0] + Q.radius * Math.cos(a), d[1] + Q.hold, d[2] + Q.radius * Math.sin(a));
  const start: Vec3 = s.model(d[0] + Q.radius, d[1] + Q.hold, d[2]);
  handAt(f, "L", t < Q.turn[0] ? vec(t, [[0, r.L], [Q.grab * 0.35, body(f, SY.lift)], [Q.grab * 0.7, s.model(d[0], d[1] + 0.16, d[2] + 0.06)], [Q.grab, s.model(d[0] + Q.radius, d[1] + 0.09, d[2])], [Q.turn[0], start]]) : t <= Q.turn[1] ? on : vec(t, [[Q.turn[1], on], [Q.turn[1] + 0.2, s.model(d[0], d[1] + 0.1, d[2])], [Q.turn[1] + 0.4, s.model(d[0], d[1] + 0.16, d[2] + 0.06)], [Q.turn[1] + 0.55, body(f, SY.lift)], [Q.loop, r.L]]), [0.6, 0, 0]);
  f.look = { p: s.model(S.bodyX + 0.03, TOP + 0.06, -0.13), w: 0.8 };
  return f;
}

export function listLit(t: number, i: number): number {
  const L = SY.list;
  const n = SY.pads.n;
  const step = (L.to - L.from) / n;
  const at = L.from + (n - 1 - i) * step;
  return ramp(t, at, at + 0.08) * (1 - ramp(t, L.loop - 0.35, L.loop));
}

function listLoop(s: Spot, f: Frame, t: number): Frame {
  const L = SY.list;
  const n = SY.pads.n;
  hinge(f, L.bow * bump(t, 0, L.loop, L.loop - 0.8));
  turn(f, -L.turn * bump(t, 0, L.loop, L.loop - 0.8));
  const r = rest(f);
  const step = (L.to - L.from) / n;
  const keys: Keyed<Vec3> = [[0, r.L], [L.from * 0.4, body(f, SY.lift)], [L.from - 0.12, pad(s, n - 1, 0.12)]];
  for (let j = 0; j < n; j++) {
    const i = n - 1 - j;
    const at = L.from + j * step;
    keys.push([at, pad(s, i, L.touch, L.dx)]);
    keys.push([at + step * 0.4, pad(s, i, L.touch, L.dx)]);
    if (j < n - 1) keys.push([at + step * 0.7, mid3(pad(s, i, L.touch + 0.1), pad(s, i - 1, L.touch + 0.1))]);
  }
  keys.push([L.to + 0.25, pad(s, 0, 0.14)]);
  keys.push([L.to + 0.48, body(f, SY.lift)]);
  keys.push([L.loop, r.L]);
  handAt(f, "L", vec(t, keys), [0.75, 0, 0]);
  const j = Math.min(n - 1, Math.max(0, Math.floor((t - L.from) / step)));
  f.look = { p: pad(s, n - 1 - j, 0), w: 0.85 };
  return f;
}

export function tempoBeat(t: number): number {
  const O = SY.open;
  const beat = t - O.press - 0.45;
  if (beat <= 0) return 0;
  return bump(beat % O.tap, 0, O.tap * 0.7, 0.04) * (1 - ramp(t, O.loop - 0.4, O.loop));
}

function openLoop(s: Spot, f: Frame, t: number): Frame {
  const O = SY.open;
  hinge(f, O.bow * bump(t, 0, O.press + 0.6, 0.3));
  turn(f, SY.turn * bump(t, 0, O.press + 0.6, 0.3));
  const r = rest(f);
  handAt(f, "R", vec(t, [[0, r.R], [O.press * 0.55, pad(s, O.pad, 0.14)], [O.press - 0.08, pad(s, O.pad, 0.065)], [O.press, pad(s, O.pad, 0.048)], [O.press + 0.2, pad(s, O.pad, 0.1)], [O.press + 0.75, r.R], [O.loop, r.R]]), [0.7, 0, 0]);
  const tap = tempoBeat(t);
  const foot = f.feet.R;
  if (foot) {
    const a = -O.toe * tap;
    const H = SY.heel;
    const dy = -(H[0] * Math.cos(a) - H[1] * Math.sin(a) - H[0]);
    const dz = -(H[0] * Math.sin(a) + H[1] * Math.cos(a) - H[1]);
    f.feet.R = { ...foot, toe: a, p: [foot.p[0], foot.p[1] + dy, foot.p[2] + dz] };
  }
  nudge(f.body, "head", 0.07 * tap);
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
      return approach(ctx, phase, t, info, { enter: SY.enter, exit: SY.exit }, SY.gap - SY.west * Math.SQRT1_2, (_c, f, lt) => fn(s, f, lt), -SY.west * Math.SQRT1_2, SY.yaw);
    },
  };
}

export const SYNTH_MOVES: MoveDef[] = [
  synthMove("compose", SY.compose.loop, composeLoop),
  synthMove("song_search", SY.search.loop, searchLoop),
  synthMove("song_list", SY.list.loop, listLoop),
  synthMove("song_open", SY.open.loop, openLoop),
];

const PAD_ON = ["#8b6cff", "#22d3ee", "#f472b6", "#8b6cff", "#22d3ee", "#f472b6"];

function setGlow(m: THREE.Mesh, k: number, gain = 3.2): void {
  (m.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.12 + gain * k;
}

export function synthFx(live: Live) {
  const leds = Array.from({ length: 16 }, (_, k) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.008, 0.014), fxMat(k % 3 === 0 ? "#f472b6" : "#22d3ee", 0));
    m.name = "fx.led";
    m.position.set(SY.ledX(k), TOP + 0.009, SY.ledZ);
    live.overlay.add(m);
    return m;
  });
  const P = SY.pads;
  const pads = Array.from({ length: P.n }, (_, i) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(P.w, P.h, P.d), fxMat(PAD_ON[i], 0.12));
    m.name = "fx.record";
    const [x, z] = padAt(i);
    m.position.set(x, TOP + P.h / 2, z);
    live.overlay.add(m);
    return m;
  });
  const tempo = new THREE.Mesh(Facet.cylinder(0.03, 0.03, 0.012, 24), fxMat("#f472b6", 0.1));
  tempo.name = "fx.tempo";
  tempo.rotation.x = Math.PI / 2;
  tempo.position.set(SY.tempo[0], SY.tempo[1], SY.tempo[2]);
  live.overlay.add(tempo);
  const screen = new THREE.Group();
  screen.position.set(S.bodyX + 0.03, TOP + 0.004, -0.13);
  screen.rotation.x = -0.75;
  live.overlay.add(screen);
  const face = new THREE.Group();
  face.position.set(0, 0.055, 0.0125);
  screen.add(face);
  const bars = Array.from({ length: 12 }, (_, i) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.012, 1, 0.002), fxMat("#34d399", 1.4));
    m.name = "fx.wave";
    m.position.set(-0.095 + i * 0.0172, 0, 0);
    face.add(m);
    return m;
  });
  const found = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.075, 0.001), fxMat("#34d399", 0.6, 0.35));
  found.name = "fx.found";
  face.add(found);
  const lines = Array.from({ length: 5 }, (_, i) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.1 + 0.05 * ((i * 7) % 3), 0.009, 0.002), fxMat(i % 2 ? "#c4b5fd" : "#ffffff", 1.4));
    m.name = "fx.lyric";
    face.add(m);
    return m;
  });
  const strip = live.part("glow.synth") as THREE.Mesh | null;
  const micGlow = live.part("glow.mic") as THREE.Mesh | null;
  const dial = live.part("synth.dial");
  const dialBase = dial ? dial.rotation.y : 0;
  return (st: FxState) => {
    const id = st.move;
    const loop = st.phase === "loop";
    const t = st.t;
    let waveOn = 0;
    let wave: (i: number) => number = () => 0.01;
    leds.forEach((m) => setGlow(m, 0));
    pads.forEach((m) => setGlow(m, 0));
    setGlow(tempo, 0);
    found.visible = false;
    let pulse = 0;
    if (id === "compose" && loop) {
      const C = SY.compose;
      const p = chordPress(t, C.chords);
      const sing = singing(t);
      leds.forEach((m, k) => setGlow(m, Math.max(p * (k % 2 ? 1 : 0.6), sing * Math.max(0, Math.sin(t * 9 - k * 0.6)))));
      pads.forEach((m, i) => setGlow(m, Math.max(p * (i % 2 ? 0.9 : 0.5), sing * Math.max(0, Math.sin(t * 9 - i)))));
      waveOn = Math.max(p, sing);
      wave = (i) => 0.012 + 0.05 * Math.abs(Math.sin(t * 11 + i * 1.3)) * waveOn;
      pulse = Math.max(p, sing * (0.6 + 0.4 * Math.sin(t * 12)));
    }
    if (strip && pulse > 0) setGlow(strip, pulse, 3);
    if (micGlow && pulse > 0) setGlow(micGlow, pulse, 3);
    if (id === "song_search" && loop) {
      const Q = SY.search;
      const k = dialTurn(t);
      if (dial) dial.rotation.y = dialBase - k * Math.PI * 2 * Q.turns;
      const scrolling = t > Q.turn[0] && t < Q.turn[1];
      const tune = Math.floor(k * Q.tunes);
      waveOn = 1;
      wave = (i) => 0.012 + 0.05 * Math.abs(Math.sin(tune * 2.7 + i * (0.6 + 0.25 * (tune % 3)) + (scrolling ? t * 6 : 0)));
      found.visible = t > Q.turn[1];
      (found.material as THREE.MeshStandardMaterial).opacity = 0.35 * bump(t, Q.turn[1], Q.loop, Q.loop - Q.turn[1] - 0.3);
      leds.forEach((m, j) => setGlow(m, scrolling ? (j === tune * 2 % 16 ? 1 : 0) : 0));
    } else if (dial) dial.rotation.y = dialBase;
    if (id === "song_list" && loop) pads.forEach((m, i) => setGlow(m, listLit(t, i)));
    const O = SY.open;
    const opening = id === "song_open" && loop;
    if (opening) {
      setGlow(pads[O.pad], ramp(t, O.press - 0.02, O.press + 0.08) * (1 - ramp(t, O.loop - 0.3, O.loop)));
      setGlow(tempo, tempoBeat(t), 3.2);
    }
    lines.forEach((m, i) => {
      const y = opening ? 0.04 - ((t * 0.045 + i * 0.019) % 0.095) : 0;
      m.visible = opening && t > O.press + 0.1;
      m.position.set(-0.03 + (i % 2) * 0.01, y, 0);
      const mat = m.material as THREE.MeshStandardMaterial;
      mat.transparent = true;
      mat.opacity = opening ? clamp01(1 - Math.abs(y) / 0.04) * (1 - ramp(t, O.loop - 0.3, O.loop)) : 0;
    });
    bars.forEach((m, i) => {
      m.visible = waveOn > 0.01 && !opening;
      m.scale.y = wave(i);
    });
  };
}
