import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { TONES } from "../scene/theme";
import { FLUSH, G, mat, put, shared } from "./kit";
import type { Extra, ModelSpec, Placement, Size } from "./spec";
import { forwardOf, rightOf } from "../layout";
import { OPEN_FRONT, hinged } from "./access-rules";
import * as Facet from "./facet";
import { rod } from "./facets";

export const GEAR_TONES = TONES.gear;

export const GLOW = 1.4;

export const GAMEROOM_GEAR = {
  pool: {
    height: 0.8,
    rail: 0.11,
    cushion: 0.035,
    bed: 0.03,
    apron: 0.2,
    leg: 0.075,
    pocket: 0.055,
    gap: 1.1,
    mouth: 0.05,
    aim: 0.02,
    ball: 0.028,
    cue: 1.45,
    cueTip: 0.006,
    cueMid: 0.009,
    cueButt: 0.014,
    diamonds: 3,
    foot: 0.56,
    cueBall: [-0.56, 0] as [number, number],
    play: [[-0.603, 0.209], [-0.661, -0.157], [-0.049, -0.279], [-0.346, -0.037]] as [number, number][],
    chalk: [[-0.86, 1], [0.86, -1]] as [number, number][],
    chalkSize: 0.022,
  },
  rack: { from: 0.28, board: 1.28, cues: 4, cue: 1.45, tip: 0.006, butt: 0.016, tray: 0.08 },
  table: { height: 0.76, top: 0.025, line: 0.02, net: 0.1525, post: 0.02, paddle: 0.075, handle: 0.1, ball: 0.02, wheel: 0.05, inset: 0.4, side: 0.25, turn: [0.4 + Math.PI / 2, -2.6 + Math.PI / 2] as [number, number], rest: [-0.4, 1.0] as [number, number] },
  foos: { field: 0.7, body: 0.3, top: 0.9, legs: 0.6, rods: [1, 2, 3, 5, 5, 3, 2, 1], teams: [0, 0, 1, 0, 1, 0, 1, 1], rod: 0.008, grip: 0.12, player: 0.07, rise: 0.12, axle: 0.1, bumper: 0.55, ball: 0.017, cup: 0.022, beads: { step: 0.03, from: 0.1, slide: 0.04 } },
  arcade: { height: 1.8, base: 0.9, panel: 0.95, screen: 0.52, marquee: 0.2, molding: 0.012, buttons: 6 },
  pinball: { legs: 0.73, body: 0.24, slope: 0.1, glass: 0.008, box: 0.75, boxDepth: 0.2, marquee: 0.16 },
  dart: {
    center: 1.73,
    board: 0.225,
    surround: 0.3,
    sectors: 20,
    darts: 3,
    rest: [[0.03, 0.04], [-0.05, -0.02], [0.07, -0.09]] as [number, number][],
    point: 0.032,
    barrel: 0.046,
    shaft: 0.034,
    flight: 0.036,
    barrelR: 0.0036,
    shaftR: 0.0022,
    wing: 0.016,
    depth: 0.012,
    tilt: 0.18,
    mount: 0.08,
  },
  media: { height: 0.46, tv: [1.88, 1.06] as [number, number], stand: 0.09, bezel: 0.015, pads: 2 },
  sofa: { seat: 0.44, back: 0.86, arm: 0.62, armW: 0.16, cushion: 0.12 },
  claw: { height: 1.85, base: 0.85, glass: 0.75, prizes: 9 },
  bean: { height: 0.62, seat: 0.36 },
  side: { height: 0.5, top: 0.2 },
  lamp: { height: 1.55, tube: 0.035, base: 0.14 },
  trophies: { from: 1.42, shelf: 0.025, cups: 3 },
};

const T = GEAR_TONES;
const P = GAMEROOM_GEAR;

const wood = () => mat(T.mahogany, { rough: 0.4 });
const woodDeep = () => mat(T.mahoganyDeep, { rough: 0.4 });
const felt = () => mat(T.felt, { rough: 0.8 });
const feltDeep = () => mat(T.feltDeep, { rough: 0.8 });
const chrome = () => mat(T.chrome, { rough: 0.2, metal: 0.75 });
const black = () => mat(T.black, { rough: 0.4 });
const ink = () => mat(T.ink, { rough: 0.4 });
const white = () => mat(T.white, { rough: 0.4 });
const glow = (c: string, g = GLOW) => mat(c, { rough: 0.4, glow: g > 0 ? GLOW : 0 });

function sector(r0: number, r1: number, a: number, span: number): THREE.BufferGeometry {
  const key = `gear.sector:${r0.toFixed(3)}:${r1.toFixed(3)}:${a.toFixed(4)}:${span.toFixed(4)}`;
  return shared(key, () => {
    const g = r0 > 0 ? Facet.ring(r0, r1, 6, 1, a, span) : Facet.disc(r1, 6, a, span);
    return g;
  });
}

function turnedLeg(h: number, r: number): THREE.BufferGeometry {
  return G.lathe(`gear.leg:${h.toFixed(3)}:${r.toFixed(3)}`, [[0, 0], [r * 0.8, 0], [r * 0.9, h * 0.06], [r * 0.6, h * 0.12], [r * 0.55, h * 0.5], [r * 0.75, h * 0.62], [r * 0.6, h * 0.72], [r, h * 0.9], [r, h], [0, h]], 16);
}

export type PoolLayout = { w: number; d: number; top: number; bedTop: number; ballY: number; xc: number; zc: number; longSpan: number; endSpan: number; gap: number; pockets: [number, number][]; aims: [number, number][]; railZ: number };

export function poolLayout(w: number, d: number): PoolLayout {
  const p = P.pool;
  const cx = w / 2 - p.rail * 0.85;
  const cz = d / 2 - p.rail * 0.85;
  const bedTop = p.height - p.rail * 0.55 + p.bed / 2;
  const xc = w / 2 - p.rail - p.cushion + 0.01;
  const zc = d / 2 - p.rail - p.cushion + 0.01;
  const pockets: [number, number][] = [[-cx, -cz], [0, -cz], [cx, -cz], [-cx, cz], [0, cz], [cx, cz]];
  return {
    w,
    d,
    top: p.height,
    bedTop,
    ballY: bedTop + p.ball,
    xc,
    zc,
    longSpan: (w - p.rail * 2 - p.pocket * 2) / 2 - p.mouth,
    endSpan: (d - p.rail * 2 - p.pocket * 2) / 2 - p.mouth,
    gap: p.pocket * p.gap,
    pockets,
    aims: pockets.map(([x, z]) => [x === 0 ? 0 : Math.sign(x) * (xc - p.aim), Math.sign(z) * (zc - (x === 0 ? 0 : p.aim))] as [number, number]),
    railZ: d / 2 - p.rail / 2,
  };
}

export function rackSpots(): [number, number][] {
  const p = P.pool;
  const out: [number, number][] = [];
  for (let row = 0; row < 5; row++) for (let k = 0; k <= row; k++) out.push([p.foot + row * p.ball * 1.75, -(k - row / 2) * p.ball * 2.02]);
  return out;
}

export function poolCue(name: string): THREE.Group {
  const p = P.pool;
  const cue = new THREE.Group();
  cue.name = name;
  put(cue, G.cyl(p.cueTip, p.cueMid, p.cue * 0.6, 10), mat(T.maple, { rough: 0.4 }), [0, p.cue * 0.2, 0], { name: "pool.cue" });
  put(cue, G.cyl(p.cueMid, p.cueButt, p.cue * 0.4, 10), mat(T.ebony, { rough: 0.2 }), [0, -p.cue * 0.3, 0], { name: "pool.cue" });
  put(cue, G.cyl(p.cueTip, p.cueTip, 0.012, 10), mat(T.tip, { rough: 0.8 }), [0, p.cue * 0.5 + 0.006, 0], { name: "pool.tip" });
  return cue;
}

export function layCue(cue: THREE.Object3D, butt: [number, number, number], tip: [number, number, number]): void {
  const a = new THREE.Vector3(...butt);
  const b = new THREE.Vector3(...tip);
  const dir = b.clone().sub(a).normalize();
  cue.position.copy(a.clone().add(b).multiplyScalar(0.5));
  cue.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
}

export function cueRest(L: PoolLayout, which: 0 | 1): { butt: [number, number, number]; tip: [number, number, number] } {
  const p = P.pool;
  const z = (which === 0 ? 1 : -1) * L.railZ;
  return { butt: [-p.cue / 2, L.top + p.cueButt, z], tip: [p.cue / 2, L.top + p.cueTip, z] };
}

function poolTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const p = P.pool;
  const L = poolLayout(s.w, s.d);
  const top = p.height;
  const legH = top - p.apron - p.rail * 0.55;
  for (const sz of [-1, 1]) for (const sx of [-1, 0, 1]) put(g, turnedLeg(legH, p.leg), woodDeep(), [sx * (s.w / 2 - 0.2), 0, sz * (s.d / 2 - 0.16)], { name: "pool.leg" });
  put(g, G.bev(s.w - 0.16, p.apron, s.d - 0.16, 0.02), wood(), [0, legH + p.apron / 2, 0], { name: "pool.apron" });
  put(g, G.bev(s.w - 0.2, 0.02, s.d - 0.2, 0.006), mat(T.brass, { rough: 0.2, metal: 0.75 }), [0, legH + 0.02, 0], { name: "pool.trim" });
  const bedY = top - p.rail * 0.55;
  put(g, G.box(s.w - p.rail * 1.6, p.bed, s.d - p.rail * 1.6), felt(), [0, bedY, 0], { name: "pool.bed" });
  const railY = top - p.rail * 0.3;
  for (const sz of [-1, 1]) {
    put(g, G.bev(s.w, p.rail * 0.6, p.rail, 0.012), wood(), [0, railY, sz * L.railZ], { name: "pool.rail" });
    const span = L.longSpan - L.gap;
    for (const sx of [-1, 1]) put(g, G.box(span, p.rail * 0.3, p.cushion), feltDeep(), [sx * (L.gap + span / 2), railY, sz * (L.zc + p.cushion / 2)], { name: "pool.cushion" });
  }
  for (const sx of [-1, 1]) {
    put(g, G.bev(p.rail, p.rail * 0.6, s.d - p.rail * 2, 0.012), wood(), [sx * (s.w / 2 - p.rail / 2), railY, 0], { name: "pool.rail" });
    put(g, G.box(p.cushion, p.rail * 0.3, L.endSpan * 2), feltDeep(), [sx * (L.xc + p.cushion / 2), railY, 0], { name: "pool.cushion" });
  }
  const pearl = mat(T.pearl, { rough: 0.2 });
  for (const sz of [-1, 1])
    for (let k = 1; k <= p.diamonds * 2 + 1; k++) {
      if (k === p.diamonds + 1) continue;
      put(g, G.bev(0.008 * 2, 0.004, 0.008 * 2), pearl, [-s.w / 2 + (s.w * k) / (p.diamonds * 2 + 2), top + 0.001, sz * L.railZ], { name: "pool.diamond" });
    }
  for (const [x, z] of L.pockets) {
    put(g, G.bev(Math.max(p.pocket, p.pocket * 0.8) * 2, 0.05, Math.max(p.pocket, p.pocket * 0.8) * 2), black(), [x, top - 0.03, z], { name: "pool.pocket" });
    put(g, G.torus(p.pocket, 0.008, 18), chrome(), [x, top - 0.01, z], { name: "pool.pocketrim", rot: [Math.PI / 2, 0, 0] });
  }
  const colors = T.balls;
  rackSpots().forEach(([x, z], n) => put(g, G.sphere(p.ball, 14, 10), mat(colors[n % colors.length], { rough: 0.2 }), [x, L.ballY, z], { name: "pool.ball" }));
  p.play.forEach(([x, z], n) => put(g, G.sphere(p.ball, 14, 10), mat(colors[n % colors.length], { rough: 0.2 }), [x, L.ballY, z], { name: `pool.ball.play.${n}` }));
  const rackMat = woodDeep();
  const f = p.foot;
  const tri: [number, number][] = [[f - p.ball * 1.4, 0], [f + p.ball * 8.3, p.ball * 5.6], [f + p.ball * 8.3, -p.ball * 5.6]];
  tri.forEach((a, i) => {
    const b = tri[(i + 1) % 3];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    put(g, G.bev(len, 0.02, 0.012), rackMat, [(a[0] + b[0]) / 2, bedY + p.bed / 2 + 0.01, (a[1] + b[1]) / 2], { name: "pool.rack", rot: [0, -Math.atan2(b[1] - a[1], b[0] - a[0]), 0] });
  });
  put(g, G.sphere(p.ball, 14, 10), white(), [p.cueBall[0], L.ballY, p.cueBall[1]], { name: "pool.ball.cue" });
  for (const which of [0, 1] as const) {
    const cue = poolCue(`pool.rest.${which}`);
    const r = cueRest(L, which);
    layCue(cue, r.butt, r.tip);
    g.add(cue);
  }
  p.chalk.forEach(([x, side], k) => put(g, G.box(p.chalkSize, p.chalkSize, p.chalkSize), mat(T.chalk, { rough: 0.8 }), [x, top + p.chalkSize / 2, side * L.railZ], { name: `pool.chalk.${k}` }));
  return g;
}

function cueRack(s: Size): THREE.Group {
  const g = new THREE.Group();
  const r = P.rack;
  const back = -s.d / 2 + 0.015;
  put(g, G.bev(s.w, r.board, 0.03, 0.01), wood(), [0, r.from + r.board / 2, back], { name: "rack.board" });
  for (const y of [r.from + 0.12, r.from + r.board - 0.16]) put(g, G.bev(s.w - 0.04, 0.04, s.d - 0.03, 0.008), woodDeep(), [0, y, back + (s.d - 0.03) / 2], { name: "rack.bar" });
  put(g, G.bev(s.w, r.tray, s.d, 0.01), woodDeep(), [0, r.tray / 2, 0], { name: "rack.tray" });
  for (let k = 0; k < r.cues; k++) {
    const x = -s.w / 2 + 0.12 + (k * (s.w - 0.24)) / (r.cues - 1);
    const z = back + s.d * 0.5;
    put(g, G.cyl(r.tip * 1.4, r.butt * 0.7, r.cue * 0.6, 10), mat(T.maple, { rough: 0.4 }), [x, r.tray + r.cue * 0.4 + r.cue * 0.3, z], { name: "rack.cue" });
    put(g, G.cyl(r.butt * 0.7, r.butt, r.cue * 0.4, 10), mat(k % 2 ? T.ebony : T.mahoganyDeep, { rough: 0.2 }), [x, r.tray + r.cue * 0.2, z], { name: "rack.butt" });
    put(g, G.cyl(r.tip * 1.4, r.tip * 1.4, 0.012, 8), mat(T.tip, { rough: 0.8 }), [x, r.tray + r.cue + 0.006, z], { name: "rack.tip" });
  }
  put(g, G.bev(0.03, 0.03, 0.03), mat(T.chalk, { rough: 0.8 }), [s.w / 2 - 0.08, r.tray + 0.015, 0], { name: "rack.chalk" });
  return g;
}

function tennisTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const t = P.table;
  const topY = t.height - t.top;
  const steel = mat(T.steel, { rough: 0.4, metal: 0.75 });
  for (const sz of [-1, 1]) {
    const z = -sz * (s.d / 2 - 0.35);
    for (const sx of [-1, 1]) {
      put(g, G.bev(0.04, topY - 0.08, 0.04, 0.006), steel, [sx * (s.w / 2 - 0.25), (topY - 0.08) / 2 + 0.06, z], { name: "tt.leg" });
      put(g, G.cyl(t.wheel, t.wheel, 0.03, 16), black(), [sx * (s.w / 2 - 0.25), t.wheel, z], { name: "tt.wheel", rot: [0, 0, Math.PI / 2] });
    }
    put(g, G.bev(s.w - 0.5, 0.04, 0.04, 0.006), steel, [0, 0.2, z], { name: "tt.brace" });
    put(g, G.bev(s.w - 0.2, 0.05, 0.05, 0.006), steel, [0, topY - 0.05, z], { name: "tt.frame" });
  }
  put(g, G.bev(0.05, 0.04, s.d - 0.6, 0.006), steel, [0, topY - 0.05, 0], { name: "tt.frame" });
  put(g, G.bev(s.w, t.top, s.d, 0.004), mat(T.tableBlue, { rough: 0.4 }), [0, topY + t.top / 2, 0], { name: "tt.top" });
  const line = white();
  const y = topY + t.top + 0.001;
  for (const sx of [-1, 1]) put(g, G.box(t.line, 0.002, s.d), line, [sx * (s.w / 2 - t.line / 2), y, 0], { name: "tt.line", shadow: false });
  for (const sz of [-1, 1]) put(g, G.box(s.w, 0.002, t.line), line, [0, y, sz * (s.d / 2 - t.line / 2)], { name: "tt.line", shadow: false });
  put(g, G.box(0.003, 0.002, s.d), line, [0, y, 0], { name: "tt.line", shadow: false });
  for (const sx of [-1, 1]) {
    put(g, G.bev(t.post, t.net + 0.03, t.post, 0.004), black(), [sx * (s.w / 2), y + (t.net + 0.03) / 2, 0], { name: "tt.post" });
    put(g, G.bev(0.06, 0.03, 0.05, 0.006), black(), [sx * (s.w / 2 - 0.02), y - 0.02, 0], { name: "tt.clamp" });
  }
  put(g, G.box(s.w, t.net - 0.015, 0.004), mat(T.net, { rough: 0.8 }), [0, y + (t.net - 0.015) / 2, 0], { name: "tt.net", shadow: false });
  put(g, G.box(s.w, 0.015, 0.008), white(), [0, y + t.net - 0.0075, 0], { name: "tt.tape" });
  for (const [sz, rubber, rot, name] of [[1, T.rubberRed, t.turn[0], "tt.pad.red"], [-1, T.rubberBlack, t.turn[1], "tt.pad.black"]] as [number, string, number, string][]) {
    const pad = new THREE.Group();
    pad.name = name;
    pad.position.set(-sz * t.side, y + 0.006, sz * (s.d / 2 - t.inset));
    pad.rotation.y = rot;
    put(pad, G.cyl(t.paddle, t.paddle, 0.008, 22), mat(rubber, { rough: 0.8 }), [0, 0.004, 0], { name: "tt.paddle" });
    put(pad, G.bev(0.03, 0.018, t.handle, 0.006), mat(T.maple, { rough: 0.4 }), [0, 0.01, t.paddle + t.handle / 2 - 0.01], { name: "tt.handle" });
    g.add(pad);
  }
  put(g, G.sphere(t.ball, 12, 8), mat(T.ball, { rough: 0.2 }), [t.rest[0], y + t.ball, t.rest[1]], { name: "tt.ball" });
  return g;
}

export type FoosRod = { k: number; x: number; team: number; count: number; players: number[] };

export type FoosLayout = { bw: number; bodyY: number; fieldY: number; rodY: number; grip: number; bumper: number; rods: FoosRod[]; field: [number, number]; goal: number; cup: number; bead: (end: number, k: number, scored: boolean) => [number, number, number] };

export function foosLayout(s: Pick<Size, "w" | "d">): FoosLayout {
  const f = P.foos;
  const bw = f.field + 0.1;
  const bodyY = f.top - f.body;
  const fieldY = bodyY + f.rise;
  const span = s.w - 0.2;
  const rods = f.rods.map((count, k) => {
    const step = (f.field - 0.14) / Math.max(1, count);
    const players = Array.from({ length: count }, (_, i) => (count === 1 ? 0 : -f.field / 2 + 0.07 + step * (i + 0.5)));
    return { k, x: -span / 2 + (span * (k + 0.5)) / f.rods.length, team: f.teams[k], count, players };
  });
  const B = f.beads;
  const bead = (end: number, k: number, scored: boolean): [number, number, number] => [end * (s.w / 2 - 0.04), f.top + 0.01, bw / 2 - B.from - k * B.step + (scored ? B.slide : 0)];
  return { bw, bodyY, fieldY, rodY: fieldY + f.axle, grip: s.d / 2 - f.grip / 2, bumper: f.bumper, rods, field: [s.w / 2 - 0.06, bw / 2 - 0.05], goal: 0.09, cup: bw / 2 - 0.025, bead };
}

function foosball(s: Size): THREE.Group {
  const g = new THREE.Group();
  const f = P.foos;
  const L = foosLayout(s);
  const { bw, bodyY, fieldY } = L;
  for (const sz of [-1, 1])
    for (const sx of [-1, 1]) {
      put(g, G.bev(0.09, bodyY, 0.09, 0.01), black(), [sx * (s.w / 2 - 0.06), bodyY / 2, sz * (bw / 2 - 0.06)], { name: "foos.leg" });
      put(g, G.cyl(0.05, 0.06, 0.03, 14), chrome(), [sx * (s.w / 2 - 0.06), 0.015, sz * (bw / 2 - 0.06)], { name: "foos.foot" });
    }
  for (const sx of [-1, 1]) put(g, G.bev(0.04, 0.06, bw - 0.12, 0.006), black(), [sx * (s.w / 2 - 0.06), 0.22, 0], { name: "foos.brace" });
  put(g, G.bev(s.w, 0.06, bw, 0.01), wood(), [0, bodyY + 0.03, 0], { name: "foos.floor" });
  for (const sz of [-1, 1]) put(g, G.bev(s.w, f.body, 0.05, 0.012), wood(), [0, bodyY + f.body / 2, sz * (bw / 2 - 0.025)], { name: "foos.side" });
  for (const sx of [-1, 1]) put(g, G.bev(0.06, f.body, bw - 0.1, 0.012), wood(), [sx * (s.w / 2 - 0.03), bodyY + f.body / 2, 0], { name: "foos.end" });
  for (const sz of [-1, 1]) put(g, G.box(s.w - 0.1, 0.05, 0.012), glow(T.stripe, 1.2), [0, bodyY + f.body * 0.6, sz * (bw / 2 + 0.003)], { name: "glow.foos" });
  put(g, G.box(s.w - 0.1, 0.012, f.field - 0.02), mat(T.pitch, { rough: 0.8 }), [0, fieldY, 0], { name: "foos.field" });
  const line = white();
  put(g, G.box(0.006, 0.002, f.field - 0.06), line, [0, fieldY + 0.007, 0], { name: "foos.line", shadow: false });
  put(g, G.torus(0.08, 0.003, 24), line, [0, fieldY + 0.007, 0], { name: "foos.circle", rot: [Math.PI / 2, 0, 0] });
  for (const sx of [-1, 1]) {
    put(g, G.box(0.006, 0.002, 0.24), line, [sx * (s.w / 2 - 0.2), fieldY + 0.007, 0], { name: "foos.line", shadow: false });
    put(g, G.box(0.02, 0.08, 0.18), black(), [sx * (s.w / 2 - 0.06 - FLUSH), fieldY + 0.04, 0], { name: "foos.goal" });
  }
  for (const r of L.rods) {
    const side = r.team === 0 ? 1 : -1;
    const team = r.team === 0 ? T.teamA : T.teamB;
    const rod = new THREE.Group();
    rod.name = `foos.rod.${r.k}`;
    rod.position.set(r.x, L.rodY, 0);
    put(rod, G.cyl(f.rod, f.rod, s.d - f.grip, 8), chrome(), [0, 0, 0], { name: "foos.rod", rot: [Math.PI / 2, 0, 0] });
    put(rod, G.cyl(0.018, 0.016, f.grip, 12), black(), [0, 0, side * L.grip], { name: "foos.grip", rot: [Math.PI / 2, 0, 0] });
    put(rod, G.cyl(f.rod * 1.6, f.rod * 1.6, 0.02, 8), chrome(), [0, 0, -side * L.bumper], { name: "foos.bumper", rot: [Math.PI / 2, 0, 0] });
    const m = mat(team, { rough: 0.4 });
    for (const z of r.players) {
      put(rod, G.bev(0.018, f.player, 0.028, 0.005), m, [0, -f.player * 0.35, z], { name: "foos.player" });
      put(rod, G.bev(0.022, 0.022, 0.022, 0.006), mat(T.skin, { rough: 0.4 }), [0, f.player * 0.25, z], { name: "foos.head" });
      put(rod, G.bev(0.03, 0.03, 0.02, 0.004), m, [0, fieldY + 0.022 - L.rodY, z], { name: "foos.foot" });
    }
    g.add(rod);
  }
  for (const sx of [-1, 1])
    for (let k = 0; k < 5; k++) put(g, G.bev(0.011 * 2, 0.011 * 2, 0.011 * 2), mat(k < 3 ? T.teamA : T.teamB, { rough: 0.4 }), L.bead(sx, k, false), { name: `foos.score.${sx > 0 ? "east" : "west"}.${k}` });
  for (const sz of [-1, 1]) put(g, G.torus(f.cup, 0.005, 16), chrome(), [0, f.top + 0.004, sz * L.cup], { name: "foos.cup", rot: [Math.PI / 2, 0, 0] });
  put(g, G.sphere(f.ball, 12, 8), white(), [0, f.top + 0.012, L.cup], { name: "foos.ball" });
  return g;
}

