import * as THREE from "three";
import { mix, type Vec3 } from "../../../character/pose";
import { fade, fxMat } from "../../../fx/glow";
import { text } from "../../../fx/glyph";
import { CABINET_COLS, CABINET_HEIGHT, CABINET_ROWS, ORB_RADIUS } from "../../../items/library";
import { toLocal } from "../../../items/place";
import type { Placement } from "../../../items/spec";
import { forwardOf, rightOf, type Point } from "../../../layout";
import type { Frame } from "../../frame";
import { phaseMap, type Track } from "../../gait";
import { cutSeconds } from "../../play";
import { spot } from "../../spots";
import { leanBody } from "../../stance";
import { angleLerp, blend, body, bump, clamp01, easedSpeed, lerp3, num, ramp, smooth, standing, walkTrack } from "../kit";
import type { FxState, Kit, Live, Spot } from "../types";
import { camSide, effect, hinge, palmLocal, reach, sidestep, tool } from "./common";
import * as Facet from "../../../items/facet";

export const ORB_TONES = ["#22d3ee", "#8b6cff", "#f472b6"];

export const CAB = {
  list: 3.6,
  map: 3.4,
  search: 2.8,
  msearch: 3.6,
  count: 3.2,
  walk: 0.75,
  out: [0.35, 1.75] as [number, number],
  back: [2.15, 3.35] as [number, number],
  outTurn: -0.17,
  ahead: 0.38,
  drift: 0.06,
  touchBack: 0.3,
  calm: 0.18,
  lean: 0.32,
  counterStart: 1284,
  counterY: 0.08,
  counterZ: 0.056,
  digitH: 0.085,
  hover: 0.075,
  mapLift: 0.24,
  mapOut: 0.2,
  mapSpread: 0.12,
  ghostGlow: 1.1,
  orbGlow: 1.6,
  tagGlow: 2.6,
  cellGlow: 1.4,
  riseTop: 2.12,
  touchGap: 0.02,
  hoverZ: 0.14,
  touchZ: 0.095,
  taps: [0.7, 1.45, 2.2],
  tapSpan: 0.22,
};

export type Cell = { r: number; c: number };

export function cabinetGeom(place: Pick<Placement, "w" | "d" | "glass">) {
  const inner = place.w - 0.08;
  const colW = inner / CABINET_COLS;
  const pitch = (CABINET_HEIGHT - 0.045 - 0.08) / CABINET_ROWS;
  const orbZ = (place.glass ? -1 : 1) * (place.d / 2 - 0.135);
  const x = (c: number) => -inner / 2 + (c + 0.5) * colW;
  const shelf = (r: number) => 0.08 + r * pitch;
  const y = (r: number) => shelf(r) + 0.025 + 0.014 + ORB_RADIUS * 0.94;
  const has = (r: number, c: number) => (r * 5 + c * 3) % 11 !== 4;
  const col = (lx: number) => Math.max(0, Math.min(CABINET_COLS - 1, Math.round((lx + inner / 2) / colW - 0.5)));
  return { inner, colW, pitch, orbZ, x, y, shelf, has, col, front: place.d / 2, touchZ: place.d / 2 + CAB.touchGap };
}

type Work = { rx: number; rz: number; dir: number; side: "L" | "R"; tx: number; heading: number; slant: boolean; hx: number };

const works = new Map<string, Work>();

function workOf(s: Spot): Work {
  const hit = works.get(s.id);
  if (hit) return hit;
  const [rx, rz] = toLocal(s.place, s.pose.x, s.pose.y);
  const fw = forwardOf(s.poseLook);
  const [ax, az] = toLocal(s.place, s.pose.x + fw.x, s.pose.y + fw.y);
  const fx = ax - rx;
  const fz = az - rz;
  const front = s.place.d / 2;
  const dist = fz < -0.2 ? (rz - front) / -fz : 0;
  const side = camSide(s.poseLook);
  const r = rightOf(s.poseLook);
  const [hx0] = toLocal(s.place, s.pose.x + r.x * (side === "R" ? 1 : -1), s.pose.y + r.y * (side === "R" ? 1 : -1));
  const w: Work = { rx, rz, dir: fx < -0.15 ? -1 : 1, side, tx: rx + fx * dist, heading: s.poseLook, slant: Math.abs(fx) > 0.15, hx: Math.sign(hx0 - rx) || 1 };
  works.set(s.id, w);
  return w;
}

