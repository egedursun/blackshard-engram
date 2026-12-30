// A swim held for the tablet (TABLET.md "Sudayken", the owner's decision of 30 Dec 2026): the engram swims from where
// it is to the pool's nearest edge, climbs out over it, stands on the deck and uses the tablet; afterwards it gets
// back in there, swims back to where it was and laps on. The step exit stays for a swim's normal end and cut.
//
// The nearest edge is the nearest of the pool's walls the swimmer can climb out at: the west end wall along its own
// lane, or a side wall across the lanes (under their floating ropes). The east end is the lanes' entry steps, wall to
// wall, so it is not an edge to climb. The server reads where that is from the swim move's `edges` table.
import type { Point } from "../../../layout";
import { PLAJ_CONTACT as C } from "../../../station/plaj/contact";
import { blend, type Frame } from "../../frame";
import { smooth } from "../../sequence";
import { copiesOf } from "../../spots";
import { standing } from "../kit";
import { dirOf, pt } from "../spa/common";
import { SWIM, swimmer } from "../spa/swim";
import { LANE, LANE_DIST, LANE_LOOP, lapAt } from "../plaj/swim";
import type { MoveDef, Spot } from "../types";

const P = C.pool;
export const SWIM_OUT = {
  step: 0.5,
  // Out of the water onto the deck, and back in (the tablet move's `climb` span the server times by).
  climb: 3.2,
  // How far onto the deck the body stands from the wall's face.
  deck: 0.42,
  speed: LANE_DIST / SWIM.stroke,
  wall: P.lane / 2,
};

export type Edge = { x: number; z: number; outX: number; outZ: number; side: number };

/// The lanes side by side: how far each one's centre line is across the pool from the given lane's (lane-local x).
function across(s: Spot): number[] {
  const r = { x: Math.cos(s.place.yaw), y: -Math.sin(s.place.yaw) };
  return copiesOf(s.kind).map((o) => (o.place.x - s.place.x) * r.x + (o.place.z - s.place.z) * r.y);
}

/// The nearest edge to a swimmer at lane-local (0, z): the deck point to stand at, in the lane's frame.
export function nearestEdge(s: Spot, z: number): Edge {
  const xs = across(s);
  const low = Math.min(...xs) - SWIM_OUT.wall;
  const high = Math.max(...xs) + SWIM_OUT.wall;
  const west = -P.length / 2;
  const options: (Edge & { d: number })[] = [
    { d: Math.abs(z - west), x: 0, z: west, outX: 0, outZ: west - SWIM_OUT.deck, side: 0 },
    { d: Math.abs(low), x: low, z, outX: low - SWIM_OUT.deck, outZ: z, side: -1 },
    { d: Math.abs(high), x: high, z, outX: high + SWIM_OUT.deck, outZ: z, side: 1 },
  ];
  options.sort((a, b) => a.d - b.d);
  const { d: _d, ...edge } = options[0];
  return edge;
}

/// The swim move's `edges` table: for every half second of its loop, in each lane, where it climbs out and how long
/// the swim there takes.
export function edgeTable(): { step: number; lanes: Record<string, [number, number, number, number][]> } {
  const lanes: Record<string, [number, number, number, number][]> = {};
  for (const s of copiesOf("plaj_lane")) {
    const rows: [number, number, number, number][] = [];
    for (let t = 0; t < LANE_LOOP; t += SWIM_OUT.step) {
      const z = lapAt(t).z;
      const e = nearestEdge(s, z);
      const at = pt(s, e.outX, e.outZ);
      const heading = outward(s, e);
      const metres = Math.hypot(e.x, e.z - z);
      rows.push([round(at.x), round(at.y), round(heading), round(metres / SWIM_OUT.speed)]);
    }
    lanes[s.id] = rows;
  }
  return { step: SWIM_OUT.step, lanes };
}

const round = (v: number) => Math.round(v * 1000) / 1000;

/// The heading that faces out of the pool, onto the deck, at an edge.
function outward(s: Spot, e: Edge): number {
  if (e.side === 0) return dirOf(s, Math.PI);
  return dirOf(s, e.side > 0 ? Math.PI / 2 : -Math.PI / 2);
}