export const ARCADE_CONTROLS = {
  inset: 0.12,
  panelTilt: 0.22,
  screenTilt: -0.18,
  stick: [-0.16, 0.02] as [number, number],
  shaft: 0.085,
  knob: 0.024,
  washer: 0.03,
  tilt: 0.3,
  button: 0.017,
  cap: 0.024,
  press: 0.008,
  buttons: [[0.0, -0.035], [0.065, -0.045], [0.13, -0.04], [0.0, 0.035], [0.065, 0.025], [0.13, 0.03]] as [number, number][],
  field: [0.22, 0.17] as [number, number],
};

function arcade(s: Size): THREE.Group {
  const g = new THREE.Group();
  const a = P.arcade;
  const back = -s.d / 2;
  const bodyD = s.d * 0.7;
  const side = mat(T.cabinets[s.variant % T.cabinets.length], { rough: 0.4 });
  for (const sx of [-1, 1]) {
    const shape = () => {
      const sh = new THREE.Shape();
      sh.moveTo(0, 0);
      sh.lineTo(s.d, 0);
      sh.lineTo(s.d, a.base - 0.05);
      sh.lineTo(s.d - 0.1, a.panel);
      sh.lineTo(bodyD - 0.06, a.panel + 0.08);
      sh.lineTo(bodyD - 0.02, a.height - a.marquee - 0.02);
      sh.lineTo(bodyD + 0.04, a.height);
      sh.lineTo(0, a.height);
      sh.lineTo(0, 0);
      return sh;
    };
    const geo = G.extrude("gear.arcadeside", shape, 0.03);
    put(g, geo, side, [sx > 0 ? s.w / 2 : -s.w / 2 + 0.03, 0, back], { name: "arcade.side", rot: [0, -Math.PI / 2, 0] });
    put(g, G.bev(0.004, 0.5, 0.06), glow(T.stripe, 1.4), [sx * (s.w / 2 + 0.002), 1.2, back + bodyD * 0.55], { name: "glow.arcade", rot: [0.5, 0, 0] });
  }
  put(g, G.bev(s.w - 0.06, a.height - 0.02, 0.04, 0.008), ink(), [0, (a.height - 0.02) / 2, back + 0.02 + FLUSH], { name: "arcade.back" });
  put(g, G.bev(s.w - 0.06, a.base - 0.05, 0.04, 0.008), side, [0, (a.base - 0.05) / 2, back + s.d - 0.02], { name: "arcade.front" });
  put(g, G.bev(0.2, 0.26, 0.012, 0.004), ink(), [0, 0.45, back + s.d + 0.004], { name: "arcade.coindoor" });
  for (const x of [-0.04, 0.04]) put(g, G.bev(0.025, 0.04, 0.006), glow(T.coin, 1.8), [x, 0.5, back + s.d + 0.012], { name: "glow.coin" });
  const panel = new THREE.Group();
  panel.name = "arcade.controls";
  panel.position.set(0, a.panel, back + s.d - ARCADE_CONTROLS.inset);
  panel.rotation.x = ARCADE_CONTROLS.panelTilt;
  put(panel, G.bev(s.w - 0.06, 0.04, 0.24, 0.01), ink(), [0, 0, 0], { name: "arcade.panel" });
  const C = ARCADE_CONTROLS;
  put(panel, G.cyl(C.washer, C.washer, 0.004, 16), black(), [C.stick[0], 0.022, C.stick[1]], { name: "arcade.washer" });
  const stick = new THREE.Group();
  stick.name = "arcade.stickpivot";
  stick.position.set(C.stick[0], 0.02, C.stick[1]);
  put(stick, G.cyl(0.008, 0.01, C.shaft, 10), black(), [0, C.shaft / 2, 0], { name: "arcade.stick" });
  put(stick, G.sphere(C.knob, 14, 10), mat(T.knob, { rough: 0.2 }), [0, C.shaft + C.knob * 0.6, 0], { name: "arcade.knob" });
  panel.add(stick);
  const cols = T.buttons;
  for (let k = 0; k < a.buttons; k++) {
    const [bx, bz] = C.buttons[k];
    put(panel, G.cyl(0.024, 0.024, 0.004, 16), black(), [bx, 0.022, bz], { name: "arcade.ring" });
    put(panel, G.cyl(C.button, C.button, C.cap, 14), glow(cols[k % cols.length], 1.2), [bx, 0.02 + FLUSH + C.cap / 2, bz], { name: "glow.button" });
  }
  g.add(panel);
  const screen = new THREE.Group();
  screen.position.set(0, (a.panel + 0.08 + a.height - a.marquee) / 2 + 0.02, back + bodyD - 0.02);
  screen.name = "arcade.display";
  screen.rotation.x = ARCADE_CONTROLS.screenTilt;
  put(screen, G.bev(s.w - 0.07, a.screen + 0.06, 0.03, 0.008), black(), [0, 0, 0], { name: "arcade.bezel" });
  put(screen, G.bev(s.w - 0.16, a.screen - 0.04, 0.004), glow(T.screen, 0.9), [0, 0, 0.017], { name: "glow.screen" });
  const px = (x: number, y: number, w: number, h: number, c: string) => put(screen, G.bev(w, h, 0.003), glow(c, 1.3), [x, y, 0.02], { name: "glow.pixel" });
  px(0, -0.17, 0.4, 0.02, T.pixel[0]);
  px(-0.12, -0.12, 0.05, 0.05, T.pixel[1]);
  px(0.06, 0.02, 0.04, 0.04, T.pixel[2]);
  px(0.14, 0.1, 0.04, 0.04, T.pixel[2]);
  px(-0.02, 0.16, 0.12, 0.02, T.pixel[3]);
  px(-0.12, -0.04, 0.012, 0.03, T.pixel[0]);
  g.add(screen);
  put(g, G.bev(s.w - 0.04, a.marquee - FLUSH, 0.1, 0.01), ink(), [0, a.height - (a.marquee + FLUSH) / 2, back + bodyD], { name: "arcade.marqueebox" });
  put(g, G.bev(s.w - 0.1, a.marquee - 0.05, 0.004), glow(T.marquee, 1.8), [0, a.height - a.marquee / 2, back + bodyD + 0.051], { name: "glow.marquee" });
  for (let k = 0; k < 5; k++) put(g, G.bev(0.04, 0.04, 0.003), glow(T.pixel[k % T.pixel.length], 2), [-0.16 + k * 0.08, a.height - a.marquee / 2, back + bodyD + 0.054], { name: "glow.marqueepixel" });
  for (const sx of [-1, 1]) put(g, G.bev(a.molding, a.height - 0.1, a.molding), glow(T.molding, 1.5), [sx * (s.w / 2 - 0.004), a.height / 2, back + bodyD + 0.035], { name: "glow.molding" });
  return g;
}

export const PINBALL_FIELD = {
  ball: 0.014,
  ramp: { r: 0.14, bar: 0.024, steps: 4, lift: 0.06, z: -0.05 },
  inset: 0.04,
  lane: 0.08,
  laneTop: 0.45,
  gate: 0.42,
  apron: 0.1,
  chamfer: [0.15, 0.13] as [number, number],
  flipper: { len: 0.1, x: 0.115, back: 0.245, rest: 0.5, up: 0.45, w: 0.02, r: 0.011 },
  guide: { rise: 0.17, gap: 0.015, lift: 0.012 },
  bumpers: [[-0.12, -0.38], [0.12, -0.36], [0, -0.22]] as [number, number][],
  bumper: 0.045,
  plunger: { side: 0.08, rod: 0.08, pull: 0.04, rest: 0.03, height: 0.78, inset: 0.04, knob: 0.05 },
  button: { y: 0.215, back: 0.07, push: 0.004 },
};

export type PinballLayout = { hx: number; hz: number; laneX: number; fieldY: number; pivots: [number, number][]; plunger: [number, number]; rest: [number, number] };