function m(s: Spot, x: number, y: number, z: number): Vec3 {
  return s.model(x, y, z);
}

function pick(g: ReturnType<typeof cabinetGeom>, wanted: Cell[], n: number): Cell[] {
  const out: Cell[] = [];
  for (const c of wanted) {
    if (out.length >= n) break;
    if (c.c < 0 || c.c >= CABINET_COLS || !g.has(c.r, c.c) || out.some((o) => o.r === c.r && o.c === c.c)) continue;
    out.push(c);
  }
  return out;
}

function line(a: Point, b: Point, heading: (k: number) => number): Track {
  const len = Math.max(1e-4, Math.hypot(b.x - a.x, b.y - a.y));
  return {
    length: len,
    start: heading(0),
    at(d: number) {
      const k = clamp01(d / len);
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, heading: heading(k) };
    },
  };
}

function stroll(a: Point, b: Point, q: number, seconds: number, t: number, heading: (k: number) => number): Frame {
  const track = line(a, b, heading);
  const k = clamp01(q);
  const f = walkTrack(track, track.length * smooth(k), t, phaseMap(track.length, 0, easedSpeed(track.length, seconds)));
  const p = track.at(track.length * smooth(k));
  const calm = standing(p.x, p.y, p.heading, t);
  f.body = mix(calm.body, f.body, smooth(Math.min(k, 1 - k) / CAB.calm));
  return f;
}

function listPoints(s: Spot): { a: Point; b: Point } {
  const w = workOf(s);
  const b = m(s, w.rx + w.dir * CAB.walk, 0, w.rz + CAB.drift);
  return { a: s.pose, b: { x: b[0], y: b[2] } };
}

function listAlong(t: number): number {
  return num(t, [
    [0, 0],
    [CAB.out[0], 0],
    [CAB.out[1], 1],
    [CAB.back[0], 1],
    [CAB.back[1], 0],
    [CAB.list, 0],
  ]);
}

const listRows: [number, number][] = [
  [0, 3],
  [0.6, 3],
  [1.1, 2],
  [1.7, 2],
  [2.1, 4],
  [2.7, 4],
  [3.2, 3],
  [CAB.list, 3],
];

export function listGaze(s: Spot, t: number): { x: number; y: number } {
  const w = workOf(s);
  const g = cabinetGeom(s.place);
  const lt = ((t % CAB.list) + CAB.list) % CAB.list;
  const x = w.tx + w.dir * (CAB.walk * listAlong(lt) + 0.1 * bump(lt, CAB.out[0], CAB.out[1]));
  const r = num(lt, listRows.map(([k, row]) => [k, row]));
  const lo = Math.floor(r);
  const y = g.y(lo) + (g.y(Math.min(CABINET_ROWS - 1, lo + 1)) - g.y(lo)) * (r - lo);
  return { x, y };
}

function listFrame(s: Spot, t: number): Frame {
  const w = workOf(s);
  const { a, b } = listPoints(s);
  const h0 = w.heading;
  const [o0, o1] = CAB.out;
  const [b0, b1] = CAB.back;
  let f: Frame;
  if (t < o0) f = standing(a.x, a.y, h0, t);
  else if (t < o1) f = sidestep(line(a, b, (k) => h0 + w.dir * CAB.outTurn * Math.sin(Math.PI * k)), (t - o0) / (o1 - o0), t);
  else if (t < b0) f = standing(b.x, b.y, h0, t);
  else if (t < b1) f = sidestep(line(b, a, () => h0), (t - b0) / (b1 - b0), t);
  else f = standing(a.x, a.y, h0, t);
  const g = listGaze(s, t);
  f.look = { p: m(s, g.x, g.y, cabinetGeom(s.place).front), w: 1 };
  return f;
}

