import * as THREE from "three";
import { G, block, mat, put, type V3 } from "../kit";
import type { Size } from "../spec";
import { TONES } from "../../scene/theme";
import { PONG_TONES } from "../../scene/theme-venues";
import { CUP_INNER, CUP_OUTER, PONG, beerTop, innerAt, rackLocal, type RackCup, type Side } from "./dims";

// The terrace's beer pong table (layout beer_pong_table): a regulation 8 by 2 ft table in the terrace's walnut, its
// top painted with a border, a centre line and a triangle under each rack, ten red party cups a side with beer in them,
// and at each end a blue rinse cup with the side's ball in it. Its model frame is items/pong/dims.ts's: the engram's
// end is +z. Every cup is its own group, `pong.cup.<side>.<label>`, and each ball `pong.ball.<side>`, so the World's
// move (anim/kits/terrace/pong.ts) takes cups off and sets the balls where the game has them.

const P = PONG;
const T = P.table;
const W = TONES.terrace;

const top = () => mat(W.walnut, { rough: 0.55 });
const frame = () => mat(W.walnutDeep, { rough: 0.6 });
const paint = () => mat(PONG_TONES.paint, { rough: 0.6 });
const red = () => mat(PONG_TONES.cup, { rough: 0.4 });
const white = () => mat(PONG_TONES.cupInner, { rough: 0.4 });
const beer = () => mat(PONG_TONES.beer, { rough: 0.2 });
const foam = () => mat(PONG_TONES.foam, { rough: 0.6 });
const ballMat = () => mat(PONG_TONES.ball, { rough: 0.4 });
const blue = () => mat(PONG_TONES.rinse, { rough: 0.4 });
const water = () => mat(PONG_TONES.water, { rough: 0.2 });

export const CUP_SEGMENTS = 20;

/// The beer in a party cup `level` (0..1) deep: a turned fill a little inside the white wall, its foam on top. Named
/// as the house's liquids (`prop.fill`, the foam `prop.fill.foam`) so the vessel gates read it.
export function beerIn(o: THREE.Object3D, level: number, name = "prop.fill"): void {
  if (level <= 0.001) return;
  const floor = CUP_INNER[CUP_INNER.length - 1][1] + 0.0005;
  const surface = beerTop(level);
  const steps = 4;
  const pts: [number, number][] = [[0, floor]];
  for (let i = 0; i <= steps; i++) {
    const y = floor + ((surface - floor) * i) / steps;
    pts.push([innerAt(y) - 0.0012, y]);
  }
  pts.push([0, surface]);
  put(o, G.lathe(`pong.beer.${Math.round(level * 100)}`, pts, CUP_SEGMENTS), beer(), [0, 0, 0], { name, shadow: false });
  // The head: a thin ring of foam round the wall, the gold showing in the middle.
  const r = innerAt(surface) - 0.0014;
  put(o, G.facetRing(r - 0.0045, 0.009, 0.0022, CUP_SEGMENTS), foam(), [0, surface + 0.0011, 0], { rot: [Math.PI / 2, 0, 0], name: `${name}.foam`, shadow: false });
}

/// A party cup into `o`, its base at `at`: the red outer wall (`<name>.cup`, the vessel's wall for the gates), the
/// white inside and the rolled rim, and beer `level` deep.
export function partyCup(o: THREE.Object3D, level: number, name: string, at: V3 = [0, 0, 0]): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(...at);
  put(g, G.lathe("pong.cup.outer", CUP_OUTER, CUP_SEGMENTS), red(), [0, 0, 0], { name: "prop.vessel.cup" });
  put(g, G.lathe("pong.cup.inner", CUP_INNER, CUP_SEGMENTS), white(), [0, 0, 0], { name: "prop.vessel.cup.inner" });
  const [r, y] = CUP_OUTER[CUP_OUTER.length - 1];
  put(g, G.torus(r - P.cup.roll * 0.4, P.cup.roll, CUP_SEGMENTS), white(), [0, y + P.cup.roll * 0.35, 0], { rot: [Math.PI / 2, 0, 0], name: "prop.vessel.cup.rim" });
  beerIn(g, level);
  o.add(g);
  return g;
}