export function pinballLayout(w: number, d: number): PinballLayout {
  const F = PINBALL_FIELD;
  const hx = (w - F.inset * 2) / 2;
  const hz = (d - 0.14) / 2;
  const pz = d / 2 - F.flipper.back;
  return {
    hx,
    hz,
    laneX: hx - F.lane,
    fieldY: P.pinball.body + 0.002,
    pivots: [[-F.flipper.x, pz], [F.flipper.x, pz]],
    plunger: [w / 2 - F.plunger.side, d / 2],
    rest: [hx - F.lane / 2, hz - F.plunger.rest],
  };
}

function segment(g: THREE.Object3D, a: [number, number], b: [number, number], y: number, h: number, w: number, m: THREE.Material, name: string): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  put(g, G.bev(w, h, len, 0.004), m, [(a[0] + b[0]) / 2, y + h / 2, (a[1] + b[1]) / 2], { name, rot: [0, Math.atan2(b[0] - a[0], b[1] - a[1]), 0] });
}

function pinball(s: Size): THREE.Group {
  const g = new THREE.Group();
  const p = P.pinball;
  const F = PINBALL_FIELD;
  const L = pinballLayout(s.w, s.d);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const h = p.legs + (sz < 0 ? 0.12 : 0);
      put(g, G.bev(0.045, h, 0.045, 0.006), chrome(), [sx * (s.w / 2 - 0.04), h / 2, sz * (s.d / 2 - 0.05)], { name: "pin.leg" });
      put(g, G.cyl(0.03, 0.03, 0.015, 12), black(), [sx * (s.w / 2 - 0.04), 0.008, sz * (s.d / 2 - 0.05)], { name: "pin.foot" });
    }
  const body = new THREE.Group();
  body.name = "pin.cabinet";
  body.position.set(0, p.legs + 0.06, 0);
  body.rotation.x = p.slope;
  const cab = mat(T.cabinet, { rough: 0.4 });
  put(body, G.bev(s.w, p.body, s.d - 0.04, 0.015), cab, [0, p.body / 2, 0], { name: "pin.body" });
  for (const sx of [-1, 1]) put(body, G.box(0.004, 0.06, s.d - 0.2), glow(T.stripe, 1.3), [sx * (s.w / 2 + 0.002), p.body * 0.55, 0], { name: "glow.pin" });
  const fieldY = L.fieldY;
  put(body, G.box(s.w - 0.08, 0.004, s.d - 0.14), mat(T.playfield, { rough: 0.4, glow: 0.4 }), [0, fieldY, 0], { name: "pin.field" });
  const rail = chrome();
  for (const sx of [-1, 1]) put(body, G.box(0.012, 0.03, L.hz * 2), rail, [sx * (L.hx + 0.006), fieldY + 0.015, 0], { name: "pin.rail" });
  put(body, G.box(L.hx * 2 + 0.024, 0.03, 0.012), rail, [0, fieldY + 0.015, -L.hz - 0.006], { name: "pin.rail" });
  segment(body, [L.laneX, -L.hz + F.laneTop], [L.laneX, L.hz], fieldY, 0.03, 0.01, rail, "pin.rail");
  segment(body, [L.hx, -L.hz + F.chamfer[0]], [L.hx - F.chamfer[0], -L.hz], fieldY, 0.03, 0.012, rail, "pin.rail");
  segment(body, [-L.hx, -L.hz + F.chamfer[1]], [-L.hx + F.chamfer[1], -L.hz], fieldY, 0.03, 0.012, rail, "pin.rail");
  for (const sx of [-1, 1]) {
    const [px, pz] = L.pivots[sx < 0 ? 0 : 1];
    const wallX = sx < 0 ? -L.hx : L.laneX;
    segment(body, [wallX, pz - F.guide.rise], [px + sx * F.guide.gap, pz - F.guide.lift], fieldY, 0.03, 0.016, glow(T.pixel[0], 0.8), "glow.lane");
  }
  for (const [x, z] of F.bumpers) {
    const c = T.pixel[1 + (F.bumpers.findIndex((b) => b[0] === x && b[1] === z) % 3)];
    put(body, G.cyl(F.bumper - 0.005, F.bumper, 0.05, 16), white(), [x, fieldY + 0.025, z], { name: "pin.bumper" });
    put(body, G.cyl(F.bumper - 0.003, F.bumper - 0.003, 0.012, 16), glow(c, 1.6), [x, fieldY + 0.056, z], { name: "glow.bumper" });
  }
  for (const sx of [-1, 1]) {
    const [px, pz] = L.pivots[sx < 0 ? 0 : 1];
    const pivot = new THREE.Group();
    pivot.name = "pin.flipperpivot";
    pivot.position.set(px, fieldY + 0.002, pz);
    pivot.rotation.y = sx * F.flipper.rest;
    put(pivot, G.bev(F.flipper.len, F.flipper.w, 0.022, 0.006), white(), [-sx * F.flipper.len / 2, F.flipper.w / 2, 0], { name: "pin.flipper" });
    put(pivot, G.cyl(F.flipper.r, F.flipper.r, F.flipper.w + 0.004, 12), mat(T.knob, { rough: 0.3 }), [0, F.flipper.w / 2 + 0.002, 0], { name: "pin.flipper" });
    body.add(pivot);
  }
  put(body, G.bev(L.laneX + L.hx, 0.022, F.apron, 0.006), mat(T.ink, { rough: 0.4 }), [(L.laneX - L.hx) / 2, fieldY + 0.011, L.hz - F.apron / 2], { name: "pin.apron" });
  const R = F.ramp;
  const rampAt = (k: number): [number, number, number] => {
    const a = (k / R.steps) * Math.PI;
    return [Math.cos(a) * R.r, fieldY + R.lift, R.z + Math.sin(a) * R.r];
  };
  const steel = chrome();
  for (let k = 0; k < R.steps; k++) rod(body, rampAt(k), rampAt(k + 1), R.bar, steel, "pin.ramp");
  put(body, G.sphere(F.ball, 12, 10), chrome(), [L.rest[0], fieldY + F.ball, L.rest[1]], { name: "pin.ball" });
  put(body, G.bev(s.w - 0.06, 0.03, 0.06, 0.008), chrome(), [0, p.body + 0.015, s.d / 2 - 0.05], { name: "pin.lockdown" });
  const shooter = new THREE.Group();
  shooter.name = "pin.shooter";
  shooter.position.set(L.plunger[0], p.body * F.plunger.height, L.plunger[1] - F.plunger.inset);
  put(shooter, G.cyl(0.008, 0.008, F.plunger.rod, 8), chrome(), [0, 0, 0], { name: "pin.plunger", rot: [Math.PI / 2, 0, 0] });
  put(shooter, G.cyl(0.02, 0.02, 0.01, 14), chrome(), [0, 0, 0.012], { name: "pin.plunger" });
  put(shooter, G.sphere(0.016, 10, 8), mat(T.knob, { rough: 0.2 }), [0, 0, F.plunger.knob], { name: "pin.knob", scale: [1, 1, 1.3] });
  body.add(shooter);
  g.add(body);
  for (const sx of [-1, 1]) put(g, G.cyl(0.014, 0.014, 0.02, 10), glow(T.buttons[0], 1.2), [sx * (s.w / 2 + 0.006), p.legs + F.button.y, s.d / 2 - F.button.back], { name: "glow.flipperbutton", rot: [0, 0, Math.PI / 2] });
  const boxY = p.legs + 0.06 + p.body + 0.12;
  const backZ = -s.d / 2 + p.boxDepth / 2 + 0.01;
  put(g, G.bev(s.w * 0.92, 0.22, 0.12, 0.01), cab, [0, boxY - 0.11, backZ], { name: "pin.neck" });
  put(g, G.bev(s.w, p.box, p.boxDepth, 0.015), mat(T.ink, { rough: 0.4 }), [0, boxY + p.box / 2, backZ], { name: "pin.backbox" });
  put(g, G.box(s.w - 0.08, p.box - p.marquee - 0.12, 0.004), glow(T.backglass, 1.4), [0, boxY + (p.box - p.marquee) / 2, backZ + p.boxDepth / 2 + 0.003], { name: "glow.backglass" });
  put(g, G.box(s.w - 0.2, 0.06, 0.004), glow(T.dmd, 1.8), [0, boxY + 0.1, backZ + p.boxDepth / 2 + 0.004], { name: "glow.display" });
  put(g, G.box(s.w - 0.04, p.marquee - 0.04, 0.006), glow(T.marquee, 1.9), [0, boxY + p.box - p.marquee / 2, backZ + p.boxDepth / 2 + 0.004], { name: "glow.marquee" });
  return g;
}