const ListIndexTool = tool({
  id: "ListIndexTool",
  item: "orb_cabinet",
  loop: CAB.list,
  exitBlend: 0.15,
  pose: (_ctx, s, _f, t) => listFrame(s, t),
  exitFrame(_ctx, s, t, k, info) {
    const from = info.from;
    const home = standing(s.stand.x, s.stand.y, s.look, t);
    if (!from || Math.hypot(from.x - s.stand.x, from.y - s.stand.y) < 0.03) {
      const start = listFrame(s, 0);
      return blend(start, home, smooth(k));
    }
    const span = info.cut ? cutSeconds({ exit: CAB.list }) : 0.9;
    const f = stroll({ x: from.x, y: from.y }, s.stand, k, span, t, (q) => angleLerp(from.heading, s.look, q));
    f.look = { p: m(s, workOf(s).tx, 1.3, cabinetGeom(s.place).front), w: 1 - smooth(k) };
    return f;
  },
});

function mapCells(s: Spot): Cell[] {
  const g = cabinetGeom(s.place);
  const c = g.col(workOf(s).tx);
  const first = Math.max(0, Math.min(CABINET_COLS - 4, c - 1));
  return [0, 1, 2, 3].map((i) => ({ r: 3, c: first + i }));
}

function ghostX(g: ReturnType<typeof cabinetGeom>, c: Cell, i: number, k: number): number {
  return g.x(c.c) + (i - 1.5) * CAB.mapSpread * k;
}

export function mapSpread(t: number): number {
  return num(t, [
    [0, 0],
    [0.4, 0],
    [1.4, 1],
    [2.5, 1],
    [3.15, 0],
    [CAB.map, 0],
  ]);
}

const IndexMappingTool = tool({
  id: "IndexMappingTool",
  item: "orb_cabinet",
  loop: CAB.map,
  pose(_ctx, s, f, t) {
    const w = workOf(s);
    const g = cabinetGeom(s.place);
    const spread = mapSpread(t);
    f.body = leanBody(f.body, CAB.lean * (1 - 0.5 * spread));
    const y = 1.12 + 0.18 * spread;
    const amp = (side: "L" | "R") => (side === w.side ? 1 : 0.35);
    const half = (side: "L" | "R") => 0.1 + 0.2 * spread * amp(side);
    const z = (side: "L" | "R") => 0.3 + 0.08 * spread * amp(side);
    f.hands.L = reach(body(f, [half("L"), y, z("L")]), "L", { wrist: [0.2, 0, -0.5 * spread], twist: 0.4 * spread });
    f.hands.R = reach(body(f, [-half("R"), y, z("R")]), "R", { wrist: [0.2, 0, 0.5 * spread], twist: -0.4 * spread });
    const cells = mapCells(s);
    const lit = Math.min(cells.length - 1, Math.max(0, Math.floor((t - 1.3) / 0.28)));
    const gx = t < 1.3 ? w.tx : ghostX(g, cells[lit], lit, spread);
    f.look = { p: m(s, gx, g.y(3) + CAB.mapLift * spread, g.front + CAB.mapOut * spread), w: 1 };
    return f;
  },
});

function searchCell(s: Spot, cycle: number): Cell {
  const g = cabinetGeom(s.place);
  const w = workOf(s);
  const c = g.col(w.tx);
  const list = pick(g, [{ r: 3, c: c + w.dir }, { r: 3, c }, { r: 2, c: c + w.dir }, { r: 4, c }, { r: 2, c }], 3);
  return list[((cycle % list.length) + list.length) % list.length];
}

