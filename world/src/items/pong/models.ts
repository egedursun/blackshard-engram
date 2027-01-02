import * as THREE from "three";
import { G, block, mat, put, shared, type V3 } from "../kit";
import { turned } from "../facet";
import { mergeSafe } from "../../scene/geometry";
import type { Size } from "../spec";
import { PONG_TONES } from "../../scene/theme-venues";
import { CUP_INNER, CUP_OUTER, PONG, beerTop, innerAt, rackLocal, type RackCup, type Side } from "./dims";

// The terrace's beer pong table (layout beer_pong_table): a regulation 8 by 2 ft folding table, a satin top in a
// brushed aluminium frame, painted with a border, a centre line and a filled triangle under each rack, ten red party
// cups a side with beer in them, and at each end a blue rinse cup with the side's ball in it. Its model frame is items/pong/dims.ts's: the engram's
// end is +z. Every cup is its own group, `pong.cup.<side>.<label>`, and each ball `pong.ball.<side>`, so the World's
// move (anim/kits/terrace/pong.ts) takes cups off and sets the balls where the game has them.

const P = PONG;
const T = P.table;

const top = () => mat(PONG_TONES.top, { rough: 0.62 });
const steel = () => mat(PONG_TONES.steel, { rough: 0.35, metal: 0.6 });
const paint = () => mat(PONG_TONES.paint, { rough: 0.55 });
const red = () => mat(PONG_TONES.cup, { rough: 0.32 });
const white = () => mat(PONG_TONES.cupInner, { rough: 0.4 });
const beer = () => mat(PONG_TONES.beer, { rough: 0.2 });
const ballMat = () => mat(PONG_TONES.ball, { rough: 0.35 });
const blue = () => mat(PONG_TONES.rinse, { rough: 0.32 });
const water = () => mat(PONG_TONES.water, { rough: 0.2 });

// The cups, their beer, the rinse cups and the ball are smooth turns (facet.ts `turned`, blocky-rules.ts TURNED): a
// party cup cut to eight facets read as an octagonal tub, the ball as a rock.
export const CUP_SEGMENTS = 32;
const BALL = { seg: 20, rings: 12 };

function turn(key: string, pts: [number, number][], seg = CUP_SEGMENTS): THREE.BufferGeometry {
  return shared(`turn:${key}:${seg}:${pts.map(([x, y]) => `${x.toFixed(5)},${y.toFixed(5)}`).join(";")}`, () => turned(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg));
}

const FLOOR_GAP = 0.0015;
const WALL_GAP = 0.002;
// A drunk cup keeps the last film of beer on its floor (the held cup's empty level), so its beer drains as one drink.
export const DREGS = 0.02;

/// The beer in a party cup `level` (0..1) deep: its wall a turn a little inside the white wall from the floor up to
/// the surface, and the surface, in one mesh named as the house's liquids (`prop.fill`) so the vessel gates read it.
/// Every level has the same vertices (only their heights differ), so a drink going down morphs between two levels
/// (fx/held.ts).
export function beerIn(o: THREE.Object3D, level: number, name = "prop.fill"): void {
  if (level <= 0.001) return;
  const key = Math.round(level * 1000);
  const floor = CUP_INNER[CUP_INNER.length - 1][1] + FLOOR_GAP;
  const surface = beerTop(level);
  const steps = 4;
  const wall: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const y = floor + ((surface - floor) * i) / steps;
    wall.push([innerAt(y) - WALL_GAP, y]);
  }
  const rim = wall[wall.length - 1][0];
  const g = shared(`turn:pong.beer.${key}`, () => {
    const merged = mergeSafe([turn(`pong.beer.wall.${key}`, wall), turn(`pong.beer.top.${key}`, [[rim, surface], [rim * 0.5, surface], [0, surface]])]);
    return merged;
  });
  put(o, g, beer(), [0, 0, 0], { name, shadow: false });
}

// The rolled rim's bead, as a run of points round its section (from outside, over the top, to inside).
function bead(): [number, number][] {
  const [r, y] = CUP_OUTER[CUP_OUTER.length - 1];
  const R = P.cup.roll;
  const c: [number, number] = [r - R * 0.4, y + R * 0.35];
  return [-60, -20, 20, 60, 100, 140, 180, 220].map((d) => {
    const a = (d * Math.PI) / 180;
    return [c[0] + R * Math.cos(a), c[1] + R * Math.sin(a)];
  });
}

/// The head of foam round the wall on beer `level` deep: a low rounded band floating a hair over the surface.
function foamRing(level: number): THREE.BufferGeometry {
  const surface = beerTop(level);
  const ro = innerAt(surface) - WALL_GAP;
  const ri = ro - 0.011;
  return turn(`pong.foam.${Math.round(level * 100)}`, [
    [ro, surface + 0.0016],
    [ro - 0.0012, surface + 0.0034],
    [ri + 0.003, surface + 0.0032],
    [ri, surface + 0.0014],
  ]);
}

const whites = new Map<string, THREE.BufferGeometry>();