export function dartModel(k: number, prefix: string): THREE.Group {
  const d = P.dart;
  const g = new THREE.Group();
  const along: [number, number, number] = [Math.PI / 2, 0, 0];
  const steel = mat(T.steel, { rough: 0.2, metal: 0.75 });
  put(g, G.bev(Math.max(0.0006, 0.0016) * 2, d.point, Math.max(0.0006, 0.0016) * 2), chrome(), [0, 0, d.barrel / 2 + d.point / 2], { name: `${prefix}.tip`, rot: along });
  put(g, G.bev(Math.max(d.barrelR * 0.75, d.barrelR) * 2, d.barrel, Math.max(d.barrelR * 0.75, d.barrelR) * 2), steel, [0, 0, 0], { name: `${prefix}.barrel`, rot: along });
  put(g, G.bev(d.shaftR * 2, d.shaft, d.shaftR * 2), mat(T.ink, { rough: 0.4 }), [0, 0, -d.barrel / 2 - d.shaft / 2], { name: `${prefix}.shaft`, rot: along });
  const tone = mat(T.flight[k % T.flight.length], { rough: 0.4 });
  const back = -d.barrel / 2 - d.shaft - d.flight / 2 + 0.006;
  put(g, G.bev(d.wing * 2, 0.0012, d.flight), tone, [0, 0, back], { name: `${prefix}.flight` });
  put(g, G.bev(0.0012, d.wing * 2, d.flight), tone, [0, 0, back], { name: `${prefix}.flight` });
  return g;
}

export function dartLength(): number {
  const d = P.dart;
  return d.point + d.barrel + d.shaft + d.flight - 0.006;
}

export function stick(dart: THREE.Object3D, at: [number, number, number]): void {
  const d = P.dart;
  const into = new THREE.Vector3(0, -Math.sin(d.tilt), -Math.cos(d.tilt));
  const reach = d.barrel / 2 + d.point - d.depth;
  dart.position.set(at[0] - into.x * reach, at[1] - into.y * reach, at[2] - into.z * reach);
  dart.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), into);
}

export function dartFace(s: Pick<Size, "d">): number {
  return -s.d / 2 + 0.046;
}

function dartboard(s: Size): THREE.Group {
  const g = new THREE.Group();
  const d = P.dart;
  const back = -s.d / 2;
  const disc = new THREE.Group();
  disc.position.set(0, d.center, back + 0.03);
  put(disc, G.bev(d.surround * 2, 0.03, d.surround * 2), mat(T.black, { rough: 0.8 }), [0, 0, 0], { name: "dart.surround", rot: [Math.PI / 2, 0, 0] });
  const face = dartFace(s);
  const span = (Math.PI * 2) / d.sectors;
  const rings: [number, number, boolean][] = [
    [d.board * 0.95, d.board, true],
    [d.board * 0.63, d.board * 0.95, false],
    [d.board * 0.58, d.board * 0.63, true],
    [d.board * 0.075, d.board * 0.58, false],
  ];
  const red = mat(T.dartRed, { rough: 0.8 });
  const green = mat(T.dartGreen, { rough: 0.8 });
  const cream = mat(T.dartCream, { rough: 0.8 });
  const dark = mat(T.dartBlack, { rough: 0.8 });
  const faces = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (let k = 0; k < d.sectors; k++) {
    const a = -span / 2 + k * span;
    for (const [r0, r1, scoring] of rings) {
      const m = scoring ? (k % 2 ? red : green) : k % 2 ? dark : cream;
      faces.set(m, [...(faces.get(m) ?? []), sector(r0, r1, a, span)]);
    }
  }
  [red, green, cream, dark].forEach((m, k) => put(g, shared(`gear.board:${d.board.toFixed(3)}:${k}`, () => mergeGeometries(faces.get(m)!, false)!), m, [0, d.center, face], { name: "dart.sector", shadow: false }));
  put(g, G.circle(d.board * 0.075, 20), green, [0, d.center, face + 0.001], { name: "dart.bull", shadow: false });
  put(g, G.circle(d.board * 0.03, 16), red, [0, d.center, face + 0.002], { name: "dart.bull", shadow: false });
  put(g, G.torus(d.board, 0.003, 40), chrome(), [0, d.center, face + 0.002], { name: "dart.wire" });
  g.add(disc);
  d.rest.forEach(([x, y], k) => {
    const dart = dartModel(k, "dart");
    dart.name = `dart.stuck.${k}`;
    stick(dart, [x, d.center + y, face]);
    g.add(dart);
  });
  put(g, G.bev(s.w, 0.02, d.mount, 0.004), mat(T.black, { rough: 0.4 }), [0, d.center - d.surround - 0.02, back + d.mount / 2], { name: "dart.cabinet" });
  return g;
}

export const GAME_PAD = {
  scale: 1.35,
  body: [0.11, 0.026, 0.056] as [number, number, number],
  grip: { r: 0.016, len: 0.04, x: 0.05, y: -0.008, z: -0.026, tilt: 1.05, splay: 0.22 },
  stick: { r: 0.0075, h: 0.006, stem: 0.0042 },
  sticks: [[0.032, 0.012], [-0.017, -0.01]] as [number, number][],
  dpad: [0.017, -0.01] as [number, number],
  face: [-0.033, 0.012] as [number, number],
  key: 0.0042,
  shoulder: [0.03, 0.008, 0.01] as [number, number, number],
  seat: { right: 0.27, ahead: 0.1, turn: 0.55, lift: 0.05, tilt: -0.12 },
  shelf: 0.034,
};

export function gamePad(tone: string): THREE.Group {
  const g = new THREE.Group();
  g.name = "pad";
  const D = GAME_PAD;
  g.scale.setScalar(D.scale);
  const shell = mat(tone, { rough: 0.4 });
  const dark = black();
  const [bw, bh, bd] = D.body;
  put(g, G.rbox(bw, bh, bd, 0.012), shell, [0, 0, 0], { name: "pad.body" });
  for (const sx of [-1, 1]) put(g, G.bev(D.grip.r * 2, D.grip.len + D.grip.r * 2, D.grip.r * 2), shell, [sx * D.grip.x, D.grip.y, D.grip.z], { name: "pad.grip", rot: [D.grip.tilt, 0, -sx * D.grip.splay] });
  for (const [x, z] of D.sticks) {
    put(g, G.cyl(D.stick.stem, D.stick.stem, D.stick.h, 10), dark, [x, bh / 2 + D.stick.h / 2, z], { name: "pad.stick" });
    put(g, G.cyl(D.stick.r, D.stick.r * 0.9, 0.004, 14), dark, [x, bh / 2 + D.stick.h + 0.002, z], { name: "pad.stick" });
  }
  put(g, G.box(0.016, 0.003, 0.005), dark, [D.dpad[0], bh / 2 + 0.0015, D.dpad[1]], { name: "pad.dpad" });
  put(g, G.box(0.005, 0.003, 0.016), dark, [D.dpad[0], bh / 2 + 0.0015, D.dpad[1]], { name: "pad.dpad" });
  const keys: [number, number][] = [[0, 0.009], [0.009, 0], [-0.009, 0], [0, -0.009]];
  keys.forEach(([x, z], k) => put(g, G.cyl(D.key, D.key, 0.003, 10), glow(T.buttons[k % T.buttons.length], 0.9), [D.face[0] + x, bh / 2 + 0.0015, D.face[1] + z], { name: "glow.padkey" }));
  for (const sx of [-1, 1]) put(g, G.rbox(D.shoulder[0], D.shoulder[1], D.shoulder[2], 0.003), dark, [sx * 0.034, bh / 2 - 0.002, bd / 2 + 0.002], { name: "pad.shoulder" });
  put(g, G.box(0.014, 0.002, 0.005), glow(T.stripe, 1.6), [0, bh / 2 + 0.001, 0.016], { name: "glow.pad" });
  return g;
}

export function padRest(p: Placement): Extra[] {
  const it = p.item;
  if (!it) return [];
  const S = GAME_PAD.seat;
  const heading = Math.atan2(it.pose_look[0] - it.pose[0], it.pose_look[1] - it.pose[1]);
  const r = rightOf(heading);
  const f = forwardOf(heading);
  return [
    {
      key: "game_pad",
      x: it.pose[0] + r.x * S.right + f.x * S.ahead,
      z: it.pose[1] + r.y * S.right + f.y * S.ahead,
      yaw: heading + S.turn,
      build: () => {
        const holder = new THREE.Group();
        holder.name = "pad.rest";
        const pad = gamePad(T.padB);
        pad.position.y = P.sofa.seat + S.lift * GAME_PAD.scale;
        pad.rotation.x = S.tilt;
        holder.add(pad);
        return holder;
      },
    },
  ];
}