export function searchFly(t: number): number {
  return num(t, [
    [0, 0],
    [0.55, 0],
    [1.3, 1],
    [1.95, 1],
    [2.55, 0],
    [CAB.search, 0],
  ]);
}

function searchOut(t: number): number {
  return num(t, [
    [0, 0],
    [0.5, 1],
    [2.4, 1],
    [CAB.search, 0],
  ]);
}

function palmSpot(f: Frame, side: "L" | "R", out: number): Vec3 {
  const sx = side === "L" ? 1 : -1;
  return body(f, [sx * (0.2 - 0.06 * out), 0.96 + 0.18 * out, 0.16 + 0.26 * out]);
}

const SearchIndexTool = tool({
  id: "SearchIndexTool",
  item: "orb_cabinet",
  loop: CAB.search,
  pose(_ctx, s, f, t, cycle) {
    const w = workOf(s);
    const g = cabinetGeom(s.place);
    const out = searchOut(t);
    const fly = searchFly(t);
    f.body = leanBody(f.body, CAB.lean * 0.6 * out);
    const p = palmSpot(f, w.side, out);
    f.hands[w.side] = reach(p, w.side, { twist: (w.side === "R" ? -1 : 1) * 1.4 * out, wrist: [0.25 * out, 0, 0] });
    const c = searchCell(s, cycle);
    const cell = m(s, g.x(c.c), g.y(c.r), g.front);
    const palm: Vec3 = [p[0], p[1] + CAB.hover, p[2]];
    f.look = { p: lerp3(cell, palm, fly), w: 1 };
    return f;
  },
});

function msearchCells(s: Spot): Cell[] {
  const g = cabinetGeom(s.place);
  const c = g.col(workOf(s).tx);
  return pick(
    g,
    [
      { r: 1, c: c - 2 },
      { r: 3, c: c - 1 },
      { r: 2, c },
      { r: 4, c: c + 1 },
      { r: 1, c: c + 2 },
      { r: 2, c: c - 2 },
      { r: 3, c: c + 2 },
      { r: 4, c: c - 1 },
    ],
    5,
  );
}

export function msearchUp(t: number): number {
  return num(t, [
    [0, 0],
    [0.3, 0],
    [1.1, 1],
    [2.6, 1],
    [3.3, 0],
    [CAB.msearch, 0],
  ]);
}

function riseAt(s: Spot, i: number, n: number, time: number): Vec3 {
  const w = workOf(s);
  const g = cabinetGeom(s.place);
  const a = (i / Math.max(1, n - 1) - 0.5) * 1.6;
  return [w.tx + Math.sin(a) * 0.55, CAB.riseTop + Math.cos(a * 1.6) * 0.14 + 0.03 * Math.sin(time * 3 + i), g.front + 0.3];
}

const MsearchTool = tool({
  id: "MsearchTool",
  item: "orb_cabinet",
  loop: CAB.msearch,
  pose(_ctx, s, f, t) {
    const w = workOf(s);
    const g = cabinetGeom(s.place);
    const up = msearchUp(t);
    const lift = 0.03 * Math.sin((t / CAB.msearch) * Math.PI * 4) * up;
    const near = (side: "L" | "R") => side === w.side;
    const sx = (side: "L" | "R") => (side === "L" ? 1 : -1);
    for (const side of ["L", "R"] as const) {
      const k = near(side) ? 1 : 0;
      const p = body(f, [sx(side) * (0.2 + 0.1 * up * k), 0.92 + (0.55 + 0.17 * k) * up + sx(side) * lift, 0.14 + (0.04 + 0.12 * k) * up]);
      f.hands[side] = reach(p, side, { elbow: k ? [sx(side), -1 + 0.8 * up, -0.2] : [0.3 * sx(side), -1, -0.5], wrist: [-0.3 * up, 0, 0], twist: sx(side) * 0.6 * up });
    }
    f.look = { p: m(s, w.tx, 1.35 + 0.55 * up, g.front + 0.2), w: 1 };
    return f;
  },
});