/// The ball, centred on `at`.
export function pongBall(o: THREE.Object3D, name: string, at: V3 = [0, 0, 0]): THREE.Mesh {
  return put(o, G.sphere(P.ball), ballMat(), at, { name });
}

/// A side's rinse cup: a blue cup of water on the thrower's right of its own end, with the side's ball in it.
function rinse(o: THREE.Object3D, side: Side): void {
  const R = P.rinse;
  const z = side === "engram" ? T.length / 2 - R.z : -T.length / 2 + R.z;
  const x = side === "engram" ? R.x : -R.x;
  const g = new THREE.Group();
  g.name = `pong.rinse.${side}`;
  g.position.set(x, T.height, z);
  put(g, G.lathe("pong.rinse.cup", [[0, 0], [R.base, 0], [R.rim, R.h], [R.rim - 0.002, R.h], [R.base - 0.002, 0.004], [0, 0.004]], CUP_SEGMENTS), blue(), [0, 0, 0], { name: "pong.rinse.cup" });
  put(g, G.cyl(R.base + (R.rim - R.base) * (R.water / R.h) - 0.003, R.base - 0.002, R.water - 0.004, CUP_SEGMENTS), water(), [0, 0.004 + (R.water - 0.004) / 2, 0], { name: "pong.rinse.cup.water", shadow: false });
  o.add(g);
  pongBall(o, `pong.ball.${side}`, [x, T.height + R.water + P.ball * 0.55, z]);
}

// A straight painted line on the top from (x0, z0) to (x1, z1), a hair over the wood.
function line(o: THREE.Object3D, x0: number, z0: number, x1: number, z1: number, name: string): void {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const m = put(o, G.box(T.line, 0.0012, len), paint(), [(x0 + x1) / 2, T.height + 0.0008, (z0 + z1) / 2], { name, shadow: false });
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
  const edge = T.border * 1.5 * 1000;
  const baseX = ax + (dx * (edge - ay)) / dy;
  return [
    [baseX, edge],
    [-baseX, edge],
    [0, apex],
  ].map(([x, y]) => rackLocal(side, x, y));
}

function rackMark(o: THREE.Object3D, side: Side): void {
  const [a, b, c] = rackMarkCorners(side);
  line(o, a[0], a[1], c[0], c[1], "pong.paint.rack");
  line(o, b[0], b[1], c[0], c[1], "pong.paint.rack");
}

/// The table, with no cups or balls: the top, its paint, the apron, the legs and the stretcher.
export function pongTableBody(s: Pick<Size, "w" | "d">): THREE.Group {
  const g = new THREE.Group();
  g.name = "pong.table";
  const w = s.w;
  const d = s.d;
  block(g, w, T.top, d, top(), [0, T.height - T.top, 0], { name: "pong.top" });
  const under = T.height - T.top;
  for (const sx of [-1, 1]) block(g, T.border, T.apron, d - T.border * 2, frame(), [sx * (w / 2 - T.border / 2), under - T.apron, 0], { name: "pong.apron" });
  for (const sz of [-1, 1]) block(g, w, T.apron, T.border, frame(), [0, under - T.apron, sz * (d / 2 - T.border / 2)], { name: "pong.apron" });
  const legH = under - T.apron;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) block(g, T.leg, legH, T.leg, frame(), [sx * (w / 2 - T.inset), 0, sz * (d / 2 - T.inset)], { name: "pong.leg" });
  for (const sx of [-1, 1]) block(g, T.brace, T.brace, d - T.inset * 2 - T.leg, frame(), [sx * (w / 2 - T.inset), 0.16, 0], { name: "pong.stretcher" });
  block(g, w - T.inset * 2 - T.leg, T.brace, T.brace, frame(), [0, 0.16, 0], { name: "pong.stretcher" });
  const b = T.border;
  const ex = w / 2 - b * 1.5;
  const ez = d / 2 - b * 1.5;
  line(g, -ex, -ez, -ex, ez, "pong.paint.border");
  line(g, ex, -ez, ex, ez, "pong.paint.border");
  line(g, -ex, -ez, ex, -ez, "pong.paint.border");
  line(g, -ex, ez, ex, ez, "pong.paint.border");
  line(g, -ex, 0, ex, 0, "pong.paint.centre");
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