function mediaWall(s: Size): THREE.Group {
  const g = new THREE.Group();
  const m = P.media;
  const cab = mat(T.mediaBody, { rough: 0.4 });
  put(g, G.bev(s.w, m.height - 0.06, s.d, 0.015), cab, [0, 0.06 + (m.height - 0.06) / 2, 0], { name: "media.body" });
  put(g, G.bev(s.w - 0.1, 0.06, s.d - 0.1, 0.01), black(), [0, 0.03, 0], { name: "media.plinth" });
  for (let k = 0; k < 3; k++) put(g, G.bev(s.w / 3 - 0.03, m.height - 0.16, 0.012, 0.004), mat(T.mediaFront, { rough: 0.4 }), [-s.w / 3 + (k * s.w) / 3, 0.06 + (m.height - 0.06) / 2, s.d / 2 + 0.004], { name: "media.door" });
  put(g, G.box(s.w - 0.04, 0.012, 0.006), glow(T.stripe, 1.6), [0, 0.07, s.d / 2 + 0.003], { name: "glow.media" });
  put(g, G.bev(0.32, 0.07, 0.24, 0.01), white(), [s.w / 2 - 0.26, m.height + 0.035, 0.02], { name: "media.console" });
  put(g, G.box(0.26, 0.004, 0.004), glow(T.coin, 1.6), [s.w / 2 - 0.26, m.height + 0.04, 0.142], { name: "glow.console" });
  for (let k = 0; k < m.pads; k++) {
    const pad = gamePad(k ? T.padB : T.padA);
    pad.position.set(-s.w / 2 + 0.22 + k * 0.22, m.height + GAME_PAD.shelf * GAME_PAD.scale, 0.08);
    pad.rotation.set(GAME_PAD.seat.tilt, 0.2 - k * 0.4, 0);
    pad.name = "media.pad";
    g.add(pad);
  }
  const [tw, th] = m.tv;
  const tvY = m.height + m.stand + th / 2;
  put(g, G.bev(0.36, 0.015, 0.2, 0.004), black(), [0, m.height + 0.008, -0.04], { name: "tv.foot" });
  put(g, G.bev(0.06, m.stand + 0.01, 0.03, 0.004), black(), [0, m.height + (m.stand + 0.01) / 2, -0.1], { name: "tv.neck" });
  put(g, G.bev(tw, th, 0.04, 0.006), black(), [0, tvY, -0.12], { name: "tv.panel" });
  put(g, G.box(tw - m.bezel * 2, th - m.bezel * 2, 0.004), mat(T.screenOff, { rough: 0.2, metal: 0.75 }), [0, tvY, -0.098], { name: "tv.screen" });
  put(g, G.bev(tw * 0.7, 0.06, 0.08, 0.012), black(), [0, m.height + 0.03, 0.12], { name: "media.soundbar" });
  return g;
}

function gamingSofa(s: Size): THREE.Group {
  const g = new THREE.Group();
  const f = P.sofa;
  const fabric = mat(T.sofa, { rough: 0.8 });
  const deep = mat(T.sofaDeep, { rough: 0.8 });
  put(g, G.bev(s.w, 0.1, s.d, 0.02), black(), [0, 0.07, 0], { name: "sofa.base" });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.cyl(0.025, 0.02, 0.05, 10), chrome(), [sx * (s.w / 2 - 0.08), 0.025, sz * (s.d / 2 - 0.08)], { name: "sofa.foot" });
  put(g, G.bev(s.w - f.armW * 2, f.seat - 0.12 - f.cushion, s.d - 0.16, 0.03), deep, [0, 0.12 + (f.seat - 0.12 - f.cushion) / 2, 0.06], { name: "sofa.frame" });
  const cw = (s.w - f.armW * 2) / 2;
  for (const sx of [-1, 1]) put(g, G.bev(cw - 0.02, f.cushion, s.d - 0.2, 0.05), fabric, [sx * (cw / 2), f.seat - f.cushion / 2, 0.08], { name: "sofa.seat" });
  put(g, G.bev(s.w - 0.04, f.back - 0.12, 0.18, 0.06), deep, [0, 0.12 + (f.back - 0.12) / 2, -s.d / 2 + 0.09], { name: "sofa.back" });
  for (const sx of [-1, 1]) put(g, G.bev(cw - 0.06, f.back - f.seat - 0.06, 0.12, 0.06), fabric, [sx * (cw / 2), f.seat + (f.back - f.seat - 0.06) / 2, -s.d / 2 + 0.22], { name: "sofa.backcushion" });
  for (const sx of [-1, 1]) {
    put(g, G.bev(f.armW, f.arm - 0.12, s.d, 0.05), deep, [sx * (s.w / 2 - f.armW / 2), 0.12 + (f.arm - 0.12) / 2, 0], { name: "sofa.arm" });
    put(g, G.box(0.006, f.arm - 0.22, 0.03), glow(T.stripe, 1.4), [sx * (s.w / 2 + 0.002), 0.12 + (f.arm - 0.12) / 2, s.d / 2 - 0.12], { name: "glow.sofa" });
    put(g, G.box(f.armW - 0.04 - 2 * FLUSH, 0.004, s.d - 0.1), mat(T.sofaStripe, { rough: 0.8 }), [sx * (s.w / 2 - f.armW / 2), f.arm + 0.002, 0], { name: "sofa.stripe" });
  }
  put(g, G.bev(0.32, 0.3, 0.12, 0.05), mat(T.pillow, { rough: 0.8 }), [-cw / 2, f.seat + 0.15, -s.d / 2 + 0.33], { name: "sofa.pillow", rot: [-0.2, 0.15, 0] });
  return g;
}

function clawMachine(s: Size): THREE.Group {
  const g = new THREE.Group();
  const c = P.claw;
  const cab = mat(T.claw, { rough: 0.4 });
  put(g, G.bev(s.w, c.base, s.d, 0.02), cab, [0, c.base / 2, 0], { name: "claw.base" });
  put(g, G.bev(0.22, 0.2, 0.012, 0.004), ink(), [s.w / 4, 0.3, s.d / 2 + 0.004], { name: "claw.chute" });
  put(g, G.bev(s.w - 0.1, 0.04, 0.16, 0.01), ink(), [0, c.base + 0.02, s.d / 2 - 0.08], { name: "claw.panel" });
  put(g, G.bev(Math.max(0.008, 0.01) * 2, 0.07, Math.max(0.008, 0.01) * 2), black(), [-0.12, c.base + 0.07, s.d / 2 - 0.08], { name: "claw.stick" });
  put(g, G.sphere(0.022, 12, 8), mat(T.knob, { rough: 0.2 }), [-0.12, c.base + 0.11, s.d / 2 - 0.08], { name: "claw.knob" });
  put(g, G.bev(0.024 * 2, 0.02, 0.024 * 2), glow(T.buttons[1], 1.4), [0.1, c.base + 0.05, s.d / 2 - 0.08], { name: "glow.clawbutton" });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.bev(0.04, c.glass, 0.04, 0.006), chrome(), [sx * (s.w / 2 - 0.02), c.base + c.glass / 2, sz * (s.d / 2 - 0.02)], { name: "claw.post" });
  put(g, G.bev(s.w - 0.06, c.glass, s.d - 0.06), mat(T.glass, { rough: 0.2, opacity: 0.22 }), [0, c.base + c.glass / 2, 0], { name: "claw.glass", shadow: false });
  const colors = T.prizes;
  for (let k = 0; k < c.prizes; k++) {
    const x = -s.w / 2 + 0.14 + (k % 3) * ((s.w - 0.28) / 2);
    const z = -s.d / 2 + 0.16 + Math.floor(k / 3) * ((s.d - 0.32) / 2);
    put(g, G.bev(0.06 * 2, 0.06 * 2, 0.06 * 2), mat(colors[k % colors.length], { rough: 0.8 }), [x, c.base + 0.07, z], { name: "claw.prize" });
    put(g, G.bev(0.025 * 2, 0.025 * 2, 0.025 * 2), mat(colors[(k + 2) % colors.length], { rough: 0.8 }), [x + 0.03, c.base + 0.14, z - 0.02], { name: "claw.prize" });
  }
  put(g, G.bev(0.004 * 2, 0.3 - FLUSH, 0.004 * 2), chrome(), [0.05, c.base + c.glass - 0.15 - FLUSH / 2, -0.05], { name: "claw.wire" });
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI * 2) / 3;
    put(g, G.bev(0.01, 0.08, 0.01), chrome(), [0.05 + Math.cos(a) * 0.03, c.base + c.glass - 0.33, -0.05 + Math.sin(a) * 0.03], { name: "claw.finger", rot: [Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4] });
  }
  put(g, G.bev(s.w, c.height - c.base - c.glass, s.d, 0.02), cab, [0, c.height - (c.height - c.base - c.glass) / 2, 0], { name: "claw.top" });
  put(g, G.bev(s.w - 0.08, c.height - c.base - c.glass - 0.06, 0.004), glow(T.clawSign, 1.8), [0, c.height - (c.height - c.base - c.glass) / 2, s.d / 2 + 0.003], { name: "glow.clawsign" });
  for (const sx of [-1, 1]) put(g, G.bev(0.012, c.height - 0.1, 0.012), glow(T.molding, 1.5), [sx * (s.w / 2 + 0.003), c.height / 2, s.d / 2 - 0.02], { name: "glow.clawedge" });
  return g;
}