function countCells(s: Spot): Cell[] {
  const g = cabinetGeom(s.place);
  const w = workOf(s);
  const cx = w.slant ? w.tx - w.dir * CAB.touchBack : w.tx + w.hx * 0.12;
  const c0 = g.col(cx - w.dir * g.colW * 0.5);
  const c1 = g.col(cx + w.dir * g.colW * 0.5);
  const near = c1 === c0 ? c0 - w.dir : c0;
  const hand = g.col(cx) === c1 ? c1 : near;
  return pick(
    g,
    [
      { r: 3, c: c1 },
      { r: 3, c: near },
      { r: 4, c: hand },
      { r: 4, c: hand === c1 ? near : c1 },
      { r: 3, c: c1 + w.dir },
    ],
    3,
  );
}

export function countDone(t: number): number {
  return CAB.taps.filter((x) => t >= x).length;
}

function countReach(t: number): number {
  return num(t, [
    [0, 0],
    [0.5, 1],
    [2.42, 1],
    [CAB.count, 0],
  ]);
}

function countAim(t: number): { i: number; press: number } {
  let i = 0;
  for (let k = 1; k < CAB.taps.length; k++) if (t > (CAB.taps[k - 1] + CAB.taps[k]) / 2) i = k;
  return { i, press: bump(t, CAB.taps[i] - CAB.tapSpan / 2, CAB.taps[i] + CAB.tapSpan / 2) };
}

const CountTool = tool({
  id: "CountTool",
  item: "orb_cabinet",
  loop: CAB.count,
  pose(_ctx, s, f, t) {
    const w = workOf(s);
    const g = cabinetGeom(s.place);
    const cells = countCells(s);
    const keys: [number, Vec3][] = [];
    cells.forEach((c, i) => {
      const at = CAB.taps[i];
      keys.push([at - 0.2, [g.x(c.c), g.y(c.r), g.front + CAB.hoverZ]]);
      keys.push([at + 0.12, [g.x(c.c), g.y(c.r), g.front + CAB.hoverZ]]);
    });
    const { press } = countAim(t);
    let p = keys[0][1];
    for (let k = 1; k < keys.length; k++) {
      if (t <= keys[0][0]) break;
      if (t <= keys[k][0]) {
        const q = smooth((t - keys[k - 1][0]) / (keys[k][0] - keys[k - 1][0]));
        p = lerp3(keys[k - 1][1], keys[k][1], q);
        break;
      }
      p = keys[k][1];
    }
    const touch = m(s, p[0], p[1], p[2] - (CAB.hoverZ - CAB.touchZ) * press);
    const rest = body(f, [(w.side === "L" ? 1 : -1) * 0.2, 0.96, 0.18]);
    const r = countReach(t);
    hinge(f, 0.3 * r);
    f.hands[w.side] = reach(lerp3(rest, touch, r), w.side, { wrist: [0.1 - 0.3 * press, 0, 0], twist: (w.side === "R" ? 0.3 : -0.3) * r });
    const top: Vec3 = [0, CABINET_HEIGHT + 0.1, g.front];
    const glance = bump(t, 2.35, CAB.count, 0.25);
    const gaze = lerp3([p[0], p[1], g.front], top, glance);
    f.look = { p: m(s, gaze[0], gaze[1], gaze[2]), w: 1 };
    return f;
  },
});

type Slot = { mesh: THREE.InstancedMesh; index: number; matrix: THREE.Matrix4; at: THREE.Vector3; color: THREE.Color };