/// The cup's white, in one piece: the rolled rim and the inside wall down to the floor and, over beer `level` deep
/// when `foam`, the head of foam round the wall (the same cream), so a cup is three meshes: the red wall, the white
/// and the beer.
function cupWhite(level: number, foam = true): THREE.BufferGeometry {
  const lv = level <= 0.001 ? 0 : Math.round(level * 100);
  const key = `${lv}${foam ? "" : ".bare"}`;
  const hit = whites.get(key);
  if (hit) return hit;
  const inner = [...bead(), ...CUP_INNER.slice(1)];
  const parts = [turn("pong.cup.white", inner)];
  if (lv > 0 && foam) parts.push(foamRing(level));
  const g = parts.length === 1 ? parts[0] : mergeSafe(parts);
  if (parts.length > 1) g.name = `turn:pong.cup.white.${key}`;
  whites.set(key, g);
  return g;
}

/// A party cup into `o`, its base at `at`: the red outer wall (`prop.vessel`, the vessel's wall for the gates), the
/// white (inside, rim and foam) and beer `level` deep. `head`: "apart" builds the foam as a part of its own riding on the
/// beer (`prop.top`, fx/held.ts), for the held cups whose beer drains as it is drunk.
export function partyCup(o: THREE.Object3D, level: number, name: string, at: V3 = [0, 0, 0], head: "in" | "apart" = "in"): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(...at);
  put(g, turn("pong.cup.outer", CUP_OUTER), red(), [0, 0, 0], { name: "prop.vessel" });
  put(g, cupWhite(level, head === "in"), white(), [0, 0, 0], { name: "prop.vessel.inner" });
  if (head === "apart" && level > 0.5) put(g, foamRing(level), white(), [0, 0, 0], { name: "prop.top", shadow: false });
  beerIn(g, level);
  o.add(g);
  return g;
}

function ballShape(r: number): THREE.BufferGeometry {
  const pts: [number, number][] = Array.from({ length: BALL.rings + 1 }, (_, k) => {
    const t = (k / BALL.rings) * Math.PI;
    const x = Math.sin(t) * r;
    return [Math.abs(x) < 1e-9 ? 0 : x, -Math.cos(t) * r];
  });
  return turn(`pong.ball.${(r * 1000).toFixed(1)}`, pts, BALL.seg);
}

/// The ball, a smooth white ping-pong ball centred on `at`.
export function pongBall(o: THREE.Object3D, name: string, at: V3 = [0, 0, 0]): THREE.Mesh {
  return put(o, ballShape(P.ball), ballMat(), at, { name });
}

/// A side's rinse cup: a blue cup of water on the thrower's right beside its rack, with the side's ball in it.
function rinse(o: THREE.Object3D, side: Side): void {
  const R = P.rinse;
  const z = side === "engram" ? T.length / 2 - R.z : -T.length / 2 + R.z;
  const x = side === "engram" ? R.x : -R.x;
  const g = new THREE.Group();
  g.name = `pong.rinse.${side}`;
  g.position.set(x, T.height, z);
  const wall = 0.0022;
  put(g, turn("pong.rinse.cup", [[0, 0], [R.base, 0], [R.rim, R.h], [R.rim - wall * 0.5, R.h + wall * 0.6], [R.rim - wall, R.h], [R.base - wall, 0.004], [0, 0.004]]), blue(), [0, 0, 0], { name: "pong.rinse.cup" });
  const rw = R.base + (R.rim - R.base) * (R.water / R.h) - wall - 0.003;
  put(g, turn("pong.rinse.water", [[R.base - wall - 0.003, 0.006], [rw, R.water], [rw * 0.5, R.water], [0, R.water]]), water(), [0, 0, 0], { name: "pong.rinse.cup.water", shadow: false });
  o.add(g);
  pongBall(o, `pong.ball.${side}`, [x, T.height + R.water + P.ball * 0.55, z]);
}

// A straight painted line on the top from (x0, z0) to (x1, z1), a hair over the top.
function line(o: THREE.Object3D, x0: number, z0: number, x1: number, z1: number, name: string, w = T.line): void {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const m = put(o, G.bev(w, 0.0012, len), paint(), [(x0 + x1) / 2, T.height + 0.0008, (z0 + z1) / 2], { name, shadow: false });
  m.rotation.y = Math.atan2(x1 - x0, z1 - z0);
}

/// The triangle painted under a side's rack: its two sides run parallel to the rack's outer cups, `RACK_MARK` mm
/// outside their rims, from the border line at the table's end to the point beyond cup 1.
export const RACK_MARK = 14;

export function rackMarkCorners(side: Side): [number, number][] {
  const cups = P.rack;
  const one = cups.find((c) => c[0] === 1)!;
  const corner = cups.reduce((a, c) => (c[1] < a[1] || (c[1] === a[1] && c[2] < a[2]) ? c : a));
  const ux = one[1] - corner[1];
  const uy = one[2] - corner[2];
  const len = Math.hypot(ux, uy);
  const [dx, dy] = [ux / len, uy / len];
  const off = P.cup.rim * 1000 + RACK_MARK;
  const ax = corner[1] - dy * off;
  const ay = corner[2] + dx * off;
  const apex = ay + (dy * (0 - ax)) / dx;
  const edge = (T.trim + T.border + T.line / 2) * 1000;
  const baseX = ax + (dx * (edge - ay)) / dy;
  return [
    [baseX, edge],
    [-baseX, edge],
    [0, apex],
  ].map(([x, y]) => rackLocal(side, x, y));
}

