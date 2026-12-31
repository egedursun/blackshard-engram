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
import { resting } from "../arms";
import { smooth } from "../../sequence";
import { copiesOf } from "../../spots";
import { standing } from "../kit";
import { kneelLow } from "../plaj/pose";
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
  ease: 0.2,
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

export type SwimHold = { lane: Spot; z: number; west: boolean; edge: Edge; swim: number };

/// The held swim's place: the lane, where in it the swimmer was, the edge it climbs out at and the swim there.
export function swimHold(lane: Spot, loopT: number): SwimHold {
  const l = lapAt(loopT);
  const edge = nearestEdge(lane, l.z);
  return { lane, z: l.z, west: l.west, edge, swim: Math.hypot(edge.x, edge.z - l.z) / SWIM_OUT.speed };
}

function inWater(h: SwimHold, k: number, t: number): Frame {
  const x = h.edge.x * smooth(k);
  const z = h.z + (h.edge.z - h.z) * smooth(k);
  const to = Math.atan2(h.edge.x, h.edge.z - h.z);
  // The swimmer turns from its lap's way towards the edge over the first strokes, not at once.
  const from = h.west ? Math.PI : 0;
  const gap = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  const heading = from + gap * smooth(Math.min(1, k / 0.35));
  const ph = (t / SWIM.stroke) % 1;
  return swimmer(h.lane, x, z, dirOf(h.lane, heading), ph, t);
}

/// Out of the water over the edge: treading at the wall with both hands on the coping, a push up on straight arms,
/// a knee onto the deck, and up to stand there facing out of the pool.
export function climbOut(h: SwimHold, k: number, t: number): Frame {
  const at = (x: number, z: number): Point => pt(h.lane, x, z);
  const out = outward(h.lane, h.edge);
  const fwd = { x: Math.sin(out), y: Math.cos(out) };
  const lip = h.edge.side === 0 ? at(0, h.edge.z) : at(h.edge.x, h.edge.z);
  const deck = at(h.edge.outX, h.edge.outZ);
  const near = (d: number): Point => ({ x: lip.x + fwd.x * d, y: lip.y + fwd.y * d });
  const tread = standing(near(-CLIMB.tread).x, near(-CLIMB.tread).y, out, t);
  tread.rootY = P.coping - CLIMB.treadDown;
  const push = standing(near(-CLIMB.push).x, near(-CLIMB.push).y, out, t);
  push.rootY = P.coping - CLIMB.pushDown;
  // Kneeling and standing up, the hands let go of the coping as the arms hang (the blend from the push would take
  // them to the default elbow pole and the arms turned 40° in a frame as the hands left).
  const kneel = resting(kneelLow(standing(near(CLIMB.kneel).x, near(CLIMB.kneel).y, out, t), 1, 0.4));
  const stand = resting(standing(deck.x, deck.y, out, t));
  const coping = (f: Frame, w: number) => {
    const left = { x: Math.cos(out), y: -Math.sin(out) };
    for (const [side, s] of [
      ["L", 1],
      ["R", -1],
    ] as const) {
      const p = { x: lip.x + left.x * CLIMB.hands * s - fwd.x * 0.04, y: lip.y + left.y * CLIMB.hands * s - fwd.y * 0.04 };
      f.hands[side] = { p: [p.x, P.coping + 0.012 - (f.rootY ?? 0), p.y], w, elbow: [s * 0.6, -0.9, -0.5] };
    }
    return f;
  };
  coping(tread, 1);
  coping(push, 1);
  if (k < 0.35) return blend(tread, push, smooth(k / 0.35));
  if (k < 0.7) return blend(push, kneel, smooth((k - 0.35) / 0.35));
  return blend(kneel, stand, smooth((k - 0.7) / 0.3));
}

const CLIMB = { tread: 0.3, push: 0.22, kneel: 0.32, treadDown: 1.3, pushDown: 0.98, hands: 0.22 };

/// The body over the held swim at `t` seconds into the tablet's move: swimming to the edge, climbing out, standing on
/// the deck (`hold` the time standing), then the same back.
export function swimBase(h: SwimHold, phase: "enter" | "loop" | "exit", t: number): Frame {
  const climb = SWIM_OUT.climb;
  if (phase === "loop") return climbOut(h, 1, t);
  // The swim's last stroke eases into the climb's first hold on the coping (and back), so the body never jumps.
  const into = (q: number) => {
    const c = climbOut(h, q, t);
    return q < SWIM_OUT.ease ? blend(inWater(h, 1, t), c, smooth(q / SWIM_OUT.ease)) : c;
  };
  if (phase === "enter") {
    if (t < h.swim) return inWater(h, h.swim > 0 ? t / h.swim : 1, t);
    return into(Math.min(1, (t - h.swim) / climb));
  }
  if (t < climb) return into(1 - t / climb);
  return inWater(h, Math.max(0, 1 - (t - climb) / Math.max(h.swim, 1e-3)), t);
}

export const SWIM_LANE_LOOP = LANE_LOOP;
export { LANE };

/// The swim move gets its `edges` table (it is the plaj kit's; the tablet kit adds the table it needs).
export function addEdges(moves: MoveDef[]): void {
  const swim = moves.find((m) => m.id === "exercise.plaj_swim");
  if (swim && !swim.edges) swim.edges = edgeTable;
}