export type SwimHold = { lane: Spot; z: number; edge: Edge; swim: number };

/// The held swim's place: the lane, where in it the swimmer was, the edge it climbs out at and the swim there.
export function swimHold(lane: Spot, loopT: number): SwimHold {
  const z = lapAt(loopT).z;
  const edge = nearestEdge(lane, z);
  return { lane, z, edge, swim: Math.hypot(edge.x, edge.z - z) / SWIM_OUT.speed };
}

function inWater(h: SwimHold, k: number, t: number): Frame {
  const x = h.edge.x * smooth(k);
  const z = h.z + (h.edge.z - h.z) * smooth(k);
  const heading = Math.atan2(h.edge.x, h.edge.z - h.z);
  const ph = (t / SWIM.stroke) % 1;
  return swimmer(h.lane, x, z, dirOf(h.lane, h.edge.side === 0 && h.edge.x === 0 ? Math.PI : heading), ph, t);
}

/// Out of the water over the edge: hands on the coping, a push up, a knee onto the deck, and up to stand there.
export function climbOut(h: SwimHold, k: number, t: number): Frame {
  const at = (x: number, z: number): Point => pt(h.lane, x, z);
  const out = outward(h.lane, h.edge);
  const wall = at(h.edge.x - h.edge.side * 0.25 + (h.edge.side === 0 ? 0 : 0), h.edge.side === 0 ? h.edge.z + 0.25 : h.edge.z);
  const deck = at(h.edge.outX, h.edge.outZ);
  const lip = (h.edge.side === 0 ? at(0, h.edge.z) : at(h.edge.x, h.edge.z)) as Point;
  const tread = standing(wall.x, wall.y, out, t);
  tread.rootY = P.water - 1.2;
  const push = standing(wall.x * 0.6 + lip.x * 0.4, wall.y * 0.6 + lip.y * 0.4, out, t);
  push.rootY = P.water - 0.55;
  const knee = standing(lip.x * 0.4 + deck.x * 0.6, lip.y * 0.4 + deck.y * 0.6, out, t);
  knee.rootY = P.coping - 0.42;
  const stand = standing(deck.x, deck.y, out, t);
  const coping = (f: Frame, w: number) => {
    for (const [side, s] of [
      ["L", 1],
      ["R", -1],
    ] as const) {
      const r = { x: Math.cos(out), y: -Math.sin(out) };
      const p = { x: lip.x + r.x * 0.24 * s, y: lip.y + r.y * 0.24 * s };
      f.hands[side] = { p: [p.x, P.coping + 0.01 - (f.rootY ?? 0), p.y], w, elbow: [s * 0.7, -0.6, -0.5] };
    }
    return f;
  };
  coping(tread, 1);
  coping(push, 1);
  coping(knee, 0.6);
  if (k < 0.35) return blend(tread, push, smooth(k / 0.35));
  if (k < 0.7) return blend(push, knee, smooth((k - 0.35) / 0.35));
  return blend(knee, stand, smooth((k - 0.7) / 0.3));
}

/// The body over the held swim at `t` seconds into the tablet's move: swimming to the edge, climbing out, standing on
/// the deck (`hold` the time standing), then the same back.
export function swimBase(h: SwimHold, phase: "enter" | "loop" | "exit", t: number): Frame {
  const climb = SWIM_OUT.climb;
  if (phase === "loop") return climbOut(h, 1, t);
  if (phase === "enter") {
    if (t < h.swim) return inWater(h, h.swim > 0 ? t / h.swim : 1, t);
    return climbOut(h, Math.min(1, (t - h.swim) / climb), t);
  }
  if (t < climb) return climbOut(h, 1 - t / climb, t);
  return inWater(h, Math.max(0, 1 - (t - climb) / Math.max(h.swim, 1e-3)), t);
}

export const SWIM_LANE_LOOP = LANE_LOOP;
export { LANE };

/// The swim move gets its `edges` table (it is the plaj kit's; the tablet kit adds the table it needs).
export function addEdges(moves: MoveDef[]): void {
  const swim = moves.find((m) => m.id === "exercise.plaj_swim");
  if (swim && !swim.edges) swim.edges = edgeTable;
}