// The rack's painted triangle: filled in the cream paint, a thin sheet on the top, with the cups standing on it.
function rackMark(o: THREE.Object3D, side: Side): void {
  const pts = rackMarkCorners(side);
  // The sheet lies in the XZ plane (a prism extruded along y): its points as (x, -z) in the shape's plane.
  const m = put(o, G.facetPrism(`pong.rack.${side}`, pts.map(([x, z]) => [x, -z] as [number, number]), 0.0012), paint(), [0, T.height + 0.0008, 0], { name: "pong.paint.rack", shadow: false });
  m.rotation.x = -Math.PI / 2;
}

/// The table, with no cups or balls: a satin top in a brushed aluminium frame (the edge trim standing a hair proud of
/// the top, the apron under it, the hinge bar across the middle of the folding top), its painted border, centre line
/// and the two rack triangles, and four square aluminium legs on rubber feet braced at each end and along both sides.
export function pongTableBody(s: Pick<Size, "w" | "d">): THREE.Group {
  const g = new THREE.Group();
  g.name = "pong.table";
  const w = s.w;
  const d = s.d;
  const tr = T.trim;
  const under = T.height - T.top;
  block(g, w - tr * 2, T.top, d - tr * 2, top(), [0, under, 0], { name: "pong.top" });
  // The edge trim: an aluminium band round the top, a hair proud of it.
  const band = T.top + T.lip + 0.006;
  for (const sx of [-1, 1]) block(g, tr, band, d, steel(), [sx * (w / 2 - tr / 2), under - 0.006, 0], { name: "pong.trim" });
  for (const sz of [-1, 1]) block(g, w - tr * 2, band, tr, steel(), [0, under - 0.006, sz * (d / 2 - tr / 2)], { name: "pong.trim" });
  // The apron under the top, set in from the trim; the hinge bar across the middle.
  const inset = tr + 0.008;
  for (const sx of [-1, 1]) block(g, 0.016, T.apron, d - inset * 2, steel(), [sx * (w / 2 - inset - 0.008), under - T.apron, 0], { name: "pong.apron" });
  for (const sz of [-1, 1]) block(g, w - inset * 2, T.apron, 0.016, steel(), [0, under - T.apron, sz * (d / 2 - inset - 0.008)], { name: "pong.apron" });
  block(g, w - inset * 2 - 0.032, 0.026, 0.05, steel(), [0, under - 0.026, 0], { name: "pong.hinge" });
  // Legs, rubber feet, and the braces: one across each end, one along each side.
  const legH = under - T.apron;
  const lx = w / 2 - T.inset;
  const lz = d / 2 - T.inset;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      block(g, T.leg, legH - 0.02, T.leg, steel(), [sx * lx, 0.02, sz * lz], { name: "pong.leg" });
      block(g, T.leg + 0.01, 0.02, T.leg + 0.01, top(), [sx * lx, 0, sz * lz], { name: "pong.foot" });
    }
  for (const sz of [-1, 1]) block(g, lx * 2 - T.leg, T.brace, T.brace * 0.8, steel(), [0, 0.2, sz * lz], { name: "pong.brace" });
  for (const sx of [-1, 1]) block(g, T.brace * 0.8, T.brace, lz * 2 - T.leg, steel(), [sx * lx, 0.14, 0], { name: "pong.stretcher" });
  // The paint: a border inside the trim, the centre line, the rack triangles.
  const ex = w / 2 - tr - T.border;
  const ez = d / 2 - tr - T.border;
  line(g, -ex, -ez, -ex, ez, "pong.paint.border");
  line(g, ex, -ez, ex, ez, "pong.paint.border");
  line(g, -ex, -ez, ex, -ez, "pong.paint.border");
  line(g, -ex, ez, ex, ez, "pong.paint.border");
  line(g, 0, -ez, 0, ez, "pong.paint.centre", T.line * 0.5);
  rackMark(g, "owner");
  rackMark(g, "engram");
  return g;
}

/// The cups of a side's rack, each `pong.cup.<side>.<label>`, full.
export function rackCups(o: THREE.Object3D, side: Side, cups: RackCup[] = P.rack): THREE.Group[] {
  return cups.map(([n, x, y]) => {
    const [lx, lz] = rackLocal(side, x, y);
    return partyCup(o, 1, `pong.cup.${side}.${n}`, [lx, T.height, lz]);
  });
}

/// The whole table as the terrace sets it: both racks full and both balls in their rinse cups.
export function pongTable(s: Size): THREE.Group {
  const g = pongTableBody(s);
  rackCups(g, "owner");
  rackCups(g, "engram");
  rinse(g, "owner");
  rinse(g, "engram");
  return g;
}