function beanBag(s: Size): THREE.Group {
  const g = new THREE.Group();
  const b = P.bean;
  const fabric = mat(T.beans[s.variant % T.beans.length], { rough: 0.8 });
  const r = Math.min(s.w, s.d) / 2;
  put(g, G.lathe("gear.bean", [[0, 0], [r * 0.92, 0], [r, b.seat * 0.4], [r * 0.9, b.seat], [r * 0.55, b.seat + 0.04], [0, b.seat + 0.02]], 24), fabric, [0, 0, 0], { name: "bean.body" });
  put(g, G.bev(r * 0.62 * 2, r * 0.62 * 2, r * 0.62 * 2), fabric, [0, b.seat + 0.02, -r * 0.42], { name: "bean.back", scale: [1.2, 0.85, 0.8] });
  put(g, G.torus(r * 0.75, 0.01, 24), mat(T.beanSeam, { rough: 0.8 }), [0, b.seat * 0.45, 0], { name: "bean.seam", rot: [Math.PI / 2, 0, 0] });
  return g;
}

function sideTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const t = P.side;
  const r = Math.min(s.w, s.d) / 2;
  put(g, G.bev(Math.max(r * 0.6, r * 0.7) * 2, 0.02, Math.max(r * 0.6, r * 0.7) * 2), black(), [0, 0.01, 0], { name: "side.foot" });
  put(g, G.bev(0.02 * 2, t.height - 0.04, 0.02 * 2), chrome(), [0, t.height / 2, 0], { name: "side.stem" });
  put(g, G.bev(r * 2, 0.03, r * 2), mat(T.mahogany, { rough: 0.4 }), [0, t.height - 0.015, 0], { name: "side.top" });
  put(g, G.torus(r - 0.005, 0.006, 28), glow(T.stripe, 1.4), [0, t.height - 0.03, 0], { name: "glow.side", rot: [Math.PI / 2, 0, 0] });
  put(g, G.bev(Math.max(0.035, 0.03) * 2, 0.09, Math.max(0.035, 0.03) * 2), mat(T.popcorn, { rough: 0.4 }), [-0.05, t.height + 0.045, 0.02], { name: "side.bowl" });
  put(g, G.bev(0.03 * 2, 0.11, 0.03 * 2), mat(T.prizes[1], { rough: 0.2, metal: 0.75 }), [0.06, t.height + 0.055, -0.03], { name: "side.can" });
  return g;
}

function neonLamp(s: Size): THREE.Group {
  const g = new THREE.Group();
  const l = P.lamp;
  const r = Math.min(s.w, s.d) / 2;
  put(g, G.bev(r * 2, 0.03, r * 2), black(), [0, 0.015, 0], { name: "lamp.base" });
  put(g, G.bev(0.012 * 2, 0.12, 0.012 * 2), chrome(), [0, 0.09, 0], { name: "lamp.collar" });
  const c = s.variant % 2 ? T.pixel[1] : T.pixel[0];
  put(g, G.bev(l.tube * 2, l.height - 0.15, l.tube * 2), glow(c, 2.2), [0, 0.15 + (l.height - 0.15) / 2, 0], { name: "glow.lamp" });
  put(g, G.bev(l.tube * 1.4 * 2, 0.03, l.tube * 1.4 * 2), chrome(), [0, l.height + 0.015, 0], { name: "lamp.cap" });
  return g;
}

function trophyShelf(s: Size): THREE.Group {
  const g = new THREE.Group();
  const t = P.trophies;
  const back = -s.d / 2;
  for (const sx of [-1, 1]) put(g, G.bev(0.03, t.from + 0.04, 0.03, 0.004), black(), [sx * (s.w / 2 - 0.03), (t.from + 0.04) / 2, back + 0.02], { name: "trophy.post" });
  for (const y of [t.from, t.from + 0.34]) {
    put(g, G.bev(s.w, t.shelf, s.d, 0.006), mat(T.mahogany, { rough: 0.4 }), [0, y, 0], { name: "trophy.shelf" });
    put(g, G.box(s.w - 0.04, 0.008, 0.006), glow(T.stripe, 1.4), [0, y - 0.004, s.d / 2 - 0.003 + FLUSH], { name: "glow.trophy" });
  }
  const golds = [T.gold, T.silver, T.bronze];
  for (let k = 0; k < t.cups; k++) {
    const x = -s.w / 2 + 0.14 + (k * (s.w - 0.28)) / (t.cups - 1);
    const m = mat(golds[k % 3], { rough: 0.2, metal: 0.75 });
    const y = t.from + t.shelf / 2;
    const h = 0.16 - k * 0.025;
    put(g, G.bev(0.07, 0.03, 0.07, 0.006), black(), [x, y + 0.015, 0], { name: "trophy.plinth" });
    put(g, G.cyl(0.01, 0.014, h * 0.4, 10), m, [x, y + 0.03 + h * 0.2, 0], { name: "trophy.stem" });
    put(g, G.lathe(`gear.cup:${k}`, [[0, 0], [0.02, 0], [0.045, h * 0.35], [0.05, h * 0.6], [0.045, h * 0.6], [0, h * 0.2]], 18), m, [x, y + 0.03 + h * 0.4, 0], { name: "trophy.cup" });
  }
  const y2 = t.from + 0.34 + t.shelf / 2;
  put(g, G.cyl(0.05, 0.05, 0.012, 20), mat(T.gold, { rough: 0.2, metal: 0.75 }), [-0.1, y2 + 0.05, back + 0.06], { name: "trophy.medal", rot: [Math.PI / 2 - 0.2, 0, 0] });
  put(g, G.box(0.16, 0.12, 0.012), mat(T.ink, { rough: 0.4 }), [0.1, y2 + 0.07, back + 0.05], { name: "trophy.frame", rot: [-0.15, 0, 0] });
  put(g, G.box(0.12, 0.08, 0.004), glow(T.pixel[2], 0.8), [0.1, y2 + 0.07, back + 0.058], { name: "glow.frame", rot: [-0.15, 0, 0] });
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  game_console: { build: mediaWall, access: hinged(3), extras: padRest },
  pool_table: { build: poolTable },
  ping_pong_table: { build: tennisTable },
  foosball_table: { build: foosball },
  dartboard: { build: dartboard },
  arcade_cabinet: { build: arcade, variants: 2, access: OPEN_FRONT },
  pinball_machine: { build: pinball, access: OPEN_FRONT },
};

export const DECOR: Record<string, ModelSpec> = {
  "istaka rafi": { build: cueRack, front: "wall", access: OPEN_FRONT },
  "oyun kanepesi": { build: gamingSofa, front: "west" },
  "seyirci kanepesi": { build: gamingSofa, front: "south" },
  "pelus makinesi": { build: clawMachine, front: "wall", access: OPEN_FRONT },
  "armut koltuk": { build: beanBag, front: "west", variants: 2 },
  "yan sehpa neon": { build: sideTable, front: "none" },
  "neon lamba": { build: neonLamp, front: "none", variants: 2 },
  "kupa rafi": { build: trophyShelf, front: "wall", access: OPEN_FRONT },
};