function orbSlots(live: Live): Map<string, Slot> {
  const out = new Map<string, Slot>();
  const g = cabinetGeom(live.place);
  for (const o of live.parts("cabinet.orb")) {
    const mesh = o as THREE.InstancedMesh;
    if (!mesh.isInstancedMesh) continue;
    const color = ((mesh.material as THREE.MeshStandardMaterial).color ?? new THREE.Color(ORB_TONES[0])).clone();
    const mi = new THREE.Matrix4();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, mi);
      const at = new THREE.Vector3().setFromMatrixPosition(mi);
      let best = "";
      let bd = Infinity;
      for (let r = 0; r < CABINET_ROWS; r++)
        for (let c = 0; c < CABINET_COLS; c++) {
          const d = Math.hypot(at.x - g.x(c), at.y - g.y(r));
          if (d < bd) {
            bd = d;
            best = `${r},${c}`;
          }
        }
      out.set(best, { mesh, index: i, matrix: mi.clone(), at, color });
    }
  }
  return out;
}

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

function sphere(color: string, glow: number, radius = ORB_RADIUS): THREE.Mesh {
  const o = new THREE.Mesh(Facet.ball(radius), fxMat(color, glow));
  o.name = "fx.orb";
  o.castShadow = false;
  return o;
}

function spotOf(live: Live): Spot | null {
  try {
    return spot(live.id);
  } catch {
    return null;
  }
}

function cabinetFx(live: Live) {
  const g = cabinetGeom(live.place);
  const s = spotOf(live);
  const slots = orbSlots(live);
  const hidden = new Set<string>();
  const hide = (keys: string[]) => {
    const want = new Set(keys);
    for (const k of [...hidden]) {
      if (want.has(k)) continue;
      const sl = slots.get(k);
      if (sl) {
        sl.mesh.setMatrixAt(sl.index, sl.matrix);
        sl.mesh.instanceMatrix.needsUpdate = true;
      }
      hidden.delete(k);
    }
    for (const k of want) {
      if (hidden.has(k)) continue;
      const sl = slots.get(k);
      if (!sl) continue;
      sl.mesh.setMatrixAt(sl.index, ZERO);
      sl.mesh.instanceMatrix.needsUpdate = true;
      hidden.add(k);
    }
  };
  const flyers = Array.from({ length: 5 }, () => {
    const o = sphere(ORB_TONES[0], CAB.orbGlow);
    live.overlay.add(o);
    return o;
  });
  const cells = [0, 1].map(() => {
    const o = new THREE.Mesh(new THREE.PlaneGeometry(g.colW - 0.03, g.pitch - 0.05), fxMat("#22d3ee", CAB.cellGlow, 0.62));
    o.name = "fx.cell";
    live.overlay.add(o);
    return o;
  });
  const strip = new THREE.Mesh(new THREE.BoxGeometry(g.inner - 0.02, 0.014, 0.014), fxMat("#59d6e8", 2.6));
  strip.name = "fx.cell.strip";
  live.overlay.add(strip);
  const ghosts = [0, 1, 2, 3].map(() => {
    const grp = new THREE.Group();
    grp.name = "fx.ghost";
    const box = new THREE.Mesh(new THREE.BoxGeometry(g.colW - 0.04, g.pitch - 0.06, 0.26), fxMat("#a8ecf5", CAB.ghostGlow * 0.5, 0.34));
    box.name = "fx.ghost.box";
    const edge = new THREE.Mesh(new THREE.BoxGeometry(g.colW - 0.02, 0.012, 0.27), fxMat("#59d6e8", 2));
    edge.position.y = -(g.pitch - 0.06) / 2;
    edge.name = "fx.ghost.edge";
    const orb = sphere(ORB_TONES[0], CAB.orbGlow * 0.6);
    orb.position.y = -0.03;
    const tag = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.045, 0.008), fxMat("#fbbf24", CAB.tagGlow));
    tag.position.set(0, -(g.pitch - 0.06) / 2 - 0.035, 0.14);
    tag.name = "fx.ghost.tag";
    const dim = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.045, 0.006), new THREE.MeshStandardMaterial({ color: "#c4b5fd", roughness: 0.6 }));
    dim.position.copy(tag.position);
    dim.position.z -= 0.002;
    dim.name = "fx.ghost.label";
    grp.add(box, edge, orb, dim, tag);
    live.overlay.add(grp);
    return { grp, orb, tag };
  });
  const halo = new THREE.Mesh(Facet.ring(ORB_RADIUS * 0.95, ORB_RADIUS * 1.4, 32), fxMat("#fbbf24", 3.2));
  halo.name = "fx.touch";
  live.overlay.add(halo);
  const digits = live.parts("glow.digits");
  const counter = new THREE.Group();
  counter.name = "fx.counter";
  counter.position.set(0, CABINET_HEIGHT + CAB.counterY, 0.02 + CAB.counterZ);
  live.overlay.add(counter);
  const digitMat = fxMat("#59d6e8", 2.4);
  const bumpMat = fxMat("#fbbf24", 3);
  let shown = "";
  let tally = CAB.counterStart;
  let tallied = false;
  let from = CAB.counterStart;
  let running = false;
  const setCount = (n: number | null, hot: number) => {
    for (const d of digits) d.visible = n === null;
    counter.visible = n !== null;
    if (n === null) return;
    const key = `${n}|${hot > 0.5 ? 1 : 0}`;
    counter.scale.setScalar(1 + 0.18 * hot);
    if (key === shown) return;
    shown = key;
    counter.clear();
    counter.add(text(String(n), CAB.digitH, hot > 0.5 ? bumpMat : digitMat, 0.18));
  };
  const tint = (o: THREE.Mesh, c: THREE.Color) => {
    const mat = o.material as THREE.MeshStandardMaterial;
    mat.color.copy(c);
    mat.emissive.copy(c);
  };
  const colorOf = (c: Cell) => slots.get(`${c.r},${c.c}`)?.color ?? new THREE.Color(ORB_TONES[0]);
  const orbAt = (o: THREE.Mesh, c: Cell, p: THREE.Vector3, vis: number) => {
    tint(o, colorOf(c));
    o.position.copy(p);
    fade(o, vis);
  };
  const slotAt = (c: Cell) => new THREE.Vector3(g.x(c.c), g.y(c.r), g.orbZ);
  return (st: FxState) => {
    for (const o of flyers) {
      o.visible = false;
      o.scale.setScalar(1);
    }
    for (const gh of ghosts) gh.grp.visible = false;
    for (const c of cells) c.visible = false;
    strip.visible = false;
    halo.visible = false;
    const on = effect(st);
    let away: string[] = [];
    let count: number | null = tallied ? tally : null;
    let hot = 0;
    const frozen = st.phase === "loop" ? st.t : st.phase === "exit" && st.stopped?.phase === "loop" ? st.stopped.t : null;
    const vis = st.phase === "loop" ? 1 : on;
    if (s && st.move === "ListIndexTool" && on > 0) {
      const gz = listGaze(s, frozen ?? 0);
      const r = Math.max(0, Math.min(CABINET_ROWS - 1, Math.round((gz.y - g.y(0)) / g.pitch)));
      const ux = (gz.x + g.inner / 2) / g.colW - 0.5;
      const c0 = Math.max(0, Math.min(CABINET_COLS - 1, Math.floor(ux)));
      const c1 = Math.min(CABINET_COLS - 1, c0 + 1);
      const k = Math.max(0, Math.min(1, ux - c0));
      const z = g.front - 0.012;
      [c0, c1].forEach((c, i) => {
        const o = cells[i];
        o.position.set(g.x(c), g.shelf(r) + g.pitch / 2, z);
        fade(o, on * 0.85 * (i === 0 ? 1 - k : c1 === c0 ? 0 : k));
      });
      strip.position.set(0, g.shelf(r) + 0.03, g.front - 0.008);
      fade(strip, on * (1 - Math.abs(((gz.y - g.y(0)) / g.pitch) - r) * 1.6));
    }
    if (s && st.move === "SearchIndexTool" && on > 0 && frozen !== null) {
      const c = searchCell(s, st.cycle);
      const palm = palmLocal(live.place, st, workOf(s).side);
      const k = searchFly(frozen);
      if (palm && k > 0) {
        const hover = palm.clone().add(new THREE.Vector3(0, CAB.hover, 0));
        const p = slotAt(c).lerp(hover, smooth(k));
        p.y += Math.sin(k * Math.PI) * 0.06;
        orbAt(flyers[0], c, p, 1);
        flyers[0].scale.setScalar(1 + 0.08 * Math.sin(k * Math.PI));
        away = [`${c.r},${c.c}`];
      }
    }
    if (s && st.move === "MsearchTool" && on > 0 && frozen !== null) {
      const k = bump(frozen, 0.6, 3.4, 1.4);
      if (k > 0) {
        const list = msearchCells(s);
        list.forEach((c, i) => {
          const top = riseAt(s, i, list.length, st.time);
          const q = smooth(Math.min(1, Math.max(0, k * 1.15 - i * 0.03)));
          orbAt(flyers[i], c, slotAt(c).lerp(new THREE.Vector3(top[0], top[1], top[2]), q), 1);
          away.push(`${c.r},${c.c}`);
        });
      }
    }
    if (s && st.move === "IndexMappingTool" && on > 0 && frozen !== null) {
      const t = frozen;
      const k = mapSpread(t);
      if (k > 0.001) {
        mapCells(s).forEach((c, i) => {
          const gh = ghosts[i];
          const x = ghostX(g, c, i, k);
          gh.grp.position.set(x, g.shelf(c.r) + g.pitch / 2 + CAB.mapLift * k + 0.03 * Math.sin(i * 1.7) * k, g.orbZ + (g.front + CAB.mapOut - g.orbZ) * k);
          tint(gh.orb, colorOf(c));
          gh.orb.visible = g.has(c.r, c.c);
          fade(gh.grp, Math.min(1, k * 1.6) * vis);
          const lit = ramp(t, 1.3 + i * 0.28, 1.5 + i * 0.28) * (1 - ramp(t, 2.5, 2.85));
          fade(gh.tag, lit * vis);
          if (g.has(c.r, c.c)) away.push(`${c.r},${c.c}`);
        });
      }
    }
    if (s && st.move === "CountTool" && st.phase !== "idle") {
      if (!running || st.phase === "enter") from = tallied && !running ? tally : running ? from : CAB.counterStart;
      running = true;
      const t = st.phase === "loop" ? st.t : st.phase === "exit" ? (st.stopped?.phase === "loop" ? st.stopped.t : CAB.count) : 0;
      const done = st.phase === "enter" ? 0 : countDone(t);
      tally = from + Math.max(0, st.cycle) * CAB.taps.length + done;
      tallied = true;
      count = tally;
      if (st.phase === "loop") {
        const { i, press } = countAim(t);
        hot = bump(t, CAB.taps[i], CAB.taps[i] + 0.35);
        const c = countCells(s)[i];
        if (c && press > 0) {
          const o = flyers[0];
          orbAt(o, c, slotAt(c), press);
          o.scale.setScalar(1.08);
          (o.material as THREE.MeshStandardMaterial).emissiveIntensity = CAB.orbGlow * (1 + press);
          halo.position.set(g.x(c.c), g.y(c.r), g.front + 0.005);
          halo.scale.setScalar(0.8 + 0.5 * press);
          fade(halo, press);
        }
      }
    }
    if (st.move !== "CountTool" || st.phase === "idle") running = false;
    if (!(st.move === "CountTool" && st.phase === "loop")) (flyers[0].material as THREE.MeshStandardMaterial).emissiveIntensity = CAB.orbGlow;
    hide(away);
    setCount(count, hot);
  };
}

export const CABINET_KIT: Kit = {
  kind: "orb_cabinet",
  face: 2,
  upright: 1,
  moves: [ListIndexTool, IndexMappingTool, SearchIndexTool, MsearchTool, CountTool],
  fx: cabinetFx,
};
